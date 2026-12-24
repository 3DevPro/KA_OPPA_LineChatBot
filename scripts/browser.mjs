// Screenshot helper shared by the render scripts.
import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("..", import.meta.url));
// Any Chromium browser works; set CHROME to override.
const chrome =
	process.env.CHROME ??
	[
		"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		"/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
	].find((p) => existsSync(p));

/** Saves `page` (path from the repo root, may carry a #hash) to `out` as .jpg, or .png with transparency. */
export function screenshot(page, out, width, height, scale = 1) {
	const png = out.endsWith(".png");
	const shot = png ? `${root}${out}` : `${root}${out}.tmp.png`;
	execFileSync(
		chrome,
		[
			"--headless=new",
			"--hide-scrollbars",
			"--allow-file-access-from-files",
			`--force-device-scale-factor=${scale}`,
			// Chromium will not go narrower than 500px, so shoot wide and crop.
			`--window-size=${Math.max(width, 600)},${height}`,
			"--virtual-time-budget=8000",
			...(png ? ["--default-background-color=00000000"] : []),
			`--screenshot=${shot}`,
			`file://${root}${page}`,
		],
		{ stdio: "ignore" },
	);
	execFileSync("python3", [
		"-c",
		`import sys; from PIL import Image
im = Image.open(sys.argv[1]); im = im.crop((0, 0, int(sys.argv[3]), int(sys.argv[4])))
im.save(sys.argv[2]) if sys.argv[2].endswith(".png") else im.convert("RGB").save(sys.argv[2], quality=86, optimize=True)`,
		shot,
		`${root}${out}`,
		String(width * scale),
		String(height * scale),
	]);
	if (!png) {
		rmSync(shot);
	}
	console.log(out);
}
