/* Flex Message builders. Colours follow the KepTok web demo: navy ink, sticker yellow, strike red. */
import { DELIVERY_FEE } from "./config.ts";
import type { DraftData, Job, Listing, Method, Reservation } from "./db.ts";
import type { Json, Message } from "./line.ts";

const INK = "#14205A";
const INK2 = "#4B5375";
const RED = "#E0322F";
const LEAF = "#1F7A4D";

/** What customers see in place of the shop's name while it is hidden. */
export const shopLabel = (l: Pick<Listing, "shop" | "area" | "show_name">) =>
	l.show_name ? l.shop : l.area.startsWith("ใน") ? `ร้าน${l.area}` : `ร้านแถว${l.area}`;

/** A hidden shop also gets a neutral photo, since its usual one would give it away. */
const img = (base: string, l: Listing) => `${base}/img/${l.show_name ? l.img : "hidden-shop"}.jpg`;

const text = (t: string, more: { [key: string]: Json } = {}): Json => ({
	type: "text",
	text: t,
	color: INK,
	wrap: true,
	...more,
});
const button = (label: string, data: string, more: { [key: string]: Json } = {}): Json => ({
	type: "button",
	style: "primary",
	color: INK,
	height: "sm",
	action: postback(label, data, label),
	...more,
});
const card = (altText: string, body: Array<Json>, footer?: Array<Json>): Message => ({
	type: "flex",
	altText,
	contents: bubble(body, footer),
});
const bubble = (body: Array<Json>, footer?: Array<Json>): Json => ({
	type: "bubble",
	size: "kilo",
	body: { type: "box", layout: "vertical", spacing: "sm", paddingAll: "18px", contents: body },
	...(footer
		? {
				footer: {
					type: "box",
					layout: "vertical",
					spacing: "sm",
					paddingTop: "0px",
					contents: footer,
				},
			}
		: null),
});
const row = (label: string, value: string, more: { [key: string]: Json } = {}): Json => ({
	type: "box",
	layout: "baseline",
	contents: [
		text(label, { size: "sm", color: INK2, flex: 2, wrap: false }),
		text(value, { size: "sm", flex: 3, align: "end", ...more }),
	],
});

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

/** One shop's Surprise Box: shop, price, pickup time, one button. */
function listingBubble(base: string, l: Listing & { km?: number }) {
	const where = l.km === undefined ? l.area : distance(l.km);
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
				badge("ราคาลด", RED, "#FFFFFF", "start"),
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
							text: shopLabel(l),
							weight: "bold",
							size: "md",
							color: INK,
							flex: 1,
							wrap: true,
						},
						...(l.show_name
							? [
									{
										type: "text",
										text: "ติดตาม",
										size: "xs",
										color: INK2,
										flex: 0,
										action: postback("ติดตาม", `a=follow&shop=${encodeURIComponent(l.shop)}`),
									},
								]
							: []),
					],
				},
				{
					type: "text",
					text: l.show_name ? "Surprise Box" : "Surprise Box จากร้านที่ไม่เปิดเผยชื่อ",
					size: "xs",
					color: INK2,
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
							text: `฿${l.orig}`,
							size: "sm",
							color: INK2,
							decoration: "line-through",
							flex: 0,
						},
					],
				},
				{
					type: "box",
					layout: "baseline",
					contents: [
						{
							type: "text",
							text: `รับ ${l.pick_from}-${l.pick_to}`,
							size: "xs",
							color: LEAF,
							flex: 1,
						},
						{ type: "text", text: where, size: "xs", color: INK2, flex: 0 },
					],
				},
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

/** Collect it yourself, or have a student rider bring it. */
export function chooseMethod(l: Listing): Message {
	return card(
		"เลือกวิธีรับของ",
		[
			text("เลือกวิธีรับของ", { weight: "bold", size: "lg" }),
			text(`${shopLabel(l)} รับ ${l.pick_from}-${l.pick_to}`, { size: "sm", color: INK2 }),
			...(l.show_name ? [] : [text("ถ้ารับเอง จะเห็นชื่อร้านหลังจอง", { size: "xs", color: INK2 })]),
		],
		[
			button(`รับหน้าร้าน ฿${l.price}`, `a=reserve&id=${l.id}`),
			button(`ให้ไรเดอร์ส่ง ฿${l.price + DELIVERY_FEE}`, `a=drop&id=${l.id}`, { color: LEAF }),
		],
	);
}

export function confirmDelivery(l: Listing, place: string): Message {
	return card(
		"ยืนยันให้ไรเดอร์ส่ง",
		[
			text("ให้ไรเดอร์นักศึกษาส่ง", { weight: "bold", size: "lg" }),
			row("จาก", shopLabel(l)),
			row("ส่งที่", place),
			{ type: "separator", margin: "md" },
			row("Surprise Box", `฿${l.price}`, { margin: "md" }),
			row("ค่าส่ง", `฿${DELIVERY_FEE}`),
			row("รวม", `฿${l.price + DELIVERY_FEE}`, { weight: "bold", size: "lg" }),
		],
		[button("ยืนยันการจอง", "a=deliver")],
	);
}

const codeHint = (method: Method) =>
	method === "delivery" ? "บอกรหัสนี้กับไรเดอร์เมื่อได้รับของ" : "แสดงรหัสนี้ที่ร้าน";

