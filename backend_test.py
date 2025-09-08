#!/usr/bin/env python3
"""
Comprehensive Backend API Testing for Twitter AI Bot
Tests all endpoints and functionality in both demo and production modes
"""

import requests
import sys
import json
from datetime import datetime
import time

class TwitterBotAPITester:
    def __init__(self, base_url="http://localhost:8080"):
        self.base_url = base_url
        self.tests_run = 0
        self.tests_passed = 0
        self.failed_tests = []
        self.session = requests.Session()
        
    def log(self, message, level="INFO"):
        timestamp = datetime.now().strftime("%H:%M:%S")
        print(f"[{timestamp}] {level}: {message}")
        
    def run_test(self, name, method, endpoint, expected_status=200, data=None, headers=None):
        """Run a single API test"""
        url = f"{self.base_url}{endpoint}"
        test_headers = {'Content-Type': 'application/json'}
        if headers:
            test_headers.update(headers)

        self.tests_run += 1
        self.log(f"Testing {name}...")
        
        try:
            if method == 'GET':
                response = self.session.get(url, headers=test_headers)
            elif method == 'POST':
                response = self.session.post(url, json=data, headers=test_headers)
            elif method == 'PUT':
                response = self.session.put(url, json=data, headers=test_headers)
            elif method == 'PATCH':
                response = self.session.patch(url, json=data, headers=test_headers)
            elif method == 'DELETE':
                response = self.session.delete(url, headers=test_headers)

            success = response.status_code == expected_status
            
            if success:
                self.tests_passed += 1
                self.log(f"✅ {name} - Status: {response.status_code}")
                try:
                    return True, response.json()
                except:
                    return True, response.text
            else:
                self.log(f"❌ {name} - Expected {expected_status}, got {response.status_code}")
                self.log(f"   Response: {response.text[:200]}")
                self.failed_tests.append(f"{name}: Expected {expected_status}, got {response.status_code}")
                return False, {}

        except Exception as e:
            self.log(f"❌ {name} - Error: {str(e)}")
            self.failed_tests.append(f"{name}: {str(e)}")
            return False, {}

    def test_health_endpoint(self):
        """Test the health check endpoint"""
        self.log("=== Testing Health Endpoint ===")
        success, response = self.run_test(
            "Health Check",
            "GET",
            "/health",
            200
        )
        
        if success and isinstance(response, dict):
            mode = response.get('mode', 'unknown')
            status = response.get('status', 'unknown')
            self.log(f"   Mode: {mode}")
            self.log(f"   Status: {status}")
            
            # Check if it's in production mode as expected
            if mode == 'production':
                self.log("✅ Application is running in PRODUCTION mode")
            elif mode == 'demo':
                self.log("⚠️  Application is running in DEMO mode")
            else:
                self.log(f"❓ Unknown mode: {mode}")
                
        return success

    def test_accounts_endpoints(self):
        """Test all account-related endpoints"""
        self.log("=== Testing Accounts Endpoints ===")
        
        # Test getting all accounts
        success, accounts_data = self.run_test(
            "Get All Accounts",
            "GET",
            "/accounts",
            200
        )
        
        if success:
            accounts = accounts_data.get('data', [])
            self.log(f"   Found {len(accounts)} target accounts")
            for account in accounts[:3]:  # Show first 3
                handle = account.get('handle', 'unknown')
                is_active = account.get('is_active', False)
                reply_count = account.get('reply_count', 0)
                self.log(f"   - @{handle} (Active: {is_active}, Replies: {reply_count})")
        
        # Test adding a new account
        test_handle = f"testaccount{int(time.time())}"
        success, add_response = self.run_test(
            "Add Target Account",
            "POST",
            "/accounts",
            200,
            data={"handle": test_handle}
        )
        
        added_account_id = None
        if success and isinstance(add_response, dict):
            added_account_id = add_response.get('data', {}).get('id')
            self.log(f"   Added account ID: {added_account_id}")
        
        # Test getting bot preferences
        success, prefs_data = self.run_test(
            "Get Bot Preferences",
            "GET",
            "/accounts/preferences",
            200
        )
        
        if success and isinstance(prefs_data, dict):
            prefs = prefs_data.get('data', {})
            max_accounts = prefs.get('max_accounts_per_cycle', 'unknown')
            frequency = prefs.get('check_frequency_minutes', 'unknown')
            daily_limit = prefs.get('daily_reply_limit', 'unknown')
            testing_mode = prefs.get('is_testing_mode', 'unknown')
            
            self.log(f"   Max accounts per cycle: {max_accounts}")
            self.log(f"   Check frequency: {frequency} minutes ({frequency/60:.1f} hours)")
            self.log(f"   Daily reply limit: {daily_limit}")
            self.log(f"   Testing mode: {testing_mode}")
            
            # Verify it shows hours instead of minutes as requested
            if frequency >= 120:  # At least 2 hours
                self.log("✅ Bot is configured for hours-based checking (not minutes)")
            else:
                self.log("⚠️  Bot frequency is less than 2 hours")
        
        # Test updating bot preferences
        success, update_response = self.run_test(
            "Update Bot Preferences",
            "PUT",
            "/accounts/preferences",
            200,
            data={
                "max_accounts_per_cycle": 2,
                "check_frequency_minutes": 240,  # 4 hours
                "daily_reply_limit": 5,
                "is_testing_mode": False
            }
        )
        
        # Test getting reply statistics
        success, stats_data = self.run_test(
            "Get Reply Statistics",
            "GET",
            "/accounts/stats",
            200
        )
        
        if success and isinstance(stats_data, dict):
            stats = stats_data.get('data', {})
            total_accounts = stats.get('total_accounts', 0)
            active_accounts = stats.get('active_accounts', 0)
            today_replies = stats.get('total_replies_today', 0)
            total_replies = stats.get('total_replies_all_time', 0)
            
            self.log(f"   Total accounts: {total_accounts}")
            self.log(f"   Active accounts: {active_accounts}")
            self.log(f"   Today's replies: {today_replies}")
            self.log(f"   Total replies: {total_replies}")
        
        # Test manual trigger (this is the "Test Run" button)
        success, trigger_response = self.run_test(
            "Manual Trigger Check",
            "POST",
            "/accounts/trigger-check",
            200
        )
        
        if success and isinstance(trigger_response, dict):
            result = trigger_response.get('data', {})
            accounts_checked = result.get('accounts_checked', 0)
            replies_sent = result.get('replies_sent', 0)
            self.log(f"   Accounts checked: {accounts_checked}")
            self.log(f"   Replies sent: {replies_sent}")
        
        # Test account operations if we have an account ID
        if added_account_id:
            # Test toggling account status
            success, toggle_response = self.run_test(
                "Toggle Account Status",
                "PATCH",
                f"/accounts/{added_account_id}/toggle",
                200
            )
            
            # Test deleting account (cleanup)
            success, delete_response = self.run_test(
                "Delete Account",
                "DELETE",
                f"/accounts/{added_account_id}",
                200
            )
        
        return True

    def test_dashboard_endpoints(self):
        """Test dashboard-related endpoints"""
        self.log("=== Testing Dashboard Endpoints ===")
        
        # Test dashboard stats
        success, stats_response = self.run_test(
            "Dashboard Stats",
            "GET",
            "/dashboard/stats",
            200
        )
        
        if success and isinstance(stats_response, dict):
            data = stats_response.get('data', {})
            tweets = data.get('tweets', {})
            queues = data.get('queues', {})
            
            self.log(f"   Today's tweets: {tweets.get('todayTweets', 0)}")
            self.log(f"   Total tweets: {tweets.get('totalTweets', 0)}")
            self.log(f"   Scheduled tweets: {tweets.get('scheduledTweets', 0)}")
            
            if queues:
                self.log(f"   Queue stats available: {list(queues.keys())}")
        
        # Test tweet history
        success, history_response = self.run_test(
            "Tweet History",
            "GET",
            "/dashboard/history?limit=5",
            200
        )
        
        if success and isinstance(history_response, dict):
            history = history_response.get('data', [])
            self.log(f"   Tweet history entries: {len(history)}")
        
        return True

    def test_main_page(self):
        """Test the main dashboard page"""
        self.log("=== Testing Main Dashboard Page ===")
        
        success, response = self.run_test(
            "Main Dashboard",
            "GET",
            "/",
            200
        )
        
        if success:
            # Check if it's HTML content
            if isinstance(response, str) and '<html' in response.lower():
                self.log("✅ Main dashboard page loads successfully")
                
                # Check for key elements
                if 'Twitter Bot' in response:
                    self.log("✅ Page title found")
                if 'API Rate Limits' in response:
                    self.log("✅ Rate limits section found")
                if 'Auto-Reply Bot Configuration' in response:
                    self.log("✅ Auto-reply bot section found")
                if '17 of 17 tweets remaining' in response or 'tweets remaining' in response:
                    self.log("✅ Rate limit display found")
                    
                # Check for production mode indicators
                if 'PRODUCTION' in response:
                    self.log("✅ Production mode indicator found")
                elif 'DEMO' in response:
                    self.log("⚠️  Demo mode indicator found")
            else:
                self.log("❌ Main page did not return HTML content")
                return False
        
        return success

    def test_rate_limits(self):
        """Test rate limit related functionality"""
        self.log("=== Testing Rate Limits ===")
        
        # This endpoint might not exist, but let's try common rate limit endpoints
        endpoints_to_try = [
            "/tweet/rate-status",
            "/api/rate-limit",
            "/rate-limit"
        ]
        
        rate_limit_found = False
        for endpoint in endpoints_to_try:
            success, response = self.run_test(
                f"Rate Limit Status ({endpoint})",
                "GET",
                endpoint,
                200
            )
            
            if success:
                rate_limit_found = True
                if isinstance(response, dict):
                    remaining = response.get('remaining', 'unknown')
                    limit = response.get('limit', 'unknown')
                    self.log(f"   Remaining: {remaining}/{limit}")
                break
        
        if not rate_limit_found:
            self.log("⚠️  No rate limit endpoint found (this might be normal)")
        
        return True

    def run_comprehensive_test(self):
        """Run all tests"""
        self.log("🚀 Starting Comprehensive Twitter AI Bot API Testing")
        self.log(f"Testing against: {self.base_url}")
        self.log("=" * 60)
        
        start_time = time.time()
        
        try:
            # Test core functionality
            self.test_health_endpoint()
            self.test_main_page()
            self.test_accounts_endpoints()
            self.test_dashboard_endpoints()
            self.test_rate_limits()
            
        except KeyboardInterrupt:
            self.log("Testing interrupted by user")
            return 1
        except Exception as e:
            self.log(f"Unexpected error during testing: {e}")
            return 1
        
        # Print final results
        end_time = time.time()
        duration = end_time - start_time
        
        self.log("=" * 60)
        self.log("🏁 TESTING COMPLETED")
        self.log(f"📊 Tests passed: {self.tests_passed}/{self.tests_run}")
        self.log(f"⏱️  Duration: {duration:.2f} seconds")
        
        if self.failed_tests:
            self.log("❌ FAILED TESTS:")
            for i, failure in enumerate(self.failed_tests, 1):
                self.log(f"   {i}. {failure}")
        
        success_rate = (self.tests_passed / self.tests_run * 100) if self.tests_run > 0 else 0
        self.log(f"✅ Success rate: {success_rate:.1f}%")
        
        if success_rate >= 80:
            self.log("🎉 Overall result: GOOD - Most functionality is working")
            return 0
        elif success_rate >= 60:
            self.log("⚠️  Overall result: FAIR - Some issues need attention")
            return 1
        else:
            self.log("❌ Overall result: POOR - Major issues found")
            return 1

def main():
    """Main test execution"""
    # Use the public URL as specified in the review request
    base_url = "http://localhost:8080"
    
    print("Twitter AI Bot - Backend API Testing")
    print("=" * 50)
    
    tester = TwitterBotAPITester(base_url)
    return tester.run_comprehensive_test()

if __name__ == "__main__":
    sys.exit(main())