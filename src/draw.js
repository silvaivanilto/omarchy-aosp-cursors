// Draws the cursors as SVG
import {
	ADDED_OUTLINES,
	BADGE_GLYPHS,
	DIAGONAL_CURSORS,
	FILL,
	REINFORCED_LINES,
	STROKE,
	VIEWPORT,
	colorMap,
	isInBadgeArea,
	shadow,
} from "./config.js";
import { createDiagonalFit, createGridFit, dropSubpaths } from "./hinting.js";

function resolveColor(name) {
	const color = colorMap[name] ?? name;
	const argb = /^#([0-9a-f]{2})([0-9a-f]{6})$/i.exec(color);
	if (!argb) return { color, opacity: 1 };
	return { color: `#${argb[2]}`, opacity: Number.parseInt(argb[1], 16) / 255 };
}

// With an outline, draws the larger copy that goes behind the shapes instead
function drawPaths(paths, { asShadow = false, outline = null, mapPath = d => d } = {}) {
	return paths.flatMap(({ d, fill, evenOdd }) => {
		const { color, opacity } = resolveColor(fill);
		const data = mapPath(d);
		if (opacity === 0 || data === "") return [];
		if (outline) {
			const outlineColor = asShadow ? shadow.color : resolveColor(outline.color).color;
			const stroke = `stroke="${outlineColor}" stroke-width="${2 * outline.width}" stroke-linejoin="round"`;
			return `<path d="${data}" fill="${outlineColor}" ${stroke} />`;
		}
		const fillOpacity = opacity < 1 ? ` fill-opacity="${Number(opacity.toFixed(4))}"` : "";
		const fillRule = evenOdd ? ` fill-rule="evenodd"` : "";
		return `<path d="${data}" fill="${asShadow ? shadow.color : color}"${fillOpacity}${fillRule} />`;
	});
}

