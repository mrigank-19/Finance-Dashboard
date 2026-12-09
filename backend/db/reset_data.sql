-- Start fresh: removes all of your money data so you can import your real statements.
-- IRREVERSIBLE. Download a backup first (Settings > Data and backup) if you might want anything back.
--
-- Cleared:  transactions, accounts, holdings, import history, net worth history, loans, credit cards,
--           goals, budgets, budget scenarios, SIPs, health history, ignored subscriptions, settings.
-- Kept:     categories and the keyword rules that sort transactions into them (Transfer included).
--           To wipe those as well, see the optional lines at the bottom.
--
-- Run it in MySQL Workbench (select your finance database first), then restart the backend.

SET FOREIGN_KEY_CHECKS = 0;

TRUNCATE TABLE transactions;
TRUNCATE TABLE import_log;
TRUNCATE TABLE holdings;
TRUNCATE TABLE accounts;
TRUNCATE TABLE net_worth_history;
TRUNCATE TABLE health_history;
TRUNCATE TABLE subscription_ignores;
TRUNCATE TABLE goals;
TRUNCATE TABLE credit_cards;
TRUNCATE TABLE loans;
TRUNCATE TABLE budgets;
TRUNCATE TABLE budget_scenarios;
TRUNCATE TABLE sips;
TRUNCATE TABLE app_settings;
TRUNCATE TABLE consent_log;

SET FOREIGN_KEY_CHECKS = 1;

-- Quick check: every count below should be 0, and categories should still have rows.
SELECT 'transactions' AS table_name, COUNT(*) AS row_count FROM transactions
UNION ALL SELECT 'accounts', COUNT(*) FROM accounts
UNION ALL SELECT 'holdings', COUNT(*) FROM holdings
UNION ALL SELECT 'loans', COUNT(*) FROM loans
UNION ALL SELECT 'categories (kept)', COUNT(*) FROM categories;

-- Optional: also remove every category and rule (you would have to re-create them in Settings).
-- SET FOREIGN_KEY_CHECKS = 0;
-- TRUNCATE TABLE category_keywords;
-- TRUNCATE TABLE categories;
-- SET FOREIGN_KEY_CHECKS = 1;
