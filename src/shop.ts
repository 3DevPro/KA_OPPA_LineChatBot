/* Shop mode: post a box, hide or show the shop's name, donate, check codes. */
import {
	COMMISSION,
	DONATE_CUTOFF_HOUR,
	DONATION_POINTS,
	MAX_DONATIONS_PER_DAY,
	MAX_POSTS_PER_DAY,
	SLOTS,
} from "./config.ts";
import { bangkokTime, ensureMode, SHOP_QR, say, switchMode, tap, text } from "./ctx.ts";
import type { Ctx } from "./ctx.ts";
import {
	addListing,
	closeDraft,
	demoShops,
	donate,
	donationsToday,
	followersOf,
	getDemoShop,
	getDraft,
	getUser,
	handOver,
	postsToday,
	saveDraft,
	setShop,
	shopJob,
	shopToday,
	stopSelling,
	unsoldToday,
} from "./db.ts";
import type { DraftData, Job, Listing } from "./db.ts";
import { donateReceipt, listingCarousel, reviewPost, summary } from "./flex.ts";
import type { Message } from "./line.ts";

const MAX_BOXES = 50;
const baht = (n: number) => `฿${Math.round(n).toLocaleString("en-US")}`;

async function pickShop(ctx: Ctx): Promise<Array<Message>> {
	const shops = await demoShops(ctx.db);
	return [
		text("เลือกร้านตัวอย่างที่จะลองดูแล", {
			items: shops.map((s) => tap(s.shop, `a=shop&id=${s.id}`)),
		}),
	];
}

const welcome = (shop: Listing): Message =>
	text(
		`ตอนนี้คุณดูแลร้าน ${shop.shop}\n\nลงขายของเหลือ หรือบริจาคก็ได้ ถ้าลูกค้ามารับ พิมพ์รหัส 4 ตัวของลูกค้าเพื่อตรวจ`,
		SHOP_QR,
	);

async function myShop(ctx: Ctx, userId: string): Promise<Listing | null> {
	const { shop_id } = await getUser(ctx.db, userId);
	return shop_id ? getDemoShop(ctx.db, shop_id) : null;
}

export async function enterShop(ctx: Ctx, userId: string): Promise<Array<Message>> {
	await switchMode(ctx, userId, "shop");
	const shop = await myShop(ctx, userId);
	return shop ? [welcome(shop)] : pickShop(ctx);
}

const askQty = () =>
	text("มีกี่กล่อง? เลือกหรือพิมพ์ตัวเลข", {
		items: [1, 2, 3, 5, 8, 10].map((n) => tap(`${n} กล่อง`, `a=qty&v=${n}`)),
	});

const askPrice = (shop: Listing) =>
	text(`ขายกล่องละกี่บาท? ราคาปกติ ฿${shop.orig} เลือกหรือพิมพ์ราคาที่ต่ำกว่านี้`, {
		items: [0.35, 0.5, 0.65, 0.8]
			.map((k) => Math.max(1, Math.round(shop.orig * k)))
			.map((n) => tap(`฿${n}`, `a=price&v=${n}`)),
	});

/** Windows that have not ended yet today. */
const openSlots = (ctx: Ctx) => SLOTS.filter((s) => s.slice(6) > bangkokTime(ctx));
const noSlots = () => text("เวลารับของวันนี้หมดแล้ว ลงขายใหม่ได้พรุ่งนี้", SHOP_QR);
const askTime = (ctx: Ctx) => {
	const slots = openSlots(ctx);
	return slots.length
		? text("ให้มารับช่วงไหน?", { items: slots.map((s) => tap(s, `a=time&v=${s}`)) })
		: noSlots();
};

const askPoint = (qty: number) =>
	text(`บริจาค ${qty} กล่อง ส่งให้ที่ไหน?`, {
		items: DONATION_POINTS.map((p, i) => tap(p, `a=point&v=${i}`)),
	});

