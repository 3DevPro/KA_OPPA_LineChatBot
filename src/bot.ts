/* Turns one LINE webhook event into replies. */
import {
	AREAS,
	cancel,
	follow,
	followedShops,
	getListing,
	listingsForShops,
	listingsInArea,
	myReservations,
	nearest,
	reserve,
	unfollow,
} from "./db.ts";
import { answerFaq } from "./faq.ts";
import { confirmReserve, listingCarousel, reservationList, ticket } from "./flex.ts";
import type { Json, LineEvent, Message } from "./line.ts";

export type Ctx = { db: D1Database; base: string };

const text = (t: string, quickReply?: Json): Message => ({
	type: "text",
	text: t,
	...(quickReply ? { quickReply } : null),
});

const qr = (label: string, t = label) => ({
	type: "action",
	action: { type: "message", label, text: t },
});

const MAIN_QR = {
	items: [qr("ใกล้ฉัน"), qr("การจองของฉัน"), qr("ร้านโปรด"), qr("วิธีใช้"), qr("SDGs")],
};

const AREA_QR = {
	items: [
		{ type: "action", action: { type: "location", label: "ส่งตำแหน่งของฉัน" } },
		...AREAS.map((a) => qr(a)),
	],
};

export const HELP =
	"สวัสดีค่ะ เก็บตกช่วยหาขนมเหลือท้ายวันลด 50-70% จากร้านใกล้คุณ\n\n" +
	"• ใกล้ฉัน: หาขนมตามย่านหรือตำแหน่ง\n" +
	"• การจองของฉัน: ดูรหัสรับของหรือยกเลิก\n" +
	"• ร้านโปรด: ดูของจากร้านที่ติดตาม\n" +
	'• ถามได้เลย เช่น "เก็บตกคืออะไร" หรือ "SDGs"';

async function onText(ctx: Ctx, userId: string, raw: string): Promise<Array<Message>> {
	const t = raw.trim();

	if (/^(ใกล้ฉัน|ค้นหา|หาขนม|ขนม|เมนู)$/.test(t)) {
		return [text("เลือกย่าน หรือส่งตำแหน่งเพื่อดูร้านที่ใกล้ที่สุด", AREA_QR)];
	}

	const area = AREAS.find((a) => t === a || t === `ย่าน${a}`);
	if (area) {
		const ls = await listingsInArea(ctx.db, area);
		if (!ls.length) {
			return [text(`ตอนนี้ย่าน${area}ยังไม่มีของเหลือ ลองย่านอื่นดูนะคะ`, AREA_QR)];
		}
		return [listingCarousel(ctx.base, ls, `ขนมลดราคาย่าน${area} ${ls.length} รายการ`)];
	}

	if (/การจอง|จองของฉัน|รหัสรับ/.test(t)) {
		const rs = await myReservations(ctx.db, userId);
		if (!rs.length) {
			return [text('ยังไม่มีการจองค่ะ กด "ใกล้ฉัน" เพื่อหาขนม', MAIN_QR)];
		}
		return [reservationList(rs)];
	}

	if (/ร้านโปรด|ติดตาม/.test(t)) {
		const shops = await followedShops(ctx.db, userId);
		if (!shops.length) {
			return [
				text('ยังไม่ได้ติดตามร้านไหนค่ะ กด "ติดตามร้านนี้" บนการ์ดขนม แล้วเราจะแจ้งเมื่อร้านลงของใหม่', MAIN_QR),
			];
		}
		const ls = await listingsForShops(ctx.db, shops);
		const head = text(`ร้านที่ติดตาม: ${shops.join(", ")}`.slice(0, 1000));
		if (!ls.length) {
			return [head, text("ร้านที่ติดตามยังไม่มีของเหลือตอนนี้ เราจะแจ้งเมื่อมีของใหม่ค่ะ", MAIN_QR)];
		}
		return [head, listingCarousel(ctx.base, ls, "ของจากร้านที่ติดตาม")];
	}

	if (/^(ช่วยเหลือ|help|สวัสดี|หวัดดี|hi|hello)/i.test(t)) {
		return [text(HELP, MAIN_QR)];
	}

	const faq = answerFaq(t);
	if (faq) {
		return [text(faq, MAIN_QR)];
	}

	return [text("ขอโทษค่ะ ยังไม่เข้าใจข้อความนี้ ลองเลือกจากเมนูด้านล่างนะคะ", MAIN_QR)];
}

async function onPostback(ctx: Ctx, userId: string, data: string): Promise<Array<Message>> {
	const p = new URLSearchParams(data);
	const a = p.get("a");

	if (a === "ask" || a === "reserve") {
		const l = await getListing(ctx.db, p.get("id") ?? "");
		if (!l) {
			return [text("ไม่พบรายการนี้แล้วค่ะ", MAIN_QR)];
		}
		if (l.qty < 1) {
			return [text(`${l.title} หมดแล้วค่ะ`, AREA_QR)];
		}
		if (a === "ask") {
			return [confirmReserve(l)];
		}
		const code = await reserve(ctx.db, userId, l.id);
		if (!code) {
			return [text(`เสียดายจัง ${l.title} เพิ่งหมดไปค่ะ`, AREA_QR)];
		}
		return [ticket(l, code)];
	}

	if (a === "cancel") {
		const ok = await cancel(ctx.db, userId, p.get("code") ?? "");
		return [
			text(ok ? "ยกเลิกการจองแล้วค่ะ คืนสต็อกให้ร้านเรียบร้อย" : "ไม่พบการจองนี้ หรือยกเลิกไปแล้วค่ะ", MAIN_QR),
		];
	}

	if (a === "follow") {
		const shop = p.get("shop") ?? "";
		if (!shop) {
			return [];
		}
		await follow(ctx.db, userId, shop);
		return [
			text(`ติดตาม ${shop} แล้วค่ะ ร้านลงของใหม่เมื่อไหร่ เราจะส่งข้อความแจ้งทันที`, {
				items: [
					{
						type: "action",
						action: {
							type: "postback",
							label: "เลิกติดตาม",
							data: `a=unfollow&shop=${encodeURIComponent(shop)}`,
						},
					},
					qr("ร้านโปรด"),
				],
			}),
		];
	}

	if (a === "unfollow") {
		const shop = p.get("shop") ?? "";
		await unfollow(ctx.db, userId, shop);
		return [text(`เลิกติดตาม ${shop} แล้วค่ะ`, MAIN_QR)];
	}

	return [];
}

export async function handleEvent(ctx: Ctx, ev: LineEvent): Promise<Array<Message>> {
	const userId = ev.source?.userId;
	if (ev.type === "follow") {
		return [text(HELP, MAIN_QR)];
	}
	if (!userId) {
		return [];
	}

	if (ev.type === "message" && ev.message?.type === "text") {
		return onText(ctx, userId, ev.message.text ?? "");
	}

	if (ev.type === "message" && ev.message?.type === "location") {
		const ls = await nearest(ctx.db, ev.message.latitude ?? 0, ev.message.longitude ?? 0);
		if (!ls.length) {
			return [text("ตอนนี้ยังไม่มีของเหลือในระบบค่ะ", MAIN_QR)];
		}
		return [listingCarousel(ctx.base, ls, `ขนมลดราคาใกล้คุณ ${ls.length} รายการ`)];
	}

	if (ev.type === "postback" && ev.postback) {
		return onPostback(ctx, userId, ev.postback.data);
	}

	if (ev.type === "message") {
		return [text("ตอนนี้บอทอ่านได้แค่ข้อความกับตำแหน่งนะคะ", MAIN_QR)];
	}
	return [];
}
