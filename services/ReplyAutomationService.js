const { TwitterApi } = require('twitter-api-v2');
const config = require('../config');
const logger = require('../utils/logger');
const targetAccountService = require('./TargetAccountService');
const aiService = require('./EmergentAIService');
const twitterService = require('./TwitterService');
const queueService = require('./QueueService');

class ReplyAutomationService {
  constructor() {
    this.client = new TwitterApi({
      appKey: config.twitter.apiKey,
      appSecret: config.twitter.apiSecret,
      accessToken: config.twitter.accessToken,
      accessSecret: config.twitter.accessSecret,
    });

    this.isProcessing = false;
    this.lastProcessTime = null;
    this.processedTweetsCache = new Set(); // In-memory cache for this session
  }

  async checkAndReplyToTargetAccounts() {
    if (this.isProcessing) {
      logger.info('Reply automation already in progress, skipping...');
      return { message: 'Already processing', skipped: true };
    }

    this.isProcessing = true;
    this.lastProcessTime = new Date();

    try {
      logger.info('Starting reply automation check...');

      // Get bot preferences
      const preferences = await targetAccountService.getBotPreferences();
      
      // Check if we've reached daily reply limit
      const todayReplies = await targetAccountService.getTodayReplyCount();
      if (todayReplies >= preferences.daily_reply_limit) {
        logger.info(`Daily reply limit reached (${todayReplies}/${preferences.daily_reply_limit})`);
        return {
          message: 'Daily reply limit reached',
          today_replies: todayReplies,
          daily_limit: preferences.daily_reply_limit,
          accounts_checked: 0,
          replies_sent: 0
        };
      }

      // Get active target accounts (limited by preferences)
      const targetAccounts = await targetAccountService.getActiveTargetAccounts(
        preferences.max_accounts_per_cycle
      );

      if (targetAccounts.length === 0) {
        logger.info('No active target accounts found');
        return {
          message: 'No active target accounts',
          accounts_checked: 0,
          replies_sent: 0
        };
      }

      logger.info(`Checking ${targetAccounts.length} target accounts for new tweets...`);

      let totalRepliesSent = 0;
      let accountsChecked = 0;
      const results = [];

      for (const account of targetAccounts) {
        try {
          accountsChecked++;
          logger.info(`Checking account: @${account.handle}`);

          // Skip if we've reached daily limit
          const currentTodayReplies = await targetAccountService.getTodayReplyCount();
          if (currentTodayReplies >= preferences.daily_reply_limit) {
            logger.info('Daily reply limit reached during processing');
            break;
          }

          // Skip if we can't post more tweets due to Twitter rate limits
          const canPost = await queueService.canProcessTweet();
          if (!canPost) {
            logger.info('Twitter rate limit reached, stopping reply automation');
            break;
          }

          const repliesSent = await this.processAccountTweets(account, preferences);
          totalRepliesSent += repliesSent;

          results.push({
            account: account.handle,
            replies_sent: repliesSent,
            status: 'processed'
          });

          // Small delay between accounts to be respectful to API
          await this.delay(2000);

        } catch (error) {
          logger.error(`Error processing account @${account.handle}:`, error.message);
          results.push({
            account: account.handle,
            replies_sent: 0,
            status: 'error',
            error: error.message
          });
        }
      }

      const summary = {
        message: 'Reply automation completed',
        accounts_checked: accountsChecked,
        replies_sent: totalRepliesSent,
        today_total_replies: await targetAccountService.getTodayReplyCount(),
        daily_limit: preferences.daily_reply_limit,
        next_check: this.getNextCheckTime(preferences),
        results
      };

      logger.info('Reply automation completed:', summary);
      return summary;

    } catch (error) {
      logger.error('Reply automation failed:', error.message);
      throw error;
    } finally {
      this.isProcessing = false;
    }
  }

