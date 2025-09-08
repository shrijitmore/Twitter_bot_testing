const express = require('express');
const router = express.Router();
const { validate, schemas } = require('../utils/validation');
const logger = require('../utils/logger');
const config = require('../config');
const demoService = require('../services/DemoService');

// Import services (they handle demo mode internally)
const targetAccountService = require('../services/TargetAccountService');

// ---- Add Target Account ----
router.post('/', async (req, res) => {
  try {
    const { handle } = req.body;
    
    if (!handle || handle.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Twitter handle is required'
      });
    }

    // Clean the handle (remove @ if present)
    const cleanHandle = handle.replace('@', '').trim();
    
    // Basic validation
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(cleanHandle)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid Twitter handle format'
      });
    }

    // Add the account to database
    const account = await targetAccountService.addTargetAccount(cleanHandle);
    
    logger.info('Target account added:', account.handle);
    res.json({
      success: true,
      message: 'Target account added successfully',
      data: account
    });

  } catch (error) {
    logger.error('Failed to add target account:', error.message);
    
    if (error.message.includes('duplicate') || error.message.includes('already exists')) {
      res.status(409).json({
        success: false,
        error: 'This Twitter handle is already being monitored'
      });
    } else {
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }
});

// ---- Get All Target Accounts ----
router.get('/', async (req, res) => {
  try {
    const accounts = await targetAccountService.getAllTargetAccounts();
    
    res.json({
      success: true,
      data: accounts
    });

  } catch (error) {
    logger.error('Failed to get target accounts:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ---- Toggle Account Active Status ----
router.patch('/:id/toggle', async (req, res) => {
  try {
    const { id } = req.params;
    
    const account = await targetAccountService.toggleAccountStatus(id);
    
    logger.info('Target account status toggled:', { id, is_active: account.is_active });
    res.json({
      success: true,
      message: `Account ${account.is_active ? 'activated' : 'deactivated'} successfully`,
      data: account
    });

  } catch (error) {
    logger.error('Failed to toggle account status:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ---- Delete Target Account ----
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    if (config.isDemoMode) {
      return res.json({
        success: true,
        message: 'Demo Mode: Account would be deleted in production mode!'
      });
    }

    await targetAccountService.deleteTargetAccount(id);
    
    logger.info('Target account deleted:', id);
    res.json({
      success: true,
      message: 'Target account deleted successfully'
    });

  } catch (error) {
    logger.error('Failed to delete target account:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ---- Get Bot Preferences ----
router.get('/preferences', async (req, res) => {
  try {
    if (config.isDemoMode) {
      const demoPreferences = {
        id: 'demo-id',
        max_accounts_per_cycle: 3,
        max_replies_per_tweet: 1,
        check_frequency_minutes: 15,
        is_testing_mode: true,
        daily_reply_limit: 8,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      
      return res.json({
        success: true,
        data: demoPreferences
      });
    }

    const preferences = await targetAccountService.getBotPreferences();
    
    res.json({
      success: true,
      data: preferences
    });

  } catch (error) {
    logger.error('Failed to get bot preferences:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ---- Update Bot Preferences ----
router.put('/preferences', async (req, res) => {
  try {
    const {
      max_accounts_per_cycle,
      max_replies_per_tweet,
      check_frequency_minutes,
      is_testing_mode,
      daily_reply_limit
    } = req.body;

    // Validation
    if (max_accounts_per_cycle && (max_accounts_per_cycle < 1 || max_accounts_per_cycle > 10)) {
      return res.status(400).json({
        success: false,
        error: 'Max accounts per cycle must be between 1 and 10'
      });
    }

    if (max_replies_per_tweet && (max_replies_per_tweet < 1 || max_replies_per_tweet > 3)) {
      return res.status(400).json({
        success: false,
        error: 'Max replies per tweet must be between 1 and 3'
      });
    }

    if (check_frequency_minutes && (check_frequency_minutes < 5 || check_frequency_minutes > 1440)) {
      return res.status(400).json({
        success: false,
        error: 'Check frequency must be between 5 minutes and 24 hours (1440 minutes)'
      });
    }

    if (daily_reply_limit && (daily_reply_limit < 1 || daily_reply_limit > 15)) {
      return res.status(400).json({
        success: false,
        error: 'Daily reply limit must be between 1 and 15 (considering Twitter free tier limit)'
      });
    }

    if (config.isDemoMode) {
      return res.json({
        success: true,
        message: 'Demo Mode: Preferences would be updated in production mode!',
        data: req.body
      });
    }

    const preferences = await targetAccountService.updateBotPreferences({
      max_accounts_per_cycle,
      max_replies_per_tweet,
      check_frequency_minutes,
      is_testing_mode,
      daily_reply_limit
    });
    
    logger.info('Bot preferences updated:', preferences);
    res.json({
      success: true,
      message: 'Bot preferences updated successfully',
      data: preferences
    });

  } catch (error) {
    logger.error('Failed to update bot preferences:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ---- Get Reply Statistics ----
router.get('/stats', async (req, res) => {
  try {
    if (config.isDemoMode) {
      const demoStats = {
        total_accounts: 3,
        active_accounts: 2,
        total_replies_today: 5,
        total_replies_all_time: 47,
        last_check: new Date().toISOString(),
        next_check: new Date(Date.now() + 15 * 60 * 1000).toISOString()
      };
      
      return res.json({
        success: true,
        data: demoStats
      });
    }

    const stats = await targetAccountService.getReplyStats();
    
    res.json({
      success: true,
      data: stats
    });

  } catch (error) {
    logger.error('Failed to get reply stats:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ---- Manual Trigger Reply Check (for testing) ----
router.post('/trigger-check', async (req, res) => {
  try {
    if (config.isDemoMode) {
      return res.json({
        success: true,
        message: 'Demo Mode: Reply check would be triggered in production mode!',
        data: {
          accounts_checked: 3,
          replies_sent: 2,
          next_check: new Date(Date.now() + 15 * 60 * 1000).toISOString()
        }
      });
    }

    // Trigger the reply automation manually
    const replyAutomationService = require('../services/ReplyAutomationService');
    const result = await replyAutomationService.checkAndReplyToTargetAccounts();
    
    logger.info('Manual reply check triggered:', result);
    res.json({
      success: true,
      message: 'Reply check triggered successfully',
      data: result
    });

  } catch (error) {
    logger.error('Failed to trigger reply check:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ---- Manual Trigger Demo Reply Check (complete flow simulation) ----
router.post('/trigger-demo-check', async (req, res) => {
  try {
    // Use demo service that simulates the complete flow
    const replyAutomationServiceDemo = require('../services/ReplyAutomationServiceDemo');
    const result = await replyAutomationServiceDemo.checkAndReplyToTargetAccounts();
    
    logger.info('Demo reply check triggered:', result);
    res.json({
      success: true,
      message: 'Demo reply check completed successfully',
      data: result
    });

  } catch (error) {
    logger.error('Failed to trigger demo reply check:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;