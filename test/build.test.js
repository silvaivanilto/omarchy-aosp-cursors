// End-to-end tests on temporary copies, with only the listed tools in PATH, so the real
// output and desktop are never touched
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);

const root = path.join(import.meta.dirname, "..");
const find = tool => process.env.PATH.split(path.delimiter)
	.map(dir => path.join(dir, tool))
	.find(file => existsSync(file));
const rasterizers = ["resvg", "rsvg-convert"].filter(tool => find(tool));
const options = {
	concurrency: 3,
	skip: rasterizers.length === 0 && "no SVG rasterizer installed"
		|| !["hyprcursor-util", "unzip"].every(tool => find(tool)) && "hyprcursor-util or unzip not installed",
};

async function setup(t, tools = [rasterizers[0], "hyprcursor-util"]) {
	const dir = await mkdtemp(path.join(tmpdir(), "omarchy-aosp-cursors-test-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const project = path.join(dir, "project");
	await mkdir(project);
	for (const f of ["src", "assets", "package.json", "NOTICE"]) {
		await cp(path.join(root, f), path.join(project, f), { recursive: true });
	}
	const bin = path.join(dir, "bin");
	await mkdir(bin);
	for (const tool of ["tar", "xz", "sh", ...tools]) {
		assert.ok(find(tool), `${tool} is required`);
		await symlink(await realpath(find(tool)), path.join(bin, tool));
	}
	const build = (env = {}, args = []) => new Promise(resolve => {
		execFile(process.execPath, [path.join(project, "src/build.js"), ...args], {
			cwd: dir, // Not the project root, on purpose
			env: { PATH: bin, HOME: dir, ...env },
			maxBuffer: 1 << 24,
		}, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }));
	});
	return { dir, theme: path.join(project, "output/aosp"), project, build };
}

async function readXcursor(file) {
	const b = await readFile(file);
	assert.equal(b.toString("ascii", 0, 4), "Xcur");
	return Array.from({ length: b.readUInt32LE(12) }, (_, i) => {
		const size = b.readUInt32LE(16 + i * 12 + 4);
		const o = b.readUInt32LE(16 + i * 12 + 8);
		const [width, height, xhot, yhot] = [16, 20, 24, 28].map(k => b.readUInt32LE(o + k));
		const pixels = b.subarray(o + 36, o + 36 + width * height * 4);
		assert.equal(pixels.length, width * height * 4);
		assert.ok(xhot < width && yhot < height);
		return { size, width, pixels, xhot, yhot };
	});
}

async function readShapeFile(theme, cursor, file) {
	const archive = path.join(theme, "hyprcursors", `${cursor}.hlc`);
	return (await run("unzip", ["-p", archive, file], { encoding: "buffer" })).stdout;
}

