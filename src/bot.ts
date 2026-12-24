/* Turns one LINE webhook event into replies. Customer flow here; shop.ts and rider.ts hold the other modes. */
import { AREAS, CAMPUS, DELIVERY_RADIUS_KM, RIDER_TIMEOUT_HOURS } from "./config.ts";
import { AREA_QR, asCode, CUSTOMER_QR as MAIN_QR, switchMode, tap, text } from "./ctx.ts";
import type { Ctx } from "./ctx.ts";
import {
	cancel,
	closeDraft,
	distanceKm,
	follow,
	followedShops,
	getDraft,
	getListing,
	getOnSale,
	getUser,
	listingsForShops,
	listingsInArea,
	myReservations,
	nearest,
	reserve,
	saveDraft,
	unfollow,
} from "./db.ts";
import type { DraftData, Dropoff } from "./db.ts";
import { answerFaq } from "./faq.ts";
import { chooseMethod, confirmDelivery, listingCarousel, reservationList, ticket } from "./flex.ts";
import type { LineEvent, Message } from "./line.ts";
import { enterRider, riderCode, riderPostback, riderText } from "./rider.ts";
import { enterShop, shopCode, shopPostback, shopText } from "./shop.ts";

export type { Ctx } from "./ctx.ts";

export const HELP =
	"สวัสดีค่ะ เก็บตกขาย Surprise Box อาหารและขนมเหลือท้ายวันจากร้านในและรอบ มธ. รังสิต ในราคาที่ลดจากปกติ แต่ละร้านกำหนดส่วนลดเอง รับเองหรือให้ไรเดอร์นักศึกษาส่งก็ได้\n\n" +
	'กด "ใกล้ฉัน" เพื่อเริ่ม ถ้าเป็นร้านหรืออยากส่งของ เปลี่ยนโหมดได้ที่เมนู';

async function enterCustomer(ctx: Ctx, userId: string): Promise<Array<Message>> {
	await switchMode(ctx, userId, "customer");
	return [text('อยู่ในโหมดลูกค้าแล้ว กด "ใกล้ฉัน" เพื่อหาของวันนี้', MAIN_QR)];
}

const soldOut = () => text("กล่องนี้หมดแล้ว ลองดูร้านอื่นในโซนใกล้ๆ", AREA_QR);

const placeOf = (to: Dropoff) => (to.note ? `${to.place} ${to.note}` : to.place);

/** Drop-off places offered as quick replies; sharing a location is the exact option. */
const askDropoff = (): Message =>
	text("ให้ไรเดอร์ส่งที่ไหน? ส่งตำแหน่งเพื่อให้หาเจอง่าย หรือเลือกโซน", {
		items: [
			{ type: "action", action: { type: "location", label: "ส่งตำแหน่งของฉัน" } },
			...AREAS.map((a, i) => tap(a, `a=zone&v=${i}`)),
		],
	});

/** A zone alone is too wide to find someone in, so the rider also gets a landmark. */
const askLandmark = (zone: string): Message =>
	text(`จุดนัดรับใน${zone.replace(/^ใน/, "")} อยู่ตรงไหน? พิมพ์ชื่อหอ ตึก หรือจุดสังเกต`);

/** Menu words that must keep working while the bot waits for a landmark. */
const MENU_WORDS = /^(การจองของฉัน|ร้านโปรด|วิธีใช้|ช่วยเหลือ|help)$/i;

async function setDropoff(
	ctx: Ctx,
	userId: string,
	d: DraftData,
	to: Dropoff,
): Promise<Array<Message>> {
	const l = await getOnSale(ctx.db, d.listing ?? "");
	if (!l) {
		return [soldOut()];
	}
	await saveDraft(ctx.db, userId, "drop", { listing: l.id, ...to });
	return [confirmDelivery(l, placeOf(to))];
}

