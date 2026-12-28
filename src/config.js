// Theme settings
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const readJson = file => JSON.parse(readFileSync(path.join(root, file), "utf8"));

function envNumber(name, fallback) {
	const value = Number.parseFloat(process.env[name]);
	return Number.isFinite(value) ? value : fallback;
}

export const theme = {
	name: "AOSP Cursors",
	id: "aosp",
	version: readJson("package.json").version,
};

const outputDir = path.join(root, "output");
export const paths = {
	notice: path.join(root, "NOTICE"),
	icons: path.join(root, "assets/vector"), // Hotspots
	drawables: path.join(root, "assets/vector/drawable"), // Shapes
	aliases: path.join(root, "assets/alias.list"),
	output: outputDir,
	theme: path.join(outputDir, theme.id),
	archive: path.join(outputDir, `${theme.id}.tar.xz`),
	preview: path.join(outputDir, "preview.html"),
};

// Width and height of all drawables, in drawing units
export const VIEWPORT = 24;

// In pixels: 24 at 1x is 30 at 1.25x, 36 at 1.5x and 48 at 2x
export const sizes = [18, 24, 30, 36, 42, 48, 54, 60, 66, 72];

// Hyprland only: 24 at 1.33x, 1.6x, 1.67x and 2.67x, plus large sizes
export const hyprcursorExtraSizes = [32, 38, 40, 64, 96, 144];

// Blur and offset are in drawing units
export const shadow = {
	enabled: process.env.ADD_SHADOW !== "false",
	blur: envNumber("SHADOW_BLUR", 0.55),
	offsetY: envNumber("SHADOW_OFFSET_Y", 0.75),
	opacity: envNumber("SHADOW_OPACITY", 0.3),
	color: "#000",
};

// Android color attributes (or hex colors) to colors
export const colorMap = readJson("assets/color_map.json");

// Android pointer names to standard names
export const nameMap = readJson("assets/name_map.json");

export const FILL = "?attr/pointerIconVectorFill";
export const STROKE = "?attr/pointerIconVectorStroke";
const STROKE_INVERSE = "?attr/pointerIconVectorStrokeInverse";

// Cursors without horizontal or vertical edges
export const DIAGONAL_CURSORS = new Set(["nwse-resize", "nesw-resize"]);

// Outlines for shapes that would vanish on a background of the same color
export const ADDED_OUTLINES = {
	"wait": { color: STROKE_INVERSE, width: 0.65 },
};

// Diagonal lines redrawn thicker up to maxSize, where they look washed out
export const REINFORCED_LINES = {
	"no-drop": { path: "M15.38 4.38L19.62 8.62", color: "#B22A25", width: 1.45, maxSize: 42 },
};

// Pixel art for details too small for vectors (# = fill, o = stroke); above maxSize the vectors are kept
export const BADGE_GLYPHS = {
	"context-menu": {
		centerX: 18.15,
		centerY: 5.46,
		roundOutline: true,
		glyphs: [
			{ maxSize: 32, rows: ["#####", "#ooo#", "#####", "#ooo#", "#####"] },
			{ maxSize: 42, rows: ["#######", "#ooooo#", "#######", "#ooooo#", "#######", "#ooooo#", "#######"] },
		],
	},
	"help": {
		centerX: 17.6,
		centerY: 5,
		roundOutline: false,
		glyphs: [
			{ maxSize: 24, rows: [".##.", "#..#", "..#.", ".#..", "....", ".#.."] },
			{ maxSize: 32, rows: [".###.", "#...#", "....#", "..##.", "..#..", ".....", "..#.."] },
		],
	},
};

export const isInBadgeArea = box => box.minX > 14 && box.maxY < 10;
