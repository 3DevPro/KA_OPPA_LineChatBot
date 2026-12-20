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

function listingBubble(base: string, l: Listing & { km?: number }) {
	const meta = [`รับ ${l.pick_from}-${l.pick_to}`, `เหลือ ${l.qty}`];
	if (l.km !== undefined) {
		meta.unshift(`${l.km < 1 ? Math.round(l.km * 1000) + " ม." : l.km.toFixed(1) + " กม."}`);
	}
	return {
		type: "bubble",
		size: "kilo",
		hero: {
			type: "box",
			layout: "vertical",
			contents: [
				{ type: "image", url: img(base, l), size: "full", aspectRatio: "4:3", aspectMode: "cover" },
				{
					type: "box",
					layout: "vertical",
					position: "absolute",
					offsetTop: "10px",
					offsetStart: "10px",
					backgroundColor: RED,
					cornerRadius: "6px",
					paddingAll: "4px",
					paddingStart: "8px",
					paddingEnd: "8px",
					contents: [
						{ type: "text", text: `-${pct(l)}%`, color: "#FFFFFF", weight: "bold", size: "sm" },
					],
				},
			],
			paddingAll: "0px",
		},
		body: {
			type: "box",
			layout: "vertical",
			spacing: "xs",
			contents: [
				{ type: "text", text: l.shop, size: "xs", color: INK2 },
				{ type: "text", text: l.title, weight: "bold", size: "md", color: INK, wrap: true },
				{ type: "text", text: l.descr || " ", size: "xs", color: INK2, wrap: true, maxLines: 2 },
				{
					type: "box",
					layout: "baseline",
					spacing: "sm",
					margin: "md",
					contents: [
						{ type: "text", text: `฿${l.price}`, weight: "bold", size: "xl", color: INK, flex: 0 },
						{
							type: "text",
							text: `฿${l.orig}`,
							size: "sm",
							color: INK2,
							decoration: "line-through",
							flex: 0,
						},
					],
				},
				{ type: "text", text: meta.join(" · "), size: "xs", color: LEAF },
			],
		},
		footer: {
			type: "box",
			layout: "vertical",
			spacing: "sm",
			contents: [
				{
					type: "button",
					style: "primary",
					color: INK,
					height: "sm",
					action: postback("จองเลย", `a=ask&id=${l.id}`),
				},
				{
					type: "button",
					style: "link",
					height: "sm",
					color: INK,
					action: postback("ติดตามร้านนี้", `a=follow&shop=${encodeURIComponent(l.shop)}`),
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
			text: `จอง ${l.title} จาก ${l.shop}\n฿${l.price} รับ ${l.pick_from}-${l.pick_to}`.slice(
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
				contents: [
					{ type: "text", text: "จองสำเร็จ", weight: "bold", color: LEAF, size: "sm" },
					{ type: "text", text: "รหัสรับของ", size: "xs", color: INK2, margin: "md" },
					{ type: "text", text: code, weight: "bold", size: "3xl", color: INK },
					{ type: "separator", margin: "md" },
					{ type: "text", text: l.title, weight: "bold", color: INK, wrap: true, margin: "md" },
					{ type: "text", text: l.shop, size: "sm", color: INK2 },
					{
						type: "text",
						text: `รับที่ร้าน ${l.pick_from}-${l.pick_to} · ฿${l.price}`,
						size: "sm",
						color: INK,
					},
					{
						type: "text",
						text: "แสดงรหัสนี้ที่ร้านตอนมารับ เดโมนี้ไม่มีการตัดเงินจริง",
						size: "xxs",
						color: INK2,
						wrap: true,
						margin: "md",
					},
				],
			},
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
						{ type: "text", text: r.title, weight: "bold", size: "sm", color: INK, wrap: true },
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
