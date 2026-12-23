import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { handleEvent } from "../src/bot.ts";
import * as db from "../src/db.ts";
import { verifySignature } from "../src/line.ts";

const DB = env.DB;
const ctx = { db: DB, base: "https://bot.example" };
const USER = "U_test_user";

async function sign(secret: string, body: string): Promise<string> {
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
	return btoa(String.fromCharCode(...new Uint8Array(mac)));
}

const text = (t: string) => ({
	type: "message",
	replyToken: "r",
	source: { type: "user", userId: USER },
	message: { type: "text", text: t },
});
const pb = (data: string) => ({
	type: "postback",
	replyToken: "r",
	source: { type: "user", userId: USER },
	postback: { data },
});

let sent: Array<{ url: string; body: unknown }> = [];
beforeEach(() => {
	sent = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			sent.push({ url, body: JSON.parse(String(init?.body ?? "null")) });
			return new Response("{}");
		}),
	);
});
afterEach(() => vi.unstubAllGlobals());

describe("signature", () => {
	it("accepts a correct signature and rejects others", async () => {
		const body = '{"events":[]}';
		expect(await verifySignature("s", body, await sign("s", body))).toBe(true);
		expect(await verifySignature("s", body, await sign("other", body))).toBe(false);
		expect(await verifySignature("s", body, null)).toBe(false);
		expect(await verifySignature("s", body, "not base64!!")).toBe(false);
	});
});

describe("webhook route", () => {
	it("rejects an unsigned request", async () => {
		const res = await exports.default.fetch("https://bot.example/webhook", {
			method: "POST",
			body: '{"events":[]}',
		});
		expect(res.status).toBe(401);
	});

	it("replies to a signed text event through the LINE reply API", async () => {
		const body = JSON.stringify({ events: [text("อารีย์")] });
		const c = createExecutionContext();
		const res = await exports.default.fetch(
			new Request("https://bot.example/webhook", {
				method: "POST",
				body,
				headers: { "x-line-signature": await sign("test-secret", body) },
			}),
		);
		await waitOnExecutionContext(c);
		expect(res.status).toBe(200);
		await vi.waitFor(() => expect(sent.length).toBe(1));
		expect(sent[0].url).toBe("https://api.line.me/v2/bot/message/reply");
		const msg = (
			sent[0].body as { messages: Array<{ type: string; contents: { contents: Array<unknown> } }> }
		).messages[0];
		expect(msg.type).toBe("flex");
		expect(msg.contents.contents).toHaveLength(2); // two Ari shops in the seed
	});
});

describe("search", () => {
	it("offers areas and location for 'ใกล้ฉัน'", async () => {
		const [m] = await handleEvent(ctx, text("ใกล้ฉัน"));
		expect(JSON.stringify(m)).toContain('"type":"location"');
	});

	it("sorts by distance for a shared location", async () => {
		const ls = await db.nearest(DB, 13.989, 100.617); // Rangsit
		expect(ls[0].area).toBe("รังสิต");
		expect(ls[0].km).toBeLessThan(1);
	});
});

describe("reservations", () => {
	it("takes stock, gives a code, and cancelling returns it", async () => {
		const before = (await db.getListing(DB, "s1"))!.qty;
		const [m] = await handleEvent(ctx, pb("a=reserve&id=s1"));
		const code = String(m.altText).match(/[A-Z0-9]{4}$/)![0];
		expect((await db.getListing(DB, "s1"))!.qty).toBe(before - 1);
		expect((await db.myReservations(DB, USER)).map((r) => r.code)).toContain(code);

		expect(await db.cancel(DB, USER, code)).toBe(true);
		expect(await db.cancel(DB, USER, code)).toBe(false);
		expect((await db.getListing(DB, "s1"))!.qty).toBe(before);
	});

	it("never sells more than the stock", async () => {
		// s7 has 1 left; three people tap at once.
		const codes = await Promise.all([1, 2, 3].map((i) => db.reserve(DB, `U${i}`, "s7")));
		expect(codes.filter(Boolean)).toHaveLength(1);
		expect((await db.getListing(DB, "s7"))!.qty).toBe(0);
	});

	it("will not cancel someone else's reservation", async () => {
		const code = (await db.reserve(DB, "U_owner", "s8"))!;
		expect(await db.cancel(DB, "U_stranger", code)).toBe(false);
	});
});

