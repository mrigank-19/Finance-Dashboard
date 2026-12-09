-- Stage 12: Settings, zero-based budgets, what-if scenarios, SIP tracker.
-- Run this ONCE in MySQL Workbench, then restart the backend. (Safe to run again.)
-- Until it has been run the app still works; these features show a "run the migration" hint.

CREATE TABLE IF NOT EXISTS app_settings (
    setting_key   VARCHAR(40) PRIMARY KEY,
    setting_value VARCHAR(200) NULL
);

CREATE TABLE IF NOT EXISTS budget_scenarios (
    scenario_id INT AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(40) NOT NULL,
    amounts     TEXT NOT NULL,                     -- JSON: {"<category_id>": monthly limit}
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sips (
    sip_id       INT AUTO_INCREMENT PRIMARY KEY,
    fund_name    VARCHAR(60) NOT NULL,
    platform     VARCHAR(40) NULL,
    amount       DECIMAL(12,2) NOT NULL,
    day_of_month TINYINT NOT NULL,                 -- 1..31 (short months use their last day)
    start_date   DATE NOT NULL,
    match_text   VARCHAR(40) NULL,                 -- text in the bank description of this SIP's payment
    active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
