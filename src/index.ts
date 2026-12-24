/* KepTok LINE bot. Routes:
 *   POST /webhook        LINE Messaging API webhook (signature checked)
 *   POST /api/listings   a shop posts new stock; followers get a LINE push (Bearer ADMIN_KEY)
 *   GET  /api/stats      public totals for the website dashboard (aggregates only)
 *   GET  /health
 *   GET  /img/*          card photos, served as static assets from public/
 */
import { env } from "cloudflare:workers";
import { handleEvent } from "./bot.ts";
import type { Ctx } from "./bot.ts";
import { AREAS } from "./config.ts";
import { addListing, dailyStats, followersOf } from "./db.ts";
import { listingCarousel } from "./flex.ts";
import { linkMenu, MENU_ALIAS, multicast, reply, verifySignature } from "./line.ts";
import type { LineEvent } from "./line.ts";

const json = (data: unknown, status = 200) => Response.json(data, { status });

const isObject = (v: unknown): v is object => typeof v === "object" && v !== null;

function isEvent(v: unknown): v is LineEvent {
	return isObject(v) && "type" in v && typeof v.type === "string";
}

/** Parses a webhook body, keeping only well-formed events. Returns null for malformed JSON. */
function parseEvents(body: string): Array<LineEvent> | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return null;
	}
	if (!isObject(parsed) || !("events" in parsed) || !Array.isArray(parsed.events)) {
		return null;
	}
	const raw: Array<unknown> = parsed.events;
	return raw.filter((e) => isEvent(e));
}

async function webhook(request: Request, ctx: ExecutionContext): Promise<Response> {
	const body = await request.text();
	if (
		!(await verifySignature(env.LINE_CHANNEL_SECRET, body, request.headers.get("x-line-signature")))
	) {
		return json({ error: "bad signature" }, 401);
	}
	const events = parseEvents(body);
	if (!events) {
		return json({ error: "bad json" }, 400);
	}
	const token = env.LINE_CHANNEL_ACCESS_TOKEN;
	const bot: Ctx = {
		db: env.DB,
		base: new URL(request.url).origin,
		notify: (to, messages) => multicast(token, to, messages),
		showMenu: (userId, mode) => linkMenu(token, userId, MENU_ALIAS[mode]),
	};
	// Answer LINE at once; do the work after the response.
	ctx.waitUntil(
		Promise.all(
			events.map(async (ev) => {
				try {
					const messages = await handleEvent(bot, ev);
					if (messages.length && ev.replyToken) {
						await reply(token, ev.replyToken, messages);
					}
				} catch (error) {
					console.error("event failed", ev.type, error);
				}
			}),
		),
	);
	return json({ ok: true });
}

const str = (v: unknown, max: number) =>
	typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const int = (v: unknown, min: number, max: number) =>
	typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
const hhmm = (v: unknown) =>
	typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null;

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
	const enc = new TextEncoder();
	const [x, y] = await Promise.all([
		crypto.subtle.digest("SHA-256", enc.encode(a)),
		crypto.subtle.digest("SHA-256", enc.encode(b)),
	]);
	return crypto.subtle.timingSafeEqual(x, y);
}

