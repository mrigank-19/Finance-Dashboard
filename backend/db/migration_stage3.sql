-- Run once on an existing database (schema.sql already has this for fresh installs)
CREATE TABLE net_worth_history (
    snapshot_date DATE PRIMARY KEY,
    cash DECIMAL(14,2),
    investments DECIMAL(14,2),
    net_worth DECIMAL(14,2)
);
