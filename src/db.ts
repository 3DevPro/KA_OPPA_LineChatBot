/* D1 queries. Times are stored in UTC; "today" always means today in Bangkok. */
import { DELIVERY_FEE, RIDER_SHARE, RIDER_TIMEOUT_HOURS, ZONES } from "./config.ts";

export type Listing = {
	id: string;
	shop: string;
	area: string;
	cat: "food" | "bakery" | "cafe" | "dessert";
	img: string;
	title: string;
	descr: string;
	orig: number;
	price: number;
	qty: number;
	pick_from: string;
	pick_to: string;
	lat: number;
	lng: number;
	/** 0 hides the shop's name from customers until they need it to collect the box. */
	show_name: number;
};

export type Method = "pickup" | "delivery";
export type Reservation = Listing & { code: string; status: string; method: Method };

/** SQL: `col` falls on today's date in Bangkok. */
const isToday = (col: string) => `date(${col}, '+7 hours') = date('now', '+7 hours')`;
// Seeded demo boxes are always available; a real post sells on its own day until its pickup window ends.
const ON_SALE = `active = 1 AND closed = 0 AND qty > 0
	AND (demo = 1 OR (${isToday("created_at")} AND pick_to > time('now', '+7 hours')))`;

export async function listingsInArea(db: D1Database, area: string): Promise<Array<Listing>> {
	const { results } = await db
		.prepare(`SELECT * FROM listings WHERE area = ? AND ${ON_SALE} ORDER BY pick_from LIMIT 10`)
		.bind(area)
		.all<Listing>();
	return results;
}

const toRad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in km. */
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
	const dLat = toRad(bLat - aLat);
	const dLng = toRad(bLng - aLng);
	const h =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
	return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Nearest first. A shop that hides its name is placed at its zone's centre and carries no distance. */
export async function nearest(
	db: D1Database,
	lat: number,
	lng: number,
): Promise<Array<Listing & { km?: number }>> {
	const { results } = await db.prepare(`SELECT * FROM listings WHERE ${ON_SALE}`).all<Listing>();
	return results
		.map((l) => {
			const at = l.show_name ? l : (ZONES.find((z) => z.name === l.area) ?? l);
			return { l, km: distanceKm(lat, lng, at.lat, at.lng) };
		})
		.sort((a, b) => a.km - b.km)
		.slice(0, 10)
		.map(({ l, km }) => (l.show_name ? { ...l, km } : l));
}

/** A listing that can still be booked today. */
export const getOnSale = (db: D1Database, id: string) =>
	db.prepare(`SELECT * FROM listings WHERE id = ? AND ${ON_SALE}`).bind(id).first<Listing>();

export const getListing = (db: D1Database, id: string) =>
	db.prepare("SELECT * FROM listings WHERE id = ?").bind(id).first<Listing>();

// No 0/O, 1/I/L, so codes read cleanly at the counter.
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function pickupCode(): string {
	for (;;) {
		const bytes = crypto.getRandomValues(new Uint8Array(4));
		const code = Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
		// All digits would read as a quantity or price, and SDGS is a question the bot answers.
		if (/[A-Z]/.test(code) && code !== "SDGS") {
			return code;
		}
	}
}

export type Dropoff = { place: string; note?: string; lat?: number; lng?: number };

/**
 * Takes one unit of stock and records the reservation, plus a rider job when `dropoff` is given. Returns the code, or null when sold out.
 * The guarded UPDATE makes two people racing for the last unit safe: only one row change succeeds.
 */
