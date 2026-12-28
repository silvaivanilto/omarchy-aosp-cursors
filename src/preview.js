// Writes a preview page of the built theme and opens it; --no-open only writes it
import { spawn } from "node:child_process";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "./config.js";

const cursorsDir = path.join(paths.theme, "cursors");
const sizes = [18, 24, 30, 36, 48, 72];

// CSS names that differ from the theme's; null = not available in CSS
const cssNames = {
	"all-resize": "all-scroll",
	"handwriting": null,
	"spot-anchor": null,
	"spot-hover": null,
	"spot-touch": null,
};

function readXcursor(buffer) {
	const images = {};
	for (let i = 0; i < buffer.readUInt32LE(12); i++) {
		const size = buffer.readUInt32LE(16 + i * 12 + 4);
		if (!sizes.includes(size)) continue;
		const o = buffer.readUInt32LE(16 + i * 12 + 8);
		const [w, h, x, y, delay] = [16, 20, 24, 28, 32].map(k => buffer.readUInt32LE(o + k));
		images[size] ??= { w, h, x, y, delay, frames: [] };
		images[size].frames.push(buffer.subarray(o + 36, o + 36 + w * h * 4).toString("base64"));
	}
	return images;
}

let entries;
try {
	entries = await readdir(cursorsDir, { withFileTypes: true });
} catch {
	console.error("No build found, please run `node src/build.js` first.");
	process.exit(1);
}

const cursors = [];
for (const entry of entries.filter(e => e.isFile()).sort((a, b) => a.name.localeCompare(b.name))) {
	const css = entry.name in cssNames ? cssNames[entry.name] : entry.name;
	const images = readXcursor(await readFile(path.join(cursorsDir, entry.name)));
	cursors.push({ name: entry.name, css, images });
}

const template = await readFile(path.join(import.meta.dirname, "preview.html"), "utf8");
await writeFile(paths.preview, template.replace("/*DATA*/", () => JSON.stringify({ sizes, cursors })));
console.log(`Preview saved as ${paths.preview}`);

if (!process.argv.includes("--no-open")) {
	const opener = spawn("xdg-open", [paths.preview], { detached: true, stdio: "ignore" });
	opener.on("error", () => console.log("Could not open it automatically, please open the file in a browser."));
	opener.unref();
}
