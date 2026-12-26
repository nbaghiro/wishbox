// The Lantern Peaks base from the prototype's `.scratchpad/games/games.js`, in its pixels, and the
// five versions the prototype's starter QA run (`games/qa.cjs`) reviews: the draft with the
// summit ledge too high, the draft after Lumen's gravity fix, that fix with the snowmen and an
// 18-gem door (the demo's v4), the finished game, and the finished game with a 24-gem door.

import type { Foe, Level2D, Platform, Point } from "./plat2d.ts";

const P = (id: string, x: number, y: number, w: number, h = 18): Platform => ({ id, x, y, w, h });
const Gd = (id: string, x: number, w: number): Platform => ({ id, x, y: 400, w, h: 50 });
const S = (id: string, x: number, y: number): Point => ({ id, x, y });
const E = (id: string, x: number, y: number, range: number, speed: number): Foe => ({
    id,
    x,
    y,
    range,
    speed,
});

const PLATFORMS: readonly Platform[] = [
    Gd("hills-1", 0, 420),
    Gd("hills-2", 520, 380),
    Gd("hills-3", 1010, 370),
    Gd("hills-4", 1500, 650),
    P("ledge-1", 640, 320, 110),
    P("ledge-2", 1120, 330, 90),
    P("ledge-3", 1240, 260, 90),
    P("cave-1", 2240, 350, 110),
    P("cave-2", 2420, 300, 110),
    P("cave-3", 2600, 250, 120),
    P("cave-4", 2790, 250, 220),
    P("cave-5", 3080, 300, 110),
    P("cave-6", 3260, 240, 100),
    P("cave-7", 3430, 300, 120),
    Gd("snowfield", 3600, 1100),
    P("peak-1", 4060, 330, 100),
    P("peak-2", 4220, 260, 100),
    P("peak-3", 4380, 190, 140),
    P("peak-4", 4600, 230, 100),
    P("peak-5", 4780, 170, 120),
    P("peak-6", 4980, 230, 240),
    P("peak-7", 5300, 200, 300),
];

const GEMS: readonly Point[] = [
    S("gem-1", 300, 360),
    S("gem-2", 470, 330),
    S("gem-3", 695, 280),
    S("gem-4", 850, 360),
    S("gem-5", 1165, 290),
    S("gem-6", 1285, 220),
    S("gem-7", 1440, 330),
    S("gem-8", 1700, 330),
    S("gem-9", 2295, 300),
    S("gem-10", 2475, 250),
    S("gem-11", 2660, 200),
    S("gem-12", 2900, 200),
    S("gem-13", 3135, 250),
    S("gem-14", 3310, 190),
    S("gem-15", 3490, 250),
    S("gem-16", 3790, 360),
    S("gem-17", 4110, 280),
    S("gem-18", 4270, 210),
    S("gem-19", 4450, 140),
    S("gem-20", 4650, 180),
    S("gem-21", 4840, 120),
    S("gem-22", 5100, 180),
    S("gem-23", 5200, 180),
    S("gem-24", 5400, 150),
];

const SNOWMEN: readonly Foe[] = [
    E("snowman-1", 560, 400, 200, 50),
    E("snowman-2", 1560, 400, 220, 60),
    E("snowman-3", 2800, 250, 160, 45),
    E("snowman-4", 3780, 400, 160, 55),
    E("snowman-5", 4300, 400, 250, 70),
    E("snowman-6", 5000, 230, 180, 50),
    E("snowman-7", 5330, 200, 120, 40),
];

const BASE: Level2D = {
    name: "Lantern Peaks",
    width: 5600,
    height: 450,
    gravity: 1800,
    speed: 230,
    jump: 650,
    lives: 4,
    heroX: 80,
    heroY: 400,
    platforms: PLATFORMS,
    gems: GEMS,
    foes: [],
    flags: [S("camp-1", 1950, 400), S("camp-2", 3660, 400)],
    door: S("door", 5540, 200),
    minGems: 0,
};

// The draft raises peak-5 to y 100 and gem-21 with it, as games.js `draft()` does.
function draft(): Level2D {
    return {
        ...BASE,
        platforms: PLATFORMS.map((p) => (p.id === "peak-5" ? { ...p, y: 100 } : p)),
        gems: GEMS.map((g) => (g.id === "gem-21" ? { ...g, y: 50 } : g)),
    };
}

export interface Version2D {
    readonly id: string;
    readonly label: string;
    readonly level: Level2D;
}

export function lanternVersions(): Version2D[] {
    const d = draft();
    const fixed: Level2D = { ...d, gravity: 1500 };
    const v4: Level2D = { ...fixed, foes: SNOWMEN, minGems: 18 };
    const finished: Level2D = { ...BASE, foes: SNOWMEN, minGems: 18 };
    const gate: Level2D = { ...finished, minGems: 24 };
    return [
        { id: "lp-draft", label: "draft, summit ledge too high", level: d },
        { id: "lp-fixed", label: "draft after Lower gravity to 1500", level: fixed },
        { id: "lp-v4", label: "fixed, then 7 snowmen and an 18-gem door", level: v4 },
        { id: "lp", label: "finished: 7 snowmen, 18-gem door", level: finished },
        { id: "lp-gate", label: "finished with a 24-gem door", level: gate },
    ];
}
