-- Run once. Adds the "Transfer" category and the keywords that match your statement's
-- own-account movements. Transfers are left out of spend, income and recurring.
-- Then run:  python categorize.py   (tags existing rows that have no merchant yet)
INSERT INTO categories (category_name, category_flag) VALUES ('Transfer', TRUE);

INSERT INTO category_keywords (category_id, merchant)
SELECT category_id, kw.merchant
FROM categories, (
    SELECT 'SWEEP TRANSFER' AS merchant UNION ALL
    SELECT 'Sweep Trf' UNION ALL
    SELECT 'FD PREMAT' UNION ALL
    SELECT 'Groww Invest' UNION ALL
    SELECT 'MUTUAL FUNDS'
) AS kw
WHERE category_name = 'Transfer';
