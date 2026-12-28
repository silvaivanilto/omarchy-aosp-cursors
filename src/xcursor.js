// Writes XCursor files, for GTK, Qt and XWayland apps
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { VIEWPORT, paths } from "./config.js";

const IMAGE_TYPE = 0xfffd0002;
const FILE_HEADER_SIZE = 16;
const TOC_ENTRY_SIZE = 12;
const IMAGE_HEADER_SIZE = 36;

function writeUInt32s(buffer, offset, values) {
	values.forEach((value, i) => buffer.writeUInt32LE(value, offset + i * 4));
}

// images: [{ size, rgba, delay }]
function encodeXcursor(images, hotspotX, hotspotY) {
	const imagesOffset = FILE_HEADER_SIZE + images.length * TOC_ENTRY_SIZE;
	const length = images.reduce((sum, { rgba }) => sum + IMAGE_HEADER_SIZE + rgba.length, imagesOffset);
	const out = Buffer.alloc(length);
	out.write("Xcur", 0, "ascii");
	writeUInt32s(out, 4, [FILE_HEADER_SIZE, 0x00010000, images.length]);

	let offset = imagesOffset;
	images.forEach(({ size, rgba, delay }, i) => {
		// Unfitted, to match Hyprcursor's single hotspot for all sizes
		const toPixel = v => Math.floor(v * size / VIEWPORT + 1e-6);
		writeUInt32s(out, FILE_HEADER_SIZE + i * TOC_ENTRY_SIZE, [IMAGE_TYPE, size, offset]);
		writeUInt32s(out, offset, [
			IMAGE_HEADER_SIZE, IMAGE_TYPE, size, 1, size, size, toPixel(hotspotX), toPixel(hotspotY), delay,
		]);
		offset += IMAGE_HEADER_SIZE;

		// Premultiplied BGRA
		for (let p = 0; p < rgba.length; p += 4) {
			const alpha = rgba[p + 3];
			for (let c = 0; c < 3; c++) out[offset + p + c] = Math.round(rgba[p + 2 - c] * alpha / 255);
			out[offset + p + 3] = alpha;
		}
		offset += rgba.length;
	});
	return out;
}

// rendered: Map of cursor name -> [{ size, rgba, delay }]
export async function writeXcursors(cursors, aliases, rendered) {
	const dir = path.join(paths.theme, "cursors");
	await mkdir(dir, { recursive: true });
	await Promise.all([
		...cursors.map(({ name, hotspotX, hotspotY }) =>
			writeFile(path.join(dir, name), encodeXcursor(rendered.get(name), hotspotX, hotspotY))),
		...[...aliases].map(([alias, { target }]) => symlink(target, path.join(dir, alias))),
	]);
}
