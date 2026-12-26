// `look` for the version 2 loop: a still of the draft drawn by the prototype's own renderer,
// engine.js's `draw`, in a headless browser (releases-and-turns.md section 7.1). The interpreter
// runs the draft for half a second with no input; its space and things become a platformer
// spec in the prototype's format, in pixels at 48 per unit, which engine.js draws at 800 by
// 450. The renderer knows platforms, stars, enemies, a door and flags, so each thing is drawn
// as the one its rules with the hero make it: what hurts is an enemy, what wins is the door,
// what the hero picks up is a star and anything else is a flag. The caption says which is which.

import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Recipe } from "./blocks.ts";
import { PROTOTYPE_DIR, PX_PER_UNIT } from "./cores.ts";
import { still } from "./interpret.ts";

type Role = "hero" | "enemy" | "door" | "star" | "flag";

const VIEW = { w: 800, h: 450 };

// The browser: `SPIKE_CHROME`, else the newest Playwright headless shell on this machine.
function browser(): string {
    const named = process.env["SPIKE_CHROME"];
    if (named !== undefined) {
        return named;
    }
    const root = join(homedir(), "Library/Caches/ms-playwright");
    const shells = existsSync(root)
        ? readdirSync(root)
              .filter((d) => d.startsWith("chromium_headless_shell-"))
              .sort()
              .reverse()
        : [];
    for (const d of shells) {
        const bin = join(root, d, "chrome-headless-shell-mac-arm64", "chrome-headless-shell");
        if (existsSync(bin)) {
            return bin;
        }
    }
    throw new Error("no headless browser for look; set SPIKE_CHROME");
}

const names = (sel: unknown, id: string, tags: string[]): boolean =>
    typeof sel === "string" &&
    (sel === id || sel === "hero" || tags.some((t) => sel === `tag:${t}`));

// What a thing is to the hero, read from the touch rules between them.
function roles(r: Recipe): Map<string, Role> {
    const heroes = new Set(r.players.seats.flatMap((s) => (s.hero === undefined ? [] : [s.hero])));
    const out = new Map<string, Role>();
    for (const h of heroes) {
        out.set(h, "hero");
    }
    for (const t of r.things) {
        if (heroes.has(t.id)) {
            continue;
        }
        let role: Role = "flag";
        for (const rule of r.rules) {
            const when = rule.when as Record<string, unknown>;
            if (when["event"] !== "touch") {
                continue;
            }
            const heroSide = [...heroes].some((h) => {
                const ht = r.things.find((x) => x.id === h)?.tags ?? [];
                return names(when["a"], h, ht) || names(when["b"], h, ht);
            });
            const thingSide = names(when["a"], t.id, t.tags) || names(when["b"], t.id, t.tags);
            if (!heroSide || !thingSide) {
                continue;
            }
            const acts = rule.do.map((a) => a.act);
            const hurts = rule.do.some(
                (a) => a.act === "lose" || (typeof a["by"] === "number" && a["by"] < 0),
            );
            role = acts.includes("win") ? "door" : hurts ? "enemy" : "star";
            break;
        }
        out.set(t.id, role);
    }
    return out;
}