const expired = (again: string) =>
	text(`รายการนี้ปิดไปแล้ว กด "${again}" เพื่อเริ่มใหม่`, { items: [say(again)] });

const donationsClosed = (ctx: Ctx) =>
	Number(bangkokTime(ctx).slice(0, 2)) >= DONATE_CUTOFF_HOUR
		? text(`ปิดรับบริจาคของวันนี้แล้ว รับถึง ${DONATE_CUTOFF_HOUR}:00 เพื่อให้ของถึงผู้รับทันกิน`, SHOP_QR)
		: null;

/** Moves an open draft one step on. Returns null when `n` answers nothing. */
async function onNumber(
	ctx: Ctx,
	userId: string,
	shop: Listing,
	n: number,
	field?: "qty" | "price",
): Promise<Array<Message> | null> {
	const post = await getDraft(ctx.db, userId, "post");
	const giving = post ? null : await getDraft(ctx.db, userId, "donate");
	const d = post ?? giving;
	if (!d) {
		return null;
	}
	const want = giving || d.qty === undefined ? "qty" : d.price === undefined ? "price" : null;
	// A tap on an older question may still correct that answer; a typed number answers the open one.
	const target = field ?? want;
	if (target === null) {
		return null;
	}
	if (target === "qty") {
		if (!Number.isInteger(n) || n < 1 || n > MAX_BOXES) {
			return [text(`ใส่จำนวน 1 ถึง ${MAX_BOXES} กล่อง`)];
		}
		const next: DraftData = { ...d, qty: n };
		await saveDraft(ctx.db, userId, post ? "post" : "donate", next);
		return [post ? nextPostStep(ctx, shop, next) : askPoint(n)];
	}
	if (giving || !Number.isInteger(n) || n < 1 || n >= shop.orig) {
		return [text(`ราคาต้องต่ำกว่าราคาปกติ ฿${shop.orig}`)];
	}
	const next: DraftData = { ...d, price: n };
	await saveDraft(ctx.db, userId, "post", next);
	return [nextPostStep(ctx, shop, next)];
}

function nextPostStep(ctx: Ctx, shop: Listing, d: DraftData): Message {
	if (d.qty === undefined) {
		return askQty();
	}
	if (d.price === undefined) {
		return askPrice(shop);
	}
	return d.from ? reviewPost(shop, d) : askTime(ctx);
}

async function publish(ctx: Ctx, userId: string, shop: Listing): Promise<Array<Message>> {
	const d = await getDraft(ctx.db, userId, "post");
	if (!d?.qty || !d.price || !d.from || !d.to) {
		return [expired("ลงขาย")];
	}
	if (!openSlots(ctx).includes(`${d.from}-${d.to}`)) {
		return [text("ช่วงเวลานี้ผ่านไปแล้ว เลือกใหม่"), askTime(ctx)];
	}
	if (d.price >= shop.orig) {
		return [text(`ราคาต้องต่ำกว่าราคาปกติ ฿${shop.orig}`), askPrice(shop)];
	}
	const { mine, named } = await postsToday(ctx.db, userId, shop.shop);
	if (mine >= MAX_POSTS_PER_DAY) {
		return [text(`วันนี้ลงขายครบ ${MAX_POSTS_PER_DAY} ครั้งแล้ว ลงใหม่ได้พรุ่งนี้`, SHOP_QR)];
	}
	if (!(await closeDraft(ctx.db, userId, "post"))) {
		return [expired("ลงขาย")];
	}
	const show = d.show !== false;
	const listing = await addListing(ctx.db, {
		shop: shop.shop,
		area: shop.area,
		cat: shop.cat,
		img: shop.img,
		title: "Surprise Box",
		descr: "",
		orig: shop.orig,
		price: d.price,
		qty: d.qty,
		pick_from: d.from,
		pick_to: d.to,
		lat: shop.lat,
		lng: shop.lng,
		show_name: show ? 1 : 0,
		posted_by: userId,
	});
	// Followers hear once per shop per day, and never about a shop that hid its name.
	const followers = show && named === 0 ? await followersOf(ctx.db, shop.shop) : [];
	if (followers.length && ctx.notify) {
		await ctx.notify(followers, [
			text(`${shop.shop} ลง Surprise Box แล้ว ${d.qty} กล่อง รับ ${d.from}-${d.to}`),
			listingCarousel(ctx.base, [listing], `${shop.shop} ลง Surprise Box แล้ว`),
		]);
	}
	return [
		text(show ? "ลงขายแล้ว ลูกค้าเห็นแบบนี้" : "ลงขายแล้วแบบไม่เปิดชื่อร้าน ลูกค้าเห็นแบบนี้"),
		{ ...listingCarousel(ctx.base, [listing], "ลงขายแล้ว"), quickReply: SHOP_QR },
	];
}

