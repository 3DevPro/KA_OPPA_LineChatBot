/* What every conversation needs, plus the small message helpers they share. */
import { AREAS } from "./config.ts";
import { postback } from "./flex.ts";
import { getUser, setMode } from "./db.ts";
import type { Mode } from "./db.ts";
import type { Json, Message } from "./line.ts";

export type Ctx = {
	db: D1Database;
	/** Origin that serves the card photos. */
	base: string;
	/** Current time; tests set it. */
	now?: Date;
	/** Messages other people. Absent in tests that do not care. */
	notify?: (to: Array<string>, messages: Array<Message>) => Promise<void>;
	/** Shows the user the rich menu for a mode. */
	showMenu?: (userId: string, mode: Mode) => Promise<void>;
};

export const text = (t: string, quickReply?: Json): Message => ({
	type: "text",
	text: t,
	...(quickReply ? { quickReply } : null),
});

/** Quick reply that sends a message. */
export const say = (label: string, t = label): Json => ({
	type: "action",
	action: { type: "message", label, text: t },
});
/** Quick reply that sends a postback. */
export const tap = (label: string, data: string): Json => ({
	type: "action",
	action: postback(label.slice(0, 20), data, label),
});

export const CUSTOMER_QR: Json = {
	items: [
		say("ใกล้ฉัน"),
		say("การจองของฉัน"),
		say("ร้านโปรด"),
		say("วิธีใช้"),
		say("โหมดร้านค้า"),
		say("โหมดไรเดอร์"),
	],
};
export const SHOP_QR: Json = {
	items: [say("ลงขาย"), say("บริจาค"), say("ยอดวันนี้"), say("เปลี่ยนร้าน"), say("โหมดลูกค้า")],
};
export const RIDER_QR: Json = {
	items: [say("งานส่ง"), say("งานของฉัน"), say("รายได้"), say("โหมดลูกค้า")],
};
export const AREA_QR: Json = {
	items: [
		{ type: "action", action: { type: "location", label: "ส่งตำแหน่งของฉัน" } },
		...AREAS.map((a) => say(a)),
	],
};

/** A 4-character pickup code, or null. */
export function asCode(t: string): string | null {
	const code = t.replaceAll(/\s/g, "").toUpperCase();
	if (code === "SDGS") {
		return null; // the one common question that also looks like a code
	}
	return /^[A-HJKMNP-Z2-9]{4}$/.test(code) ? code : null;
}

/** Moves the user to a mode, rich menu included. */
export async function switchMode(ctx: Ctx, userId: string, mode: Mode): Promise<void> {
	await setMode(ctx.db, userId, mode);
	await ctx.showMenu?.(userId, mode);
}

/** A shop or rider command works from any mode, and brings the user into its own. */
export async function ensureMode(ctx: Ctx, userId: string, mode: Mode): Promise<void> {
	if ((await getUser(ctx.db, userId)).mode !== mode) {
		await switchMode(ctx, userId, mode);
	}
}

/** Bangkok wall-clock time, "HH:MM". */
export const bangkokTime = (ctx: Ctx): string =>
	new Date((ctx.now ?? new Date()).getTime() + 7 * 3_600_000).toISOString().slice(11, 16);