function page(r: Recipe): { html: string; caption: string } {
    const s = still(r, 1, 0.5);
    const k = PX_PER_UNIT;
    const role = roles(r);
    const heroInst = s.things.find((t) => role.get(t.id) === "hero");
    const side = s.space.gravity > 0;
    const entities = [
        ...s.space.solids.map((b) => ({
            kind: "platform",
            x: b.x * k,
            y: b.y * k,
            w: b.w * k,
            h: b.h * k,
        })),
        ...s.things.flatMap((t) => {
            const kind = role.get(t.id) ?? "flag";
            const feet = (t.y + t.r) * k;
            if (kind === "hero") {
                return [];
            }
            return [
                kind === "star"
                    ? { kind: "star", x: t.x * k, y: t.y * k }
                    : kind === "enemy"
                      ? { kind: "enemy", x: t.x * k, y: feet, range: 0, speed: 0 }
                      : kind === "door"
                        ? { kind: "goal", x: t.x * k, y: feet }
                        : { kind: "checkpoint", x: t.x * k, y: feet },
            ];
        }),
    ];
    const lives = Math.min(5, Math.max(0, Math.round(s.stats["hearts"] ?? 0)));
    const spec = {
        meta: { template: "platformer" },
        hero: {
            x: (heroInst?.x ?? 1) * k,
            y: ((heroInst?.y ?? 1) + (heroInst?.r ?? 0.4)) * k,
            speed: 200,
            jump: 500,
            lives,
        },
        world: {
            width: s.space.w * k,
            height: s.space.h * k,
            gravity: 1500,
            theme: /night|dark|storm|space/.test(r.look.world) ? "night" : "day",
        },
        rules: { minStars: 0 },
        entities,
    };
    // A space taller than the renderer's view is scaled to fit; the backdrop and HUD are drawn
    // unscaled with the renderer's own painters, and the scaled scene skips its backdrop.
    const scale = Math.min(1, VIEW.h / (s.space.h * k));
    const engine = pathToFileURL(join(PROTOTYPE_DIR, "engine.js")).href;
    const html = `<!doctype html><html><body style="margin:0"><canvas id="c" width="${String(VIEW.w)}" height="${String(VIEW.h)}"></canvas>
<script src="${engine}"></script>
<script>
const spec = ${JSON.stringify(spec)};
const w = Ghost.create(spec, { seed: 1 });
const th = Ghost.THEMES[spec.world.theme];
const ctx = document.getElementById("c").getContext("2d");
Ghost.paint.drawBackdrop(ctx, th, 0, 0, spec);
ctx.save();
ctx.scale(${String(scale)}, ${String(scale)});
Ghost.draw(ctx, w, {}, { noHud: true, skin: { backdrop() {} } });
ctx.restore();
if (${String(lives > 0)}) Ghost.paint.drawHud(ctx, w, th);
</script></body></html>`;
    const groups = new Map<Role, string[]>();
    for (const [id, x] of role) {
        groups.set(x, [...(groups.get(x) ?? []), id]);
    }
    const label: Record<Role, string> = {
        hero: "white block",
        enemy: "purple creature (hurts the hero)",
        door: "glowing door (wins)",
        star: "star (picked up)",
        flag: "flag (anything else)",
    };
    const caption = [
        `Still of the draft after 0.5 s with no input, drawn by the prototype's 2D renderer (${side ? "side view" : "plan view drawn as a side view"}; ${String(s.things.length)} things, ${String(s.space.solids.length)} solids).`,
        ...[...groups].map(([x, ids]) => `${label[x]}: ${ids.join(", ")}`),
    ].join("\n");
    return { html, caption };
}

// Renders the still as a PNG, base64, with its caption.
export function renderStill(r: Recipe): Promise<{ png: string; caption: string }> {
    const { html, caption } = page(r);
    const dir = mkdtempSync(join(tmpdir(), "p0-8-still-"));
    const file = join(dir, "still.html");
    const out = join(dir, "still.png");
    writeFileSync(file, html);
    return new Promise((done, fail) => {
        execFile(
            browser(),
            [
                "--hide-scrollbars",
                `--window-size=${String(VIEW.w)},${String(VIEW.h)}`,
                "--allow-file-access-from-files",
                `--user-data-dir=${join(dir, "profile")}`,
                `--screenshot=${out}`,
                pathToFileURL(file).href,
            ],
            { timeout: 20000 },
            (err) => {
                try {
                    if (err !== null || !existsSync(out)) {
                        fail(err ?? new Error("the browser wrote no still"));
                        return;
                    }
                    done({ png: readFileSync(out).toString("base64"), caption });
                } finally {
                    rmSync(dir, { recursive: true, force: true });
                }
            },
        );
    });
}
