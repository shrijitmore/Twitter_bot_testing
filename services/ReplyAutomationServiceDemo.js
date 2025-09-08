const { TwitterApi } = require('twitter-api-v2');
const config = require('../config');
const logger = require('../utils/logger');
const targetAccountService = require('./TargetAccountService');
const aiService = require('./EmergentAIService');
const twitterService = require('./TwitterService');
const queueService = require('./QueueService');

class ReplyAutomationServiceDemo {
  constructor() {
    this.client = new TwitterApi({
      appKey: config.twitter.apiKey,
      appSecret: config.twitter.apiSecret,
      accessToken: config.twitter.accessToken,
      accessSecret: config.twitter.accessSecret,
    });

    this.isProcessing = false;
    this.lastProcessTime = null;
  }

  async checkAndReplyToTargetAccounts() {
    if (this.isProcessing) {
      logger.info('Reply automation already in progress, skipping...');
      return { message: 'Already processing', skipped: true };
    }

    this.isProcessing = true;
    this.lastProcessTime = new Date();

    try {
      logger.info('Starting demo reply automation check...');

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

      // Get active target accounts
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

      logger.info(`Processing ${targetAccounts.length} target accounts with demo flow...`);

      let totalRepliesSent = 0;
      let accountsChecked = 0;
      const results = [];

      for (const account of targetAccounts) {
        try {
          accountsChecked++;
          logger.info(`Demo processing account: @${account.handle}`);

          // Check daily limit
          const currentTodayReplies = await targetAccountService.getTodayReplyCount();
          if (currentTodayReplies >= preferences.daily_reply_limit) {
            logger.info('Daily reply limit reached during processing');
            break;
          }

          // Demo flow: Create mock tweets and generate replies
          const repliesSent = await this.demoProcessAccountTweets(account, preferences);
          totalRepliesSent += repliesSent;

          results.push({
            account: account.handle,
            replies_sent: repliesSent,
            status: 'demo_processed'
          });

          // Small delay between accounts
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
        message: 'Demo reply automation completed',
        accounts_checked: accountsChecked,
        replies_sent: totalRepliesSent,
        today_total_replies: await targetAccountService.getTodayReplyCount(),
        daily_limit: preferences.daily_reply_limit,
        next_check: this.getNextCheckTime(preferences),
        results,
        demo_mode: true
      };

      logger.info('Demo reply automation completed:', summary);
      return summary;

    } catch (error) {
      logger.error('Demo reply automation failed:', error.message);
      throw error;
    } finally {
      this.isProcessing = false;
    }
  }

  async demoProcessAccountTweets(account, preferences) {
    try {
      // Step 1: Create mock tweets for demonstration
      const mockTweets = [
        {
          id: `demo-${account.handle}-${Date.now()}-1`,
          text: `Excited to announce our latest breakthrough in AI technology! The future of machine learning is looking bright. What do you think about the recent advances? #AI #Innovation`,
          created_at: new Date().toISOString(),
          public_metrics: { like_count: 245, retweet_count: 67, reply_count: 43 },
          media: {
            type: 'photo',
            alt_text: 'Futuristic AI visualization with neural networks'
          }
        },
        {
          id: `demo-${account.handle}-${Date.now()}-2`,
          text: `Just wrapped up an amazing conference on sustainable technology. The conversations about renewable energy solutions were incredibly inspiring!`,
          created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), // 2 hours ago
          public_metrics: { like_count: 189, retweet_count: 34, reply_count: 29 },
          media: null
        }
      ];

      logger.info(`Demo: Processing ${mockTweets.length} mock tweets for @${account.handle}`);

      let repliesSent = 0;
      
      for (const tweet of mockTweets) {
        try {
          // Step 2: Check if we've already replied (simulate database check)
          const alreadyReplied = await targetAccountService.hasRepliedToTweet(account.id, tweet.id);
          if (alreadyReplied) {
            logger.debug(`Demo: Already replied to tweet ${tweet.id} from @${account.handle}`);
            continue;
          }

          // Step 3: Filter top tweet (simulate engagement filtering)
          if (tweet.public_metrics.like_count < 100) {
            logger.debug(`Demo: Tweet ${tweet.id} doesn't meet engagement threshold`);
            continue;
          }

          // Step 4: Extract text and image info
          let contentDescription = tweet.text;
          if (tweet.media) {
            contentDescription += `\\n[This tweet includes a ${tweet.media.type}`;
            if (tweet.media.alt_text) {
              contentDescription += ` with description: "${tweet.media.alt_text}"`;
            }
            contentDescription += ']';
          }

          logger.info(`Demo: Extracting content from tweet: "${tweet.text.substring(0, 50)}..."`);

          // Step 5: Feed to AI and generate reply
          const aiReply = await this.generateContextualReply(tweet, account.handle);
          logger.info(`Demo: AI generated reply: "${aiReply}"`);

          // Step 6: Simulate posting reply (or actually post if not in testing mode)
          if (preferences.is_testing_mode) {
            logger.info(`[DEMO TESTING MODE] Would reply to @${account.handle} tweet "${tweet.text.substring(0, 50)}..." with: "${aiReply}"`);
            
            // Step 7: Record the reply in database
            await targetAccountService.recordTweetReply(
              account.id,
              tweet.id,
              `demo-reply-${Date.now()}`,
              aiReply,
              'demo_test_mode'
            );
            repliesSent++;
          } else {
            // Actually post the reply (this would work when rate limits allow)
            try {
              const replyResult = await twitterService.postTweet(aiReply, null, tweet.id);
              
              // Step 7: Save post ID to DB to avoid duplicate replies
              await targetAccountService.recordTweetReply(
                account.id,
                tweet.id,
                replyResult.data.id,
                aiReply,
                'sent'
              );

              // Update account reply count
              await targetAccountService.updateAccountReplyCount(account.id);
              
              repliesSent++;
              logger.info(`Demo: Successfully replied to @${account.handle}: ${replyResult.data.id}`);
            } catch (postError) {
              logger.error(`Demo: Failed to post reply: ${postError.message}`);
              
              // Record failed attempt
              await targetAccountService.recordTweetReply(
                account.id,
                tweet.id,
                null,
                aiReply,
                'failed',
                postError.message
              );
            }
          }

          // Respect max replies per account setting
          if (repliesSent >= preferences.max_replies_per_tweet) {
            logger.info(`Demo: Reached max replies per account (${preferences.max_replies_per_tweet})`);
            break;
          }

          // Small delay between replies
          await this.delay(1000);

        } catch (error) {
          logger.error(`Demo: Error processing tweet ${tweet.id}:`, error.message);
        }
      }

      logger.info(`Demo: Completed processing for @${account.handle}, sent ${repliesSent} replies`);
      return repliesSent;

    } catch (error) {
      logger.error(`Demo: Error processing tweets for @${account.handle}:`, error.message);
      return 0;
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
        contentDescription += `\\n[This tweet includes a ${mediaType}`;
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
      let reply = aiResult.text.replace(/#\\w+/g, '').trim();
      
      // Ensure it's not too generic
      if (this.isGenericReply(reply)) {
        reply = this.generateFallbackReply(tweet.text, accountHandle);
      }

      return reply;
    } catch (error) {
      logger.error('Demo: Failed to generate contextual reply:', error.message);
      return this.generateFallbackReply(tweet.text, accountHandle);
    }
  }

  generateFallbackReply(tweetText, accountHandle) {
    // Contextual fallback replies
    const text = tweetText.toLowerCase();
    
    if (text.includes('ai') || text.includes('artificial intelligence') || text.includes('ml') || text.includes('machine learning')) {
      const aiReplies = [
        'This is fascinating! AI development is moving so fast these days.',
        'Really insightful perspective on AI. Thanks for sharing this!',
        'The AI landscape is evolving rapidly. Great point!',
        'Interesting take on AI development. Would love to hear more thoughts on this.'
      ];
      return aiReplies[Math.floor(Math.random() * aiReplies.length)];
    }
    
    if (text.includes('tech') || text.includes('technology') || text.includes('innovation')) {
      const techReplies = [
        'Great tech insights! Always learning something new from your posts.',
        'The tech world never stops innovating. Thanks for sharing this!',
        'Interesting perspective on technology trends. Much appreciated!',
        'Technology keeps evolving at an incredible pace. Great update!'
      ];
      return techReplies[Math.floor(Math.random() * techReplies.length)];
    }
    
    // Generic positive replies as last resort
    const genericReplies = [
      'Great insights! Thanks for sharing your thoughts on this.',
      'This is really valuable information. Appreciate you posting it!',
      'Interesting perspective! Would love to hear more about this topic.',
      'Thanks for keeping us informed about this. Really helpful!'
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
}

module.exports = new ReplyAutomationServiceDemo();