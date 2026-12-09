-- Run once on an existing database (schema.sql already has these for fresh installs)
ALTER TABLE transactions
    ADD COLUMN parent_transaction_id INT NULL,
    ADD COLUMN is_split BOOLEAN DEFAULT FALSE,
    ADD FOREIGN KEY (parent_transaction_id) REFERENCES transactions(transaction_id);
