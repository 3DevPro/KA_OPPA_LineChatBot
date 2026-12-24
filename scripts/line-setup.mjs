// One-time LINE channel setup: points the webhook at the deployed Worker, tests it,
// and installs one rich menu per mode (assets/richmenu-<mode>.jpg). Customer is everyone's default.
//
//   node scripts/line-setup.mjs https://<worker>.workers.dev
//
// Reads LINE_CHANNEL_ACCESS_TOKEN from the environment, or from .dev.vars (git-ignored).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const base = process.argv[2]?.replace(/\/$/, "");
if (!base?.startsWith("https://")) {
	console.error("usage: node scripts/line-setup.mjs https://<worker>.workers.dev");
	process.exit(1);
}

function token() {
	if (process.env.LINE_CHANNEL_ACCESS_TOKEN) {
		return process.env.LINE_CHANNEL_ACCESS_TOKEN;
	}
	const vars = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
	const m = vars.match(/^LINE_CHANNEL_ACCESS_TOKEN\s*=\s*"?([^"\n]+)"?/m);
	if (!m) {
		throw new Error("LINE_CHANNEL_ACCESS_TOKEN not set and not in .dev.vars");
	}
	return m[1].trim();
}
const auth = { authorization: `Bearer ${token()}` };

async function api(method, url, body, type = "application/json") {
	const res = await fetch(url, {
		method,
		headers: { ...auth, ...(body ? { "content-type": type } : null) },
		body: body && type === "application/json" ? JSON.stringify(body) : body,
	});
	const text = await res.text();
	if (!res.ok) {
		throw new Error(`${method} ${url} -> ${res.status} ${text}`);
	}
	return text ? JSON.parse(text) : {};
}
const BOT = "https://api.line.me/v2/bot";

const endpoint = `${base}/webhook`;
await api("PUT", `${BOT}/channel/webhook/endpoint`, { endpoint });
console.log("webhook set:", endpoint);
const test = await api("POST", `${BOT}/channel/webhook/test`, { endpoint });
console.log(
	"webhook test:",
	test.success ? "OK" : `FAILED ${test.statusCode} ${test.reason} ${test.detail}`,
);

// Large menus, drawn by design/richmenu.html (render with scripts/render-richmenu.mjs).
// Left hero 1250x1686, then a 2x2 grid of 625x843 tiles, in the order the design lists them.
const say = (text) => ({ type: "message", label: text, text });
// Switches the menu on the phone at once and tells the bot which mode the user is in.
const toMode = (mode, label) => ({
	type: "richmenuswitch",
	label,
	richMenuAliasId: `keptok-${mode}`,
	data: `a=mode&m=${mode}`,
});
const MENUS = {
	customer: [
		say("ใกล้ฉัน"),
		say("การจองของฉัน"),
		say("ร้านโปรด"),
		toMode("shop", "โหมดร้านค้า"),
		toMode("rider", "โหมดไรเดอร์"),
	],
	shop: [
		say("ลงขาย"),
		say("บริจาค"),
		say("ยอดวันนี้"),
		say("เปลี่ยนร้าน"),
		toMode("customer", "โหมดลูกค้า"),
	],
	rider: [say("งานส่ง"), say("งานของฉัน"), say("รายได้"), say("วิธีใช้"), toMode("customer", "โหมดลูกค้า")],
};
const CELLS = [
	{ x: 0, y: 0, width: 1250, height: 1686 },
	{ x: 1250, y: 0, width: 625, height: 843 },
	{ x: 1875, y: 0, width: 625, height: 843 },
	{ x: 1250, y: 843, width: 625, height: 843 },
	{ x: 1875, y: 843, width: 625, height: 843 },
];

const { richmenus: old = [] } = await api("GET", `${BOT}/richmenu/list`);
const { aliases = [] } = await api("GET", `${BOT}/richmenu/alias/list`);

const installed = {};
for (const [mode, actions] of Object.entries(MENUS)) {
	const { richMenuId } = await api("POST", `${BOT}/richmenu`, {
		size: { width: 2500, height: 1686 },
		selected: true,
		name: `keptok-${mode}`,
		chatBarText: "เมนูเก็บตก",
		areas: actions.map((action, i) => ({ bounds: CELLS[i], action })),
	});
	await api(
		"POST",
		`https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`,
		readFileSync(new URL(`../assets/richmenu-${mode}.jpg`, import.meta.url)),
		"image/jpeg",
	);
	const richMenuAliasId = `keptok-${mode}`;
	await (aliases.some((a) => a.richMenuAliasId === richMenuAliasId)
		? api("POST", `${BOT}/richmenu/alias/${richMenuAliasId}`, { richMenuId })
		: api("POST", `${BOT}/richmenu/alias`, { richMenuAliasId, richMenuId }));
	if (mode === "customer") {
		await api("POST", `${BOT}/user/all/richmenu/${richMenuId}`);
	}
	installed[mode] = richMenuId;
	console.log("rich menu installed:", mode, richMenuId);
}

// Users linked to their own menu would fall back to the default once the old ones go, so relink them.
const cf = (...args) => JSON.parse(execFileSync("cf", args, { encoding: "utf8" }));
const { uuid } = cf("d1", "list").find((d) => d.name === "keptok-bot-db");
const rows = cf(
	"d1",
	"query",
	uuid,
	"--sql",
	"SELECT user_id, mode FROM users WHERE mode != 'customer'",
).flatMap((r) => r.results ?? []);
for (const mode of ["shop", "rider"]) {
	const userIds = rows.filter((r) => r.mode === mode).map((r) => r.user_id);
	for (let i = 0; i < userIds.length; i += 500) {
		await api("POST", `${BOT}/richmenu/bulk/link`, {
			richMenuId: installed[mode],
			userIds: userIds.slice(i, i + 500),
		});
	}
	console.log("relinked:", mode, userIds.length);
}

// Only now remove the menus an earlier run made, so users are never left without one.
for (const m of old.filter((m) => m.name.startsWith("keptok-"))) {
	await api("DELETE", `${BOT}/richmenu/${m.richMenuId}`);
}
