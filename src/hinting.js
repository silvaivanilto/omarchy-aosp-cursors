// Grid fitting, like font hinting: moves straight edges (guides) to whole pixels and
// interpolates everything in between

const ARG_COUNT = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

function tokenizePath(d) {
	const commands = [];
	for (const [command, type, text] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
		const count = ARG_COUNT[type.toUpperCase()];
		if (count === 0) {
			commands.push([type]);
			continue;
		}

		const args = [];
		let pos = 0;
		while (pos < text.length) {
			// Arc flags may have no separators ("a1 1 0 012 2")
			const isFlag = count === 7 && (args.length % 7 === 3 || args.length % 7 === 4);
			const numberRe = isFlag ? /[\s,]*([01])/y : /[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy;
			numberRe.lastIndex = pos;
			const number = numberRe.exec(text);
			if (!number) {
				if (text.slice(pos).trim() === "") break;
				throw new Error(`Invalid path data: ${text.slice(pos)}`);
			}
			args.push(Number(number[1]));
			pos = numberRe.lastIndex;
		}
		if (args.length === 0 || args.length % count !== 0) throw new Error(`Invalid path command: ${command}`);
		for (let i = 0; i < args.length; i += count) {
			// Extra coordinates after a moveto are linetos
			const actual = i > 0 && type === "M" ? "L" : i > 0 && type === "m" ? "l" : type;
			commands.push([actual, ...args.slice(i, i + count)]);
		}
	}
	return commands;
}

// See https://www.w3.org/TR/SVG/implnote.html#ArcImplementationNotes
function arcToCubics(x1, y1, rx, ry, rotation, largeArc, sweep, x2, y2) {
	if (x1 === x2 && y1 === y2) return [];
	rx = Math.abs(rx);
	ry = Math.abs(ry);
	if (rx === 0 || ry === 0) return [["L", x2, y2]];

	const phi = rotation * Math.PI / 180;
	const cos = Math.cos(phi);
	const sin = Math.sin(phi);
	const dx = (x1 - x2) / 2;
	const dy = (y1 - y2) / 2;
	const xp = cos * dx + sin * dy;
	const yp = -sin * dx + cos * dy;
	const lambda = (xp / rx) ** 2 + (yp / ry) ** 2;
	if (lambda > 1) {
		rx *= Math.sqrt(lambda);
		ry *= Math.sqrt(lambda);
	}
	const denominator = (rx * yp) ** 2 + (ry * xp) ** 2;
	const factor = (largeArc === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - denominator) / denominator));
	const cxp = factor * rx * yp / ry;
	const cyp = -factor * ry * xp / rx;
	const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
	const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
	const start = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
	let delta = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - start;
	if (sweep && delta < 0) delta += 2 * Math.PI;
	if (!sweep && delta > 0) delta -= 2 * Math.PI;

	// Split at the axis extremes, so round tops and sides can sit on a guide
	const angles = [start];
	const quarter = Math.PI / 2;
	const direction = Math.sign(delta);
	let next = direction > 0 ? Math.floor(start / quarter + 1e-6) + 1 : Math.ceil(start / quarter - 1e-6) - 1;
	while (direction * (start + delta - next * quarter) > 1e-6) {
		angles.push(next * quarter);
		next += direction;
	}
	angles.push(start + delta);

	const point = (u, v) => [cx + rx * u * cos - ry * v * sin, cy + rx * u * sin + ry * v * cos];
	const cubics = [];
	for (let i = 1; i < angles.length; i++) {
		const [a, b] = [angles[i - 1], angles[i]];
		const k = 4 / 3 * Math.tan((b - a) / 4);
		const end = i === angles.length - 1 ? [x2, y2] : point(Math.cos(b), Math.sin(b));
		cubics.push([
			"C",
			...point(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)),
			...point(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)),
			...end,
		]);
	}
	return cubics;
}

