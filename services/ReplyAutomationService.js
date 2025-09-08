const { TwitterApi } = require('twitter-api-v2');
const config = require('../config');
const logger = require('../utils/logger');
const targetAccountService = require('./TargetAccountService');
const aiService = require('./AIService');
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
      // Fetch recent tweets from the target account
      const tweets = await this.fetchAccountTweets(account.handle, 5); // Get last 5 tweets
      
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

          // Check if tweet is recent enough (within last 24 hours for relevance)
          const tweetTime = new Date(tweet.created_at);
          const hoursAgo = (Date.now() - tweetTime.getTime()) / (1000 * 60 * 60);
          if (hoursAgo > 24) {
            logger.debug(`Tweet ${tweet.id} is too old (${hoursAgo.toFixed(1)} hours ago)`);
            continue;
          }

          // Filter tweets based on content (AI/Web3/Tech topics)
          if (!this.isTweetRelevant(tweet.text)) {
            logger.debug(`Tweet ${tweet.id} not relevant for replies`);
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

          // Generate AI reply
          const reply = await this.generateReply(tweet.text, account.handle);
          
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

          // Respect max replies per tweet setting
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

  async fetchAccountTweets(handle, count = 5) {
    try {
      // Get user by username
      const user = await this.client.v2.userByUsername(handle);
      if (!user.data) {
        logger.error(`User @${handle} not found`);
        return [];
      }

      // Get user's recent tweets
      const tweets = await this.client.v2.userTimeline(user.data.id, {
        max_results: count,
        exclude: ['retweets', 'replies'], // Only get original tweets
        'tweet.fields': ['created_at', 'public_metrics', 'context_annotations']
      });

      if (!tweets.data) {
        logger.info(`No tweets found for @${handle}`);
        return [];
      }

      logger.info(`Fetched ${tweets.data.length} tweets for @${handle}`);
      return tweets.data;

    } catch (error) {
      logger.error(`Failed to fetch tweets for @${handle}:`, error.message);
      
      if (error.code === 401 && config.isDemoMode) {
        // In demo mode, return mock tweets
        return [
          {
            id: 'demo-tweet-1',
            text: 'Excited about the latest developments in AI and machine learning! The future is here.',
            created_at: new Date().toISOString(),
            public_metrics: { like_count: 10, retweet_count: 5 }
          }
        ];
      }
      
      return [];
    }
  }

  async generateReply(tweetText, accountHandle) {
    try {
      const prompt = `Generate a short, conversational reply to this tweet from @${accountHandle}: "${tweetText}"

Requirements:
- Keep it under 280 characters
- Be engaging and add value to the conversation
- Use a friendly, professional tone
- Don't be overly promotional
- Make it feel natural and human-like
- Add relevant insights or questions
- Use emojis sparingly and appropriately

Generate ONLY the reply text, no quotes or explanations.`;

      const aiResult = await aiService.generateTweet(prompt, {
        tone: 'engaging',
        maxLength: 280
      });

      return aiResult.text;
    } catch (error) {
      logger.error('Failed to generate reply:', error.message);
      
      // Fallback replies if AI fails
      const fallbackReplies = [
        'Great insights! Thanks for sharing 👍',
        'Interesting perspective! Would love to hear more thoughts on this.',
        'This is really valuable. Thanks for the update!',
        'Appreciate you sharing this! 🙏',
        'Thanks for keeping us informed about this!'
      ];
      
      return fallbackReplies[Math.floor(Math.random() * fallbackReplies.length)];
    }
  }

  isTweetRelevant(tweetText) {
    const relevantKeywords = [
      // AI/ML keywords
      'ai', 'artificial intelligence', 'machine learning', 'ml', 'deep learning', 'neural network',
      'gpt', 'llm', 'chatgpt', 'openai', 'gemini', 'claude', 'anthropic',
      
      // Web3/Crypto keywords
      'web3', 'blockchain', 'crypto', 'cryptocurrency', 'bitcoin', 'ethereum', 'defi',
      'nft', 'dao', 'smart contract', 'solidity', 'metamask',
      
      // Tech keywords
      'tech', 'technology', 'startup', 'innovation', 'development', 'coding', 'programming',
      'software', 'app', 'api', 'cloud', 'saas', 'automation', 'data science'
    ];

    const text = tweetText.toLowerCase();
    return relevantKeywords.some(keyword => text.includes(keyword));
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