// Installs and applies the built theme
import { cp, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { paths, theme } from "./config.js";
import { isInPath, run } from "./system.js";

export async function install() {
	const dataHome = process.env.XDG_DATA_HOME || path.join(homedir(), ".local/share");
	const cacheHome = process.env.XDG_CACHE_HOME || path.join(homedir(), ".cache");
	const icons = path.join(dataHome, "icons");
	const target = path.join(icons, theme.id);

	// Copy, then swap, so a failed copy keeps the previous theme
	await mkdir(target, { recursive: true });
	const staging = await mkdtemp(path.join(icons, `.${theme.id}-`));
	const incoming = path.join(staging, "new");
	const previous = path.join(staging, "old");
	try {
		await cp(paths.theme, incoming, { recursive: true, verbatimSymlinks: true });
		await rename(target, previous);
		try {
			await rename(incoming, target);
		} catch (error) {
			await rename(previous, target);
			throw error;
		}
	} finally {
		await rm(staging, { recursive: true, force: true });
	}
	console.log(`Installed to ${target}`);

	// Cached thumbnail of the cursor picker
	await rm(path.join(cacheHome, "omarchy/cursors-selector", `${theme.id}.png`), { force: true });
	if (await isInPath("omarchy")) {
		// Cursors are only reloaded when the theme changes
		await run("omarchy", ["cursors", "set", "Adwaita"]);
		await run("omarchy", ["cursors", "set", theme.id]);
		console.log("Applied via Omarchy");
	}
}
