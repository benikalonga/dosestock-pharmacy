-- Pharmacy stock control. Patients never appear: dispensing references opaque RX_ prescription codes only.

CREATE TABLE IF NOT EXISTS facilities (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  min_shelf_life_days SMALLINT NOT NULL DEFAULT 180
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  generic_name VARCHAR(120) NOT NULL,
  form VARCHAR(30) NOT NULL,
  strength VARCHAR(30) NOT NULL,
  unit VARCHAR(12) NOT NULL,
  controlled TINYINT(1) NOT NULL DEFAULT 0,
  lead_time_days SMALLINT NOT NULL DEFAULT 14,
  review_days SMALLINT NOT NULL DEFAULT 30,
  safety_days SMALLINT NOT NULL DEFAULT 7
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS batches (
  id CHAR(36) NOT NULL PRIMARY KEY,
  facility_code VARCHAR(32) NOT NULL,
  product_code VARCHAR(32) NOT NULL,
  batch_no VARCHAR(24) NOT NULL,
  expiry DATE NOT NULL,
  qty INT NOT NULL DEFAULT 0,
  status ENUM('ACTIVE','QUARANTINED','WRITTEN_OFF') NOT NULL DEFAULT 'ACTIVE',
  UNIQUE KEY uq_batch (facility_code, product_code, batch_no),
  KEY idx_batch_fefo (facility_code, product_code, status, expiry),
  CONSTRAINT fk_batch_facility FOREIGN KEY (facility_code) REFERENCES facilities (code),
  CONSTRAINT fk_batch_product FOREIGN KEY (product_code) REFERENCES products (code),
  CONSTRAINT chk_batch_qty CHECK (qty >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS movements (
  id CHAR(36) NOT NULL PRIMARY KEY,
  facility_code VARCHAR(32) NOT NULL,
  product_code VARCHAR(32) NOT NULL,
  batch_id CHAR(36) NOT NULL,
  qty INT NOT NULL,
  kind ENUM('RECEIPT','DISPENSE','WRITE_OFF','COUNT_ADJ','QUARANTINE') NOT NULL,
  ref VARCHAR(40) NOT NULL,
  actor VARCHAR(64) NOT NULL,
  witness VARCHAR(64) NULL,
  moved_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_move_product (facility_code, product_code, moved_at),
  KEY idx_move_batch (batch_id),
  CONSTRAINT fk_move_batch FOREIGN KEY (batch_id) REFERENCES batches (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS recalls (
  id CHAR(36) NOT NULL PRIMARY KEY,
  facility_code VARCHAR(32) NOT NULL,
  product_code VARCHAR(32) NOT NULL,
  batch_no VARCHAR(24) NOT NULL,
  notice_ref VARCHAR(40) NOT NULL,
  quarantined_qty INT NOT NULL,
  dispensed_refs JSON NOT NULL,
  raised_by VARCHAR(64) NOT NULL,
  raised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