  async processAccountTweets(account, preferences) {
    try {
      // Fetch recent tweets from the target account with enhanced details
      const tweets = await this.fetchAccountTweets(account.handle, 3); // Get last 3 tweets for better analysis
      
      if (tweets.length === 0) {
        logger.info(`No recent tweets found for @${account.handle}`);
        return 0;
      }

      let repliesSent = 0;
      
      for (const tweet of tweets) {
        try {
          // Check if we've already replied to this tweet
          const alreadyReplied = await targetAccountService.hasRepliedToTweet(account.id, tweet.id);
          if (alreadyReplied) {
            logger.debug(`Already replied to tweet ${tweet.id} from @${account.handle}`);
            continue;
          }

          // Check if tweet is recent enough (within last 6 hours for relevance)
          const tweetTime = new Date(tweet.created_at);
          const hoursAgo = (Date.now() - tweetTime.getTime()) / (1000 * 60 * 60);
          if (hoursAgo > 6) {
            logger.debug(`Tweet ${tweet.id} is too old (${hoursAgo.toFixed(1)} hours ago)`);
            continue;
          }

          // Check rate limits before proceeding
          const canPost = await queueService.canProcessTweet();
          if (!canPost) {
            logger.info('Rate limit reached, stopping tweet processing');
            break;
          }

          // Check daily reply limit
          const todayReplies = await targetAccountService.getTodayReplyCount();
          if (todayReplies >= preferences.daily_reply_limit) {
            logger.info('Daily reply limit reached');
            break;
          }

          // Generate AI reply based on tweet content and attachments
          const reply = await this.generateContextualReply(tweet, account.handle);
          
          if (preferences.is_testing_mode) {
            // In testing mode, just log what would be posted
            logger.info(`[TESTING MODE] Would reply to @${account.handle} tweet "${tweet.text.substring(0, 50)}..." with: "${reply}"`);
            
            // Record the "reply" in testing mode
            await targetAccountService.recordTweetReply(
              account.id,
              tweet.id,
              'test-reply-id',
              reply,
              'test_mode'
            );
            repliesSent++;
          } else {
            // Post the actual reply
            const replyResult = await twitterService.postTweet(reply, null, tweet.id);
            
            // Record the successful reply
            await targetAccountService.recordTweetReply(
              account.id,
              tweet.id,
              replyResult.data.id,
              reply,
              'sent'
            );

            // Update account reply count
            await targetAccountService.updateAccountReplyCount(account.id);
            
            repliesSent++;
            logger.info(`Successfully replied to @${account.handle}: ${replyResult.data.id}`);
          }

          // Respect max replies per account setting
          if (repliesSent >= preferences.max_replies_per_tweet) {
            logger.info(`Reached max replies per account (${preferences.max_replies_per_tweet})`);
            break;
          }

          // Small delay between replies
          await this.delay(3000);

        } catch (error) {
          logger.error(`Error processing tweet ${tweet.id}:`, error.message);
          
          // Record failed reply attempt
          await targetAccountService.recordTweetReply(
            account.id,
            tweet.id,
            null,
            'Failed to generate/send reply',
            'failed',
            error.message
          );
        }
      }

      return repliesSent;
    } catch (error) {
      logger.error(`Error processing tweets for @${account.handle}:`, error.message);
      return 0;
    }
  }

  async fetchAccountTweets(handle, count = 3) {
    try {
      // Get user by username
      const user = await this.client.v2.userByUsername(handle);
      if (!user.data) {
        logger.error(`User @${handle} not found`);
        return [];
      }

      // Get user's recent tweets with expanded data
      const tweets = await this.client.v2.userTimeline(user.data.id, {
        max_results: count,
        exclude: ['retweets', 'replies'], // Only get original tweets
        'tweet.fields': ['created_at', 'public_metrics', 'context_annotations', 'attachments', 'entities'],
        'media.fields': ['type', 'url', 'preview_image_url', 'alt_text'],
        expansions: ['attachments.media_keys']
      });

      if (!tweets.data) {
        logger.info(`No tweets found for @${handle}`);
        return [];
      }

      // Enhance tweets with media information
      const enhancedTweets = tweets.data.map(tweet => {
        let mediaInfo = null;
        if (tweets.includes && tweets.includes.media && tweet.attachments) {
          const tweetMedia = tweets.includes.media.find(media => 
            tweet.attachments.media_keys.includes(media.media_key)
          );
          if (tweetMedia) {
            mediaInfo = {
              type: tweetMedia.type,
              url: tweetMedia.url || tweetMedia.preview_image_url,
              alt_text: tweetMedia.alt_text
            };
          }
        }
        
        return {
          ...tweet,
          media: mediaInfo
        };
      });

      logger.info(`Fetched ${enhancedTweets.length} tweets for @${handle}`);
      return enhancedTweets;

    } catch (error) {
      logger.error(`Failed to fetch tweets for @${handle}:`, error.message);
      
      if (error.code === 401 && config.isDemoMode) {
        // In demo mode, return mock tweets
        return [
          {
            id: 'demo-tweet-1',
            text: 'Excited about the latest developments in AI and machine learning! The future is here.',
            created_at: new Date().toISOString(),
            public_metrics: { like_count: 10, retweet_count: 5 },
            media: null
          }
        ];
      }
      
      return [];
    }
  }

