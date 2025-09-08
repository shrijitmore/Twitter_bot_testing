const supabase = require('../supabaseClient');
const logger = require('../utils/logger');
const config = require('../config');

class TargetAccountService {
  constructor() {
    this.tables = {
      targetAccounts: 'target_accounts',
      tweetReplies: 'tweet_replies',
      botPreferences: 'bot_preferences'
    };
  }

  // Demo mode check
  isDemoMode() {
    return config.isDemoMode;
  }

  // Target Accounts Operations
  async addTargetAccount(handle) {
    try {
      if (this.isDemoMode()) {
        // Demo mode - simulate success
        return {
          id: Date.now(),
          handle: handle.replace('@', '').trim(),
          is_active: true,
          reply_count: 0,
          created_at: new Date().toISOString()
        };
      }

      const cleanHandle = handle.replace('@', '').trim();
      
      const { data, error } = await supabase
        .from(this.tables.targetAccounts)
        .insert([{
          handle: cleanHandle,
          is_active: true
        }])
        .select()
        .single();

      if (error) {
        if (error.code === '23505') { // Unique constraint violation
          throw new Error(`Account @${cleanHandle} is already being monitored`);
        }
        throw error;
      }

      logger.info('Target account added:', cleanHandle);
      return data;
    } catch (error) {
      logger.error('Failed to add target account:', error.message);
      throw error;
    }
  }

  async getAllTargetAccounts() {
    try {
      logger.info('Getting all target accounts, demo mode:', this.isDemoMode());
      
      if (this.isDemoMode()) {
        // Demo mode - return mock data
        logger.info('Returning demo data for target accounts');
        return [
          { id: 1, handle: 'OpenAI', created_at: new Date().toISOString(), is_active: true, reply_count: 3 },
          { id: 2, handle: 'VitalikButerin', created_at: new Date().toISOString(), is_active: true, reply_count: 1 },
          { id: 3, handle: 'ElonMusk', created_at: new Date().toISOString(), is_active: false, reply_count: 0 }
        ];
      }

      const { data, error } = await supabase
        .from(this.tables.targetAccounts)
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

      return data || [];
    } catch (error) {
      logger.error('Failed to get target accounts:', error.message);
      throw error;
    }
  }

  async getActiveTargetAccounts(limit = null) {
    try {
      if (this.isDemoMode()) {
        // Demo mode - return active mock accounts
        let activeAccounts = [
          { id: 1, handle: 'OpenAI', created_at: new Date().toISOString(), is_active: true, reply_count: 3 },
          { id: 2, handle: 'VitalikButerin', created_at: new Date().toISOString(), is_active: true, reply_count: 1 }
        ];
        
        if (limit) {
          activeAccounts = activeAccounts.slice(0, limit);
        }
        
        return activeAccounts;
      }

      let query = supabase
        .from(this.tables.targetAccounts)
        .select('*')
        .eq('is_active', true)
        .order('last_replied_at', { ascending: true, nullsFirst: true });

      if (limit) {
        query = query.limit(limit);
      }

      const { data, error } = await query;
      if (error) throw error;

      return data || [];
    } catch (error) {
      logger.error('Failed to get active target accounts:', error.message);
      throw error;
    }
  }

  async toggleAccountStatus(id) {
    try {
      if (this.isDemoMode()) {
        // Demo mode - simulate toggle
        return {
          id: id,
          handle: 'DemoAccount',
          is_active: Math.random() > 0.5, // Random toggle
          created_at: new Date().toISOString()
        };
      }

      // First get current status
      const { data: current, error: getError } = await supabase
        .from(this.tables.targetAccounts)
        .select('is_active')
        .eq('id', id)
        .single();

      if (getError) throw getError;
      if (!current) throw new Error('Account not found');

      // Toggle the status
      const { data, error } = await supabase
        .from(this.tables.targetAccounts)
        .update({ is_active: !current.is_active })
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      logger.info('Account status toggled:', { id, is_active: data.is_active });
      return data;
    } catch (error) {
      logger.error('Failed to toggle account status:', error.message);
      throw error;
    }
  }

