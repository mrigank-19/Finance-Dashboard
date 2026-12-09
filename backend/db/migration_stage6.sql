-- Stage 6: loans / EMI tracking.
-- Run once in MySQL Workbench with the finance_dashboard database selected.

CREATE TABLE IF NOT EXISTS loans (
    loan_id INT AUTO_INCREMENT PRIMARY KEY,
    loan_name VARCHAR(40) NOT NULL,
    lender VARCHAR(40) NULL,
    principal DECIMAL(14,2) NOT NULL,
    annual_rate DECIMAL(5,2) NOT NULL,
    tenure_months INT NOT NULL,
    emi DECIMAL(12,2) NOT NULL,
    start_date DATE NOT NULL,          -- date of the first EMI
    emi_merchant VARCHAR(100) NULL,    -- merchant name of the EMI debit in your statement (optional)
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
