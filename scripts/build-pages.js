const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const output = path.join(root, "dist");
const pages = [
	"index.html",
	"admin.html",
	"mujeres.html",
	"hombres.html",
	"ninos.html",
	"ninas.html",
	"unisex.html",
	"admin.css",
	"admin.js",
	"style.css",
	"js.js",
];
const images = [
	"hombre-portada.jpg",
	"mujer-portada.jpg",
	"niña-portada.jpg",
	"niño-portada.webp",
	"unisex-portada.jpg",
];

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(path.join(output, "assets"), { recursive: true });

for (const filename of pages) {
	fs.copyFileSync(path.join(root, filename), path.join(output, filename));
}

for (const filename of ["unisex-adultos.html", "unisex-ninos.html"]) {
	fs.copyFileSync(path.join(root, "unisex.html"), path.join(output, filename));
}

for (const filename of images) {
	fs.copyFileSync(path.join(root, filename), path.join(output, "assets", filename));
}

fs.writeFileSync(path.join(output, "_headers"), [
	"/*",
	"  X-Content-Type-Options: nosniff",
	"  Referrer-Policy: strict-origin-when-cross-origin",
	"  X-Frame-Options: DENY",
	"  Content-Security-Policy: default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; script-src 'self'; connect-src 'self'; frame-src https://maps.google.com https://www.google.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
	"",
].join("\n"));
