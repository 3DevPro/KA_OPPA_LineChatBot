import type { D1Migration } from "cloudflare:test";

declare global {
	namespace Cloudflare {
		interface Env {
			/** Read from migrations/ by vitest.config.ts and applied before the tests. */
			TEST_MIGRATIONS: Array<D1Migration>;
		}
	}
}
