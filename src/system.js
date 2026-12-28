// Helpers for running programs
import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

export const run = promisify(execFile);

export async function isInPath(program) {
	for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
		try {
			await access(path.join(dir, program), constants.X_OK);
			return true;
		} catch {
			// Not in this directory
		}
	}
	return false;
}

// Promise.all(items.map(worker)) with limited concurrency
export async function mapWithLimit(items, limit, worker) {
	const results = [];
	let next = 0;
	await Promise.all(Array.from({ length: limit }, async () => {
		while (next < items.length) {
			const i = next++;
			results[i] = await worker(items[i]);
		}
	}));
	return results;
}