async function onText(ctx: Ctx, userId: string, raw: string): Promise<Array<Message>> {
	const t = raw.trim();

	if (t === "โหมดลูกค้า") {
		return enterCustomer(ctx, userId);
	}
	const other = (await shopText(ctx, userId, t)) ?? (await riderText(ctx, userId, t));
	if (other) {
		return other;
	}

	const search = /^(ใกล้ฉัน|ค้นหา|หาอาหาร|หาขนม|อาหาร|ขนม|เมนู)$/.test(t);
	if (search) {
		await closeDraft(ctx.db, userId, "drop"); // a new search drops an unfinished delivery
	}
	const area = AREAS.find((a) => t === a || t === `โซน${a}`);
	const drop = search ? null : await getDraft(ctx.db, userId, "drop");
	if (drop && !drop.note && drop.lat === undefined && !MENU_WORDS.test(t)) {
		if (area) {
			await saveDraft(ctx.db, userId, "drop", { listing: drop.listing, place: area });
			return [askLandmark(area)];
		}
		if (drop.place) {
			return setDropoff(ctx, userId, drop, { place: drop.place, note: t.slice(0, 60) });
		}
	}

	const code = asCode(t);
	if (code) {
		const { mode } = await getUser(ctx.db, userId);
		if (mode === "shop") {
			return shopCode(ctx, userId, code);
		}
		if (mode === "rider") {
			return riderCode(ctx, userId, code);
		}
	}

	if (search) {
		return [text("เลือกโซน หรือส่งตำแหน่งเพื่อดูร้านที่ใกล้ที่สุด", AREA_QR)];
	}

	if (area) {
		const ls = await listingsInArea(ctx.db, area);
		if (!ls.length) {
			return [text(`ตอนนี้${area} ยังไม่มีของเหลือ ลองโซนอื่นดูนะคะ`, AREA_QR)];
		}
		return [listingCarousel(ctx.base, ls, `Surprise Box ${area} ${ls.length} ร้าน`)];
	}

	if (/การจอง|จองของฉัน|รหัสรับ/.test(t)) {
		const rs = await myReservations(ctx.db, userId);
		if (!rs.length) {
			return [text('ยังไม่มีการจองค่ะ กด "ใกล้ฉัน" เพื่อหาของวันนี้', MAIN_QR)];
		}
		return [reservationList(rs)];
	}

	if (/ร้านโปรด|ติดตาม/.test(t)) {
		const shops = await followedShops(ctx.db, userId);
		if (!shops.length) {
			return [text('ยังไม่ได้ติดตามร้านไหนค่ะ กด "ติดตาม" ข้างชื่อร้าน แล้วเราจะแจ้งเมื่อร้านลงกล่องใหม่', MAIN_QR)];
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

	if (a === "mode") {
		const m = p.get("m");
		return m === "shop"
			? enterShop(ctx, userId)
			: m === "rider"
				? enterRider(ctx, userId)
				: enterCustomer(ctx, userId);
	}
	const other = (await shopPostback(ctx, userId, a, p)) ?? (await riderPostback(ctx, userId, a, p));
	if (other) {
		return other;
	}

	if (a === "ask" || a === "reserve" || a === "drop") {
		const l = await getOnSale(ctx.db, p.get("id") ?? "");
		if (!l) {
			return [soldOut()];
		}
		if (a === "ask") {
			return [chooseMethod(l)];
		}
		if (a === "drop") {
			await saveDraft(ctx.db, userId, "drop", { listing: l.id });
			return [askDropoff()];
		}
		const code = await reserve(ctx.db, userId, l.id);
		return [code ? ticket(l, code, "pickup") : soldOut()];
	}

	if (a === "zone" || a === "deliver") {
		const d = await getDraft(ctx.db, userId, "drop");
		if (!d) {
			return [text("รายการนี้ปิดไปแล้ว เลือกกล่องใหม่ได้เลย", AREA_QR)];
		}
		if (a === "zone") {
			const place = AREAS[Number(p.get("v"))];
			if (!place) {
				return [askDropoff()];
			}
			await saveDraft(ctx.db, userId, "drop", { listing: d.listing, place });
			return [askLandmark(place)];
		}
		if (!d.place) {
			return [askDropoff()];
		}
		if (!d.note && d.lat === undefined) {
			return [askLandmark(d.place)];
		}
		const l = await getListing(ctx.db, d.listing ?? "");
		if (!l || !(await closeDraft(ctx.db, userId, "drop"))) {
			return [soldOut()];
		}
		const to: Dropoff = { place: d.place, note: d.note, lat: d.lat, lng: d.lng };
		const code = await reserve(ctx.db, userId, l.id, to);
		return [code ? ticket(l, code, "delivery", placeOf(to)) : soldOut()];
	}

	if (a === "cancel") {
		const result = await cancel(ctx.db, userId, p.get("code") ?? "");
		const say = {
			ok: "ยกเลิกการจองแล้วค่ะ คืนสต็อกให้ร้านเรียบร้อย",
			rider_on_the_way: `ไรเดอร์รับงานนี้แล้ว จึงยังยกเลิกไม่ได้ค่ะ ถ้าผ่านไป ${RIDER_TIMEOUT_HOURS} ชั่วโมงแล้วยังไม่ได้ของ กลับมายกเลิกได้`,
			not_found: "ไม่พบการจองนี้ หรือยกเลิกไปแล้วค่ะ",
		};
		return [text(say[result], MAIN_QR)];
	}

	if (a === "follow") {
		const shop = p.get("shop") ?? "";
		if (!shop) {
			return [];
		}
		await follow(ctx.db, userId, shop);
		return [
			text(`ติดตาม ${shop} แล้วค่ะ ร้านลงกล่องใหม่เมื่อไหร่ เราจะแจ้งทันที`, {
				items: [
					{
						type: "action",
						action: {
							type: "postback",
							label: "เลิกติดตาม",
							data: `a=unfollow&shop=${encodeURIComponent(shop)}`,
						},
					},
					{ type: "action", action: { type: "message", label: "ร้านโปรด", text: "ร้านโปรด" } },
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
		const lat = ev.message.latitude ?? 0;
		const lng = ev.message.longitude ?? 0;
		// A location answers "where should the rider go?" while that question is open.
		const d = await getDraft(ctx.db, userId, "drop");
		if (d && !d.note && d.lat === undefined) {
			if (distanceKm(lat, lng, CAMPUS.lat, CAMPUS.lng) > DELIVERY_RADIUS_KM) {
				return [
					text(`ไรเดอร์ส่งได้ไม่เกิน ${DELIVERY_RADIUS_KM} กม. จาก มธ. รังสิต เลือกจุดอื่นได้ค่ะ`),
					askDropoff(),
				];
			}
			return setDropoff(ctx, userId, d, { place: "ตำแหน่งที่ลูกค้าส่งมา", lat, lng });
		}
		const ls = await nearest(ctx.db, lat, lng);
		if (!ls.length) {
			return [text("ตอนนี้ยังไม่มีของเหลือในระบบค่ะ", MAIN_QR)];
		}
		return [listingCarousel(ctx.base, ls, `Surprise Box ใกล้คุณ ${ls.length} ร้าน`)];
	}

	if (ev.type === "postback" && ev.postback) {
		return onPostback(ctx, userId, ev.postback.data);
	}

	if (ev.type === "message") {
		return [text("ตอนนี้บอทอ่านได้แค่ข้อความกับตำแหน่งนะคะ", MAIN_QR)];
	}
	return [];
}