async function postListing(request: Request, ctx: ExecutionContext): Promise<Response> {
	const auth = request.headers.get("authorization") ?? "";
	if (!env.ADMIN_KEY || !(await constantTimeEqual(auth, `Bearer ${env.ADMIN_KEY}`))) {
		return json({ error: "unauthorized" }, 401);
	}
	let parsed: unknown;
	try {
		parsed = await request.json();
	} catch {
		return json({ error: "bad json" }, 400);
	}
	if (!isObject(parsed)) {
		return json({ error: "body must be a JSON object" }, 400);
	}
	const fields = new Map<string, unknown>(Object.entries(parsed));
	const b = {
		shop: fields.get("shop"),
		area: fields.get("area"),
		cat: fields.get("cat"),
		title: fields.get("title"),
		desc: fields.get("desc"),
		img: fields.get("img"),
		orig: fields.get("orig"),
		price: fields.get("price"),
		qty: fields.get("qty"),
		from: fields.get("from"),
		to: fields.get("to"),
		lat: fields.get("lat"),
		lng: fields.get("lng"),
		showName: fields.get("show_name"),
	};
	const shop = str(b.shop, 40);
	const area = typeof b.area === "string" && AREAS.includes(b.area) ? b.area : null;
	const cat =
		b.cat === "food" || b.cat === "bakery" || b.cat === "cafe" || b.cat === "dessert"
			? b.cat
			: null;
	// Every listing is a Surprise Box; a shop may still name its box.
	const title = str(b.title, 50) ?? "Surprise Box";
	const orig = int(b.orig, 20, 100_000);
	const price = int(b.price, 1, 100_000);
	const qty = int(b.qty, 1, 50);
	const from = hhmm(b.from);
	const to = hhmm(b.to);
	const lat = typeof b.lat === "number" ? b.lat : null;
	const lng = typeof b.lng === "number" ? b.lng : null;
	if (
		!shop ||
		!area ||
		!cat ||
		!orig ||
		!price ||
		!qty ||
		!from ||
		!to ||
		lat === null ||
		lng === null
	) {
		return json(
			{
				error: `required: shop, area (one of ${AREAS.join("/")}), cat, orig (box value), price, qty (boxes), from, to, lat, lng; optional: title, img, show_name (false hides the shop)`,
			},
			400,
		);
	}
	if (to <= from) {
		return json({ error: "to must be after from" }, 400);
	}
	// A wrong guess here would name a shop that asked to stay hidden.
	const show = b.showName;
	if (show !== undefined && show !== true && show !== false && show !== 0 && show !== 1) {
		return json({ error: "show_name must be true or false" }, 400);
	}
	if (price >= orig) {
		return json({ error: "price must be below orig" }, 400);
	}
	const img = typeof b.img === "string" && /^[a-z0-9-]{1,40}$/.test(b.img) ? b.img : "bread-shop";

	const listing = await addListing(env.DB, {
		shop,
		area,
		cat,
		img,
		title,
		descr: str(b.desc, 140) ?? "",
		orig,
		price,
		qty,
		pick_from: from,
		pick_to: to,
		lat,
		lng,
		show_name: show === false || show === 0 ? 0 : 1,
	});

	// A push names the shop, so a hidden listing goes out silently.
	const followers = listing.show_name ? await followersOf(env.DB, shop) : [];
	const base = new URL(request.url).origin;
	if (followers.length) {
		ctx.waitUntil(
			multicast(env.LINE_CHANNEL_ACCESS_TOKEN, followers, [
				{ type: "text", text: `${shop} ลง Surprise Box แล้ว ${qty} กล่อง รับ ${from}-${to}` },
				listingCarousel(base, [listing], `${shop} ลง Surprise Box แล้ว`),
			]),
		);
	}
	return json({ listing, notified: followers.length }, 201);
}

const STATS_DAYS = 30;

/** Public, read by the KepTok website from another origin. */
async function stats(): Promise<Response> {
	const days = await dailyStats(env.DB, STATS_DAYS);
	return Response.json(
		{ updated_at: new Date().toISOString(), today: days.at(-1), days },
		{ headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=30" } },
	);
}

export default {
	async fetch(request, _env, ctx): Promise<Response> {
		const { pathname } = new URL(request.url);
		if (pathname === "/webhook" && request.method === "POST") {
			return webhook(request, ctx);
		}
		if (pathname === "/api/listings" && request.method === "POST") {
			return postListing(request, ctx);
		}
		if (pathname === "/api/stats" && request.method === "GET") {
			return stats();
		}
		if (pathname === "/health" || pathname === "/") {
			return json({ ok: true, service: "keptok-line-bot" });
		}
		return json({ error: "not found" }, 404);
	},
} satisfies ExportedHandler;