export async function reserve(
	db: D1Database,
	userId: string,
	listingId: string,
	dropoff?: Dropoff,
): Promise<string | null> {
	const took = await db
		.prepare(`UPDATE listings SET qty = qty - 1 WHERE id = ? AND ${ON_SALE}`)
		.bind(listingId)
		.run();
	if (took.meta.changes !== 1) {
		return null;
	}
	for (let attempt = 0; attempt < 5; attempt++) {
		const code = pickupCode();
		try {
			const booking = db
				.prepare("INSERT INTO reservations (code, user_id, listing_id, method) VALUES (?, ?, ?, ?)")
				.bind(code, userId, listingId, dropoff ? "delivery" : "pickup");
			const job =
				dropoff &&
				db
					.prepare(
						"INSERT INTO deliveries (code, place, note, lat, lng, fee, rider_share) VALUES (?, ?, ?, ?, ?, ?, ?)",
					)
					.bind(
						code,
						dropoff.place,
						dropoff.note ?? "",
						dropoff.lat ?? null,
						dropoff.lng ?? null,
						DELIVERY_FEE,
						RIDER_SHARE,
					);
			await db.batch(job ? [booking, job] : [booking]);
			return code;
		} catch (error) {
			if (!String(error).includes("UNIQUE")) {
				await db.prepare("UPDATE listings SET qty = qty + 1 WHERE id = ?").bind(listingId).run();
				throw error;
			}
		}
	}
	await db.prepare("UPDATE listings SET qty = qty + 1 WHERE id = ?").bind(listingId).run();
	throw new Error("could not allocate a pickup code");
}

export async function myReservations(db: D1Database, userId: string): Promise<Array<Reservation>> {
	const { results } = await db
		.prepare(
			`SELECT l.*, r.code, r.status, r.method FROM reservations r JOIN listings l ON l.id = r.listing_id
			 WHERE r.user_id = ? AND r.status = 'reserved' ORDER BY r.created_at DESC LIMIT 10`,
		)
		.bind(userId)
		.all<Reservation>();
	return results;
}

export type CancelResult = "ok" | "rider_on_the_way" | "not_found";

/** Cancels the user's own reservation and returns the stock, unless a rider took the job recently. */
export async function cancel(db: D1Database, userId: string, code: string): Promise<CancelResult> {
	const mine = await db
		.prepare(
			"SELECT method FROM reservations WHERE code = ? AND user_id = ? AND status = 'reserved'",
		)
		.bind(code, userId)
		.first<{ method: Method }>();
	if (!mine) {
		return "not_found";
	}
	if (mine.method === "delivery") {
		// Whoever changes 'waiting' first wins, so a rider cannot accept a cancelled job.
		const job = await db
			.prepare(
				`UPDATE deliveries SET status = 'cancelled' WHERE code = ? AND (status = 'waiting'
				 OR (status = 'accepted' AND accepted_at <= datetime('now', ?)))`,
			)
			.bind(code, `-${RIDER_TIMEOUT_HOURS} hours`)
			.run();
		if (job.meta.changes !== 1) {
			return "rider_on_the_way";
		}
	}
	const row = await db
		.prepare(
			"UPDATE reservations SET status = 'cancelled' WHERE code = ? AND user_id = ? AND status = 'reserved' RETURNING listing_id",
		)
		.bind(code, userId)
		.first<{ listing_id: string }>();
	if (!row) {
		return "not_found";
	}
	await db.prepare("UPDATE listings SET qty = qty + 1 WHERE id = ?").bind(row.listing_id).run();
	return "ok";
}

export async function follow(db: D1Database, userId: string, shop: string): Promise<void> {
	await db
		.prepare("INSERT OR IGNORE INTO follows (user_id, shop) VALUES (?, ?)")
		.bind(userId, shop)
		.run();
}

export async function unfollow(db: D1Database, userId: string, shop: string): Promise<void> {
	await db.prepare("DELETE FROM follows WHERE user_id = ? AND shop = ?").bind(userId, shop).run();
}

export async function followedShops(db: D1Database, userId: string): Promise<Array<string>> {
	const { results } = await db
		.prepare("SELECT shop FROM follows WHERE user_id = ? ORDER BY created_at")
		.bind(userId)
		.all<{ shop: string }>();
	return results.map((r) => r.shop);
}

