import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [
		cloudflareTest(async () => ({
			config: true,
			miniflare: {
				// Test-only values; real secrets are set on the deployed Worker.
				bindings: {
					LINE_CHANNEL_SECRET: "test-secret",
					LINE_CHANNEL_ACCESS_TOKEN: "test-token",
					ADMIN_KEY: "test-admin",
					TEST_MIGRATIONS: await readD1Migrations("migrations"),
				},
			},
		})),
	],
	test: { setupFiles: ["./test/apply-migrations.ts"] },
});
