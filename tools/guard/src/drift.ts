import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";

async function files(dir: string): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    if (!existsSync(dir)) {
        return found;
    }
    for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
        if (entry.isFile()) {
            const path = join(entry.parentPath, entry.name);
            found.set(relative(dir, path).split(sep).join("/"), path);
        }
    }
    return found;
}

// Regenerates into a fresh folder and lists every file that differs from the committed output:
// changed, added by hand or deleted by hand.
export async function driftCheck(
    committed: string,
    regenerate: (out: string) => void | Promise<void>,
): Promise<string[]> {
    const fresh = await mkdtemp(join(tmpdir(), "wishbox-drift-"));
    try {
        await regenerate(fresh);
        const before = await files(committed);
        const after = await files(fresh);
        const drifted: string[] = [];
        for (const path of new Set([...before.keys(), ...after.keys()])) {
            const a = before.get(path);
            const b = after.get(path);
            if (a === undefined || b === undefined) {
                drifted.push(path);
            } else if (!(await readFile(a)).equals(await readFile(b))) {
                drifted.push(path);
            }
        }
        return drifted.sort();
    } finally {
        await rm(fresh, { recursive: true, force: true });
    }
}
