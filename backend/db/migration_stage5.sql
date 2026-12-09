-- Stage 5: investments + net worth pages.
-- Run once in MySQL Workbench (with finance_dashboard selected).

-- manual accounts: add the 'fd' (fixed deposit) type
ALTER TABLE accounts
  MODIFY account_type ENUM('bank', 'broker', 'mf_folio', 'cash', 'aa_sandbox', 'fd');

-- optional details for fixed deposits
ALTER TABLE accounts
  ADD COLUMN interest_rate DECIMAL(5,2) NULL,
  ADD COLUMN maturity_date DATE NULL;

-- remember how much was invested on each snapshot day (for the value-vs-invested chart)
ALTER TABLE net_worth_history
  ADD COLUMN invested DECIMAL(14,2) NULL;
