/* D1 queries. */

export type Listing = {
	id: string;
	shop: string;
	area: string;
	cat: "bakery" | "cafe" | "dessert";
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
};

export type Reservation = Listing & { code: string; status: string };

export const AREAS = ["อารีย์", "สามย่าน", "รังสิต", "บางรัก"];

export async function listingsInArea(db: D1Database, area: string): Promise<Array<Listing>> {
	const { results } = await db
		.prepare("SELECT * FROM listings WHERE area = ? AND qty > 0 ORDER BY pick_from LIMIT 10")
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

export async function nearest(
	db: D1Database,
	lat: number,
	lng: number,
): Promise<Array<Listing & { km: number }>> {
	const { results } = await db.prepare("SELECT * FROM listings WHERE qty > 0").all<Listing>();
	return results
		.map((l) => ({ ...l, km: distanceKm(lat, lng, l.lat, l.lng) }))
		.sort((a, b) => a.km - b.km)
		.slice(0, 10);
}

export const getListing = (db: D1Database, id: string) =>
	db.prepare("SELECT * FROM listings WHERE id = ?").bind(id).first<Listing>();

// No 0/O, 1/I/L, so codes read cleanly at the counter.
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function pickupCode(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(4));
	return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
}

/**
 * Takes one unit of stock and records the reservation. Returns the code, or null when sold out.
 * The guarded UPDATE makes two people racing for the last unit safe: only one row change succeeds.
 */
export async function reserve(
	db: D1Database,
	userId: string,
	listingId: string,
): Promise<string | null> {
	const took = await db
		.prepare("UPDATE listings SET qty = qty - 1 WHERE id = ? AND qty > 0")
		.bind(listingId)
		.run();
	if (took.meta.changes !== 1) {
		return null;
	}
	for (let attempt = 0; attempt < 5; attempt++) {
		const code = pickupCode();
		try {
			await db
				.prepare("INSERT INTO reservations (code, user_id, listing_id) VALUES (?, ?, ?)")
				.bind(code, userId, listingId)
				.run();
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
			`SELECT l.*, r.code, r.status FROM reservations r JOIN listings l ON l.id = r.listing_id
			 WHERE r.user_id = ? AND r.status = 'reserved' ORDER BY r.created_at DESC LIMIT 10`,
		)
		.bind(userId)
		.all<Reservation>();
	return results;
}

/** Cancels the user's own reservation and returns the stock. */
export async function cancel(db: D1Database, userId: string, code: string): Promise<boolean> {
	const row = await db
		.prepare(
			"UPDATE reservations SET status = 'cancelled' WHERE code = ? AND user_id = ? AND status = 'reserved' RETURNING listing_id",
		)
		.bind(code, userId)
		.first<{ listing_id: string }>();
	if (!row) {
		return false;
	}
	await db.prepare("UPDATE listings SET qty = qty + 1 WHERE id = ?").bind(row.listing_id).run();
	return true;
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
			`SELECT * FROM listings WHERE shop IN (${marks}) AND qty > 0 ORDER BY pick_from LIMIT 10`,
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

export type NewListing = Omit<Listing, "id">;

export async function addListing(db: D1Database, l: NewListing): Promise<Listing> {
	const id = `l${Date.now().toString(36)}${pickupCode().toLowerCase()}`;
	await db
		.prepare(
			`INSERT INTO listings (id, shop, area, cat, img, title, descr, orig, price, qty, pick_from, pick_to, lat, lng)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
		)
		.run();
	return { id, ...l };
}
