-- Pilot moves to Thammasat Rangsit. Adds food shops, hidden shop names, rider delivery and donations.
-- Both tables are rebuilt (child first) because SQLite cannot change a CHECK in place.
-- The old demo shops are retired, not rewritten, so past reservations still name the right shop.

CREATE TABLE listings_v2 (
	id TEXT PRIMARY KEY,
	shop TEXT NOT NULL,
	area TEXT NOT NULL,
	cat TEXT NOT NULL CHECK (cat IN ('food', 'bakery', 'cafe', 'dessert')),
	img TEXT NOT NULL,
	title TEXT NOT NULL,
	descr TEXT NOT NULL DEFAULT '',
	orig INTEGER NOT NULL,
	price INTEGER NOT NULL,
	qty INTEGER NOT NULL CHECK (qty >= 0),
	pick_from TEXT NOT NULL,
	pick_to TEXT NOT NULL,
	lat REAL NOT NULL,
	lng REAL NOT NULL,
	show_name INTEGER NOT NULL DEFAULT 1 CHECK (show_name IN (0, 1)),
	-- Seeded demo listings stay on sale every day; everything else sells only on the day it was posted.
	demo INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0, 1)),
	active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
	closed INTEGER NOT NULL DEFAULT 0 CHECK (closed IN (0, 1)), -- the shop stopped selling it
	posted_by TEXT,
	created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO listings_v2 (id, shop, area, cat, img, title, descr, orig, price, qty, pick_from, pick_to, lat, lng, active, created_at)
	SELECT id, shop, area, cat, img, title, descr, orig, price, qty, pick_from, pick_to, lat, lng, 0, created_at FROM listings;

CREATE TABLE reservations_v2 (
	code TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	listing_id TEXT NOT NULL REFERENCES listings_v2 (id),
	status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'cancelled', 'picked_up')),
	method TEXT NOT NULL DEFAULT 'pickup' CHECK (method IN ('pickup', 'delivery')),
	created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO reservations_v2 (code, user_id, listing_id, status, created_at)
	SELECT code, user_id, listing_id, status, created_at FROM reservations;

DROP TABLE reservations;
DROP TABLE listings;
ALTER TABLE listings_v2 RENAME TO listings;
ALTER TABLE reservations_v2 RENAME TO reservations;
CREATE INDEX reservations_user ON reservations (user_id, status);
CREATE INDEX reservations_listing ON reservations (listing_id);

CREATE TABLE users (
	user_id TEXT PRIMARY KEY,
	mode TEXT NOT NULL DEFAULT 'customer' CHECK (mode IN ('customer', 'shop', 'rider')),
	shop_id TEXT REFERENCES listings (id), -- the demo shop this user is trying out
	licence_at TEXT -- when the rider declared a driving licence
);

-- One half-finished conversation per user (posting a box, donating, or choosing a drop-off).
CREATE TABLE drafts (
	user_id TEXT PRIMARY KEY,
	kind TEXT NOT NULL CHECK (kind IN ('post', 'donate', 'drop')),
	data TEXT NOT NULL,
	updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE deliveries (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	code TEXT NOT NULL UNIQUE REFERENCES reservations (code),
	place TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '', -- landmark, shown only to the rider who takes the job
	lat REAL,
	lng REAL,
	fee INTEGER NOT NULL,
	rider_share INTEGER NOT NULL,
	status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'accepted', 'delivered', 'cancelled')),
	rider_id TEXT,
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	accepted_at TEXT,
	delivered_at TEXT
);
CREATE INDEX deliveries_status ON deliveries (status);
CREATE INDEX deliveries_rider ON deliveries (rider_id, status);

CREATE TABLE donations (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	shop TEXT NOT NULL,
	user_id TEXT NOT NULL,
	qty INTEGER NOT NULL CHECK (qty > 0),
	point TEXT NOT NULL,
	created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Same fictional shops and prices as the KepTok website. Coordinates are approximate zone centres.
INSERT INTO listings (id, shop, area, cat, img, title, orig, price, qty, pick_from, pick_to, lat, lng, show_name, demo) VALUES
('t1', 'ข้าวมันไก่ป้านวล', 'ใน มธ.', 'food', 'khao-man-kai', 'Surprise Box', 70, 35, 6, '15:30', '16:30', 14.0725, 100.6040, 1, 1),
('t2', 'ครัวตามสั่งพี่ต้น', 'ใน มธ.', 'food', 'kaphrao', 'Surprise Box', 80, 35, 4, '16:00', '17:00', 14.0733, 100.6065, 0, 1),
('t3', 'ข้าวผัดลุงชัย', 'ใน มธ.', 'food', 'khao-phat', 'Surprise Box', 80, 39, 5, '16:30', '17:30', 14.0741, 100.6052, 1, 1),
('t4', 'บ้านอบอุ่น เบเกอรี่', 'ใน มธ.', 'bakery', 'croissant', 'Surprise Box', 120, 49, 3, '17:00', '18:00', 14.0718, 100.6080, 1, 1),
('t5', 'ขนมบ้านยาย', 'เชียงราก', 'dessert', 'thai-sweets-vendor', 'Surprise Box', 60, 29, 5, '18:00', '19:00', 14.0553, 100.5928, 1, 1),
('t6', 'Dough & Co.', 'เชียงราก', 'bakery', 'sourdough', 'Surprise Box', 140, 59, 2, '19:00', '20:00', 14.0560, 100.5940, 1, 1),
('t7', 'หวานละมุน', 'ตลาดไท', 'dessert', 'thai-sweets', 'Surprise Box', 80, 39, 1, '19:30', '20:30', 14.0815, 100.6183, 1, 1),
('t8', 'Kanom Pang House', 'ตลาดไท', 'bakery', 'donuts', 'Surprise Box', 75, 35, 8, '20:30', '21:30', 14.0820, 100.6200, 1, 1);
