// One-time LINE channel setup: points the webhook at the deployed Worker, tests it,
// and installs the rich menu (assets/richmenu.jpg) as the default for every user.
//
//   node scripts/line-setup.mjs https://<worker>.workers.dev
//
// Reads LINE_CHANNEL_ACCESS_TOKEN from the environment, or from .dev.vars (git-ignored).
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

// Replace any rich menus this script made before.
const { richmenus = [] } = await api("GET", `${BOT}/richmenu/list`);
for (const m of richmenus.filter((m) => m.name === "keptok-main")) {
	await api("DELETE", `${BOT}/richmenu/${m.richMenuId}`);
}

// Large menu, drawn by design/richmenu.html (render with scripts/render-richmenu.mjs).
// Left hero 1250x1686, then a 2x2 grid of 625x843 tiles. Each tap sends the text to the bot.
const W = 2500;
const H = 1686;
const area = (x, y, width, height, text) => ({
	bounds: { x, y, width, height },
	action: { type: "message", label: text, text },
});
const { richMenuId } = await api("POST", `${BOT}/richmenu`, {
	size: { width: W, height: H },
	selected: true,
	name: "keptok-main",
	chatBarText: "เมนูเก็บตก",
	areas: [
		area(0, 0, 1250, 1686, "ใกล้ฉัน"),
		area(1250, 0, 625, 843, "การจองของฉัน"),
		area(1875, 0, 625, 843, "ร้านโปรด"),
		area(1250, 843, 625, 843, "SDGs"),
		area(1875, 843, 625, 843, "วิธีใช้"),
	],
});
await api(
	"POST",
	`https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`,
	readFileSync(new URL("../assets/richmenu.jpg", import.meta.url)),
	"image/jpeg",
);
await api("POST", `${BOT}/user/all/richmenu/${richMenuId}`);
console.log("rich menu installed:", richMenuId);
