// Throwaway layout generators: each one turns a seed and its parameters into a space's bounds,
// its static geometry and the anchor points its registry entry declares. Lengths are in world
// units (kernel-contracts.md section 1.4); the model never writes a coordinate (D16).

import type { Space } from "./blocks.ts";
import { generatorNamed } from "./registry.ts";

export interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface Resolved {
    id: string;
    kind: Space["kind"];
    w: number;
    h: number;
    gravity: number;
    solids: Box[];
    anchors: Map<string, { x: number; y: number }[]>;
}

export function rng(seed: number): () => number {
    let a = (seed * 7919 + 13) | 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function scatter(
    r: () => number,
    n: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
): { x: number; y: number }[] {
    return Array.from({ length: n }, () => ({ x: x0 + r() * (x1 - x0), y: y0 + r() * (y1 - y0) }));
}

function sizeOf(params: Record<string, unknown>): number {
    const s = params["size"];
    return s === "small" ? 0.75 : s === "large" ? 1.4 : 1;
}

export function resolveSpace(space: Space): Resolved {
    const gen = generatorNamed(space.layout.generator);
    if (gen === undefined) {
        throw new Error(`unknown generator ${space.layout.generator}`);
    }
    const r = rng(space.layout.seed);
    const k = sizeOf(space.layout.params);
    const anchors = new Map<string, { x: number; y: number }[]>();
    const solids: Box[] = [];
    let w = 24 * k;
    let h = 16 * k;
    let gravity = 0;
    const put = (name: string, pts: { x: number; y: number }[]): void => {
        anchors.set(name, pts);
    };
    switch (gen.name) {
        case "gen:garden-yard":
        case "gen:open-field":
        case "gen:arena":
        case "gen:canal": {
            put("seat-starts", [
                { x: 2, y: h / 2 },
                { x: w - 2, y: h / 2 },
                { x: w / 2, y: 2 },
                { x: w / 2, y: h - 2 },
            ]);
            put("open-ground", scatter(r, 24, 2, 2, w - 2, h - 2));
            put("pond", [{ x: w * 0.8, y: h * 0.2 }]);
            put("nest-spot", [{ x: w * 0.85, y: h * 0.85 }]);
            put("hiding", scatter(r, 4, 3, 3, w - 3, h - 3));
            put("edge", [
                ...scatter(r, 6, 0.5, 0.5, w - 0.5, 1),
                ...scatter(r, 6, 0.5, h - 1, w - 0.5, h - 0.5),
            ]);
            put("centre", [{ x: w / 2, y: h / 2 }]);
            put("far-end", [{ x: w - 1.5, y: h / 2 }]);
            put("entry", [{ x: 1, y: h / 2 }]);
            put("docks", [
                { x: w - 2, y: h * 0.25 },
                { x: w - 2, y: h * 0.5 },
                { x: w - 2, y: h * 0.75 },
            ]);
            put("gates", [
                { x: w * 0.4, y: h / 2 },
                { x: w * 0.6, y: h / 2 },
            ]);
            if (gen.name === "gen:arena") {
                gravity = space.kind === "side" ? 20 : 0;
                if (gravity > 0) {
                    solids.push({ x: 0, y: h - 1, w, h: 1 });
                    put("seat-starts", [
                        { x: 3, y: h - 2 },
                        { x: w - 3, y: h - 2 },
                    ]);
                    put("open-ground", scatter(r, 12, 2, h - 3, w - 2, h - 2));
                }
            }
            break;
        }
        case "gen:race-track": {
            w = 40 * k;
            h = 30 * k;
            const ring = Array.from({ length: 16 }, (_, i) => {
                const t = (i / 16) * Math.PI * 2;
                return { x: w / 2 + Math.cos(t) * w * 0.38, y: h / 2 + Math.sin(t) * h * 0.38 };
            });
            put("seat-starts", [
                ring[0] ?? { x: 0, y: 0 },
                { x: (ring[0]?.x ?? 0) - 1, y: (ring[0]?.y ?? 0) + 1 },
            ]);
            put("grid", ring.slice(0, 4));
            put("track-side", ring);
            put("checkpoints", [
                ring[4] ?? ring[0] ?? { x: 0, y: 0 },
                ring[8] ?? { x: 0, y: 0 },
                ring[12] ?? { x: 0, y: 0 },
                ring[15] ?? { x: 0, y: 0 },
            ]);
            put("finish", [ring[15] ?? { x: 0, y: 0 }]);
            put("open-ground", ring);
            break;
        }
        case "gen:platform-run":
        case "gen:build-site": {
            w = 60 * k;
            h = 12;
            gravity = 30;
            solids.push({ x: 0, y: h - 1, w, h: 1 });
            const ledges: { x: number; y: number }[] = [];
            for (let x = 6; x < w - 6; x += 6 + r() * 4) {
                const y = h - 3 - r() * 3;
                solids.push({ x, y, w: 3, h: 0.4 });
                ledges.push({ x: x + 1.5, y: y - 0.6 });
            }
            put("seat-starts", [
                { x: 2, y: h - 2 },
                { x: 3, y: h - 2 },
            ]);
            put("ledges", ledges);
            put("ground", scatter(r, 12, 4, h - 1.6, w - 4, h - 1.5));
            put("goal", [{ x: w - 2, y: h - 2 }]);
            put("switch-spot", [{ x: w / 2, y: h - 2 }]);
            put("pad", [{ x: w / 2, y: h - 1.6 }]);
            put("sky-top", scatter(r, 6, w / 2 - 2, 1, w / 2 + 2, 1.5));
            put("docks", [
                { x: w / 2 - 4, y: 2 },
                { x: w / 2 + 4, y: 2 },
            ]);
            break;
        }
        case "gen:rooms": {
            w = 32;
            h = 8;
            put("seat-starts", [{ x: 1, y: 4 }]);
            put("entry", [
                { x: 1, y: 4 },
                { x: 9, y: 4 },
                { x: 17, y: 4 },
                { x: 25, y: 4 },
            ]);
            put("props", scatter(r, 8, 2, 2, 30, 6));
            put("exit", [{ x: 31, y: 4 }]);
            break;
        }
        case "gen:grid-room": {
            w = 12;
            h = 10;
            for (let i = 0; i < 6; i++) {
                solids.push({ x: Math.floor(2 + r() * 8), y: Math.floor(2 + r() * 6), w: 1, h: 1 });
            }
            put("seat-starts", [
                { x: 0.5, y: 0.5 },
                { x: 11.5, y: 9.5 },
            ]);
            put(
                "cells",
                scatter(r, 10, 1, 1, 11, 9).map((p) => ({
                    x: Math.floor(p.x) + 0.5,
                    y: Math.floor(p.y) + 0.5,
                })),
            );
            // On the edge, so a block slid along a row or column can stop on each.
            put("targets", [
                { x: 11.5, y: 8.5 },
                { x: 10.5, y: 0.5 },
                { x: 5.5, y: 9.5 },
            ]);
            put("entry", [{ x: 0.5, y: 5.5 }]);
            put("exit", [{ x: 11.5, y: 5.5 }]);
            put("build-cells", [
                { x: 3.5, y: 4.5 },
                { x: 5.5, y: 6.5 },
                { x: 7.5, y: 4.5 },
                { x: 9.5, y: 6.5 },
            ]);
            break;
        }
        case "gen:lane-sheet": {
            const lanes =
                typeof space.layout.params["lanes"] === "number" ? space.layout.params["lanes"] : 4;
            w = lanes * 2;
            h = 14;
            put("seat-starts", [{ x: w / 2, y: h - 1 }]);
            put(
                "lane-tops",
                Array.from({ length: lanes }, (_, i) => ({ x: 1 + i * 2, y: 0.5 })),
            );
            put(
                "lane-bottom",
                Array.from({ length: lanes }, (_, i) => ({ x: 1 + i * 2, y: h - 0.2 })),
            );
            break;
        }
        case "gen:sky-lane": {
            w = 14;
            h = 24;
            put("seat-starts", [{ x: w / 2, y: h - 2 }]);
            put(
                "lane-ahead",
                Array.from({ length: 7 }, (_, i) => ({ x: 1 + i * 2, y: 0.5 })),
            );
            put("open-ground", scatter(r, 8, 1, 1, w - 1, h - 1));
            break;
        }
        default:
            break;
    }
    for (const a of gen.anchors) {
        if (!anchors.has(a)) {
            anchors.set(a, [{ x: w / 2, y: h / 2 }]);
        }
    }
    return { id: space.id, kind: space.kind, w, h, gravity, solids, anchors };
}
