CREATE TABLE IF NOT EXISTS products (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	category TEXT NOT NULL CHECK (category IN ('mujer', 'hombre', 'ninos', 'ninas', 'unisex_ninos', 'unisex_adultos')),
	description TEXT NOT NULL DEFAULT '',
	price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
	image_path TEXT NOT NULL,
	colors TEXT NOT NULL DEFAULT '[]',
	active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
	created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_variants (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	product_id INTEGER NOT NULL REFERENCES products(id),
	size TEXT NOT NULL,
	stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
	UNIQUE(product_id, size)
);

CREATE TABLE IF NOT EXISTS inventory_movements (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	product_id INTEGER NOT NULL REFERENCES products(id),
	size TEXT NOT NULL,
	quantity_delta INTEGER NOT NULL CHECK (quantity_delta != 0),
	reason TEXT NOT NULL CHECK (reason IN ('initial', 'restock', 'sale', 'adjustment')),
	note TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS login_attempts (
	ip_hash TEXT NOT NULL,
	window_start INTEGER NOT NULL,
	attempts INTEGER NOT NULL,
	PRIMARY KEY (ip_hash, window_start)
);

CREATE INDEX IF NOT EXISTS login_attempts_window_start_idx ON login_attempts(window_start);