test("build", options, async t => {
	// Shared by the tests that only read the result
	const { theme: plainTheme, build: buildPlain } = await setup(t);
	const plainBuild = buildPlain({ ADD_SHADOW: "false" });
	const plain = async () => {
		const result = await plainBuild;
		assert.equal(result.code, 0, result.stderr);
		return plainTheme;
	};

	for (const tool of rasterizers) {
		t.test(`valid, distinct cursors with ${tool}`, async t => {
			const { theme, build } = await setup(t, [tool, "hyprcursor-util"]);
			const result = await build();
			assert.equal(result.code, 0, result.stderr);
			assert.doesNotMatch(result.stderr, /Warning/);

			const dir = path.join(theme, "cursors");
			for (const name of await readdir(dir)) {
				assert.ok(existsSync(path.join(dir, name)), `broken alias: ${name}`);
				assert.ok((await readXcursor(path.join(dir, name))).length >= 10);
			}
			const cell = await readXcursor(path.join(dir, "cell"));
			const crosshair = await readXcursor(path.join(dir, "crosshair"));
			const weight = img => img.pixels.reduce((sum, v, i) => i % 4 === 3 ? sum + v : sum, 0);
			cell.forEach((img, i) => {
				assert.ok(weight(img) > weight(crosshair[i]), `cell must be bolder than crosshair at ${img.size}px`);
			});
		});
	}

	t.test("straight edges land on whole pixels", async t => {
		const theme = await plain();
		// A row or column through the straight part of each shape
		const lines = [["default", true, 12], ["grab", true, 8], ["ew-resize", false, 12], ["ns-resize", true, 12]];
		for (const [name, isRow, at] of lines) {
			for (const { size, width, pixels } of await readXcursor(path.join(theme, "cursors", name))) {
				if (size < 24) continue;
				const line = Math.floor(at * size / 24);
				// Only the left side of the arrow is straight
				const end = name === "default" ? width / 4 : width;
				for (let i = 0; i < end; i++) {
					const o = (isRow ? line * width + i : i * width + line) * 4;
					const [b, , , a] = pixels.subarray(o, o + 4);
					const isSharp = [a, b].every(value => value < 8 || value > 247);
					assert.ok(isSharp, `${name} is blurry at ${size}px (pixel ${i}: ${b}, ${a})`);
				}
			}
		}
	});

	t.test("symmetric cursors stay symmetric", async t => {
		const theme = await plain();
		const load = name => readXcursor(path.join(theme, "cursors", name));
		const mirrorX = (x, y, w) => [w - 1 - x, y];
		const mirrorY = (x, y, w) => [x, w - 1 - y];
		const transpose = (x, y) => [y, x];
		for (const [name, other, map] of [
			["ew-resize", "ew-resize", mirrorX],
			["ew-resize", "ew-resize", mirrorY],
			["ew-resize", "ns-resize", transpose],
			["all-resize", "all-resize", mirrorX],
			["all-resize", "all-resize", mirrorY],
			["nwse-resize", "nesw-resize", mirrorX],
			["nwse-resize", "nwse-resize", transpose],
		]) {
			const others = await load(other);
			(await load(name)).forEach(({ size, width, pixels }, i) => {
				for (let y = 0; y < width; y++) {
					for (let x = 0; x < width; x++) {
						const [mx, my] = map(x, y, width);
						for (const channel of [0, 3]) {
							const value = pixels[(y * width + x) * 4 + channel];
							const otherValue = others[i].pixels[(my * width + mx) * 4 + channel];
							const difference = Math.abs(value - otherValue);
							// The original drawings are slightly off
							const message = `${name} vs ${other} (${map.name}) differ by ${difference} at ${size}px`;
							assert.ok(difference < 48, message);
						}
					}
				}
			});
		}
	});

	t.test("zero is a valid shadow setting", async t => {
		const { theme, build } = await setup(t);
		const cursor = path.join(theme, "cursors/default");
		const result = await build({ SHADOW_BLUR: "0", SHADOW_OFFSET_Y: "0", SHADOW_OPACITY: "0" });
		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(await readFile(cursor), await readFile(path.join(await plain(), "cursors/default")));
	});

	t.test("hyprcursor sizes match the PNG canvas", async t => {
		const theme = await plain();
		const meta = (await readShapeFile(theme, "text", "meta.hl")).toString();
		const sizes = [...meta.matchAll(/define_size = (\d+), (\S+)/g)];
		assert.ok(sizes.length >= 10);
		for (const [, size, file] of sizes) {
			assert.equal((await readShapeFile(theme, "text", file)).readUInt32BE(16), Number(size));
		}
	});

	t.test("hyprcursor and xcursor hotspots agree", async t => {
		const theme = await plain();
		for (const entry of await readdir(path.join(theme, "cursors"), { withFileTypes: true })) {
			if (!entry.isFile()) continue;
			const meta = (await readShapeFile(theme, entry.name, "meta.hl")).toString();
			const [hx, hy] = ["x", "y"].map(axis => Number(meta.match(`hotspot_${axis} = ([\\d.]+)`)[1]));
			for (const { size, xhot, yhot } of await readXcursor(path.join(theme, "cursors", entry.name))) {
				const expected = [hx, hy].map(v => Math.floor(v * size + 0.01));
				assert.deepEqual([xhot, yhot], expected, `${entry.name} at ${size}px`);
			}
		}
	});

	t.test("install replaces the previous theme and leaves nothing behind", async t => {
		const { dir, build } = await setup(t);
		const icons = path.join(dir, "data/icons");
		await mkdir(path.join(icons, "aosp"), { recursive: true });
		await writeFile(path.join(icons, "aosp/stale"), "");
		const env = { XDG_DATA_HOME: path.join(dir, "data"), XDG_CACHE_HOME: path.join(dir, "cache") };
		const result = await build(env, ["--install"]);
		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(await readdir(icons), ["aosp"]);
		assert.ok(existsSync(path.join(icons, "aosp/cursors/left_ptr")));
		assert.ok(!existsSync(path.join(icons, "aosp/stale")));
	});

	for (const [missing, tools] of [["resvg", ["hyprcursor-util"]], ["hyprcursor-util", [rasterizers[0]]]]) {
		t.test(`previous output is kept when ${missing} is missing`, async t => {
			const { project, build } = await setup(t, tools);
			await mkdir(path.join(project, "output"));
			await writeFile(path.join(project, "output/keep"), "");
			const result = await build();
			assert.equal(result.code, 1);
			assert.ok(result.stderr.includes(missing));
			assert.ok(existsSync(path.join(project, "output/keep")));
		});
	}
});
