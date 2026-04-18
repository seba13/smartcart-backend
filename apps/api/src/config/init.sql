-- SmartCart — Schema inicial
-- Este archivo se ejecuta automáticamente al iniciar el contenedor MySQL

CREATE DATABASE IF NOT EXISTS smartcart CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE smartcart;

-- ─── Zonas geográficas ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS zones (
  id         INT PRIMARY KEY AUTO_INCREMENT,
  name       VARCHAR(100) NOT NULL,
  region     VARCHAR(100),
  country    VARCHAR(50) DEFAULT 'CL',
  lat        DECIMAL(9,6),
  lng        DECIMAL(9,6),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ─── Cadenas de supermercados ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS store_chains (
  id                  INT PRIMARY KEY AUTO_INCREMENT,
  name                VARCHAR(100) NOT NULL,
  slug                VARCHAR(50) UNIQUE NOT NULL,
  base_url            VARCHAR(255),
  logo_url            VARCHAR(255),
  active              BOOLEAN DEFAULT TRUE,
  single_price_source BOOLEAN DEFAULT FALSE,
  master_scrape_url   VARCHAR(500) NULL
);

-- ─── Sucursales físicas ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS stores (
  id              INT PRIMARY KEY AUTO_INCREMENT,
  chain_id        INT NOT NULL,
  zone_id         INT NOT NULL,
  name            VARCHAR(150),
  address         VARCHAR(255),
  lat             DECIMAL(9,6) NULL,
  lng             DECIMAL(9,6) NULL,
  scrape_url      VARCHAR(500) NULL,
  last_scraped_at TIMESTAMP NULL,
  active          BOOLEAN DEFAULT TRUE,
  FOREIGN KEY (chain_id) REFERENCES store_chains(id),
  FOREIGN KEY (zone_id)  REFERENCES zones(id)
);

-- ─── Catálogo de productos normalizados ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS products (
  id          INT PRIMARY KEY AUTO_INCREMENT,
  name        VARCHAR(255) NOT NULL,
  slug        VARCHAR(255) UNIQUE NOT NULL,
  category    VARCHAR(100),
  brand       VARCHAR(100),
  unit        VARCHAR(50),
  unit_size   DECIMAL(10,3),
  image_url   VARCHAR(500),
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- ─── Precios scrapeados ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS prices (
  id             BIGINT PRIMARY KEY AUTO_INCREMENT,
  product_id     INT NOT NULL,
  store_id       INT NOT NULL,
  price          DECIMAL(10,2) NOT NULL,
  original_price DECIMAL(10,2),
  in_stock       BOOLEAN DEFAULT TRUE,
  scraped_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(id),
  FOREIGN KEY (store_id)   REFERENCES stores(id),
  INDEX idx_product_store (product_id, store_id),
  INDEX idx_scraped_at (scraped_at)
);

-- ─── Vista: precio más reciente por producto y tienda ────────────────────────
CREATE OR REPLACE VIEW latest_prices AS
  SELECT p1.*
  FROM prices p1
  INNER JOIN (
    SELECT product_id, store_id, MAX(scraped_at) AS max_scraped
    FROM prices
    GROUP BY product_id, store_id
  ) p2 ON  p1.product_id = p2.product_id
       AND p1.store_id   = p2.store_id
       AND p1.scraped_at = p2.max_scraped;

-- ─── Usuarios ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            INT PRIMARY KEY AUTO_INCREMENT,
  email         VARCHAR(255) UNIQUE NOT NULL,
  password      VARCHAR(255) NULL,
  name          VARCHAR(150),
  zone_id       INT NULL,
  google_id     VARCHAR(100) NULL UNIQUE,
  avatar_url    VARCHAR(500) NULL,
  auth_provider ENUM('local','google','both') DEFAULT 'local',
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (zone_id) REFERENCES zones(id),
  INDEX idx_google_id (google_id)
);

-- ─── Refresh tokens ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id         BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id    INT NOT NULL,
  token_hash VARCHAR(255) NOT NULL UNIQUE,
  expires_at TIMESTAMP NOT NULL,
  revoked    BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_user (user_id)
);