describe("follow and notify", () => {
	it("pushes a new listing to the shop's followers", async () => {
		await handleEvent(ctx, pb(`a=follow&shop=${encodeURIComponent("แป้งนุ่ม")}`));
		expect(await db.followedShops(DB, USER)).toContain("แป้งนุ่ม");

		const c = createExecutionContext();
		const res = await exports.default.fetch(
			new Request("https://bot.example/api/listings", {
				method: "POST",
				headers: { authorization: "Bearer test-admin", "content-type": "application/json" },
				body: JSON.stringify({
					shop: "แป้งนุ่ม",
					area: "รังสิต",
					cat: "bakery",
					desc: "มักมีปังเนยสด",
					orig: 120,
					price: 49,
					qty: 3,
					from: "20:00",
					to: "21:00",
					lat: 13.989,
					lng: 100.617,
					img: "cakes",
				}),
			}),
		);
		await waitOnExecutionContext(c);
		expect(res.status).toBe(201);
		const out = (await res.json()) as { notified: number; listing: { title: string } };
		expect(out.notified).toBe(1);
		expect(out.listing.title).toBe("Surprise Box"); // shops list boxes, not single items
		await vi.waitFor(() =>
			expect(sent.some((s) => s.url.endsWith("/message/multicast"))).toBe(true),
		);
		expect(
			(sent.find((s) => s.url.endsWith("/multicast"))!.body as { to: Array<string> }).to,
		).toEqual([USER]);
	});

	it("refuses /api/listings without the admin key", async () => {
		const res = await exports.default.fetch("https://bot.example/api/listings", {
			method: "POST",
			body: "{}",
		});
		expect(res.status).toBe(401);
	});
});

describe("surprise box", () => {
	it("sells every seeded listing as a Surprise Box", async () => {
		const { results } = await DB.prepare("SELECT DISTINCT title FROM listings").all<{
			title: string;
		}>();
		expect(results.map((r) => r.title)).toEqual(["Surprise Box"]);
	});

	it("shows one button per card, with follow beside the shop name", async () => {
		const [m] = await handleEvent(ctx, text("อารีย์"));
		const card = JSON.stringify(m);
		expect(card.match(/"type":"button"/g)).toHaveLength(2); // one "จองเลย" per card, two cards
		expect(card).toContain("a=follow");
		expect(card).toContain("Surprise Box");
	});

	it("offers to follow the shop after booking", async () => {
		const [m] = await handleEvent(ctx, pb("a=reserve&id=s2"));
		expect(JSON.stringify(m.quickReply)).toContain("a=follow");
	});

	it("explains why the box cannot be chosen", async () => {
		const [m] = await handleEvent(ctx, text("Surprise Box คืออะไร"));
		expect(String(m.text)).toContain("เลือกชิ้นเองไม่ได้");
	});
});

describe("faq", () => {
	it("never promises a fixed discount", async () => {
		for (const q of ["สวัสดี", "Surprise Box คืออะไร", "เก็บตกคืออะไร", "ร้านลดกี่เปอร์เซ็นต์", "วิธีใช้"]) {
			const [m] = await handleEvent(ctx, text(q));
			expect(String(m.text)).toContain("ปกติ");
			expect(String(m.text)).not.toContain("%");
		}
		const [cards] = await handleEvent(ctx, text("อารีย์"));
		expect(JSON.stringify(cards)).toContain("ราคาลด");
		expect(JSON.stringify(cards)).not.toMatch(/-\d+%/);
	});

	it("explains the shop and customer flows separately", async () => {
		const [m] = await handleEvent(ctx, text("วิธีใช้"));
		expect(String(m.text)).toContain("Flow ของลูกค้า");
		expect(String(m.text)).toContain("Flow ของร้านค้า");
	});

	it("answers SDG questions", async () => {
		const [m] = await handleEvent(ctx, text("เก็บตกเกี่ยวกับ SDG ยังไง"));
		expect(String(m.text)).toContain("SDG 12");
	});
});
