import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { handleEvent } from "../src/bot.ts";
import type { Ctx } from "../src/bot.ts";
import * as db from "../src/db.ts";
import { linkMenu, multicast, verifySignature } from "../src/line.ts";

const DB = env.DB;
const ctx: Ctx = { db: DB, base: "https://bot.example" };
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
		const body = JSON.stringify({ events: [text("เชียงราก")] });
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
		const ls = await db.nearest(DB, 14.0725, 100.604); // on campus
		expect(ls[0].area).toBe("ใน มธ.");
		expect(ls[0].km).toBeLessThan(1);
	});
});

describe("reservations", () => {
	it("takes stock, gives a code, and cancelling returns it", async () => {
		const before = (await db.getListing(DB, "t1"))!.qty;
		const [m] = await handleEvent(ctx, pb("a=reserve&id=t1"));
		const code = String(m.altText).match(/[A-Z0-9]{4}$/)![0];
		expect((await db.getListing(DB, "t1"))!.qty).toBe(before - 1);
		expect((await db.myReservations(DB, USER)).map((r) => r.code)).toContain(code);

		expect(await db.cancel(DB, USER, code)).toBe("ok");
		expect(await db.cancel(DB, USER, code)).toBe("not_found");
		expect((await db.getListing(DB, "t1"))!.qty).toBe(before);
	});

	it("never sells more than the stock", async () => {
		// t7 has 1 left; three people tap at once.
		const codes = await Promise.all([1, 2, 3].map((i) => db.reserve(DB, `U${i}`, "t7")));
		expect(codes.filter(Boolean)).toHaveLength(1);
		expect((await db.getListing(DB, "t7"))!.qty).toBe(0);
	});

	it("will not cancel someone else's reservation", async () => {
		const code = (await db.reserve(DB, "U_owner", "t8"))!;
		expect(await db.cancel(DB, "U_stranger", code)).toBe("not_found");
	});
});

