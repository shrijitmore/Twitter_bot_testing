-- Create target_accounts table for storing Twitter accounts to monitor and reply to
CREATE TABLE IF NOT EXISTS public.target_accounts (
    id BIGSERIAL PRIMARY KEY,
    handle TEXT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    is_active BOOLEAN DEFAULT TRUE,
    reply_count BIGINT DEFAULT 0,
    last_replied_at TIMESTAMPTZ
);

-- Add indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_target_accounts_handle ON public.target_accounts(handle);
CREATE INDEX IF NOT EXISTS idx_target_accounts_active ON public.target_accounts(is_active);
CREATE INDEX IF NOT EXISTS idx_target_accounts_created_at ON public.target_accounts(created_at);

-- Add comments for better documentation
COMMENT ON TABLE public.target_accounts IS 'Stores Twitter accounts to monitor and generate replies for their tweets';
COMMENT ON COLUMN public.target_accounts.handle IS 'Twitter handle without @ symbol (e.g., "OpenAI")';
COMMENT ON COLUMN public.target_accounts.reply_count IS 'Total number of replies sent to this account';
COMMENT ON COLUMN public.target_accounts.last_replied_at IS 'Timestamp of last reply sent to this account';

-- Enable Row Level Security
ALTER TABLE public.target_accounts ENABLE ROW LEVEL SECURITY;

-- Create policies for Row Level Security
CREATE POLICY "Enable read access for all users" ON public.target_accounts
    FOR SELECT USING (true);

CREATE POLICY "Enable insert for authenticated users only" ON public.target_accounts
    FOR INSERT WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "Enable update for authenticated users only" ON public.target_accounts
    FOR UPDATE USING (auth.role() = 'authenticated');

CREATE POLICY "Enable delete for authenticated users only" ON public.target_accounts
    FOR DELETE USING (auth.role() = 'authenticated');

-- Create a trigger to update the updated_at column
CREATE TRIGGER update_target_accounts_updated_at
BEFORE UPDATE ON public.target_accounts
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();

-- Create tweet_replies table to track which tweets we've already replied to
CREATE TABLE IF NOT EXISTS public.tweet_replies (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    target_account_id BIGINT REFERENCES public.target_accounts(id) ON DELETE CASCADE,
    target_tweet_id TEXT NOT NULL,
    reply_tweet_id TEXT,
    reply_text TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    status TEXT DEFAULT 'sent',
    error_message TEXT
);

-- Add indexes for tweet_replies
CREATE INDEX IF NOT EXISTS idx_tweet_replies_target_tweet_id ON public.tweet_replies(target_tweet_id);
CREATE INDEX IF NOT EXISTS idx_tweet_replies_target_account_id ON public.tweet_replies(target_account_id);
CREATE INDEX IF NOT EXISTS idx_tweet_replies_created_at ON public.tweet_replies(created_at);

-- Add unique constraint to prevent duplicate replies to same tweet
ALTER TABLE public.tweet_replies ADD CONSTRAINT unique_target_tweet_reply 
UNIQUE(target_account_id, target_tweet_id);

COMMENT ON TABLE public.tweet_replies IS 'Tracks replies sent to target account tweets to prevent duplicates';

-- Enable RLS for tweet_replies
ALTER TABLE public.tweet_replies ENABLE ROW LEVEL SECURITY;

-- Create policies for tweet_replies
CREATE POLICY "Enable read access for all users" ON public.tweet_replies
    FOR SELECT USING (true);

CREATE POLICY "Enable insert for authenticated users only" ON public.tweet_replies
    FOR INSERT WITH CHECK (auth.role() = 'authenticated');

-- Create bot_preferences table for user configuration
CREATE TABLE IF NOT EXISTS public.bot_preferences (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    max_accounts_per_cycle SMALLINT DEFAULT 5,
    max_replies_per_tweet SMALLINT DEFAULT 1,
    check_frequency_minutes SMALLINT DEFAULT 60,
    is_testing_mode BOOLEAN DEFAULT FALSE,
    daily_reply_limit SMALLINT DEFAULT 10,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert default preferences
INSERT INTO public.bot_preferences (max_accounts_per_cycle, max_replies_per_tweet, check_frequency_minutes, is_testing_mode, daily_reply_limit)
VALUES (3, 1, 15, TRUE, 8)
ON CONFLICT DO NOTHING;

COMMENT ON TABLE public.bot_preferences IS 'Bot configuration and user preferences for reply automation';

-- Enable RLS for bot_preferences
ALTER TABLE public.bot_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable read access for all users" ON public.bot_preferences
    FOR SELECT USING (true);

CREATE POLICY "Enable update for authenticated users only" ON public.bot_preferences
    FOR UPDATE USING (auth.role() = 'authenticated');

-- Create trigger for bot_preferences
CREATE TRIGGER update_bot_preferences_updated_at
BEFORE UPDATE ON public.bot_preferences
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();