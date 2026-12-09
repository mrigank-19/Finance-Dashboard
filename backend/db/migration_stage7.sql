-- Stage 7: subscription audit + financial health score.
-- Run once in MySQL Workbench with the finance_dashboard database selected.

-- recurring payments you marked "not a subscription" (rent, an EMI, ...), stored lower-case
CREATE TABLE IF NOT EXISTS subscription_ignores (
    merchant VARCHAR(100) PRIMARY KEY
);

-- one health score per month (saved when you import or open the Health page)
CREATE TABLE IF NOT EXISTS health_history (
    snapshot_month DATE PRIMARY KEY,
    score INT NOT NULL,
    savings_pts DECIMAL(4,1) NULL,
    dti_pts DECIMAL(4,1) NULL,
    fund_pts DECIMAL(4,1) NULL,
    budget_pts DECIMAL(4,1) NULL
);
