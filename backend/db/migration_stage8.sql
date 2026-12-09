-- Stage 8: savings goals + credit card payoff optimizer.
-- Run once in MySQL Workbench with the finance_dashboard database selected.
-- (The idle cash detector needs no new tables.)

CREATE TABLE IF NOT EXISTS goals (
    goal_id INT AUTO_INCREMENT PRIMARY KEY,
    goal_name VARCHAR(60) NOT NULL,
    target_amount DECIMAL(12,2) NOT NULL,
    target_date DATE NOT NULL,
    account_id INT NULL,                              -- linked account: its balance is the progress
    saved_manual DECIMAL(12,2) NOT NULL DEFAULT 0,    -- used when no account is linked
    start_amount DECIMAL(12,2) NOT NULL DEFAULT 0,    -- how much was already saved when the goal began
    start_date DATE NOT NULL,
    annual_return DECIMAL(5,2) NOT NULL DEFAULT 0,    -- optional expected yearly growth on the savings
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS credit_cards (
    card_id INT AUTO_INCREMENT PRIMARY KEY,
    card_name VARCHAR(60) NOT NULL,
    balance DECIMAL(12,2) NOT NULL,                   -- what you owe right now
    apr DECIMAL(5,2) NOT NULL,                        -- yearly interest rate on unpaid balance
    min_payment DECIMAL(12,2) NOT NULL,               -- minimum due each month
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
