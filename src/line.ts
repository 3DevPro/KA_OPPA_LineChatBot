/* Thin LINE Messaging API client: signature check, reply, push, multicast. */

const API = "https://api.line.me/v2/bot";
const enc = new TextEncoder();

/** JSON-serialisable value. `undefined` members are dropped by JSON.stringify. */
export type Json =
	| string
	| number
	| boolean
	| null
	| Array<Json>
	| { [key: string]: Json | undefined };
export type Message = { type: string; [key: string]: Json | undefined };

export type LineEvent = {
	type: string;
	replyToken?: string;
	source?: { type: string; userId?: string };
	message?: { type: string; text?: string; latitude?: number; longitude?: number };
	postback?: { data: string };
};

/** Checks `x-line-signature`: base64(HMAC-SHA256(channelSecret, rawBody)). */
export async function verifySignature(
	secret: string,
	body: string,
	signature: string | null,
): Promise<boolean> {
	if (!signature) {
		return false;
	}
	let given: Uint8Array;
	try {
		given = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
	} catch {
		return false;
	}
	const key = await crypto.subtle.importKey(
		"raw",
		enc.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["verify"],
	);
	// subtle.verify compares in constant time.
	return crypto.subtle.verify("HMAC", key, given, enc.encode(body));
}

/** Failures are logged, never thrown: a message that fails must not hide work already saved. */
async function call(token: string, path: string, payload: unknown): Promise<void> {
	try {
		const res = await fetch(`${API}${path}`, {
			method: "POST",
			headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
			body: JSON.stringify(payload),
		});
		if (!res.ok) {
			console.error(`LINE ${path} failed: ${res.status} ${await res.text()}`);
		}
	} catch (error) {
		console.error(`LINE ${path} unreachable`, error);
	}
}

export const reply = (token: string, replyToken: string, messages: Array<Message>) =>
	call(token, "/message/reply", { replyToken, messages: messages.slice(0, 5) });

export const push = (token: string, to: string, messages: Array<Message>) =>
	call(token, "/message/push", { to, messages: messages.slice(0, 5) });

/** Sends to many users, 500 per request (the API limit). */
export async function multicast(
	token: string,
	to: Array<string>,
	messages: Array<Message>,
): Promise<void> {
	for (let i = 0; i < to.length; i += 500) {
		await call(token, "/message/multicast", {
			to: to.slice(i, i + 500),
			messages: messages.slice(0, 5),
		});
	}
}

/** Rich menu alias per mode; scripts/line-setup.mjs creates them. */
export const MENU_ALIAS = {
	customer: "keptok-customer",
	shop: "keptok-shop",
	rider: "keptok-rider",
} as const;

/** Shows one user the menu for their mode. The menu's own tabs switch by themselves; typed commands need this. */
export async function linkMenu(token: string, userId: string, aliasId: string): Promise<void> {
	try {
		const res = await fetch(`${API}/richmenu/alias/${aliasId}`, {
			headers: { authorization: `Bearer ${token}` },
		});
		if (!res.ok) {
			console.error(`LINE rich menu alias ${aliasId} failed: ${res.status} ${await res.text()}`);
			return;
		}
		const { richMenuId } = await res.json<{ richMenuId?: string }>();
		if (richMenuId) {
			await call(token, `/user/${userId}/richmenu/${richMenuId}`, {});
		}
	} catch (error) {
		console.error(`LINE rich menu alias ${aliasId} unreachable`, error);
	}
}