function composeSvg(size, scale, shapes, shadowShapes) {
	const px = v => Number((v * scale).toFixed(4));
	const shadowGroup = !shadow.enabled ? "" : `  <defs>
    <filter id="shadow" x="-25%" y="-25%" width="150%" height="150%" color-interpolation-filters="sRGB">
      <feGaussianBlur stdDeviation="${px(shadow.blur)}" />
    </filter>
  </defs>
  <g filter="url(#shadow)" opacity="${shadow.opacity}" transform="translate(0, ${px(shadow.offsetY)})">
    ${shadowShapes.join("\n    ")}
  </g>
`;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
${shadowGroup}  ${shapes.join("\n  ")}
</svg>
`;
}

// Unfitted drawing, for animated cursors
export function drawVector(cursorName, paths) {
	const outline = ADDED_OUTLINES[cursorName];
	const outlineShapes = outline ? drawPaths(paths, { outline }) : [];
	const shadowShapes = drawPaths(paths, { asShadow: true, outline });
	return composeSvg(VIEWPORT, 1, [...outlineShapes, ...drawPaths(paths)], shadowShapes);
}

function cross(size, length, thickness, radius = thickness / 2) {
	const near = (size - thickness) / 2;
	const far = (size - length) / 2;
	return [
		{ x: near, y: far, width: thickness, height: length, radius },
		{ x: far, y: near, width: length, height: thickness, radius },
	];
}

// Cursors made of straight bars, laid out in whole pixels
const BAR_CURSORS = {
	"text": (size, scale, centered) => {
		const width = centered(2, 2);
		const height = Math.round(16 * scale);
		return [{ x: (size - width) / 2, y: Math.round(3 * scale), width, height, radius: width / 2 }];
	},
	"vertical-text": (size, scale, centered) => {
		const height = centered(2, 2);
		const x = Math.round(4 * scale);
		return [{ x, y: (size - height) / 2, width: size - 2 * x, height, radius: height / 2 }];
	},
	"crosshair": (size, scale, centered) => cross(size, centered(16, 10), centered(1.5, 2)),
	// At least 4px thick, to stay distinct from the crosshair
	"cell": (size, scale, centered) => cross(size, centered(16, 10), centered(2.67, 4), Math.max(1, Math.round(scale))),
};

function drawBars(cursorName, size) {
	const scale = size / VIEWPORT;
	// Same parity as the canvas, so centered edges land on whole pixels
	const centered = (units, min) => {
		const exact = units * scale;
		const thickness = Math.max(min, Math.round(exact));
		if ((size - thickness) % 2 === 0) return thickness;
		const [down, up] = [thickness - 1, thickness + 1];
		return down >= min && Math.abs(exact - down) <= Math.abs(exact - up) ? down : up;
	};
	const border = Math.max(1, Math.round(scale));
	const bars = BAR_CURSORS[cursorName](size, scale, centered);
	const draw = (color, grow) => bars.map(({ x, y, width, height, radius }) => {
		const position = `x="${x - grow}" y="${y - grow}"`;
		const dimensions = `width="${width + 2 * grow}" height="${height + 2 * grow}"`;
		return `<rect ${position} ${dimensions} rx="${radius + grow}" fill="${color}" />`;
	});
	const shapes = [...draw(resolveColor(STROKE).color, border), ...draw(resolveColor(FILL).color, 0)];
	return composeSvg(size, scale, shapes, draw(shadow.color, border));
}

// Pixel art badge with a 1px outline
function drawBadge({ centerX, centerY, roundOutline }, rows, size, asShadow = false) {
	const scale = size / VIEWPORT;
	const color = name => asShadow ? shadow.color : resolveColor(name).color;
	const x0 = Math.min(size - rows[0].length - 1, Math.round(centerX * scale - rows[0].length / 2));
	const y0 = Math.max(1, Math.round(centerY * scale - rows.length / 2));
	const outline = new Set();
	const fill = [];
	rows.forEach((row, y) => [...row].forEach((cell, x) => {
		if (cell === ".") return;
		if (cell === "#") fill.push([x, y]);
		for (let dy = -1; dy <= 1; dy++) {
			for (let dx = -1; dx <= 1; dx++) {
				if (!roundOutline || dx === 0 || dy === 0) outline.add(`${x + dx},${y + dy}`);
			}
		}
	}));

	const drawCells = (cells, name) => {
		const d = cells.map(([x, y]) => `M${x0 + x} ${y0 + y}h1v1h-1z`).join("");
		return `<path d="${d}" fill="${color(name)}" />`;
	};
	return [
		drawCells([...outline].map(key => key.split(",").map(Number)), STROKE),
		drawCells(fill, FILL),
	];
}

// Moves the straight edges of the drawing to whole pixels
function drawFitted(cursorName, paths, size) {
	const scale = size / VIEWPORT;
	const badge = BADGE_GLYPHS[cursorName];
	const glyph = badge?.glyphs.find(({ maxSize }) => size <= maxSize);
	const prepare = d => glyph ? dropSubpaths(d, isInBadgeArea) : d;
	const createFit = DIAGONAL_CURSORS.has(cursorName) ? createDiagonalFit : createGridFit;
	const fit = createFit(paths.map(({ d }) => prepare(d)), scale, VIEWPORT);
	const mapPath = d => fit(prepare(d));

	const shapes = drawPaths(paths, { mapPath });
	const shadowShapes = drawPaths(paths, { mapPath, asShadow: true });
	const line = REINFORCED_LINES[cursorName];
	if (line && size <= line.maxSize) {
		const width = Number((line.width * scale).toFixed(3));
		const stroke = `stroke="${resolveColor(line.color).color}" stroke-width="${width}"`;
		shapes.push(`<path d="${mapPath(line.path)}" fill="none" ${stroke} />`);
	}
	if (glyph) {
		shapes.push(...drawBadge(badge, glyph.rows, size));
		shadowShapes.push(...drawBadge(badge, glyph.rows, size, true));
	}
	return composeSvg(size, scale, shapes, shadowShapes);
}

// Drawing fitted to the pixels of one size, for static cursors
export function drawAtSize(cursorName, paths, size) {
	return cursorName in BAR_CURSORS ? drawBars(cursorName, size) : drawFitted(cursorName, paths, size);
}
