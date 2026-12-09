create database finance_dashboard;
use finance_dashboard;


CREATE TABLE categories (
    category_id INT AUTO_INCREMENT PRIMARY KEY,
    category_name VARCHAR(50),
    category_flag BOOLEAN
);

create table category_keywords (
    keyword_id int auto_increment primary key,
    category_id int,
    FOREIGN KEY (category_id) REFERENCES categories(category_id),
    merchant varchar(30)
);


create table accounts (
	account_id int auto_increment primary key,
    account_name varchar(30),
    account_type ENUM('bank', 'broker', 'mf_folio', 'cash', 'aa_sandbox', 'fd'),
    source ENUM ('csv_import', 'cas_import', 'aa_fetch', 'manual'),
    current_balance decimal(12,2),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    interest_rate decimal(5,2) null,
    maturity_date date null
);

create table transactions (
	transaction_id int auto_increment primary key,
    account_id int,
    FOREIGN KEY (account_id) REFERENCES accounts(account_id),
    category_id int,
	FOREIGN KEY (category_id) REFERENCES categories(category_id),
    amount decimal(12,2),
    transaction_date DATE,
    description varchar(100),
    merchant varchar(50),
    txn_type ENUM('debit' , 'credit'),
    is_recurring boolean,
    parent_transaction_id int null,
    FOREIGN KEY (parent_transaction_id) REFERENCES transactions(transaction_id),
    is_split boolean default false
);

create table budgets (
	budget_id int auto_increment primary key,
    category_id int,
    foreign key (category_id) references categories(category_id),
    month_year DATE,
    budget_limit decimal (12,2),
    rollover boolean not null default false
);

create table holdings(
	holding_id int auto_increment primary key,
    platform varchar(40),
    instrument_name varchar(50),
    instrument_type Enum('stocks','mf'),
    quantity decimal(12,3),
    avg_buy_price decimal(12,2),
    current_price decimal(12,2),
    isin varchar(12),
    folio_number varchar(30)
);

create table consent_log (
	consent_id int auto_increment primary key,
    fip_name varchar(50),
    consent_status ENUM ('pending','approved','rejected','expired'),
    requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    approved_at TIMESTAMP NULL
);

create table net_worth_history (
    snapshot_date DATE primary key,
    cash decimal(14,2),
    investments decimal(14,2),
    net_worth decimal(14,2),
    invested decimal(14,2) null
);

create table import_log (
	import_id int auto_increment primary key,
    account_id int,
    foreign key (account_id) references accounts(account_id),
    platform varchar(40) null,
    import_type ENUM('bank','stock','mf'),
    number_rows_added int,
    duplicate_rows int,
    imported_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

create table loans (
    loan_id int auto_increment primary key,
    loan_name varchar(40) not null,
    lender varchar(40) null,
    principal decimal(14,2) not null,
    annual_rate decimal(5,2) not null,
    tenure_months int not null,
    emi decimal(12,2) not null,
    start_date date not null,
    emi_merchant varchar(100) null,
    created_at timestamp default current_timestamp
);

create table subscription_ignores (
    merchant varchar(100) primary key
);

create table health_history (
    snapshot_month date primary key,
    score int not null,
    savings_pts decimal(4,1) null,
    dti_pts decimal(4,1) null,
    fund_pts decimal(4,1) null,
    budget_pts decimal(4,1) null
);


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


-- Stage 12 (also in migration_stage12.sql)
CREATE TABLE IF NOT EXISTS app_settings (
    setting_key   VARCHAR(40) PRIMARY KEY,
    setting_value VARCHAR(200) NULL
);

CREATE TABLE IF NOT EXISTS budget_scenarios (
    scenario_id INT AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(40) NOT NULL,
    amounts     TEXT NOT NULL,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sips (
    sip_id       INT AUTO_INCREMENT PRIMARY KEY,
    fund_name    VARCHAR(60) NOT NULL,
    platform     VARCHAR(40) NULL,
    amount       DECIMAL(12,2) NOT NULL,
    day_of_month TINYINT NOT NULL,
    start_date   DATE NOT NULL,
    match_text   VARCHAR(40) NULL,
    active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
