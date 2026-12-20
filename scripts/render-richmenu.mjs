// Renders design/richmenu.html to assets/richmenu.jpg (2500x1686, under LINE's 1 MB limit)
// with headless Chrome, then re-encodes it as JPEG with Pillow.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
// Any Chromium browser works; set CHROME to override.
const chrome =
	process.env.CHROME ??
	[
		"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		"/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
	].find((p) => existsSync(p));
const png = `${root}assets/richmenu-render.png`;
execFileSync(chrome, [
	"--headless=new",
	"--hide-scrollbars",
	"--force-device-scale-factor=1",
	"--window-size=2500,1686",
	"--virtual-time-budget=8000",
	`--screenshot=${png}`,
	`file://${root}design/richmenu.html`,
]);
execFileSync("python3", [
	"-c",
	`from PIL import Image; im=Image.open(${JSON.stringify(png)}).convert("RGB"); print(im.size); im.save(${JSON.stringify(`${root}assets/richmenu.jpg`)}, quality=86, optimize=True)`,
]);
execFileSync("rm", [png]);
console.log("assets/richmenu.jpg");