/** Pickup ticket. A hidden shop's name appears only here, and only when the customer must go there. */
export function ticket(l: Listing, code: string, method: Method, place = ""): Message {
	const delivery = method === "delivery";
	return {
		...card(`จองแล้ว รหัสรับของ ${code}`, [
			text("รหัสรับของ", { size: "xs", color: LEAF, weight: "bold" }),
			text(code, { weight: "bold", size: "4xl" }),
			text(codeHint(method), { size: "xs", color: INK2 }),
			{ type: "separator", margin: "md" },
			text(delivery ? shopLabel(l) : l.shop, { weight: "bold", margin: "md" }),
			text(`Surprise Box ฿${delivery ? l.price + DELIVERY_FEE : l.price}`, { size: "sm" }),
			text(delivery ? `ไรเดอร์ส่งที่ ${place}` : `รับ ${l.pick_from}-${l.pick_to} ${l.area}`, {
				size: "sm",
			}),
		]),
		quickReply: {
			items: [
				...(l.show_name
					? [
							{
								type: "action",
								action: postback(
									`ติดตาม ${l.shop}`.slice(0, 20),
									`a=follow&shop=${encodeURIComponent(l.shop)}`,
								),
							},
						]
					: []),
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
			contents: rs.map((r) =>
				bubble(
					[
						text(r.code, { weight: "bold", size: "xxl" }),
						text(r.method === "delivery" ? shopLabel(r) : r.shop, { weight: "bold", size: "sm" }),
						text(r.method === "delivery" ? "ไรเดอร์ส่ง" : `รับหน้าร้าน ${r.pick_from}-${r.pick_to}`, {
							size: "xs",
							color: LEAF,
						}),
						text(codeHint(r.method), { size: "xs", color: INK2 }),
					],
					[
						{
							type: "button",
							style: "link",
							height: "sm",
							color: RED,
							action: postback("ยกเลิกการจอง", `a=cancel&code=${r.code}`, `ยกเลิก ${r.code}`),
						},
					],
				),
			),
		},
	};
}

/** The shop checks its box, shows or hides its name, and publishes. */
export function reviewPost(shop: Listing, d: DraftData): Message {
	const show = d.show !== false;
	return card(
		"ตรวจก่อนลงขาย",
		[
			text("ตรวจก่อนลงขาย", { weight: "bold", size: "lg" }),
			row("จำนวน", `${d.qty} กล่อง`),
			row("ราคา", `฿${d.price} จาก ฿${shop.orig}`),
			row("เวลารับ", `${d.from}-${d.to}`),
			row("ชื่อร้าน", show ? "เปิด" : "ปิด", { weight: "bold", color: show ? LEAF : RED }),
			text(
				show ? `ลูกค้าเห็นว่า "${shop.shop}"` : `ลูกค้าเห็นว่า "${shopLabel({ ...shop, show_name: 0 })}"`,
				{ size: "xs", color: INK2 },
			),
			text("ของที่มีกะทิลงขายไม่ได้ เพราะเสียง่าย", { size: "xs", color: INK2 }),
		],
		[
			button(show ? "ปิดชื่อร้าน" : "เปิดชื่อร้าน", `a=name&v=${show ? 0 : 1}`, {
				style: "secondary",
				color: "#E9ECF5",
			}),
			button("ลงขายเลย", "a=publish"),
		],
	);
}

export function donateReceipt(shop: string, qty: number, point: string): Message {
	return card("บันทึกการบริจาคแล้ว", [
		text("บันทึกการบริจาคแล้ว", { weight: "bold", size: "lg", color: LEAF }),
		row("จาก", shop),
		row("จำนวน", `${qty} กล่อง`),
		row("ส่งที่", point),
	]);
}

export function summary(title: string, rows: Array<[string, string]>): Message {
	return card(title, [
		text(title, { weight: "bold", size: "lg" }),
		...rows.map(([label, value]) => row(label, value, { weight: "bold" })),
	]);
}

/** Open jobs. The shop's name, the exact drop-off and the customer's code stay out until needed. */
export function jobList(jobs: Array<Job>): Message {
	return {
		type: "flex",
		altText: `งานส่ง ${jobs.length} งาน`,
		contents: {
			type: "carousel",
			contents: jobs.map((j) =>
				bubble(
					[
						text(`งาน #${j.id}`, { size: "xs", color: INK2 }),
						text(`ได้ ฿${j.rider_share}`, { weight: "bold", size: "xl", color: LEAF }),
						row("รับของ", j.area),
						row("ส่งที่", j.place),
						row("เวลา", `${j.pick_from}-${j.pick_to}`),
					],
					[button("รับงานนี้", `a=accept&id=${j.id}`)],
				),
			),
		},
	};
}

const mapUrl = (lat: number, lng: number) =>
	`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
const linkButton = (label: string, uri: string): Json => ({
	type: "button",
	style: "secondary",
	color: "#E9ECF5",
	height: "sm",
	action: { type: "uri", label, uri },
});

export function jobCard(j: Job): Message {
	return card(
		`งาน #${j.id} ของคุณ`,
		[
			text(`งาน #${j.id} ของคุณ`, { weight: "bold", size: "lg" }),
			row("รับของที่", j.shop),
			row("เวลา", `${j.pick_from}-${j.pick_to}`),
			row("ส่งที่", j.note ? `${j.place} ${j.note}` : j.place),
			row("รายได้", `฿${j.rider_share}`, { weight: "bold", color: LEAF }),
			text(`ที่ร้าน บอกเลขงาน #${j.id}`, { size: "xs", color: INK2, margin: "md" }),
			text("ส่งถึงแล้ว พิมพ์รหัส 4 ตัวที่ลูกค้าบอก", { size: "xs", color: INK2 }),
		],
		[
			...(j.lat !== null && j.lng !== null ? [linkButton("แผนที่จุดส่ง", mapUrl(j.lat, j.lng))] : []),
			{
				type: "button",
				style: "link",
				height: "sm",
				color: RED,
				action: postback("คืนงาน", `a=return&id=${j.id}`, "คืนงาน"),
			},
		],
	);
}
