const { spawn } = require('child_process');
const config = require('../config');
const logger = require('../utils/logger');
const path = require('path');

class EmergentAIService {
  constructor() {
    this.previousTweets = [];
    this.maxHistory = 20;
  }

  async generateTweet(prompt, options = {}) {
    try {
      const { tone = 'engaging', maxLength = 280 } = options;
      
      // Build context from previous tweets to avoid repetition
      const previousContext = this.previousTweets.length > 0 
        ? `Previous tweets to avoid repeating (DO NOT copy these): ${this.previousTweets.slice(0, 10).join(' | ')}` 
        : '';

      const enhancedPrompt = this.buildPrompt(prompt, tone, maxLength, previousContext);
      
      // Call Python script that uses emergent integrations
      const tweetText = await this.callPythonAI(enhancedPrompt);
      
      // Store in history to avoid repetition
      this.addToHistory(tweetText);
      
      logger.info('Emergent AI tweet generated successfully:', {
        prompt: prompt.substring(0, 50) + '...',
        length: tweetText.length,
      });

      return {
        text: tweetText,
        generatedAt: new Date().toISOString(),
      };
    } catch (error) {
      logger.error('Failed to generate AI tweet with Emergent LLM:', error.message);
      throw new Error(`AI tweet generation failed: ${error.message}`);
    }
  }

  buildPrompt(prompt, tone, maxLength, previousContext) {
    const toneInstructions = {
      engaging: 'Be engaging, conversational, and use emojis where appropriate.',
      professional: 'Use professional language, be informative and authoritative.',
      casual: 'Be casual, friendly, and relatable.',
      humorous: 'Add humor and wit while staying relevant.',
      informative: 'Focus on sharing valuable information and insights.',
    };

    return `Write a ${tone} Twitter reply about: ${prompt}

Instructions:
- Keep it under ${maxLength} characters
- Be original, creative, and authentic
- ${toneInstructions[tone] || toneInstructions.engaging}
- Make it engaging and conversational for a reply
- Do NOT use hashtags
- Make it feel like a real person is responding
- Use a friendly, supportive tone
- Add value to the conversation with insights or questions

${previousContext}

Important: Return ONLY the reply text, no quotes, no explanations, no additional text.`;
  }

  async callPythonAI(prompt) {
    return new Promise((resolve, reject) => {
      const pythonScript = `
import os
import asyncio
from emergentintegrations.llm.chat import LlmChat, UserMessage
from dotenv import load_dotenv

load_dotenv()

async def generate_reply():
    try:
        # Initialize the chat with Emergent LLM key
        chat = LlmChat(
            api_key=os.environ.get('EMERGENT_LLM_KEY'),
            session_id="twitter-reply-bot",
            system_message="You are a helpful AI assistant generating Twitter replies."
        ).with_model("openai", "gpt-4o-mini")
        
        # Create user message
        user_message = UserMessage(text="""${prompt.replace(/"/g, '\\"')}""")
        
        # Generate response
        response = await chat.send_message(user_message)
        print(response, end='')
        
    except Exception as e:
        print(f"ERROR: {str(e)}", end='')

# Run the async function
asyncio.run(generate_reply())
`;

      const pythonProcess = spawn('python3', ['-c', pythonScript], {
        cwd: '/app'
      });

      let output = '';
      let error = '';

      pythonProcess.stdout.on('data', (data) => {
        output += data.toString();
      });

      pythonProcess.stderr.on('data', (data) => {
        error += data.toString();
      });

      pythonProcess.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(`Python AI process failed: ${error}`));
        } else {
          const cleanOutput = output.trim();
          if (cleanOutput.startsWith('ERROR:')) {
            reject(new Error(cleanOutput.replace('ERROR:', '')));
          } else {
            const tweetText = this.cleanTweetText(cleanOutput, 280);
            resolve(tweetText);
          }
        }
      });

      // Set timeout for the process
      setTimeout(() => {
        pythonProcess.kill();
        reject(new Error('AI generation timeout'));
      }, 30000); // 30 second timeout
    });
  }

  cleanTweetText(text, maxLength) {
    // Remove quotes and clean up the text
    let cleaned = text
      .replace(/^["']|["']$/g, '') // Remove leading/trailing quotes
      .replace(/^Tweet:\s*/i, '') // Remove "Tweet:" prefix
      .replace(/^Reply:\s*/i, '') // Remove "Reply:" prefix
      .trim();

    // Ensure it fits within character limit
    if (cleaned.length > maxLength) {
      cleaned = cleaned.substring(0, maxLength - 3) + '...';
    }

    return cleaned;
  }

  addToHistory(tweetText) {
    this.previousTweets.unshift(tweetText);
    if (this.previousTweets.length > this.maxHistory) {
      this.previousTweets = this.previousTweets.slice(0, this.maxHistory);
    }
  }

  // Clear history (useful for testing or reset)
  clearHistory() {
    this.previousTweets = [];
    logger.info('Emergent AI tweet history cleared');
  }
}

module.exports = new EmergentAIService();