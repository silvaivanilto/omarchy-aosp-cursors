// Builds the theme; --install also installs and applies it
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { readAliases, readCursors } from "./assets.js";
import { hyprcursorExtraSizes, paths, sizes, theme } from "./config.js";
import { drawAtSize, drawVector } from "./draw.js";
import { writeHyprcursors } from "./hyprcursor.js";
import { install } from "./install.js";
import { findRasterizer, rasterize } from "./raster.js";
import { isInPath, mapWithLimit, run } from "./system.js";
import { writeXcursors } from "./xcursor.js";

function fail(message) {
	console.error(message);
	process.exit(1);
}

// Check everything before touching the previous output
const rasterizer = await findRasterizer();
if (!rasterizer) fail("Neither resvg nor rsvg-convert was found in PATH, please install resvg.");
if (!(await isInPath("hyprcursor-util"))) fail("hyprcursor-util was not found in PATH, please install hyprcursor.");
const cursors = await readCursors();
const aliases = await readAliases(new Set(cursors.map(({ name }) => name)));

await rm(paths.output, { recursive: true, force: true });
await mkdir(paths.theme, { recursive: true });

// Animated cursors are drawn once and scaled, static ones are drawn for each size
const vectors = new Map(cursors.filter(({ animated }) => animated)
	.map(({ name, frames }) => [name, frames.map(frame => drawVector(name, frame.paths))]));

const jobs = cursors.flatMap(({ name, animated, frames }) => {
	const jobSizes = animated ? sizes : [...sizes, ...hyprcursorExtraSizes];
	return jobSizes.flatMap(size => frames.map(({ paths, delay }, frame) => (
		{ name, animated, size, paths, delay, frame }
	)));
});

console.log(`Rendering ${cursors.length} cursors with ${rasterizer.name}...`);
const images = await mapWithLimit(jobs, availableParallelism(), async job => {
	const { name, animated, size, paths, delay, frame } = job;
	const { rgba } = animated
		? await rasterize(rasterizer, vectors.get(name)[frame], size)
		: await rasterize(rasterizer, drawAtSize(name, paths, size), size, size <= 48 ? 8 : 4);
	return { name, size, rgba, delay };
});
const rendered = Map.groupBy(images, ({ name }) => name);

const xcursorImages = new Map([...rendered].map(([name, list]) => (
	[name, list.filter(({ size }) => sizes.includes(size))]
)));
await writeXcursors(cursors, aliases, xcursorImages);
await writeHyprcursors(cursors, aliases, vectors, rendered);
await writeFile(path.join(paths.theme, "index.theme"), `[Icon Theme]\nName=${theme.name}\n`);
await copyFile(paths.notice, path.join(paths.theme, "NOTICE"));
await run("tar", ["-cJf", paths.archive, "-C", paths.output, theme.id]);
console.log(`Built ${paths.theme}`);

if (process.argv.includes("--install")) await install();