  async generateContextualReply(tweet, accountHandle) {
    try {
      // Build context for AI
      let contentDescription = tweet.text;
      
      // Add media context if available
      if (tweet.media) {
        const mediaType = tweet.media.type;
        const altText = tweet.media.alt_text || '';
        contentDescription += `\n[This tweet includes a ${mediaType}`;
        if (altText) {
          contentDescription += ` with description: "${altText}"`;
        }
        contentDescription += ']';
      }

      const prompt = `Generate a positive, human-like reply to this tweet from @${accountHandle}:

"${contentDescription}"

Requirements:
- Keep it under 280 characters
- Be genuinely positive and supportive
- Sound natural and conversational, not robotic
- Add value to the conversation with insights or questions
- Use a friendly, engaging tone
- NO hashtags whatsoever
- NO promotional content
- Make it feel like a real person is responding
- If there's an image, acknowledge it naturally in your response
- Be specific to the content, not generic

Generate ONLY the reply text, no quotes or explanations.`;

      const aiResult = await aiService.generateTweet(prompt, {
        tone: 'engaging',
        maxLength: 280
      });

      // Clean up the reply to ensure no hashtags
      let reply = aiResult.text.replace(/#\w+/g, '').trim();
      
      // Ensure it's not too generic
      if (this.isGenericReply(reply)) {
        reply = await this.generateFallbackReply(tweet.text, accountHandle);
      }

      return reply;
    } catch (error) {
      logger.error('Failed to generate contextual reply:', error.message);
      
      // Fallback to contextual replies without AI
      return this.generateFallbackReply(tweet.text, accountHandle);
    }
  }

  generateFallbackReply(tweetText, accountHandle) {
    // Analyze tweet content to provide contextual fallbacks
    const text = tweetText.toLowerCase();
    
    if (text.includes('ai') || text.includes('artificial intelligence') || text.includes('ml') || text.includes('machine learning')) {
      const aiReplies = [
        'This is fascinating! AI development is moving so fast these days.',
        'Really insightful perspective on AI. Thanks for sharing this!',
        'The AI landscape is evolving rapidly. Great point!',
        'Interesting take on AI development. Would love to hear more thoughts on this.',
        'This AI trend is definitely worth watching. Thanks for the update!'
      ];
      return aiReplies[Math.floor(Math.random() * aiReplies.length)];
    }
    
    if (text.includes('blockchain') || text.includes('crypto') || text.includes('web3') || text.includes('bitcoin') || text.includes('ethereum')) {
      const cryptoReplies = [
        'The blockchain space is always evolving. Thanks for sharing!',
        'Interesting developments in the crypto world. Great insight!',
        'Web3 innovations keep surprising us. Appreciate the update!',
        'The crypto landscape is fascinating. Thanks for keeping us informed!',
        'Blockchain technology continues to amaze. Great post!'
      ];
      return cryptoReplies[Math.floor(Math.random() * cryptoReplies.length)];
    }
    
    if (text.includes('tech') || text.includes('technology') || text.includes('software') || text.includes('coding') || text.includes('programming')) {
      const techReplies = [
        'Great tech insights! Always learning something new from your posts.',
        'The tech world never stops innovating. Thanks for sharing this!',
        'Interesting perspective on technology trends. Much appreciated!',
        'Technology keeps evolving at an incredible pace. Great update!',
        'Love seeing these tech developments. Thanks for the information!'
      ];
      return techReplies[Math.floor(Math.random() * techReplies.length)];
    }
    
    // Generic positive replies as last resort
    const genericReplies = [
      'Great insights! Thanks for sharing your thoughts on this.',
      'This is really valuable information. Appreciate you posting it!',
      'Interesting perspective! Would love to hear more about this topic.',
      'Thanks for keeping us informed about this. Really helpful!',
      'Appreciate you sharing this valuable content with everyone.'
    ];
    
    return genericReplies[Math.floor(Math.random() * genericReplies.length)];
  }

  isGenericReply(reply) {
    const genericPatterns = [
      'great post', 'thanks for sharing', 'interesting', 'nice', 'good point',
      'awesome', 'cool', 'amazing', 'fantastic', 'excellent'
    ];
    
    const lowerReply = reply.toLowerCase();
    return genericPatterns.some(pattern => 
      lowerReply.includes(pattern) && lowerReply.length < 50
    );
  }

  getNextCheckTime(preferences) {
    const nextCheck = new Date();
    nextCheck.setMinutes(nextCheck.getMinutes() + preferences.check_frequency_minutes);
    return nextCheck.toISOString();
  }

  async delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Method to start scheduled automation
  startAutomation() {
    logger.info('Starting reply automation scheduler...');
    
    const checkAndSchedule = async () => {
      try {
        const preferences = await targetAccountService.getBotPreferences();
        
        // Schedule next check
        setTimeout(async () => {
          try {
            await this.checkAndReplyToTargetAccounts();
          } catch (error) {
            logger.error('Scheduled reply automation failed:', error.message);
          }
          checkAndSchedule(); // Schedule next iteration
        }, preferences.check_frequency_minutes * 60 * 1000);

      } catch (error) {
        logger.error('Failed to schedule reply automation:', error.message);
        // Fallback to default 15 minutes
        setTimeout(checkAndSchedule, 15 * 60 * 1000);
      }
    };

    // Start the scheduling loop
    checkAndSchedule();
  }

  // Utility methods
  isProcessing() {
    return this.isProcessing;
  }

  getLastProcessTime() {
    return this.lastProcessTime;
  }
}

module.exports = new ReplyAutomationService();