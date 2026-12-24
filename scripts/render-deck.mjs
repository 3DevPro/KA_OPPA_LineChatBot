// Phone pictures for the pitch deck, drawn from the bot's real replies.
// Runs src/bot.ts against an in-memory SQLite with the real migrations, then renders the
// returned LINE messages. Needs Node 22.18+ (runs TypeScript directly).
//   node scripts/render-deck.mjs   ->  design/deck/out/*.png
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handleEvent } from "../src/bot.ts";
import { root, screenshot } from "./browser.mjs";

/** The part of D1's API that src/db.ts uses, on node:sqlite. */
function localD1() {
	const sqlite = new DatabaseSync(":memory:");
	for (const f of readdirSync(`${root}migrations`).sort()) {
		sqlite.exec(readFileSync(`${root}migrations/${f}`, "utf8"));
	}
	const statement = (sql, args = []) => {
		const all = () => {
			// D1 repeats ?1 by number and ? by position; node:sqlite wants numbered ones as an object.
			const numbered = /\?\d/.test(sql);
			const st = sqlite.prepare(sql);
			const params = numbered ? [Object.fromEntries(args.map((v, i) => [`?${i + 1}`, v]))] : args;
			const results = st.all(...params);
			const { n } = sqlite.prepare("SELECT changes() AS n").get();
			return { results, meta: { changes: n } };
		};
		return {
			bind: (...a) => statement(sql, a),
			all: async () => all(),
			run: async () => all(),
			first: async (col) => {
				const row = all().results[0] ?? null;
				return row && col ? row[col] : row;
			},
			now: all,
		};
	};
	return { prepare: (sql) => statement(sql), batch: async (list) => list.map((s) => s.now()) };
}

const ctx = { db: localD1(), base: "../../public", now: new Date("2026-12-25T10:00:00Z") };
const from = (userId) => ({
	say: (text) =>
		handleEvent(ctx, {
			type: "message",
			source: { type: "user", userId },
			message: { type: "text", text },
		}),
	tap: (data) =>
		handleEvent(ctx, { type: "postback", source: { type: "user", userId }, postback: { data } }),
});

const customer = from("customer");
const shop = from("shop");
const rider = from("rider");

const area = await customer.say("ใน มธ.");
const method = await customer.tap("a=ask&id=t4");
await customer.tap("a=drop&id=t4");
await customer.tap("a=zone&v=1");
await customer.say("หอพักซอย 2");
const booked = await customer.tap("a=deliver");

await shop.tap("a=shop&id=t4");
await shop.say("ลงขาย");
await shop.tap("a=qty&v=5");
await shop.tap("a=price&v=42");
await shop.tap("a=time&v=19:00-20:00");
const review = await shop.tap("a=name&v=0");
await shop.say("บริจาค");
await shop.tap("a=qty&v=3");
const donated = await shop.tap("a=point&v=0");

await rider.tap("a=licence");
const jobs = await rider.say("งานส่ง");
const code = booked[0].altText.match(/[A-Z0-9]{4}$/)[0];
await rider.tap("a=accept&id=1");
const paid = await rider.say(code);
const income = await rider.say("รายได้");

const me = (text) => ({ type: "me", text });
const menu = (mode) => ({ type: "menu", mode });
const phones = {
	customer: [me("จองเลย"), ...method, me("ยืนยันการจอง"), ...booked, menu("customer")],
	shop: [me("ปิดชื่อร้าน"), ...review, me("จุดรับตัวอย่าง A"), ...donated.slice(0, 1), menu("shop")],
	rider: [me("งานส่ง"), ...jobs, me(code), ...paid, me("รายได้"), ...income, menu("rider")],
	overview: [me("ใน มธ."), ...area, menu("customer")],
};
writeFileSync(
	`${root}design/deck/replies.js`,
	`window.PHONES = ${JSON.stringify(phones, null, "\t")};\n`,
);
mkdirSync(`${root}design/deck/out`, { recursive: true });
for (const name of Object.keys(phones)) {
	screenshot(
		`design/deck/phone.html#${name}`,
		`design/deck/out/${name}.png`,
		480,
		name === "overview" ? 920 : 1114,
		2,
	);
}