-- ─── Sesiones de chat ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS chat_sessions (
  id         INT PRIMARY KEY AUTO_INCREMENT,
  user_id    INT NOT NULL,
  cart_id    INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- ─── Mensajes de chat ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS chat_messages (
  id         BIGINT PRIMARY KEY AUTO_INCREMENT,
  session_id INT NOT NULL,
  role       ENUM('user','assistant') NOT NULL,
  content    TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (session_id) REFERENCES chat_sessions(id)
);

-- ─── Carritos guardados ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS saved_carts (
  id                INT PRIMARY KEY AUTO_INCREMENT,
  user_id           INT NOT NULL,
  name              VARCHAR(150),
  budget            DECIMAL(10,2),
  total_price       DECIMAL(10,2),
  optimization_mode ENUM('single_store','multi_store') DEFAULT 'single_store',
  source            ENUM('manual','chat') DEFAULT 'manual',
  chat_session_id   INT NULL,
  is_active         BOOLEAN DEFAULT TRUE,
  created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (chat_session_id) REFERENCES chat_sessions(id)
);

CREATE TABLE IF NOT EXISTS saved_cart_items (
  id          INT PRIMARY KEY AUTO_INCREMENT,
  cart_id     INT NOT NULL,
  product_id  INT NOT NULL,
  store_id    INT NOT NULL,
  quantity    INT DEFAULT 1,
  unit_price  DECIMAL(10,2),
  substituted BOOLEAN DEFAULT FALSE,
  added_by    ENUM('user','ai') DEFAULT 'user',
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (cart_id)    REFERENCES saved_carts(id),
  FOREIGN KEY (product_id) REFERENCES products(id),
  FOREIGN KEY (store_id)   REFERENCES stores(id),
  INDEX idx_cart_store (cart_id, store_id)
);

-- ─── Planes de suscripción ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS subscription_plans (
  id               INT PRIMARY KEY AUTO_INCREMENT,
  name             VARCHAR(50) NOT NULL,
  display_name     VARCHAR(100) NOT NULL,
  price_clp        INT NOT NULL DEFAULT 0,
  tokens_per_month INT NOT NULL,
  max_carts        INT NOT NULL DEFAULT 3,
  features         JSON,
  stripe_price_id  VARCHAR(100),
  active           BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS user_subscriptions (
  id                     INT PRIMARY KEY AUTO_INCREMENT,
  user_id                INT NOT NULL,
  plan_id                INT NOT NULL,
  status                 ENUM('active','cancelled','past_due','trialing') DEFAULT 'active',
  stripe_subscription_id VARCHAR(100) UNIQUE,
  stripe_customer_id     VARCHAR(100),
  current_period_start   TIMESTAMP NOT NULL,
  current_period_end     TIMESTAMP NOT NULL,
  cancel_at_period_end   BOOLEAN DEFAULT FALSE,
  cancelled_at           TIMESTAMP NULL,
  created_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id)  REFERENCES users(id),
  FOREIGN KEY (plan_id)  REFERENCES subscription_plans(id)
);

CREATE TABLE IF NOT EXISTS token_balances (
  id                INT PRIMARY KEY AUTO_INCREMENT,
  user_id           INT NOT NULL UNIQUE,
  balance           INT NOT NULL DEFAULT 0,
  monthly_allowance INT NOT NULL DEFAULT 50,
  reset_at          TIMESTAMP NOT NULL,
  updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS token_transactions (
  id              BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id         INT NOT NULL,
  amount          INT NOT NULL,
  type            ENUM('debit','credit','reset','bonus') NOT NULL,
  chat_message_id BIGINT NULL,
  model_tokens_used INT NULL,
  description     VARCHAR(255),
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_user_date (user_id, created_at)
);

-- ─── Seeds ───────────────────────────────────────────────────────────────────

INSERT IGNORE INTO store_chains (name, slug, base_url, single_price_source, master_scrape_url) VALUES
('Santa Isabel', 'santaisabel', 'https://www.santaisabel.cl', TRUE,  'https://www.santaisabel.cl'),
('Jumbo',        'jumbo',       'https://www.jumbo.cl',       FALSE, NULL),
('Lider',        'lider',       'https://www.lider.cl',       FALSE, NULL);

INSERT IGNORE INTO zones (name, region, country, lat, lng) VALUES
('Quilpué',      'Valparaíso', 'CL', -33.0458, -71.4533),
('Viña del Mar', 'Valparaíso', 'CL', -33.0245, -71.5518),
('Valparaíso',   'Valparaíso', 'CL', -33.0472, -71.6127),
('Santiago',     'Metropolitana', 'CL', -33.4489, -70.6693),
('Las Condes',   'Metropolitana', 'CL', -33.4094, -70.5665),
('Providencia',  'Metropolitana', 'CL', -33.4329, -70.6082);

INSERT IGNORE INTO subscription_plans (name, display_name, price_clp, tokens_per_month, max_carts, features) VALUES
('free',  'Free',  0,    50,          3,         JSON_ARRAY('1 zona', 'Historial 7 días', '3 carritos')),
('basic', 'Basic', 2990, 500,         15,         JSON_ARRAY('3 zonas', 'Historial 30 días', '15 carritos', 'Export PDF/Excel', 'Alertas de precio')),
('pro',   'Pro',   5990, 2147483647,  2147483647, JSON_ARRAY('Todas las zonas', 'Historial completo', 'Carritos ilimitados', 'Listas colaborativas', 'Soporte prioritario'));
