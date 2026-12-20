-- KepTok LINE bot schema and fictional demo shops (same shops as the KepTok web demo).

CREATE TABLE listings (
	id TEXT PRIMARY KEY,
	shop TEXT NOT NULL,
	area TEXT NOT NULL,
	cat TEXT NOT NULL CHECK (cat IN ('bakery', 'cafe', 'dessert')),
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
	created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE reservations (
	code TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	listing_id TEXT NOT NULL REFERENCES listings (id),
	status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'cancelled', 'picked_up')),
	created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX reservations_user ON reservations (user_id, status);

CREATE TABLE follows (
	user_id TEXT NOT NULL,
	shop TEXT NOT NULL,
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	PRIMARY KEY (user_id, shop)
);
CREATE INDEX follows_shop ON follows (shop);

-- Coordinates are approximate neighbourhood centres; the shops are fictional.
INSERT INTO listings (id, shop, area, cat, img, title, descr, orig, price, qty, pick_from, pick_to, lat, lng) VALUES
('s1', 'บ้านอบอุ่น เบเกอรี่', 'อารีย์', 'bakery', 'croissant', 'ถุงเซอร์ไพรส์ขนมปัง', 'ครัวซองต์ โฮลวีต เดนิช 3-5 ชิ้น อบเช้านี้', 300, 99, 4, '19:30', '20:30', 13.7797, 100.5446),
('s2', 'Slow Morning Café', 'สามย่าน', 'cafe', 'pastries', 'เค้ก 2 ชิ้น', 'ชีสเค้กหน้าไหม้และบราวนี่ หรือเมนูที่เหลือของวัน', 260, 109, 3, '18:00', '19:00', 13.7323, 100.5290),
('s3', 'แป้งนุ่ม', 'รังสิต', 'bakery', 'cakes', 'ขนมปังปอนด์และปังไส้', 'ขนมปังปอนด์ 1 แถว ปังไส้สังขยาหรือหมูหยอง 3 ชิ้น', 180, 69, 6, '20:00', '21:00', 13.9890, 100.6170),
('s4', 'ขนมบ้านยาย', 'บางรัก', 'dessert', 'thai-sweets-vendor', 'ขนมไทยรวม 1 กล่อง', 'ขนมชั้น ตะโก้ ขนมถ้วย 8-10 ชิ้น', 150, 59, 5, '17:30', '18:30', 13.7262, 100.5160),
('s5', 'Dough & Co.', 'อารีย์', 'bakery', 'sourdough', 'ซาวร์โดว์และเบเกิล', 'ซาวร์โดว์ครึ่งก้อนกับเบเกิล 2 ชิ้น', 320, 129, 2, '19:00', '20:00', 13.7810, 100.5430),
('s6', 'Corner Brew', 'สามย่าน', 'cafe', 'croissant-sandwich', 'แซนด์วิชและครัวซองต์', 'แซนด์วิช 1 ชิ้น ครัวซองต์เนยสด 1 ชิ้น', 190, 79, 7, '16:30', '17:30', 13.7330, 100.5275),
('s7', 'หวานละมุน', 'บางรัก', 'dessert', 'thai-sweets', 'ทองหยอดและฝอยทอง', 'ทองหยอด ฝอยทอง และขนมหวานรวม 1 กล่อง', 220, 89, 1, '19:00', '20:00', 13.7250, 100.5180),
('s8', 'Kanom Pang House', 'รังสิต', 'bakery', 'donuts', 'โดนัท 6 ชิ้น', 'เคลือบน้ำตาล ช็อกโกแลต และสตรอว์เบอร์รี', 210, 75, 8, '20:30', '21:30', 13.9875, 100.6150);