  async deleteTargetAccount(id) {
    try {
      if (this.isDemoMode()) {
        // Demo mode - simulate delete
        logger.info('Demo: Account deleted:', id);
        return true;
      }

      const { error } = await supabase
        .from(this.tables.targetAccounts)
        .delete()
        .eq('id', id);

      if (error) throw error;

      logger.info('Target account deleted:', id);
      return true;
    } catch (error) {
      logger.error('Failed to delete target account:', error.message);
      throw error;
    }
  }

  async updateAccountReplyCount(accountId) {
    try {
      const { data, error } = await supabase
        .from(this.tables.targetAccounts)
        .update({
          reply_count: supabase.sql`reply_count + 1`,
          last_replied_at: new Date().toISOString()
        })
        .eq('id', accountId)
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      logger.error('Failed to update reply count:', error.message);
      throw error;
    }
  }

  // Tweet Replies Operations
  async hasRepliedToTweet(accountId, tweetId) {
    try {
      const { data, error } = await supabase
        .from(this.tables.tweetReplies)
        .select('id')
        .eq('target_account_id', accountId)
        .eq('target_tweet_id', tweetId)
        .limit(1);

      if (error) throw error;
      return data && data.length > 0;
    } catch (error) {
      logger.error('Failed to check if replied to tweet:', error.message);
      return false;
    }
  }

  async recordTweetReply(accountId, targetTweetId, replyTweetId, replyText, status = 'sent', errorMessage = null) {
    try {
      const { data, error } = await supabase
        .from(this.tables.tweetReplies)
        .insert([{
          target_account_id: accountId,
          target_tweet_id: targetTweetId,
          reply_tweet_id: replyTweetId,
          reply_text: replyText,
          status,
          error_message: errorMessage
        }])
        .select()
        .single();

      if (error) throw error;

      logger.info('Tweet reply recorded:', { accountId, targetTweetId, replyTweetId });
      return data;
    } catch (error) {
      logger.error('Failed to record tweet reply:', error.message);
      throw error;
    }
  }

  async getTodayReplyCount() {
    try {
      const today = new Date().toDateString();
      const startOfDay = new Date(today).toISOString();
      
      const { data, error } = await supabase
        .from(this.tables.tweetReplies)
        .select('id')
        .gte('created_at', startOfDay)
        .eq('status', 'sent');

      if (error) throw error;
      return data ? data.length : 0;
    } catch (error) {
      logger.error('Failed to get today reply count:', error.message);
      return 0;
    }
  }

