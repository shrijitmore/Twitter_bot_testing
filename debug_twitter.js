const { TwitterApi } = require('twitter-api-v2');
require('dotenv').config();

async function debugTwitter() {
  try {
    const client = new TwitterApi({
      appKey: process.env.TWITTER_API_KEY,
      appSecret: process.env.TWITTER_API_SECRET,
      accessToken: process.env.TWITTER_ACCESS_TOKEN,
      accessSecret: process.env.TWITTER_ACCESS_SECRET,
    });

    // Test credentials
    console.log('Testing Twitter API...');
    const me = await client.v2.me();
    console.log('✅ Authenticated as:', me.data.username, me.data.name);

    // Try to get a specific user's tweets with minimal fields
    console.log('\nTrying simplified OpenAI user lookup...');
    const user = await client.v2.userByUsername('openai');
    console.log('✅ OpenAI user ID:', user.data.id);

    // Try with different parameters
    console.log('\nTesting timeline with minimal parameters...');
    try {
      const tweets = await client.v2.userTimeline(user.data.id, {
        max_results: 5
      });
      console.log('✅ Got tweets:', tweets.data?.length || 0);
      if (tweets.data && tweets.data.length > 0) {
        console.log('Latest tweet preview:', tweets.data[0].text.substring(0, 100));
      }
    } catch (timelineError) {
      console.log('❌ Timeline error:', timelineError.message);
      console.log('Error code:', timelineError.code);
      console.log('Error data:', timelineError.data);
    }

  } catch (error) {
    console.error('❌ Error:', {
      message: error.message,
      code: error.code,
      data: error.data
    });
  }
}

debugTwitter();