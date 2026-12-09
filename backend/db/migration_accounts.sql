-- Accounts vs investments.
-- Accounts are now only places your money moves through: bank accounts, cash and fixed deposits.
-- Investments live in `holdings` and belong to a PLATFORM (Groww, Zerodha...), not to an account.
-- Run this ONCE in MySQL Workbench, then restart the backend. (Run it after migration_stage8.sql.)

SET SQL_SAFE_UPDATES = 0;

-- 1. a platform name on every holding and on the import history
ALTER TABLE holdings ADD COLUMN platform VARCHAR(40) NULL;
ALTER TABLE import_log ADD COLUMN platform VARCHAR(40) NULL;

-- 2. fill it from the old broker / mutual fund "accounts"
--    ("Groww Stocks", "Groww Mutual Funds" and "Groww MF" all become "Groww")
UPDATE holdings h
JOIN accounts a ON a.account_id = h.account_id
SET h.platform = TRIM(REPLACE(REPLACE(REPLACE(a.account_name, ' Mutual Funds', ''), ' Stocks', ''), ' MF', ''));

UPDATE import_log l
JOIN accounts a ON a.account_id = l.account_id
SET l.platform = TRIM(REPLACE(REPLACE(REPLACE(a.account_name, ' Mutual Funds', ''), ' Stocks', ''), ' MF', ''))
WHERE l.import_type IN ('stock', 'mf');

UPDATE holdings SET platform = 'Other' WHERE platform IS NULL OR platform = '';

-- 3. detach holdings and their imports from accounts
UPDATE holdings SET account_id = NULL WHERE holding_id > 0;
UPDATE import_log SET account_id = NULL WHERE import_type IN ('stock', 'mf');

-- 4. a savings goal that followed a broker account goes back to being tracked by hand
UPDATE goals SET account_id = NULL
WHERE account_id IN (SELECT account_id FROM accounts WHERE account_type IN ('broker', 'mf_folio'));

-- 5. remove the old broker / mutual fund accounts that nothing points to any more
DELETE FROM accounts
WHERE account_type IN ('broker', 'mf_folio')
  AND account_id NOT IN (SELECT DISTINCT account_id FROM transactions WHERE account_id IS NOT NULL)
  AND account_id NOT IN (SELECT DISTINCT account_id FROM import_log WHERE account_id IS NOT NULL)
  AND account_id NOT IN (SELECT DISTINCT account_id FROM holdings WHERE account_id IS NOT NULL);

SET SQL_SAFE_UPDATES = 1;

-- check: this should list only your bank accounts, cash and FDs
SELECT account_id, account_name, account_type FROM accounts;
-- and this should show your platform on every holding
SELECT platform, COUNT(*) AS holdings FROM holdings GROUP BY platform;