describe("follow and notify", () => {
	it("pushes a new listing to the shop's followers", async () => {
		await handleEvent(ctx, pb(`a=follow&shop=${encodeURIComponent("ขนมบ้านยาย")}`));
		expect(await db.followedShops(DB, USER)).toContain("ขนมบ้านยาย");

		const c = createExecutionContext();
		const res = await exports.default.fetch(
			new Request("https://bot.example/api/listings", {
				method: "POST",
				headers: { authorization: "Bearer test-admin", "content-type": "application/json" },
				body: JSON.stringify({
					shop: "ขนมบ้านยาย",
					area: "เชียงราก",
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
		const [m] = await handleEvent(ctx, text("เชียงราก"));
		const card = JSON.stringify(m);
		expect(card.match(/"type":"button"/g)).toHaveLength(
			(await db.listingsInArea(DB, "เชียงราก")).length, // one "จองเลย" per card
		);
		expect(card).toContain("a=follow");
		expect(card).toContain("Surprise Box");
	});

	it("offers to follow the shop after booking", async () => {
		const [m] = await handleEvent(ctx, pb("a=reserve&id=t3"));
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
		const [cards] = await handleEvent(ctx, text("เชียงราก"));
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

// ---------- pilot around Thammasat: hidden names, riders, donations ----------

const as = (userId: string) => ({
	text: (t: string, c: Ctx = ctx) =>
		handleEvent(c, { ...text(t), source: { type: "user", userId } }),
	tap: (data: string, c: Ctx = ctx) =>
		handleEvent(c, { ...pb(data), source: { type: "user", userId } }),
	locate: (latitude: number, longitude: number) =>
		handleEvent(ctx, {
			type: "message",
			source: { type: "user", userId },
			message: { type: "location", latitude, longitude },
		}),
});
const dump = (v: unknown) => JSON.stringify(v);
const codeOf = (ms: Awaited<ReturnType<typeof handleEvent>>) =>
	String(ms[0].altText).match(/[A-Z0-9]{4}$/)![0];
const at = (time: string) => ({ ...ctx, now: new Date(`2026-12-25T${time}:00+07:00`) });
const noon = { ...ctx, now: new Date("2026-12-25T05:00:00Z") };

async function postBox(user: string, shopId: string, show: boolean, c: Ctx = ctx) {
	const u = as(user);
	await u.tap(`a=shop&id=${shopId}`);
	const day = { ...c, now: noon.now };
	await u.text("ลงขาย", day);
	await u.text("3", day);
	await u.text("20", day);
	await u.tap("a=time&v=18:00-19:00", day);
	await u.tap(`a=name&v=${show ? 1 : 0}`, day);
	const out = await u.tap("a=publish", day);
	// Keep the box on sale whatever the real time is when the tests run.
	await DB.prepare("UPDATE listings SET pick_to = '24:00' WHERE posted_by = ?").bind(user).run();
	return out;
}
const lastPost = (user: string) =>
	DB.prepare("SELECT * FROM listings WHERE posted_by = ? ORDER BY rowid DESC")
		.bind(user)
		.first<db.Listing>();

describe("migration", () => {
	it("keeps old bookings, pointing at the same shop, and retires the old shops", async () => {
		const old = await DB.prepare("SELECT shop, active FROM listings WHERE id = 's1'").first();
		expect(old).toEqual({ shop: "บ้านอบอุ่น เบเกอรี่", active: 0 });
		expect(await db.reserve(DB, USER, "s1")).toBeNull();
	});
});

describe("modes", () => {
	it("switches between customer, shop and rider", async () => {
		const u = as("U_modes");
		const showMenu = vi.fn(async () => {});
		await u.text("โหมดร้านค้า", { ...ctx, showMenu });
		expect(showMenu).toHaveBeenCalledWith("U_modes", "shop");
		expect((await db.getUser(DB, "U_modes")).mode).toBe("shop");
		await u.tap("a=mode&m=rider");
		expect((await db.getUser(DB, "U_modes")).mode).toBe("rider");
		await u.text("โหมดลูกค้า");
		expect((await db.getUser(DB, "U_modes")).mode).toBe("customer");
	});

	it("still answers SDGs in shop mode instead of reading it as a code", async () => {
		await as("U_sdg").tap("a=shop&id=t1");
		expect(dump(await as("U_sdg").text("SDGs"))).toContain("SDG 12");
	});
});

describe("hidden shop name", () => {
	const NAME = "Dough & Co.";
	it("never reaches customers before they need it", async () => {
		await db.follow(DB, "U_fan", NAME);
		const notify = vi.fn(async () => {});
		await postBox("U_hide", "t6", false, { ...ctx, notify });
		expect(notify).not.toHaveBeenCalled();
		const l = (await lastPost("U_hide"))!;
		await DB.prepare("UPDATE listings SET qty = 0 WHERE id = 't6'").run(); // the named box, out of the way

		const seen = [
			await as("U_c").text("เชียงราก"),
			await as("U_c").locate(l.lat, l.lng),
			await as("U_fan")
				.text("ร้านโปรด")
				.then((ms) => ms.slice(1)),
			await as("U_c").tap(`a=ask&id=${l.id}`),
			await as("U_c").tap(`a=drop&id=${l.id}`),
			await as("U_c").tap("a=zone&v=0"),
			await as("U_c").text("หน้าหอสมุด"),
			await as("U_c").tap("a=deliver"),
			await as("U_c").text("การจองของฉัน"),
		];
		expect(dump(seen[0])).toContain("ร้านแถวเชียงราก");
		for (const part of [NAME, encodeURIComponent(NAME), "sourdough"]) {
			expect(dump(seen)).not.toContain(part);
		}
		// Picking up yourself reveals it after booking, not before.
		expect(dump(await as("U_c").tap(`a=reserve&id=${l.id}`))).toContain(NAME);
	});

	it("tells followers once a day when the name is shown", async () => {
		await db.follow(DB, "U_fan2", "Kanom Pang House");
		const notify = vi.fn(async () => {});
		await postBox("U_show", "t8", true, { ...ctx, notify });
		await postBox("U_show", "t8", true, { ...ctx, notify });
		expect(notify).toHaveBeenCalledTimes(1);
	});
});

describe("shop mode", () => {
	it("rejects a price at or above the normal price", async () => {
		const u = as("U_price");
		await u.tap("a=shop&id=t1"); // orig 70
		await u.text("ลงขาย", noon);
		await u.text("2", noon);
		expect(dump(await u.text("70", noon))).toContain("ต่ำกว่าราคาปกติ");
		expect(dump(await u.text("30", noon))).toContain("ช่วงไหน");
	});

	it("publishes once on a double tap", async () => {
		const u = as("U_double");
		await postBox("U_double", "t1", true);
		await u.tap("a=publish");
		const n = await DB.prepare(
			"SELECT COUNT(*) AS n FROM listings WHERE posted_by = 'U_double'",
		).first("n");
		expect(n).toBe(1);
	});

	it("checks pickup codes for its own shop only", async () => {
		const code = (await db.reserve(DB, "U_buyer", "t3"))!;
		await as("U_other").tap("a=shop&id=t1");
		expect(dump(await as("U_other").text(code))).toContain("ไม่พบรหัส");
		await as("U_own").tap("a=shop&id=t3");
		expect(dump(await as("U_own").text(code.toLowerCase()))).toContain("ถูกต้อง");
		expect(dump(await as("U_own").text(code))).toContain("ไม่พบรหัส"); // used
	});

	it("records donations, and closes them at the cutoff", async () => {
		const u = as("U_give");
		await u.tap("a=shop&id=t5");
		await u.text("บริจาค", noon);
		await u.text("4", noon);
		expect(dump(await u.tap("a=point&v=0", noon))).toContain("บันทึกการบริจาคแล้ว");
		expect((await db.shopToday(DB, "ขนมบ้านยาย")).donated).toBe(4);
		const late = { ...ctx, now: new Date("2026-12-25T14:00:00Z") }; // 21:00 in Bangkok
		expect(dump(await u.text("บริจาค", late))).toContain("ปิดรับบริจาค");
	});
});

const order = async (user: string, id = "t4") => {
	await as(user).tap(`a=drop&id=${id}`);
	await as(user).tap("a=zone&v=1");
	await as(user).text("หอพักซอย 2");
	return codeOf(await as(user).tap("a=deliver"));
};
const jobId = (code: string) =>
	DB.prepare("SELECT id FROM deliveries WHERE code = ?").bind(code).first<number>("id");

describe("rider mode", () => {
	it("asks for a licence first", async () => {
		expect(dump(await as("U_new").text("งานส่ง"))).toContain("ใบขับขี่");
		expect(dump(await as("U_new").tap("a=accept&id=1"))).toContain("ใบขับขี่");
	});

	it("shows food price plus delivery fee, and rejects far drop-offs", async () => {
		await as("U_far").tap("a=drop&id=t4");
		expect(dump(await as("U_far").locate(13.75, 100.5))).toContain("ไม่เกิน");
		const sum = dump(await as("U_far").locate(14.07, 100.6));
		expect(sum).toContain("฿69"); // 49 + 20
	});

	it("gives a job to one rider, notifies the customer, and pays on the right code", async () => {
		const code = await order("U_eater");
		const id = await jobId(code);
		await as("R1").tap("a=licence");
		await as("R2").tap("a=licence");
		const board = dump(await as("R1").text("งานส่ง"));
		expect(board).not.toContain(code);

		const notify = vi.fn(async (_to: Array<string>) => {});
		const both = await Promise.all(
			["R1", "R2"].map((r) => as(r).tap(`a=accept&id=${id}`, { ...ctx, notify })),
		);
		expect(both.filter((m) => dump(m).includes("ของคุณ"))).toHaveLength(1);
		expect(notify).toHaveBeenCalledTimes(1);
		expect(notify.mock.calls[0][0]).toEqual(["U_eater"]);
		expect(await db.cancel(DB, "U_eater", code)).toBe("rider_on_the_way");

		const winner = (await db.activeJob(DB, "R1")) ? "R1" : "R2";
		const loser = winner === "R1" ? "R2" : "R1";
		expect(await db.completeJob(DB, loser, code)).toBeNull();
		expect(dump(await as(winner).text(code))).toContain("ส่งสำเร็จ");
		expect((await db.riderIncome(DB, winner)).today).toBe(15);
		expect(await db.myReservations(DB, "U_eater")).toHaveLength(0);
	});

	it("lets a rider return a job, and the customer cancel it then", async () => {
		const code = await order("U_back", "t3");
		const id = await jobId(code);
		await as("R3").tap("a=licence");
		await as("R3").tap(`a=accept&id=${id}`);
		expect(dump(await as("R3").tap(`a=return&id=${id}`))).toContain("คืนงานแล้ว");
		expect(await db.cancel(DB, "U_back", code)).toBe("ok");
		expect(dump(await as("R3").tap(`a=accept&id=${id}`))).toContain("มีคนรับงานนี้ไปแล้ว");
	});
});

describe("public stats", () => {
	it("returns totals only, readable from another origin", async () => {
		const code = (await db.reserve(DB, "U_stat", "t1", { place: "ใน มธ." }))!;
		const res = await exports.default.fetch("https://bot.example/api/stats");
		expect(res.headers.get("access-control-allow-origin")).toBe("*");
		const body = await res.text();
		const { today, days } = JSON.parse(body) as { today: db.DayStats; days: Array<db.DayStats> };
		expect(days).toHaveLength(30);
		expect(today.sold).toBe(today.pickup + today.delivery);
		expect(today.sold).toBe(today.named + today.hidden);
		expect(today.delivery).toBeGreaterThan(0);
		for (const secret of [code, "U_stat", "ข้าวมันไก่ป้านวล"]) {
			expect(body).not.toContain(secret);
		}
	});
});

const post = (show_name: unknown) =>
	exports.default.fetch("https://bot.example/api/listings", {
		method: "POST",
		headers: { authorization: "Bearer test-admin", "content-type": "application/json" },
		body: JSON.stringify({
			shop: "ร้านลับ",
			area: "ตลาดไท",
			cat: "food",
			orig: 100,
			price: 40,
			qty: 1,
			from: "18:00",
			to: "19:00",
			lat: 14.08,
			lng: 100.61,
			show_name,
		}),
	});

describe("review fixes", () => {
	it("drops an open post when the user changes shop", async () => {
		const u = as("U_swap");
		await u.tap("a=shop&id=t6"); // orig 140
		await u.text("ลงขาย", noon);
		await u.text("3", noon);
		await u.text("100", noon);
		await u.tap("a=time&v=18:00-19:00", noon);
		await u.tap("a=shop&id=t1"); // orig 70
		expect(dump(await u.tap("a=publish", noon))).toContain("ปิดไปแล้ว");
		expect(await lastPost("U_swap")).toBeNull();
	});

	it("refuses an unclear show_name instead of naming the shop", async () => {
		expect((await post("false")).status).toBe(400);
		expect((await post(null)).status).toBe(400);
		const res = await post(0);
		expect(((await res.json()) as { listing: db.Listing }).listing.show_name).toBe(0);
	});

	it("keeps a closed box off sale after a customer cancels", async () => {
		await postBox("U_close", "t2", true);
		const l = (await lastPost("U_close"))!;
		const code = (await db.reserve(DB, "U_x", l.id))!;
		await as("U_close").text("ปิดการขาย");
		expect(await db.cancel(DB, "U_x", code)).toBe("ok");
		expect(await db.getOnSale(DB, l.id)).toBeNull();
	});

	it("offers only pickup windows that have not ended", async () => {
		const u = as("U_late");
		await u.tap("a=shop&id=t1");
		await u.text("ลงขาย", at("19:30"));
		await u.text("2", at("19:30"));
		const ask = dump(await u.text("30", at("19:30")));
		expect(ask).not.toContain("18:00-19:00");
		expect(ask).toContain("19:00-20:00");
		await u.tap("a=time&v=19:00-20:00", at("19:30"));
		expect(dump(await u.tap("a=publish", at("20:30")))).toContain("ผ่านไปแล้ว");
		expect(dump(await u.text("ลงขาย", at("22:30")))).toContain("พรุ่งนี้");
	});

	it("puts the user in rider mode on accept, so the customer's code is read", async () => {
		const code = await order("U_eat2", "t1");
		await as("R5").tap("a=licence");
		await as("R5").text("โหมดลูกค้า");
		const showMenu = vi.fn(async () => {});
		await as("R5").tap(`a=accept&id=${await jobId(code)}`, { ...ctx, showMenu });
		expect(showMenu).toHaveBeenCalledWith("R5", "rider");
		expect(dump(await as("R5").text(code))).toContain("ส่งสำเร็จ");
	});

	it("forgets an unfinished delivery when a new search starts", async () => {
		await as("U_mind").tap("a=drop&id=t1");
		await as("U_mind").text("ใกล้ฉัน");
		expect(dump(await as("U_mind").locate(14.07, 100.6))).toContain("Surprise Box ใกล้คุณ");
	});

	it("asks for a landmark, and shows it only to the rider who took the job", async () => {
		await as("U_mark").tap("a=drop&id=t1");
		expect(dump(await as("U_mark").tap("a=zone&v=1"))).toContain("จุดสังเกต");
		expect(dump(await as("U_mark").tap("a=deliver"))).toContain("จุดสังเกต");
		await as("U_mark").text("ตึกฟ้า ชั้น 2");
		const id = await jobId(codeOf(await as("U_mark").tap("a=deliver")));
		await as("R6").tap("a=licence");
		expect(dump(await as("R6").text("งานส่ง"))).not.toContain("ตึกฟ้า");
		expect(dump(await as("R6").tap(`a=accept&id=${id}`))).toContain("ตึกฟ้า");

		// The shop can check the job number before handing the box over.
		await as("S6").tap("a=shop&id=t1");
		expect(dump(await as("S6").text(`#${id}`))).toContain("ส่งกล่องให้ไรเดอร์ได้เลย");
		expect(dump(await as("S6").text("#99999"))).toContain("ไม่พบงาน");
	});

	it("lets the customer cancel when a rider has held the job too long", async () => {
		const code = await order("U_wait", "t1");
		await as("R7").tap("a=licence");
		await as("R7").tap(`a=accept&id=${await jobId(code)}`);
		expect(await db.cancel(DB, "U_wait", code)).toBe("rider_on_the_way");
		await DB.prepare(
			"UPDATE deliveries SET accepted_at = datetime('now', '-3 hours') WHERE code = ?",
		)
			.bind(code)
			.run();
		expect(await db.cancel(DB, "U_wait", code)).toBe("ok");
	});

	it("caps donations per user per day", async () => {
		const u = as("U_spam");
		await u.tap("a=shop&id=t1");
		let last = "";
		for (let i = 0; i < 6; i++) {
			await u.text("บริจาค", noon);
			await u.text("50", noon);
			last = dump(await u.tap("a=point&v=0", noon));
		}
		expect(last).toContain("ครบ 5 ครั้ง");
	});

	it("never makes a code that reads as a number", () => {
		for (let i = 0; i < 2000; i++) {
			expect(db.pickupCode()).toMatch(/[A-Z]/);
		}
	});

	it("does not throw when LINE is unreachable", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				throw new Error("network");
			}),
		);
		await expect(multicast("t", ["U"], [])).resolves.toBeUndefined();
		await expect(linkMenu("t", "U", "a")).resolves.toBeUndefined();
	});
});
