/* Flex Message builders. Colours follow the KepTok web demo: navy ink, sticker yellow, strike red. */
import type { Listing, Reservation } from "./db.ts";
import type { Message } from "./line.ts";

const INK = "#14205A";
const INK2 = "#4B5375";
const RED = "#E0322F";
const LEAF = "#1F7A4D";

const pct = (l: Listing) => Math.round((1 - l.price / l.orig) * 100);
const img = (base: string, l: Listing) => `${base}/img/${l.img}.jpg`;

export const postback = (label: string, data: string, displayText?: string) => ({
	type: "postback",
	label,
	data,
	...(displayText ? { displayText } : null),
});

const badge = (text: string, bg: string, color: string, edge: "start" | "end") => ({
	type: "box",
	layout: "vertical",
	position: "absolute",
	offsetTop: "10px",
	...(edge === "start" ? { offsetStart: "10px" } : { offsetEnd: "10px" }),
	backgroundColor: bg,
	cornerRadius: "20px",
	paddingTop: "3px",
	paddingBottom: "3px",
	paddingStart: "10px",
	paddingEnd: "10px",
	contents: [{ type: "text", text, color, weight: "bold", size: "xs" }],
});

const distance = (km: number) => (km < 1 ? `${Math.round(km * 1000)} ม.` : `${km.toFixed(1)} กม.`);

/**
 * One shop's Surprise Box. Kept to four lines: who, what it usually holds, price, when.
 * "ติดตาม" sits beside the shop name so the card has a single button.
 */
function listingBubble(base: string, l: Listing & { km?: number }) {
	const when = [`รับ ${l.pick_from}-${l.pick_to}`, l.km === undefined ? l.area : distance(l.km)];
	return {
		type: "bubble",
		size: "kilo",
		hero: {
			type: "box",
			layout: "vertical",
			paddingAll: "0px",
			contents: [
				{
					type: "image",
					url: img(base, l),
					size: "full",
					aspectRatio: "20:13",
					aspectMode: "cover",
				},
				badge(`-${pct(l)}%`, RED, "#FFFFFF", "start"),
				badge(`เหลือ ${l.qty} กล่อง`, "#FFFFFF", l.qty <= 2 ? RED : INK, "end"),
			],
		},
		body: {
			type: "box",
			layout: "vertical",
			spacing: "sm",
			paddingAll: "16px",
			contents: [
				{
					type: "box",
					layout: "baseline",
					contents: [
						{
							type: "text",
							text: l.shop,
							weight: "bold",
							size: "md",
							color: INK,
							flex: 1,
							wrap: true,
						},
						{
							type: "text",
							text: "♡ ติดตาม",
							size: "xs",
							color: INK2,
							flex: 0,
							action: postback("ติดตาม", `a=follow&shop=${encodeURIComponent(l.shop)}`),
						},
					],
				},
				{
					type: "text",
					text: `🎁 Surprise Box · ${l.descr}`,
					size: "xs",
					color: INK2,
					wrap: true,
					maxLines: 2,
				},
				{
					type: "box",
					layout: "baseline",
					spacing: "sm",
					margin: "md",
					contents: [
						{ type: "text", text: `฿${l.price}`, weight: "bold", size: "xl", color: INK, flex: 0 },
						{
							type: "text",
							text: `มูลค่า ฿${l.orig}`,
							size: "xs",
							color: INK2,
							decoration: "line-through",
							flex: 0,
						},
					],
				},
				{ type: "text", text: when.join(" · "), size: "xs", color: LEAF },
			],
		},
		footer: {
			type: "box",
			layout: "vertical",
			paddingTop: "0px",
			contents: [
				{
					type: "button",
					style: "primary",
					color: INK,
					height: "sm",
					action: postback("จองเลย", `a=ask&id=${l.id}`),
				},
			],
		},
	};
}

export function listingCarousel(
	base: string,
	listings: Array<Listing & { km?: number }>,
	altText: string,
): Message {
	return {
		type: "flex",
		altText,
		contents: {
			type: "carousel",
			contents: listings.slice(0, 10).map((l) => listingBubble(base, l)),
		},
	};
}

export function confirmReserve(l: Listing): Message {
	return {
		type: "template",
		altText: `ยืนยันจอง ${l.title}`,
		template: {
			type: "confirm",
			text: `จอง Surprise Box ร้าน ${l.shop}\n฿${l.price} (มูลค่า ฿${l.orig})\nรับ ${l.pick_from}-${l.pick_to}`.slice(
				0,
				240,
			),
			actions: [
				postback("ยืนยัน", `a=reserve&id=${l.id}`, "ยืนยันการจอง"),
				postback("ยกเลิก", "a=noop", "ไม่จองแล้ว"),
			],
		},
	};
}

/** Pickup ticket. The quick replies offer the next steps instead of crowding the card. */
export function ticket(l: Listing, code: string): Message {
	return {
		type: "flex",
		altText: `จองแล้ว รหัสรับของ ${code}`,
		contents: {
			type: "bubble",
			size: "kilo",
			body: {
				type: "box",
				layout: "vertical",
				spacing: "sm",
				paddingAll: "18px",
				contents: [
					{ type: "text", text: "✓ จองแล้ว · รหัสรับของ", size: "xs", color: LEAF, weight: "bold" },
					{ type: "text", text: code, weight: "bold", size: "4xl", color: INK },
					{ type: "separator", margin: "md" },
					{
						type: "text",
						text: `Surprise Box · ${l.shop}`,
						weight: "bold",
						color: INK,
						wrap: true,
						margin: "md",
					},
					{
						type: "text",
						text: `รับ ${l.pick_from}-${l.pick_to} · ฿${l.price}`,
						size: "sm",
						color: INK,
					},
					{
						type: "text",
						text: "ร้านจัดขนมที่เหลือวันนี้ให้ ลุ้นตอนเปิดกล่อง แสดงรหัสนี้ที่ร้าน",
						size: "xxs",
						color: INK2,
						wrap: true,
						margin: "md",
					},
				],
			},
		},
		quickReply: {
			items: [
				{
					type: "action",
					action: postback(
						`ติดตาม ${l.shop}`.slice(0, 20),
						`a=follow&shop=${encodeURIComponent(l.shop)}`,
					),
				},
				{ type: "action", action: { type: "message", label: "การจองของฉัน", text: "การจองของฉัน" } },
			],
		},
	};
}

export function reservationList(rs: Array<Reservation>): Message {
	return {
		type: "flex",
		altText: `การจองของฉัน ${rs.length} รายการ`,
		contents: {
			type: "carousel",
			contents: rs.map((r) => ({
				type: "bubble",
				size: "micro",
				body: {
					type: "box",
					layout: "vertical",
					spacing: "xs",
					contents: [
						{ type: "text", text: r.code, weight: "bold", size: "xxl", color: INK },
						{
							type: "text",
							text: "Surprise Box",
							weight: "bold",
							size: "sm",
							color: INK,
							wrap: true,
						},
						{ type: "text", text: r.shop, size: "xs", color: INK2, wrap: true },
						{ type: "text", text: `รับ ${r.pick_from}-${r.pick_to}`, size: "xs", color: LEAF },
					],
				},
				footer: {
					type: "box",
					layout: "vertical",
					contents: [
						{
							type: "button",
							style: "link",
							height: "sm",
							color: RED,
							action: postback("ยกเลิกการจอง", `a=cancel&code=${r.code}`, `ยกเลิก ${r.code}`),
						},
					],
				},
			})),
		},
	};
}