// Converts path data to absolute M, L, C and Z commands
function normalizePath(d) {
	const out = [];
	let x = 0, y = 0, startX = 0, startY = 0;
	let control = null; // Last control point, for S and T
	let previous = "";
	for (const [type, ...args] of tokenizePath(d)) {
		const op = type.toUpperCase();
		const relative = type !== op;
		const ax = v => relative ? x + v : v;
		const ay = v => relative ? y + v : v;
		const cubic = (x1, y1, x2, y2, ex, ey) => out.push(["C", x1, y1, x2, y2, ex, ey]);
		const quad = (qx, qy, ex, ey) => cubic(
			x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y),
			ex + 2 / 3 * (qx - ex), ey + 2 / 3 * (qy - ey),
			ex, ey,
		);
		const reflect = ops => ops.includes(previous) && control ? [2 * x - control[0], 2 * y - control[1]] : [x, y];
		let end = [x, y];
		let nextControl = null;

		if (op === "Z") {
			out.push(["Z"]);
			end = [startX, startY];
		} else if (op === "M" || op === "L") {
			end = [ax(args[0]), ay(args[1])];
			out.push([op, ...end]);
			if (op === "M") [startX, startY] = end;
		} else if (op === "H") {
			end = [ax(args[0]), y];
			out.push(["L", ...end]);
		} else if (op === "V") {
			end = [x, ay(args[0])];
			out.push(["L", ...end]);
		} else if (op === "C" || op === "S") {
			const first = op === "C" ? [ax(args[0]), ay(args[1])] : reflect("CS");
			const rest = op === "C" ? args.slice(2) : args;
			nextControl = [ax(rest[0]), ay(rest[1])];
			end = [ax(rest[2]), ay(rest[3])];
			cubic(...first, ...nextControl, ...end);
		} else if (op === "Q" || op === "T") {
			nextControl = op === "Q" ? [ax(args[0]), ay(args[1])] : reflect("QT");
			end = op === "Q" ? [ax(args[2]), ay(args[3])] : [ax(args[0]), ay(args[1])];
			quad(...nextControl, ...end);
		} else if (op === "A") {
			end = [ax(args[5]), ay(args[6])];
			out.push(...arcToCubics(x, y, args[0], args[1], args[2], args[3] === 1, args[4] === 1, ...end));
		}

		[x, y] = end;
		control = nextControl;
		previous = op;
	}
	return out;
}

// Straight edges and curve extremes: { x: [{ at, weight }], y: [...] }
function findEdges(paths) {
	const found = { x: [], y: [] };
	const add = (axis, at, weight) => found[axis].push({ at, weight });
	for (const commands of paths) {
		let x = 0, y = 0, startX = 0, startY = 0;
		for (const [op, ...args] of commands) {
			const [ex, ey] = op === "Z" ? [startX, startY] : args.slice(-2);
			if (op === "L" || op === "Z") {
				const dx = Math.abs(ex - x);
				const dy = Math.abs(ey - y);
				if (dx < 0.03 && dy > 0.8) add("x", x, dy);
				if (dy < 0.03 && dx > 0.8) add("y", y, dx);
			} else if (op === "C") {
				// A tangent parallel to an axis marks a round top or side
				if (Math.abs(args[0] - x) < 0.01 && Math.abs(args[1] - y) > 0.3) add("x", x, 0.5);
				if (Math.abs(args[1] - y) < 0.01 && Math.abs(args[0] - x) > 0.3) add("y", y, 0.5);
			}
			if (op === "M") [startX, startY] = [ex, ey];
			[x, y] = [ex, ey];
		}
	}
	return found;
}

function clusterEdges(edges) {
	const clusters = [];
	for (const { at, weight } of [...edges].sort((a, b) => a.at - b.at)) {
		const last = clusters.at(-1);
		if (last && at - last.at < 0.12) {
			last.at = (last.at * last.weight + at * weight) / (last.weight + weight);
			last.weight += weight;
		} else {
			clusters.push({ at, weight });
		}
	}
	return clusters;
}

// Drops guides inside a much more prominent stroke, which they would widen
function dropWeakGuides(guides) {
	return guides.filter((guide, i) => {
		const isStrong = g => g.weight > 3 * guide.weight;
		const before = guides.slice(0, i).findLast(isStrong);
		const after = guides.slice(i + 1).find(isStrong);
		return !(before && after && after.at - before.at < 1.3);
	});
}

// Perfectly symmetric guides if most of them mirror each other, otherwise null
function symmetrize(guides, center) {
	const mirrorOf = guide => guides.find(g => Math.abs(g.at + guide.at - 2 * center) < 0.12);
	const matched = guides.filter(mirrorOf);
	if (guides.length < 2 || matched.length < guides.length * 0.7) return null;

	const left = [];
	for (const guide of guides) {
		const mirror = mirrorOf(guide);
		const distance = mirror ? Math.abs(guide.at - mirror.at) / 2 : Math.abs(guide.at - center);
		if (distance < 0.1 || left.some(g => Math.abs(center - g.at - distance) < 0.12)) continue;
		left.push({ at: center - distance, weight: guide.weight });
	}
	left.sort((a, b) => a.at - b.at);
	return [...left, ...left.map(g => ({ at: 2 * center - g.at, weight: g.weight })).reverse()];
}

