import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "ka-oppa-linechatbot",
		compatibilityDate: "2026-12-16",
		entrypoint,
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			DB: bindings.d1({ name: "keptok-bot-db" }),
			// LINE Developers Console > channel > Basic settings > Channel secret.
			LINE_CHANNEL_SECRET: bindings.secret(),
			// LINE Developers Console > channel > Messaging API > Channel access token (long-lived).
			LINE_CHANNEL_ACCESS_TOKEN: bindings.secret(),
			// A shop back office sends this as `Authorization: Bearer <key>` to POST /api/listings.
			ADMIN_KEY: bindings.secret(),
		},
	},
});
