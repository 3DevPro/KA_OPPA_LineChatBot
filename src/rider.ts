/* Rider mode: students with a driving licence take delivery jobs for extra income. */
import { RIDER_SHARE } from "./config.ts";
import { CUSTOMER_QR, ensureMode, RIDER_QR, say, switchMode, text } from "./ctx.ts";
import type { Ctx } from "./ctx.ts";
import {
	acceptJob,
	activeJob,
	completeJob,
	confirmLicence,
	getUser,
	openJobs,
	returnJob,
	riderIncome,
} from "./db.ts";
import { jobCard, jobList, postback, summary } from "./flex.ts";
import type { Message } from "./line.ts";

const askLicence = (): Message => ({
	type: "template",
	altText: "ยืนยันใบขับขี่",
	template: {
		type: "confirm",
		text: `ไรเดอร์ของเก็บตกต้องเป็นนักศึกษาหรือเยาวชนที่มีใบขับขี่ ได้ ฿${RIDER_SHARE} ต่องาน คุณมีใบขับขี่ไหม?`,
		actions: [
			postback("มีใบขับขี่", "a=licence", "มีใบขับขี่"),
			postback("ยังไม่มี", "a=mode&m=customer", "ยังไม่มีใบขับขี่"),
		],
	},
});

const ready = () =>
	text(
		'พร้อมรับงานแล้ว กด "งานส่ง" เพื่อดูงานที่รออยู่\n\nบอทเดโมเชื่อตามที่คุณยืนยัน ในการใช้งานจริงทีมจะตรวจใบขับขี่ก่อน',
		RIDER_QR,
	);

export async function enterRider(ctx: Ctx, userId: string): Promise<Array<Message>> {
	await switchMode(ctx, userId, "rider");
	return [(await getUser(ctx.db, userId)).licence_at ? ready() : askLicence()];
}

/** Exact commands from the rider menu. Returns null for anything else. */
export async function riderText(
	ctx: Ctx,
	userId: string,
	t: string,
): Promise<Array<Message> | null> {
	if (t === "โหมดไรเดอร์") {
		return enterRider(ctx, userId);
	}
	if (!["งานส่ง", "งานของฉัน", "รายได้"].includes(t)) {
		return null;
	}
	if (!(await getUser(ctx.db, userId)).licence_at) {
		return [askLicence()];
	}
	await ensureMode(ctx, userId, "rider");
	if (t === "รายได้") {
		const income = await riderIncome(ctx.db, userId);
		return [
			{
				...summary("รายได้ของฉัน", [
					["วันนี้", `฿${income.today}`],
					["รวมทั้งหมด", `฿${income.total}`],
					["ส่งแล้ว", `${income.jobs} งาน`],
				]),
				quickReply: RIDER_QR,
			},
		];
	}
	const mine = await activeJob(ctx.db, userId);
	if (mine) {
		return [jobCard(mine)];
	}
	if (t === "งานของฉัน") {
		return [text('ยังไม่มีงานที่รับไว้ กด "งานส่ง" เพื่อดูงานที่รออยู่', RIDER_QR)];
	}
	const jobs = await openJobs(ctx.db);
	return jobs.length
		? [jobList(jobs)]
		: [text("ตอนนี้ยังไม่มีงาน งานใหม่จะขึ้นเมื่อลูกค้าเลือกให้ไรเดอร์ส่ง", RIDER_QR)];
}

/** In rider mode a 4-character message is the customer's code, given on arrival. */
export async function riderCode(ctx: Ctx, userId: string, code: string): Promise<Array<Message>> {
	const job = await activeJob(ctx.db, userId);
	const share = job && (await completeJob(ctx.db, userId, code));
	if (!job || share === null) {
		return [text(`รหัส ${code} ไม่ตรงกับงานของคุณ ขอรหัสจากลูกค้าอีกครั้ง`, RIDER_QR)];
	}
	await ctx.notify?.([job.customer], [text("ได้รับของแล้ว ขอบคุณที่ช่วยลดอาหารเหลือทิ้ง", CUSTOMER_QR)]);
	return [text(`ส่งสำเร็จ ได้ ฿${share}`, RIDER_QR)];
}

export async function riderPostback(
	ctx: Ctx,
	userId: string,
	a: string | null,
	p: URLSearchParams,
): Promise<Array<Message> | null> {
	if (a === "licence") {
		await confirmLicence(ctx.db, userId);
		await ctx.showMenu?.(userId, "rider");
		return [ready()];
	}
	if (a !== "accept" && a !== "return") {
		return null;
	}
	if (!(await getUser(ctx.db, userId)).licence_at) {
		return [askLicence()];
	}
	// The customer's code is only read in rider mode, so accepting a job must land there.
	await ensureMode(ctx, userId, "rider");
	const id = Number(p.get("id"));
	if (a === "return") {
		const back = await returnJob(ctx.db, userId, id);
		if (!back) {
			return [text("งานนี้ปิดไปแล้ว", RIDER_QR)];
		}
		await ctx.notify?.(
			[back.customer],
			[text("ไรเดอร์คนเดิมไปส่งไม่ได้ กำลังหาคนใหม่ให้ ระหว่างนี้ยกเลิกการจองได้", CUSTOMER_QR)],
		);
		return [text("คืนงานแล้ว ไรเดอร์คนอื่นรับต่อได้", RIDER_QR)];
	}
	const job = await acceptJob(ctx.db, userId, id);
	if (!job) {
		const mine = await activeJob(ctx.db, userId);
		return mine
			? [text("ส่งงานนี้ให้เสร็จก่อน แล้วค่อยรับงานใหม่"), jobCard(mine)]
			: [text("มีคนรับงานนี้ไปแล้ว", { items: [say("งานส่ง")] })];
	}
	await ctx.notify?.(
		[job.customer],
		[text(`ไรเดอร์รับงานของคุณแล้ว เตรียมรหัส ${job.code} ไว้บอกไรเดอร์ตอนรับของ`, CUSTOMER_QR)],
	);
	return [jobCard(job)];
}
