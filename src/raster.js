// Converts SVG to pixels and pixels to PNG
import { spawn } from "node:child_process";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { isInPath } from "./system.js";

const RASTERIZERS = [
	{ name: "resvg", args: size => ["-w", size, "-h", size, "--resources-dir", ".", "-", "-c"] },
	{ name: "rsvg-convert", args: size => ["-w", size, "-h", size, "-f", "png"] },
];

export async function findRasterizer() {
	for (const rasterizer of RASTERIZERS) {
		if (await isInPath(rasterizer.name)) return rasterizer;
	}
	return null;
}

// Supersampling keeps the background from bleeding through where shapes touch
export async function rasterize(rasterizer, svg, size, supersampling = 1) {
	const png = await new Promise((resolve, reject) => {
		const process = spawn(rasterizer.name, rasterizer.args(String(size * supersampling)));
		const output = [];
		const errors = [];
		process.stdout.on("data", chunk => output.push(chunk));
		process.stderr.on("data", chunk => errors.push(chunk));
		process.on("error", reject);
		process.on("close", code => {
			if (code === 0) resolve(Buffer.concat(output));
			else reject(new Error(`${rasterizer.name} exited with ${code}: ${Buffer.concat(errors)}`));
		});
		process.stdin.on("error", () => {}); // Reported by the exit code
		process.stdin.end(svg);
	});
	const image = decodePng(png);
	return supersampling === 1 ? image : downsample(image, supersampling);
}

function paethPredictor(a, b, c) {
	const p = a + b - c;
	const pa = Math.abs(p - a);
	const pb = Math.abs(p - b);
	const pc = Math.abs(p - c);
	if (pa <= pb && pa <= pc) return a;
	if (pb <= pc) return b;
	return c;
}

// Only what the rasterizers write: square, 8-bit RGBA, not interlaced
function decodePng(png) {
	const size = png.readUInt32BE(16);
	const [bitDepth, colorType, , , interlace] = png.subarray(24, 29);
	if (png.readUInt32BE(20) !== size || bitDepth !== 8 || colorType !== 6 || interlace !== 0) {
		throw new Error("Unexpected PNG format");
	}

	const data = [];
	for (let offset = 8; offset < png.length;) {
		const length = png.readUInt32BE(offset);
		const type = png.toString("ascii", offset + 4, offset + 8);
		if (type === "IDAT") data.push(png.subarray(offset + 8, offset + 8 + length));
		offset += length + 12;
	}

	const raw = inflateSync(Buffer.concat(data));
	const stride = size * 4;
	const rgba = Buffer.alloc(size * stride);
	for (let y = 0; y < size; y++) {
		const filter = raw[y * (stride + 1)];
		for (let x = 0; x < stride; x++) {
			const at = y * stride + x;
			const a = x >= 4 ? rgba[at - 4] : 0;
			const b = y > 0 ? rgba[at - stride] : 0;
			const c = x >= 4 && y > 0 ? rgba[at - stride - 4] : 0;
			const predicted = [0, a, b, (a + b) >> 1, filter === 4 ? paethPredictor(a, b, c) : 0][filter];
			rgba[at] = raw[y * (stride + 1) + 1 + x] + predicted;
		}
	}
	return { size, rgba };
}

// Averages blocks of pixels, weighting colors by opacity
function downsample({ size: largeSize, rgba }, factor) {
	const size = largeSize / factor;
	const out = Buffer.alloc(size * size * 4);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			let r = 0, g = 0, b = 0, a = 0;
			for (let sy = y * factor; sy < (y + 1) * factor; sy++) {
				for (let sx = x * factor; sx < (x + 1) * factor; sx++) {
					const i = (sy * largeSize + sx) * 4;
					const alpha = rgba[i + 3];
					r += rgba[i] * alpha;
					g += rgba[i + 1] * alpha;
					b += rgba[i + 2] * alpha;
					a += alpha;
				}
			}
			if (a === 0) continue;
			const o = (y * size + x) * 4;
			out[o] = Math.round(r / a);
			out[o + 1] = Math.round(g / a);
			out[o + 2] = Math.round(b / a);
			out[o + 3] = Math.round(a / (factor * factor));
		}
	}
	return { size, rgba: out };
}

export function encodePng({ size, rgba }) {
	const chunk = (type, data) => {
		const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
		const out = Buffer.alloc(body.length + 8);
		out.writeUInt32BE(data.length, 0);
		body.copy(out, 4);
		out.writeUInt32BE(crc32(body), body.length + 4);
		return out;
	};

	const header = Buffer.alloc(13);
	header.writeUInt32BE(size, 0);
	header.writeUInt32BE(size, 4);
	header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA

	const raw = Buffer.alloc(size * (size * 4 + 1)); // Each row starts with filter type 0
	for (let y = 0; y < size; y++) {
		rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
	}

	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(raw, { level: 9 })),
		chunk("IEND", Buffer.alloc(0)),
	]);
}
