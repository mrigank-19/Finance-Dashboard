-- Stage 4: budgets. Adds the rollover flag to the existing budgets table.
-- Run once in MySQL Workbench (with finance_dashboard selected).
ALTER TABLE budgets ADD COLUMN rollover BOOLEAN NOT NULL DEFAULT FALSE;
