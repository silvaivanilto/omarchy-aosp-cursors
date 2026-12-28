// Writes Hyprcursor shapes, for Hyprland
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { VIEWPORT, paths, theme } from "./config.js";
import { encodePng } from "./raster.js";
import { run } from "./system.js";

// Files that define a shape: { name: content }
function describeShape(cursor, overrides, vectors, images) {
	const files = {};
	const sizeLines = [];
	if (cursor.animated) {
		cursor.frames.forEach(({ name, delay }, i) => {
			files[`${name}.svg`] = vectors[i];
			sizeLines.push(`define_size = 0, ${name}.svg, ${delay}`);
		});
	} else {
		for (const image of images.toSorted((a, b) => a.size - b.size)) {
			const file = `${cursor.name}_${image.size}.png`;
			files[file] = encodePng(image);
			sizeLines.push(`define_size = ${image.size}, ${file}`);
		}
	}
	files["meta.hl"] = [
		`resize_algorithm = ${cursor.animated ? "none" : "bilinear"}`,
		`hotspot_x = ${(cursor.hotspotX / VIEWPORT).toFixed(4)}`,
		`hotspot_y = ${(cursor.hotspotY / VIEWPORT).toFixed(4)}`,
		...overrides.map(alias => `define_override = ${alias}`),
		...sizeLines,
		"",
	].join("\n");
	return files;
}

// vectors: Map of cursor name -> SVG frames; rendered: Map of cursor name -> [{ size, rgba }]
export async function writeHyprcursors(cursors, aliases, vectors, rendered) {
	const work = await mkdtemp(path.join(paths.output, "hyprcursor-"));
	const source = path.join(work, "source");
	const compiled = path.join(work, "compiled");
	await mkdir(source);
	await mkdir(compiled);
	await writeFile(path.join(source, "manifest.hl"), [
		`name = ${theme.id}`,
		`description = ${theme.name} for Omarchy`,
		`version = ${theme.version}`,
		"cursors_directory = hyprcursors",
		"",
	].join("\n"));

	await Promise.all(cursors.map(async cursor => {
		const dir = path.join(source, "hyprcursors", cursor.name);
		await mkdir(dir, { recursive: true });
		const overrides = [...aliases].filter(([, alias]) => alias.cursor === cursor.name).map(([name]) => name);
		const files = describeShape(cursor, overrides, vectors.get(cursor.name), rendered.get(cursor.name));
		await Promise.all(Object.entries(files).map(([name, content]) => writeFile(path.join(dir, name), content)));
	}));

	await run("hyprcursor-util", ["--create", source, "--output", compiled]);
	await cp(path.join(compiled, `theme_${theme.id}`), paths.theme, { recursive: true });
	await rm(work, { recursive: true });
}
