const { TwitterApi } = require('twitter-api-v2');
require('dotenv').config();

const twitterClient = new TwitterApi({
  appKey: process.env.TWITTER_API_KEY,
  appSecret: process.env.TWITTER_API_SECRET,
  accessToken: process.env.TWITTER_ACCESS_TOKEN,
  accessSecret: process.env.TWITTER_ACCESS_SECRET,
});

async function testTwitterAPI() {
  try {
    console.log('Testing Twitter API credentials...');
    
    // Test 1: Verify credentials
    const me = await twitterClient.v2.me();
    console.log('✅ Credentials verified for user:', me.data.username);
    
    // Test 2: Get user by username
    console.log('\nTesting user lookup for OpenAI...');
    const user = await twitterClient.v2.userByUsername('OpenAI', {
      'user.fields': ['created_at', 'public_metrics', 'description']
    });
    console.log('✅ User found:', user.data);
    
    // Test 3: Get user's recent tweets
    console.log('\nTesting tweets fetch...');
    const tweets = await twitterClient.v2.userTimeline(user.data.id, {
      max_results: 5,
      exclude: ['retweets', 'replies'], // Only get original tweets
      'tweet.fields': ['created_at', 'public_metrics', 'context_annotations', 'attachments', 'entities'],
      'media.fields': ['type', 'url', 'preview_image_url', 'alt_text'],
      expansions: ['attachments.media_keys']
    });
    
    console.log('✅ Tweets fetched:', tweets.data?.length || 0, 'tweets');
    if (tweets.data && tweets.data.length > 0) {
      console.log('Latest tweet:', tweets.data[0].text.substring(0, 100) + '...');
    }
    
  } catch (error) {
    console.error('❌ Twitter API Error:', {
      message: error.message,
      code: error.code,
      data: error.data,
      rateLimit: error.rateLimit
    });
  }
}

testTwitterAPI();