export async function listingsForShops(
	db: D1Database,
	shops: Array<string>,
): Promise<Array<Listing>> {
	if (!shops.length) {
		return [];
	}
	const marks = shops.map(() => "?").join(",");
	const { results } = await db
		.prepare(
			`SELECT * FROM listings WHERE shop IN (${marks}) AND show_name = 1 AND ${ON_SALE} ORDER BY pick_from LIMIT 10`,
		)
		.bind(...shops)
		.all<Listing>();
	return results;
}

export async function followersOf(db: D1Database, shop: string): Promise<Array<string>> {
	const { results } = await db
		.prepare("SELECT user_id FROM follows WHERE shop = ?")
		.bind(shop)
		.all<{ user_id: string }>();
	return results.map((r) => r.user_id);
}

export type NewListing = Omit<Listing, "id"> & { posted_by?: string };

export async function addListing(db: D1Database, l: NewListing): Promise<Listing> {
	const id = `l${crypto.randomUUID().slice(0, 13)}`;
	await db
		.prepare(
			`INSERT INTO listings (id, shop, area, cat, img, title, descr, orig, price, qty, pick_from, pick_to, lat, lng, show_name, posted_by)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.bind(
			id,
			l.shop,
			l.area,
			l.cat,
			l.img,
			l.title,
			l.descr,
			l.orig,
			l.price,
			l.qty,
			l.pick_from,
			l.pick_to,
			l.lat,
			l.lng,
			l.show_name,
			l.posted_by ?? null,
		)
		.run();
	return { id, ...l };
}

// ---------- users and drafts ----------

export type Mode = "customer" | "shop" | "rider";
export type User = {
	user_id: string;
	mode: Mode;
	shop_id: string | null;
	licence_at: string | null;
};

export async function getUser(db: D1Database, userId: string): Promise<User> {
	const row = await db.prepare("SELECT * FROM users WHERE user_id = ?").bind(userId).first<User>();
	return row ?? { user_id: userId, mode: "customer", shop_id: null, licence_at: null };
}

export async function setMode(db: D1Database, userId: string, mode: Mode): Promise<void> {
	await db
		.prepare(
			"INSERT INTO users (user_id, mode) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET mode = excluded.mode",
		)
		.bind(userId, mode)
		.run();
}

export async function setShop(db: D1Database, userId: string, shopId: string): Promise<void> {
	await db
		.prepare(
			"INSERT INTO users (user_id, mode, shop_id) VALUES (?, 'shop', ?) ON CONFLICT (user_id) DO UPDATE SET mode = 'shop', shop_id = excluded.shop_id",
		)
		.bind(userId, shopId)
		.run();
}

export async function confirmLicence(db: D1Database, userId: string): Promise<void> {
	await db
		.prepare(
			"INSERT INTO users (user_id, mode, licence_at) VALUES (?, 'rider', datetime('now')) ON CONFLICT (user_id) DO UPDATE SET mode = 'rider', licence_at = excluded.licence_at",
		)
		.bind(userId)
		.run();
}

export async function demoShops(db: D1Database): Promise<Array<Listing>> {
	const { results } = await db
		.prepare("SELECT * FROM listings WHERE demo = 1 AND active = 1 ORDER BY id")
		.all<Listing>();
	return results;
}

export const getDemoShop = (db: D1Database, id: string) =>
	db
		.prepare("SELECT * FROM listings WHERE id = ? AND demo = 1 AND active = 1")
		.bind(id)
		.first<Listing>();

export type DraftKind = "post" | "donate" | "drop";
export type DraftData = {
	listing?: string;
	qty?: number;
	price?: number;
	from?: string;
	to?: string;
	show?: boolean;
	place?: string;
	note?: string;
	lat?: number;
	lng?: number;
};

export async function saveDraft(
	db: D1Database,
	userId: string,
	kind: DraftKind,
	data: DraftData,
): Promise<void> {
	await db
		.prepare("INSERT OR REPLACE INTO drafts (user_id, kind, data) VALUES (?, ?, ?)")
		.bind(userId, kind, JSON.stringify(data))
		.run();
}

/** The user's open draft of this kind. Drafts go stale after 30 minutes. */
export async function getDraft(
	db: D1Database,
	userId: string,
	kind: DraftKind,
): Promise<DraftData | null> {
	const row = await db
		.prepare(
			"SELECT data FROM drafts WHERE user_id = ? AND kind = ? AND updated_at > datetime('now', '-30 minutes')",
		)
		.bind(userId, kind)
		.first<{ data: string }>();
	if (!row) {
		return null;
	}
	const raw: unknown = JSON.parse(row.data);
	const fields = new Map<string, unknown>(
		typeof raw === "object" && raw !== null ? Object.entries(raw) : [],
	);
	const str = (k: string) => {
		const v = fields.get(k);
		return typeof v === "string" ? v : undefined;
	};
	const num = (k: string) => {
		const v = fields.get(k);
		return typeof v === "number" ? v : undefined;
	};
	return {
		listing: str("listing"),
		qty: num("qty"),
		price: num("price"),
		from: str("from"),
		to: str("to"),
		show: fields.get("show") !== false,
		place: str("place"),
		note: str("note"),
		lat: num("lat"),
		lng: num("lng"),
	};
}

/** Closes the draft. False when it was already closed, so a double tap acts once. */
export async function closeDraft(
	db: D1Database,
	userId: string,
	kind: DraftKind,
): Promise<boolean> {
	const r = await db
		.prepare("DELETE FROM drafts WHERE user_id = ? AND kind = ?")
		.bind(userId, kind)
		.run();
	return r.meta.changes === 1;
}

// ---------- shop ----------

export async function postsToday(
	db: D1Database,
	userId: string,
	shop: string,
): Promise<{ mine: number; named: number }> {
	const row = await db
		.prepare(
			`SELECT COALESCE(SUM(posted_by = ?), 0) AS mine, COALESCE(SUM(shop = ? AND show_name = 1), 0) AS named
			 FROM listings WHERE posted_by IS NOT NULL AND ${isToday("created_at")}`,
		)
		.bind(userId, shop)
		.first<{ mine: number; named: number }>();
	return row ?? { mine: 0, named: 0 };
}

/** Boxes this user posted for the shop today that nobody has booked yet. */
export async function unsoldToday(db: D1Database, userId: string, shop: string): Promise<number> {
	const row = await db
		.prepare(
			`SELECT COALESCE(SUM(qty), 0) AS n FROM listings WHERE posted_by = ? AND shop = ? AND ${ON_SALE}`,
		)
		.bind(userId, shop)
		.first<{ n: number }>();
	return row?.n ?? 0;
}

/** Stops selling those boxes. Existing bookings are untouched. */
export async function stopSelling(db: D1Database, userId: string, shop: string): Promise<void> {
	await db
		.prepare(
			`UPDATE listings SET closed = 1 WHERE posted_by = ? AND shop = ? AND ${isToday("created_at")}`,
		)
		.bind(userId, shop)
		.run();
}

export type PickupResult = "ok" | "delivery" | "not_found";

/** The shop hands over a box after checking the customer's code. */
export async function handOver(db: D1Database, shop: string, code: string): Promise<PickupResult> {
	const row = await db
		.prepare(
			`SELECT r.method FROM reservations r JOIN listings l ON l.id = r.listing_id
			 WHERE r.code = ? AND l.shop = ? AND r.status = 'reserved'`,
		)
		.bind(code, shop)
		.first<{ method: Method }>();
	if (!row) {
		return "not_found";
	}
	if (row.method === "delivery") {
		return "delivery";
	}
	const r = await db
		.prepare("UPDATE reservations SET status = 'picked_up' WHERE code = ? AND status = 'reserved'")
		.bind(code)
		.run();
	return r.meta.changes === 1 ? "ok" : "not_found";
}

export async function donationsToday(db: D1Database, userId: string): Promise<number> {
	const n = await db
		.prepare(`SELECT COUNT(*) AS n FROM donations WHERE user_id = ? AND ${isToday("created_at")}`)
		.bind(userId)
		.first<number>("n");
	return n ?? 0;
}

/** Status of a delivery that starts at this shop, so the shop can check a rider's job number. */
export const shopJob = (db: D1Database, shop: string, id: number) =>
	db.prepare(`${JOB} WHERE d.id = ? AND l.shop = ?`).bind(id, shop).first<Job>();

export async function donate(
	db: D1Database,
	userId: string,
	shop: string,
	qty: number,
	point: string,
): Promise<void> {
	await db
		.prepare("INSERT INTO donations (shop, user_id, qty, point) VALUES (?, ?, ?, ?)")
		.bind(shop, userId, qty, point)
		.run();
}

export type ShopDay = {
	sold: number;
	sales: number;
	waiting: number;
	delivery: number;
	donated: number;
};

export async function shopToday(db: D1Database, shop: string): Promise<ShopDay> {
	const row = await db
		.prepare(
			`SELECT COUNT(*) AS sold, COALESCE(SUM(l.price), 0) AS sales,
			 COALESCE(SUM(r.status = 'reserved'), 0) AS waiting,
			 COALESCE(SUM(r.method = 'delivery'), 0) AS delivery,
			 (SELECT COALESCE(SUM(qty), 0) FROM donations WHERE shop = ?1 AND ${isToday("created_at")}) AS donated
			 FROM reservations r JOIN listings l ON l.id = r.listing_id
			 WHERE l.shop = ?1 AND r.status != 'cancelled' AND ${isToday("r.created_at")}`,
		)
		.bind(shop)
		.first<ShopDay>();
	return row ?? { sold: 0, sales: 0, waiting: 0, delivery: 0, donated: 0 };
}

// ---------- rider ----------

export type Job = {
	id: number;
	code: string;
	place: string;
	note: string;
	lat: number | null;
	lng: number | null;
	fee: number;
	rider_share: number;
	status: string;
	customer: string;
	shop: string;
	area: string;
	shop_lat: number;
	shop_lng: number;
	pick_from: string;
	pick_to: string;
	show_name: number;
};

const JOB = `SELECT d.id, d.code, d.place, d.note, d.lat, d.lng, d.fee, d.rider_share, d.status, r.user_id AS customer,
	l.shop, l.area, l.lat AS shop_lat, l.lng AS shop_lng, l.pick_from, l.pick_to, l.show_name
	FROM deliveries d JOIN reservations r ON r.code = d.code JOIN listings l ON l.id = r.listing_id`;

export async function openJobs(db: D1Database): Promise<Array<Job>> {
	const { results } = await db
		.prepare(
			`${JOB} WHERE d.status = 'waiting' AND ${isToday("d.created_at")} ORDER BY l.pick_from LIMIT 10`,
		)
		.all<Job>();
	return results;
}

export const activeJob = (db: D1Database, riderId: string) =>
	db.prepare(`${JOB} WHERE d.status = 'accepted' AND d.rider_id = ?`).bind(riderId).first<Job>();

/** Takes a waiting job. Null when someone else got it first or the rider already has one. */
export async function acceptJob(db: D1Database, riderId: string, id: number): Promise<Job | null> {
	const r = await db
		.prepare(
			`UPDATE deliveries SET status = 'accepted', rider_id = ?1, accepted_at = datetime('now') WHERE id = ?2 AND status = 'waiting'
			 AND NOT EXISTS (SELECT 1 FROM deliveries WHERE rider_id = ?1 AND status = 'accepted')`,
		)
		.bind(riderId, id)
		.run();
	return r.meta.changes === 1 ? activeJob(db, riderId) : null;
}

/** Puts the rider's job back on the board. */
export async function returnJob(
	db: D1Database,
	riderId: string,
	id: number,
): Promise<{ customer: string } | null> {
	return db
		.prepare(
			`UPDATE deliveries SET status = 'waiting', rider_id = NULL, accepted_at = NULL
			 WHERE id = ? AND rider_id = ? AND status = 'accepted'
			 RETURNING (SELECT user_id FROM reservations WHERE code = deliveries.code) AS customer`,
		)
		.bind(id, riderId)
		.first<{ customer: string }>();
}

/** The customer gives the rider the code on arrival, which closes the job and the reservation. */
export async function completeJob(
	db: D1Database,
	riderId: string,
	code: string,
): Promise<number | null> {
	const [done] = await db.batch<{ rider_share: number }>([
		db
			.prepare(
				`UPDATE deliveries SET status = 'delivered', delivered_at = datetime('now')
				 WHERE code = ? AND rider_id = ? AND status = 'accepted' RETURNING rider_share`,
			)
			.bind(code, riderId),
		db
			.prepare(
				`UPDATE reservations SET status = 'picked_up' WHERE code = ?1 AND status = 'reserved'
				 AND EXISTS (SELECT 1 FROM deliveries WHERE code = ?1 AND rider_id = ?2 AND status = 'delivered')`,
			)
			.bind(code, riderId),
	]);
	return done.results[0]?.rider_share ?? null;
}

export async function riderIncome(
	db: D1Database,
	riderId: string,
): Promise<{ jobs: number; today: number; total: number }> {
	const row = await db
		.prepare(
			`SELECT COUNT(*) AS jobs, COALESCE(SUM(rider_share), 0) AS total,
			 COALESCE(SUM(CASE WHEN ${isToday("delivered_at")} THEN rider_share END), 0) AS today
			 FROM deliveries WHERE rider_id = ? AND status = 'delivered'`,
		)
		.bind(riderId)
		.first<{ jobs: number; today: number; total: number }>();
	return row ?? { jobs: 0, today: 0, total: 0 };
}

// ---------- public dashboard ----------

export type DayStats = {
	date: string;
	sold: number;
	received: number;
	sales: number;
	pickup: number;
	delivery: number;
	donated: number;
	rider_income: number;
	named: number;
	hidden: number;
};

/** Totals per Bangkok day, oldest first. Aggregates only: no shop, customer or rider can be read from it. */
export async function dailyStats(db: D1Database, days: number): Promise<Array<DayStats>> {
	const { results } = await db
		.prepare(
			`WITH RECURSIVE day (date, n) AS (
				SELECT date('now', '+7 hours'), 1
				UNION ALL SELECT date(date, '-1 day'), n + 1 FROM day WHERE n < ?
			),
			orders AS (
				SELECT date(r.created_at, '+7 hours') AS date, COUNT(*) AS sold,
					SUM(r.status = 'picked_up') AS received, SUM(l.price) AS sales,
					SUM(r.method = 'pickup') AS pickup, SUM(r.method = 'delivery') AS delivery,
					SUM(l.show_name = 1) AS named, SUM(l.show_name = 0) AS hidden
				FROM reservations r JOIN listings l ON l.id = r.listing_id
				WHERE r.status != 'cancelled' AND l.active = 1 GROUP BY 1
			),
			given AS (SELECT date(created_at, '+7 hours') AS date, SUM(qty) AS donated FROM donations GROUP BY 1),
			riders AS (
				SELECT date(delivered_at, '+7 hours') AS date, SUM(rider_share) AS income
				FROM deliveries WHERE status = 'delivered' GROUP BY 1
			)
			SELECT day.date, COALESCE(sold, 0) AS sold, COALESCE(received, 0) AS received,
				COALESCE(sales, 0) AS sales, COALESCE(pickup, 0) AS pickup, COALESCE(delivery, 0) AS delivery,
				COALESCE(donated, 0) AS donated, COALESCE(income, 0) AS rider_income,
				COALESCE(named, 0) AS named, COALESCE(hidden, 0) AS hidden
			FROM day LEFT JOIN orders USING (date) LEFT JOIN given USING (date) LEFT JOIN riders USING (date)
			ORDER BY day.date`,
		)
		.bind(days)
		.all<DayStats>();
	return results;
}