/** Tells the shop whether to hand a box to the rider who quotes this job number. */
function checkJob(job: Job | null, id: string): Message {
	if (!job) {
		return text(`ไม่พบงาน #${id} ของร้านนี้ อย่าเพิ่งส่งกล่องให้`, SHOP_QR);
	}
	return text(
		job.status === "accepted"
			? `งาน #${id} มีไรเดอร์รับแล้ว ส่งกล่องให้ไรเดอร์ได้เลย`
			: job.status === "waiting"
				? `งาน #${id} ยังไม่มีไรเดอร์รับ อย่าเพิ่งส่งกล่องให้`
				: `งาน #${id} ปิดไปแล้ว อย่าส่งกล่องให้`,
		SHOP_QR,
	);
}

/** Exact commands from the shop menu. Returns null for anything else. */
export async function shopText(
	ctx: Ctx,
	userId: string,
	t: string,
): Promise<Array<Message> | null> {
	if (t === "โหมดร้านค้า") {
		return enterShop(ctx, userId);
	}
	if (t === "เปลี่ยนร้าน") {
		return pickShop(ctx);
	}
	const job = /^(?:งาน\s*#?|#)\s*(\d{1,9})$/.exec(t);
	const jobShop = job && (await myShop(ctx, userId));
	if (job && jobShop) {
		await ensureMode(ctx, userId, "shop");
		return [checkJob(await shopJob(ctx.db, jobShop.shop, Number(job[1])), job[1])];
	}
	const command = ["ลงขาย", "บริจาค", "ยอดวันนี้", "ปิดการขาย"].includes(t);
	const number = /^\d{1,6}$/.test(t);
	if (!command && !number) {
		return null;
	}
	const shop = await myShop(ctx, userId);
	if (!shop) {
		return command ? pickShop(ctx) : null;
	}
	if (number) {
		return onNumber(ctx, userId, shop, Number(t));
	}
	await ensureMode(ctx, userId, "shop");
	if (t === "ลงขาย") {
		if (!openSlots(ctx).length) {
			return [noSlots()];
		}
		await saveDraft(ctx.db, userId, "post", {});
		return [askQty()];
	}
	if (t === "บริจาค") {
		const closed = donationsClosed(ctx);
		if (closed) {
			return [closed];
		}
		await saveDraft(ctx.db, userId, "donate", {});
		return [askQty()];
	}
	if (t === "ปิดการขาย") {
		await stopSelling(ctx.db, userId, shop.shop);
		return [text("ปิดการขายกล่องที่เหลือแล้ว การจองที่มีอยู่ยังรับได้ตามปกติ", SHOP_QR)];
	}
	const day = await shopToday(ctx.db, shop.shop);
	return [
		{
			...summary(`${shop.shop} วันนี้`, [
				["จองแล้ว", `${day.sold} กล่อง`],
				["รอรับ", `${day.waiting} กล่อง`],
				["ไรเดอร์ส่ง", `${day.delivery} กล่อง`],
				["บริจาค", `${day.donated} กล่อง`],
				["ร้านได้รับ", baht(day.sales * (1 - COMMISSION))],
			]),
			quickReply: SHOP_QR,
		},
	];
}

/** In shop mode a 4-character message is a customer's pickup code. */
export async function shopCode(ctx: Ctx, userId: string, code: string): Promise<Array<Message>> {
	const shop = await myShop(ctx, userId);
	if (!shop) {
		return pickShop(ctx);
	}
	const result = await handOver(ctx.db, shop.shop, code);
	if (result === "ok") {
		return [text(`รหัส ${code} ถูกต้อง ส่งกล่องให้ลูกค้าได้เลย`, SHOP_QR)];
	}
	if (result === "delivery") {
		return [
			text(
				`รหัส ${code} เป็นงานของไรเดอร์ ถามเลขงานจากไรเดอร์ แล้วพิมพ์ในแชทนี้ เช่น #12 เพื่อตรวจก่อนส่งกล่อง`,
				SHOP_QR,
			),
		];
	}
	return [text(`ไม่พบรหัส ${code} ของร้าน ${shop.shop} ลองตรวจตัวอักษรอีกครั้ง`, SHOP_QR)];
}

export async function shopPostback(
	ctx: Ctx,
	userId: string,
	a: string | null,
	p: URLSearchParams,
): Promise<Array<Message> | null> {
	if (a === "shop") {
		const picked = await getDemoShop(ctx.db, p.get("id") ?? "");
		if (!picked) {
			return pickShop(ctx);
		}
		// A half-finished post or donation belongs to the shop it was started for.
		await closeDraft(ctx.db, userId, "post");
		await closeDraft(ctx.db, userId, "donate");
		await setShop(ctx.db, userId, picked.id);
		await ctx.showMenu?.(userId, "shop");
		return [welcome(picked)];
	}
	if (!a || !["qty", "price", "time", "name", "publish", "point"].includes(a)) {
		return null;
	}
	const shop = await myShop(ctx, userId);
	if (!shop) {
		return pickShop(ctx);
	}
	if (a === "qty" || a === "price") {
		return (await onNumber(ctx, userId, shop, Number(p.get("v")), a)) ?? [expired("ลงขาย")];
	}
	if (a === "publish") {
		return publish(ctx, userId, shop);
	}
	if (a === "point") {
		const d = await getDraft(ctx.db, userId, "donate");
		const point = DONATION_POINTS[Number(p.get("v"))];
		const closed = donationsClosed(ctx);
		if (closed) {
			return [closed];
		}
		if ((await donationsToday(ctx.db, userId)) >= MAX_DONATIONS_PER_DAY) {
			return [text(`วันนี้บันทึกบริจาคครบ ${MAX_DONATIONS_PER_DAY} ครั้งแล้ว บันทึกใหม่ได้พรุ่งนี้`, SHOP_QR)];
		}
		if (!d?.qty || !point || !(await closeDraft(ctx.db, userId, "donate"))) {
			return [expired("บริจาค")];
		}
		await donate(ctx.db, userId, shop.shop, d.qty, point);
		const unsold = await unsoldToday(ctx.db, userId, shop.shop);
		const receipt = donateReceipt(shop.shop, d.qty, point);
		return unsold
			? [
					receipt,
					text(`คุณยังมี ${unsold} กล่องที่ลงขายอยู่ ถ้าบริจาคกล่องพวกนี้ไปแล้ว ให้ปิดการขาย`, {
						items: [say("ปิดการขาย"), say("ยอดวันนี้")],
					}),
				]
			: [{ ...receipt, quickReply: SHOP_QR }];
	}

	const d = await getDraft(ctx.db, userId, "post");
	if (!d) {
		return [expired("ลงขาย")];
	}
	const v = p.get("v") ?? "";
	const [from, to] = v.split("-");
	const next: DraftData =
		a === "name" ? { ...d, show: v !== "0" } : openSlots(ctx).includes(v) ? { ...d, from, to } : d;
	await saveDraft(ctx.db, userId, "post", next);
	return [nextPostStep(ctx, shop, next)];
}