  // Bot Preferences Operations
  async getBotPreferences() {
    try {
      if (this.isDemoMode()) {
        // Demo mode - return realistic preferences
        return {
          id: 'demo-id',
          max_accounts_per_cycle: 2,
          max_replies_per_tweet: 1,
          check_frequency_minutes: 240, // 4 hours (2-3 times per day)
          is_testing_mode: false,
          daily_reply_limit: 5,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
      }

      const { data, error } = await supabase
        .from(this.tables.botPreferences)
        .select('*')
        .limit(1)
        .single();

      if (error) {
        if (error.code === 'PGRST116') { // No rows returned
          // Create default preferences
          return await this.createDefaultPreferences();
        }
        throw error;
      }

      return data;
    } catch (error) {
      logger.error('Failed to get bot preferences:', error.message);
      throw error;
    }
  }

  async createDefaultPreferences() {
    try {
      if (this.isDemoMode()) {
        // Demo mode - just return defaults
        return this.getBotPreferences();
      }

      const { data, error } = await supabase
        .from(this.tables.botPreferences)
        .insert([{
          max_accounts_per_cycle: 2,
          max_replies_per_tweet: 1,
          check_frequency_minutes: 240, // 4 hours (2-3 times per day as requested)
          is_testing_mode: false, // Default to production mode
          daily_reply_limit: 5 // Conservative limit to avoid appearing spammy
        }])
        .select()
        .single();

      if (error) throw error;

      logger.info('Default bot preferences created');
      return data;
    } catch (error) {
      logger.error('Failed to create default preferences:', error.message);
      throw error;
    }
  }

  async updateBotPreferences(updates) {
    try {
      if (this.isDemoMode()) {
        // Demo mode - simulate update
        const current = await this.getBotPreferences();
        return { ...current, ...updates, updated_at: new Date().toISOString() };
      }

      // Remove undefined values
      const cleanUpdates = Object.fromEntries(
        Object.entries(updates).filter(([_, value]) => value !== undefined)
      );

      // First get the existing record to get its ID
      const { data: existing, error: getError } = await supabase
        .from(this.tables.botPreferences)
        .select('id')
        .limit(1)
        .single();

      if (getError) throw getError;

      const { data, error } = await supabase
        .from(this.tables.botPreferences)
        .update(cleanUpdates)
        .eq('id', existing.id)
        .select()
        .single();

      if (error) throw error;

      logger.info('Bot preferences updated:', cleanUpdates);
      return data;
    } catch (error) {
      logger.error('Failed to update bot preferences:', error.message);
      throw error;
    }
  }

  // Statistics Operations
  async getReplyStats() {
    try {
      if (this.isDemoMode()) {
        // Demo mode - return mock stats
        return {
          total_accounts: 3,
          active_accounts: 2,
          total_replies_today: 5,
          total_replies_all_time: 47,
          last_check: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
          next_check: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
          preferences: await this.getBotPreferences()
        };
      }

      const [accountStats, todayReplies, totalReplies, preferences] = await Promise.all([
        this.getAccountStats(),
        this.getTodayReplyCount(),
        this.getTotalReplyCount(),
        this.getBotPreferences()
      ]);

      const nextCheck = new Date();
      nextCheck.setMinutes(nextCheck.getMinutes() + preferences.check_frequency_minutes);

      return {
        total_accounts: accountStats.total,
        active_accounts: accountStats.active,
        total_replies_today: todayReplies,
        total_replies_all_time: totalReplies,
        last_check: this.getLastCheckTime(),
        next_check: nextCheck.toISOString(),
        preferences
      };
    } catch (error) {
      logger.error('Failed to get reply stats:', error.message);
      throw error;
    }
  }

  async getAccountStats() {
    try {
      if (this.isDemoMode()) {
        return { total: 3, active: 2 };
      }

      const { data: total, error: totalError } = await supabase
        .from(this.tables.targetAccounts)
        .select('id', { count: 'exact' });

      const { data: active, error: activeError } = await supabase
        .from(this.tables.targetAccounts)
        .select('id', { count: 'exact' })
        .eq('is_active', true);

      if (totalError) throw totalError;
      if (activeError) throw activeError;

      return {
        total: total?.length || 0,
        active: active?.length || 0
      };
    } catch (error) {
      logger.error('Failed to get account stats:', error.message);
      return { total: 0, active: 0 };
    }
  }

  async getTodayReplyCount() {
    try {
      if (this.isDemoMode()) {
        return 5; // Mock today's reply count
      }

      const today = new Date().toDateString();
      const startOfDay = new Date(today).toISOString();
      
      const { data, error } = await supabase
        .from(this.tables.tweetReplies)
        .select('id')
        .gte('created_at', startOfDay)
        .eq('status', 'sent');

      if (error) throw error;
      return data ? data.length : 0;
    } catch (error) {
      logger.error('Failed to get today reply count:', error.message);
      return 0;
    }
  }

  async getTotalReplyCount() {
    try {
      if (this.isDemoMode()) {
        return 47; // Mock total reply count
      }

      const { data, error } = await supabase
        .from(this.tables.tweetReplies)
        .select('id', { count: 'exact' })
        .eq('status', 'sent');

      if (error) throw error;
      return data?.length || 0;
    } catch (error) {
      logger.error('Failed to get total reply count:', error.message);
      return 0;
    }
  }

  getLastCheckTime() {
    // This would be stored in Redis or cache in a real implementation
    // For now, return a reasonable estimate
    const preferences = this.lastKnownPreferences || { check_frequency_minutes: 15 };
    const lastCheck = new Date();
    lastCheck.setMinutes(lastCheck.getMinutes() - preferences.check_frequency_minutes);
    return lastCheck.toISOString();
  }

  // Health check
  async healthCheck() {
    try {
      const { error } = await supabase
        .from(this.tables.targetAccounts)
        .select('id')
        .limit(1);

      if (error) throw error;

      return { status: 'healthy', timestamp: new Date().toISOString() };
    } catch (error) {
      logger.error('Target account service health check failed:', error.message);
      return { status: 'unhealthy', error: error.message, timestamp: new Date().toISOString() };
    }
  }
}

module.exports = new TargetAccountService();