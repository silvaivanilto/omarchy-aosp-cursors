// Reads the Android icons, drawables and aliases
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { VIEWPORT, nameMap, paths } from "./config.js";

const SUPPORTED_PATH_ATTRS = new Set(["android:pathData", "android:fillColor", "android:fillType"]);

const drawableName = reference => reference.replace("@drawable/", "");

// Flat list of tags; groups have no attributes, so nesting doesn't matter
function readTags(xml) {
	const cleaned = xml.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "");
	return [...cleaned.matchAll(/<([\w-]+)([^>]*)>/g)].map(([, tag, attrs]) => ({
		tag,
		attrs: Object.fromEntries([...attrs.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)].map(m => [m[1], m[2]])),
	}));
}

function readVector(tags, file) {
	const [vector, ...rest] = tags;
	for (const attr of ["android:viewportWidth", "android:viewportHeight"]) {
		if (Number(vector.attrs[attr]) !== VIEWPORT) throw new Error(`${file}: ${attr} must be ${VIEWPORT}`);
	}
	for (const { tag, attrs } of rest) {
		const unsupported = Object.keys(attrs).find(name => tag !== "path" || !SUPPORTED_PATH_ATTRS.has(name));
		if (unsupported) throw new Error(`${file}: unsupported attribute ${unsupported} in <${tag}>`);
	}
	return rest.filter(({ tag }) => tag === "path").map(({ attrs }) => ({
		d: attrs["android:pathData"],
		fill: attrs["android:fillColor"],
		evenOdd: attrs["android:fillType"] === "evenOdd",
	}));
}

async function readCursor(iconFile) {
	const iconName = iconFile.replace("_vector_icon.xml", "");
	const name = iconName.replace("pointer_", "").replaceAll("_", "-");
	const [{ attrs: icon }] = readTags(await readFile(path.join(paths.icons, iconFile), "utf8"));
	const drawable = drawableName(icon["android:bitmap"]);
	const tags = readTags(await readFile(path.join(paths.drawables, `${drawable}.xml`), "utf8"));

	const cursor = {
		name: nameMap[name] ?? name,
		hotspotX: Number.parseFloat(icon["android:hotSpotX"]),
		hotspotY: Number.parseFloat(icon["android:hotSpotY"]),
	};
	if (tags[0].tag !== "animation-list") {
		return { ...cursor, animated: false, frames: [{ paths: readVector(tags, drawable), delay: 50 }] };
	}
	const frames = await Promise.all(tags.filter(({ tag }) => tag === "item").map(async ({ attrs }) => {
		const frame = drawableName(attrs["android:drawable"]);
		const xml = await readFile(path.join(paths.drawables, iconName, `${frame}.xml`), "utf8");
		return { name: frame, paths: readVector(readTags(xml), frame), delay: Number(attrs["android:duration"]) };
	}));
	return { ...cursor, animated: true, frames };
}

export async function readCursors() {
	const files = (await readdir(paths.icons)).filter(name => name.endsWith("_icon.xml")).sort();
	return Promise.all(files.map(readCursor));
}

// Map of alias -> { target, cursor }; target may be another alias, cursor is the real one
export async function readAliases(cursorNames) {
	const targets = new Map();
	for (const line of (await readFile(paths.aliases, "utf8")).split("\n")) {
		const words = line.split("#")[0].split(/\s+/).filter(Boolean);
		if (words.length === 0) continue;
		if (words.length !== 2) throw new Error(`Invalid line in alias.list (expected "<alias> <target>"): ${line}`);
		const [alias, target] = words;
		if (cursorNames.has(alias) || targets.has(alias)) throw new Error(`"${alias}" in alias.list already exists`);
		targets.set(alias, target);
	}

	const aliases = new Map();
	for (const [alias, target] of targets) {
		let cursor = target;
		for (let steps = 0; !cursorNames.has(cursor); steps++) {
			cursor = targets.get(cursor);
			if (!cursor || steps > targets.size) throw new Error(`"${alias}" in alias.list doesn't lead to a cursor`);
		}
		aliases.set(alias, { target, cursor });
	}
	return aliases;
}