// Cost of drawing a gap between two guides with the given number of pixels
function gapCost(gap, scale, size, evenStrokes) {
	if (size < (gap > 0.7 ? 1 : 0)) return Infinity;
	// Strokes of the same width must get the same number of pixels
	const isStroke = gap < (evenStrokes ? 2.2 : 1.3);
	const target = isStroke ? Math.max(gap > 0.7 ? 1 : 0, Math.round(gap * scale + 0.03)) : gap * scale;
	return (gap < 1.3 ? 8 : isStroke ? 4 : 1) * (size - target) ** 2;
}

// Picks a whole pixel for each guide by dynamic programming. With a center, only the first
// half is fitted and then mirrored.
function fitGuides(guides, scale, center) {
	if (guides.length === 0) return [];
	const isSymmetric = center !== null;
	const half = isSymmetric ? guides.slice(0, guides.length / 2) : guides;
	const mirrorSum = Math.round(2 * center * scale);
	// On a tie, prefer larger symmetric shapes
	const outwards = isSymmetric ? 0.25 : 0;
	const candidates = half.map(g => {
		const base = Math.floor(g.at * scale);
		return [base - 1, base, base + 1, base + 2];
	});

	let costs = [];
	const parents = [];
	half.forEach((guide, i) => {
		const next = [];
		parents.push([]);
		candidates[i].forEach((px, c) => {
			let best = i === 0 ? 0 : Infinity;
			let parent = 0;
			if (i > 0) {
				candidates[i - 1].forEach((previousPx, p) => {
					const cost = costs[p] + gapCost(guide.at - half[i - 1].at, scale, px - previousPx, !isSymmetric);
					if (cost < best) [best, parent] = [cost, p];
				});
			}
			if (isSymmetric && i === half.length - 1) {
				best += gapCost(2 * (center - guide.at), scale, mirrorSum - 2 * px, false);
			}
			next.push(best + (px - guide.at * scale + outwards) ** 2);
			parents[i].push(parent);
		});
		costs = next;
	});

	const fitted = [];
	let index = costs.indexOf(Math.min(...costs));
	for (let i = half.length - 1; i >= 0; i--) {
		fitted.unshift(candidates[i][index]);
		index = parents[i][index];
	}
	return isSymmetric ? [...fitted, ...fitted.map(px => mirrorSum - px).reverse()] : fitted;
}

function createWarp(edges, scale, center) {
	const found = dropWeakGuides(clusterEdges(edges));
	const symmetric = symmetrize(found, center);
	const guides = symmetric ?? found;
	const from = guides.map(g => g.at);
	const to = fitGuides(guides, scale, symmetric ? center : null);

	return v => {
		if (from.length === 0) return v * scale;
		if (v <= from[0]) return to[0] + (v - from[0]) * scale;
		for (let i = 1; i < from.length; i++) {
			if (v <= from[i]) {
				return to[i - 1] + (v - from[i - 1]) / (from[i] - from[i - 1]) * (to[i] - to[i - 1]);
			}
		}
		return to.at(-1) + (v - from.at(-1)) * scale;
	};
}

function createPathMapper(x, y) {
	const format = v => Number(v.toFixed(3));
	return d => normalizePath(d)
		.map(([op, ...args]) => op + args.map((v, i) => format(i % 2 === 0 ? x(v) : y(v))).join(" "))
		.join("");
}

// Returns a function that maps path data to fitted pixels
export function createGridFit(pathDataList, scale, viewportSize) {
	const edges = findEdges(pathDataList.map(normalizePath));
	const x = createWarp(edges.x, scale, viewportSize / 2);
	const y = createWarp(edges.y, scale, viewportSize / 2);
	return createPathMapper(x, y);
}

// Same for diagonal shapes: scales evenly so the outermost points touch whole pixels
export function createDiagonalFit(pathDataList, scale, viewportSize) {
	const center = viewportSize / 2;
	const edges = findEdges(pathDataList.map(normalizePath));
	const reach = Math.max(...[...edges.x, ...edges.y].map(({ at }) => Math.abs(at - center)));
	const fittedScale = Math.round(reach * scale) / reach;
	const map = v => center * scale + (v - center) * fittedScale;
	return createPathMapper(map, map);
}

// Removes the subpaths whose bounding box matches shouldDrop
export function dropSubpaths(d, shouldDrop) {
	const subpaths = [];
	for (const command of normalizePath(d)) {
		if (command[0] === "M") subpaths.push([]);
		subpaths.at(-1).push(command);
	}
	return subpaths
		.filter(commands => {
			const points = commands.flatMap(([, ...args]) => args);
			const xs = points.filter((_, i) => i % 2 === 0);
			const ys = points.filter((_, i) => i % 2 === 1);
			return !shouldDrop({
				minX: Math.min(...xs),
				minY: Math.min(...ys),
				maxX: Math.max(...xs),
				maxY: Math.max(...ys),
			});
		})
		.flat()
		.map(([op, ...args]) => op + args.join(" "))
		.join("");
}
