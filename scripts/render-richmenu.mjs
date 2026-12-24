// Renders the LINE artwork with a headless Chromium browser and saves it as JPEG with Pillow:
//   design/richmenu.html#<mode>  -> assets/richmenu-<mode>.jpg  (2500x1686, under LINE's 1 MB limit)
//   design/hidden-shop.html      -> public/img/hidden-shop.jpg
import { screenshot } from "./browser.mjs";

for (const mode of ["customer", "shop", "rider"]) {
	screenshot(`design/richmenu.html#${mode}`, `assets/richmenu-${mode}.jpg`, 2500, 1686);
}
screenshot("design/hidden-shop.html", "public/img/hidden-shop.jpg", 960, 624);
