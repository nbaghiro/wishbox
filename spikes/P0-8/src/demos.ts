// The twenty demo games (engine-flexibility.md section 3) written by hand as block recipes in
// the spike's types. They are reduced drafts, not ports: each keeps its family's structure and
// the systems the section 3 table lists where the spike's interpreter can run them, and the
// report says where a demo was simplified. They are the base index version 1 chooses from, the
// `example` pool version 2 looks up, the static pass's input, and drafts for CON-8.

import type { BotPlan, Demo, Facets, Recipe, Space, Thing } from "./blocks.ts";

const space = (
    kind: Space["kind"],
    generator: string,
    seed: number,
    params: Record<string, unknown> = {},
): Space => ({
    id: "main",
    kind,
    layout: { generator, version: "0", seed, params },
});

const solo = (hero: string): Recipe["players"] => ({
    seats: [{ id: "p1", hero }],
    outcome: { sides: "solo" },
});

const hero = (
    id: string,
    mode: Thing["body"]["mode"],
    speed: number,
    character: string,
    extra: Partial<Thing["body"]> = {},
): Thing => ({
    id,
    count: "per-seat",
    start: { anchor: "seat-starts" },
    tags: ["hero"],
    body: { mode, r: 0.4, speed, ...extra },
    look: { character },
});

const item = (id: string, tags: string[], part: string, r = 0.3): Thing => ({
    id,
    tags,
    body: { mode: "none", r, sensor: true },
    look: { part },
});

const timeStat = (seconds: number): Recipe["stats"][number] => ({
    id: "time",
    on: { kind: "game" },
    start: seconds,
    min: 0,
    perSecond: -1,
    label: "Time",
});

const loseOnTime = {
    id: "time-up",
    when: { event: "stat-zero", stat: "time" },
    do: [{ act: "lose" }],
};

const character = [{ id: "move", scheme: "character" as const, player: "each" }];

const topDown = (hud: Recipe["view"]["hud"]): Recipe["view"] => ({
    camera: { kind: "topDown", follow: "hero(viewer)" },
    hud,
});

const facets = (
    family: string,
    spaceKind: string,
    control: string,
    verbs: string[],
    goal: string,
    words: string[],
    players = 1,
): Facets => ({
    family,
    space: spaceKind,
    control,
    verbs,
    goal,
    players,
    words,
});

const demo = (id: string, prompt: string, f: Facets, recipe: Recipe, bot: BotPlan): Demo => ({
    id,
    prompt,
    facets: f,
    recipe,
    bot,
});

// ---------- the ten games with their own systems ----------

const dayAndNight = demo(
    "day-and-night",
    "a game where you jump around collecting stars and you have to make it night to open the door",
    facets("jump-and-run", "side", "character", ["jump", "collect", "switch"], "reach", [
        "jump",
        "platform",
        "star",
        "night",
        "day",
        "door",
        "switch",
    ]),
    {
        meta: { title: "Day and Night" },
        players: solo("kid"),
        spaces: [space("side", "gen:platform-run", 3)],
        things: [
            hero("kid", "plat2d", 5, "kid", { jump: 12 }),
            item("star", ["star"], "star"),
            {
                id: "switch",
                count: "one",
                start: { anchor: "switch-spot" },
                tags: ["switch"],
                body: { mode: "none", r: 0.4, sensor: true },
                look: { prop: "lever" },
            },
            {
                id: "door",
                count: "one",
                start: { anchor: "goal" },
                tags: ["door"],
                body: { mode: "none", r: 0.6, sensor: true },
                look: { prop: "door" },
            },
        ],
        stats: [
            { id: "stars", on: { kind: "player" }, start: 0, min: 0, label: "Stars" },
            timeStat(90),
        ],
        states: [
            {
                id: "sky",
                on: { kind: "game" },
                start: "day",
                states: [{ id: "day" }, { id: "night" }],
                transitions: [],
            },
        ],
        spawners: [
            {
                id: "stars",
                make: "star",
                at: "start",
                count: 5,
                where: { anchor: "ground", pick: "even" },
            },
        ],
        rules: [
            {
                id: "pick",
                when: { event: "touch", a: "kid", b: "tag:star" },
                do: [
                    { act: "change-stat", stat: "stars", by: 1 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "flip",
                when: { event: "touch", a: "kid", b: "switch" },
                if: "in-state(game, sky, day)",
                do: [
                    { act: "set-state", machine: "sky", to: "night", of: "game" },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "open",
                when: { event: "touch", a: "kid", b: "door" },
                if: "in-state(game, sky, night) && stars >= 5",
                do: [{ act: "win" }],
            },
            loseOnTime,
        ],
        controls: character,
        view: {
            camera: { kind: "side", follow: "hero(viewer)" },
            hud: [
                { widget: "counter", stat: { stat: "stars", of: "viewer" }, outOf: 5 },
                { widget: "timer", stat: { stat: "time" } },
            ],
        },
        look: { world: "meadow", finish: "storybook" },
    },
    { seek: ["star", "switch", "door"], expect: "win" },
);

const stormKite = demo(
    "storm-kite",
    "fly a kite through a storm and grab ribbons to get a shield and dodge the clouds",
    facets("fly-and-float", "sky", "character", ["fly", "dodge", "collect"], "survive", [
        "kite",
        "fly",
        "storm",
        "cloud",
        "ribbon",
        "shield",
        "wind",
        "sky",
    ]),
    {
        meta: { title: "Storm Kite" },
        players: solo("kite"),
        spaces: [space("sky", "gen:sky-lane", 7)],
        things: [
            hero("kite", "forces", 6, "kite"),
            {
                id: "ribbon",
                tags: ["ribbon"],
                body: { mode: "ballistic", r: 0.35, sensor: true, speed: 3 },
                look: { part: "ribbon" },
                behaviours: [{ use: "fall", params: { speed: 1 } }],
            },
            {
                id: "cloud",
                tags: ["cloud"],
                body: { mode: "ballistic", r: 0.6, sensor: true, speed: 3 },
                look: { part: "storm-cloud" },
                behaviours: [{ use: "fall", params: { speed: 1 } }],
            },
        ],
        stats: [
            { id: "hearts", on: { kind: "player" }, start: 3, min: 0, max: 3, label: "Hearts" },
            { id: "charge", on: { kind: "player" }, start: 0, min: 0, max: 3, label: "Ribbons" },
            { id: "shield", on: { kind: "player" }, start: 0, min: 0, max: 1, label: "Shield" },
            {
                id: "lift",
                on: { kind: "player" },
                start: 8,
                min: 0,
                max: 8,
                perSecond: -0.5,
                label: "Wind",
            },
            {
                id: "distance",
                on: { kind: "game" },
                start: 0,
                min: 0,
                max: 45,
                perSecond: 1,
                label: "Distance",
            },
        ],
        spawners: [
            {
                id: "lane",
                make: [
                    { thing: "ribbon", weight: 2 },
                    { thing: "cloud", weight: 1 },
                ],
                at: { every: 0.8 },
                limit: 12,
                where: { anchor: "lane-ahead", pick: "random" },
            },
        ],
        rules: [
            {
                id: "grab",
                when: { event: "touch", a: "kite", b: "tag:ribbon" },
                do: [
                    { act: "change-stat", stat: "charge", by: 1 },
                    { act: "change-stat", stat: "lift", by: 2 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "shield-up",
                when: { event: "stat-max", stat: "charge" },
                do: [
                    { act: "set-stat", stat: "shield", of: "self", to: 1 },
                    { act: "set-stat", stat: "charge", of: "self", to: 0 },
                ],
            },
            {
                id: "storm",
                when: { event: "touch", a: "kite", b: "tag:cloud" },
                if: "shield == 0",
                do: [
                    { act: "change-stat", stat: "hearts", by: -1 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "block",
                when: { event: "touch", a: "kite", b: "tag:cloud" },
                if: "shield > 0",
                do: [
                    { act: "set-stat", stat: "shield", to: 0 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "far",
                when: { becomes: "distance >= 45" },
                do: [{ act: "win", who: "player:1" }],
            },
            { id: "down", when: { event: "stat-zero", stat: "hearts" }, do: [{ act: "lose" }] },
            { id: "becalmed", when: { event: "stat-zero", stat: "lift" }, do: [{ act: "lose" }] },
        ],
        controls: character,
        view: {
            camera: { kind: "autoScroll" },
            hud: [
                { widget: "hearts", stat: { stat: "hearts", of: "viewer" } },
                { widget: "meter", stat: { stat: "distance" } },
            ],
        },
        look: { world: "storm-sky", finish: "paper" },
    },
    { seek: ["ribbon"], avoid: ["cloud"], expect: "win" },
);

const eggGarden = demo(
    "egg-garden",
    "sneak around the garden and collect the eggs without the fox seeing you",
    facets("sneak-and-escape", "free", "character", ["sneak", "collect", "hide"], "collect", [
        "sneak",
        "hide",
        "fox",
        "egg",
        "garden",
        "chick",
        "see",
    ]),
    {
        meta: { title: "Egg Garden" },
        players: solo("chick"),
        spaces: [space("free", "gen:garden-yard", 11)],
        things: [
            hero("chick", "free2d", 5, "chick"),
            {
                id: "fox",
                count: "one",
                start: { anchor: "pond" },
                tags: ["fox"],
                body: { mode: "free2d", r: 0.45, speed: 3.2 },
                look: { character: "fox" },
            },
            item("egg", ["egg"], "egg"),
            {
                id: "bush",
                tags: ["bush"],
                body: { mode: "none", r: 0.8, sensor: true },
                look: { prop: "bush" },
            },
        ],
        stats: [
            { id: "eggs", on: { kind: "player" }, start: 0, min: 0, label: "Eggs" },
            { id: "hearts", on: { kind: "player" }, start: 3, min: 0, max: 3, label: "Hearts" },
            timeStat(120),
        ],
        states: [
            {
                id: "fox-mind",
                on: { kind: "thing", thing: "fox" },
                start: "patrol",
                states: [
                    {
                        id: "patrol",
                        behaviours: [{ use: "patrol", params: { range: 4, speed: 0.6 } }],
                    },
                    {
                        id: "chase",
                        behaviours: [{ use: "chase", params: { target: "hero", speed: 1 } }],
                        leaveAfter: 3,
                    },
                ],
                transitions: [
                    { from: "patrol", to: "chase", if: "can-see(self, hero, 4)" },
                    { from: "chase", to: "patrol", on: "state-timeout" },
                ],
            },
        ],
        spawners: [
            {
                id: "eggs",
                make: "egg",
                at: "start",
                count: 6,
                where: { anchor: "open-ground", pick: "even" },
            },
            {
                id: "bushes",
                make: "bush",
                at: "start",
                count: 4,
                where: { anchor: "hiding", pick: "even" },
            },
        ],
        rules: [
            {
                id: "pick",
                when: { event: "touch", a: "chick", b: "tag:egg" },
                do: [
                    { act: "change-stat", stat: "eggs", by: 1 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "caught",
                when: { event: "touch", a: "fox", b: "chick" },
                do: [
                    { act: "change-stat", stat: "hearts", of: "owner(other)", by: -1 },
                    { act: "respawn", target: "other" },
                    { act: "set-state", machine: "fox-mind", to: "patrol" },
                ],
            },
            {
                id: "win",
                when: { event: "stat-changed", stat: "eggs", of: "each-player" },
                if: "eggs >= 6",
                do: [{ act: "win", who: "self" }],
            },
            { id: "lose", when: { event: "stat-zero", stat: "hearts" }, do: [{ act: "lose" }] },
            loseOnTime,
        ],
        controls: character,
        view: topDown([
            { widget: "counter", stat: { stat: "eggs", of: "viewer" }, outOf: 6 },
            { widget: "hearts", stat: { stat: "hearts", of: "viewer" } },
        ]),
        look: { world: "night-garden", finish: "storybook" },
    },
    { seek: ["egg"], avoid: ["fox"], expect: "win" },
);

const moonTower = demo(
    "moon-tower",
    "build the tallest tower on the moon but the wind keeps knocking blocks off",
    facets("build-and-stack", "side", "place", ["place", "stack"], "height", [
        "build",
        "stack",
        "tower",
        "moon",
        "block",
        "wind",
        "tall",
    ]),
    {
        meta: { title: "Moon Tower" },
        players: { seats: [{ id: "p1" }], outcome: { sides: "solo" } },
        spaces: [space("side", "gen:build-site", 5)],
        things: [
            {
                id: "block",
                tags: ["block"],
                body: { mode: "rigid", r: 0.5 },
                look: { shape: "moon-block" },
            },
        ],
        stats: [
            { id: "height", on: { kind: "game" }, start: 0, min: 0, max: 20, label: "Height" },
            timeStat(60),
        ],
        rules: [
            {
                id: "stack",
                when: { event: "place", option: "block" },
                do: [{ act: "change-stat", stat: "height", by: 1 }],
            },
            {
                id: "gust",
                when: { every: 6, on: "game" },
                if: "chance(0.3) && height > 0",
                do: [
                    { act: "change-stat", stat: "height", by: -1 },
                    { act: "say", text: "whoosh" },
                ],
            },
            { id: "tall", when: { becomes: "height >= 8" }, do: [{ act: "win", who: "player:1" }] },
            loseOnTime,
        ],
        controls: [
            {
                id: "build",
                scheme: "place",
                player: "each",
                palette: [{ id: "block", thing: "block" }],
            },
        ],
        view: {
            camera: { kind: "side" },
            hud: [
                { widget: "meter", stat: { stat: "height" }, outOf: 8 },
                { widget: "timer", stat: { stat: "time" } },
            ],
        },
        look: { world: "moon", finish: "clay" },
    },
    {
        seek: [],
        choices: Array.from({ length: 12 }, (_, i) => ({
            at: 1 + i * 2,
            control: "build",
            verb: "place" as const,
            option: "block",
        })),
        expect: "win",
    },
);

const icePush = demo(
    "ice-push",
    "a penguin pushes ice blocks that slide until they hit something and you have to get them on the spots",
    facets("puzzle", "tiles", "character", ["push", "slide"], "solve", [
        "push",
        "ice",
        "slide",
        "block",
        "penguin",
        "puzzle",
        "spot",
    ]),
    {
        meta: { title: "Ice Push" },
        players: solo("penguin"),
        spaces: [space("tiles", "gen:grid-room", 5)],
        things: [
            hero("penguin", "grid", 4, "penguin"),
            {
                id: "ice",
                count: "many",
                tags: ["ice"],
                body: { mode: "grid", shape: "cell", r: 0.45 },
                look: { shape: "ice-block" },
            },
            {
                id: "spot",
                tags: ["spot"],
                body: { mode: "none", r: 0.3, sensor: true },
                look: { prop: "glow-tile" },
            },
        ],
        stats: [
            { id: "placed", on: { kind: "game" }, start: 0, min: 0, max: 3, label: "On spots" },
            timeStat(120),
        ],
        spawners: [
            {
                id: "blocks",
                make: "ice",
                at: "start",
                count: 3,
                where: { anchor: "cells", pick: "even" },
            },
            {
                id: "spots",
                make: "spot",
                at: "start",
                count: 3,
                where: { anchor: "targets", pick: "even" },
            },
        ],
        rules: [
            {
                id: "shove",
                when: { event: "touch", a: "penguin", b: "tag:ice" },
                do: [{ act: "push", target: "other", from: "self", until: "blocked" }],
            },
            {
                id: "land",
                when: { event: "touch", a: "tag:ice", b: "tag:spot" },
                do: [
                    { act: "change-stat", stat: "placed", by: 1 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "solved",
                when: { becomes: "placed >= 3" },
                do: [{ act: "win", who: "player:1" }],
            },
            loseOnTime,
        ],
        controls: character,
        view: topDown([{ widget: "counter", stat: { stat: "placed" }, outOf: 3 }]),
        look: { world: "ice-cave", finish: "pixel" },
    },
    { seek: [], slide: { block: "ice", onto: "spot" }, expect: "win" },
);

const duneLoop = demo(
    "dune-loop",
    "a desert race with three laps where you drift around and hit boost pads to beat the others",
    facets("race", "track", "steer", ["drive", "drift", "boost"], "laps", [
        "race",
        "lap",
        "car",
        "kart",
        "drift",
        "boost",
        "desert",
        "dune",
    ]),
    {
        meta: { title: "Dune Loop" },
        players: solo("buggy"),
        spaces: [space("track", "gen:race-track", 9)],
        things: [
            hero("buggy", "vehicle", 7, "buggy"),
            {
                id: "rival",
                count: "many",
                tags: ["rival"],
                body: { mode: "vehicle", r: 0.45, speed: 5 },
                look: { character: "rival-buggy" },
                behaviours: [{ use: "follow-path", params: { speed: 1 } }],
            },
            item("gate", ["gate"], "flag", 0.9),
            item("pad", ["pad"], "boost-pad", 0.5),
        ],
        stats: [
            { id: "laps", on: { kind: "player" }, start: 0, min: 0, max: 3, label: "Laps" },
            timeStat(150),
        ],
        spawners: [
            {
                id: "gates",
                make: "gate",
                at: "start",
                count: 4,
                where: { anchor: "checkpoints", pick: "even" },
            },
            {
                id: "pads",
                make: "pad",
                at: "start",
                count: 3,
                where: { anchor: "track-side", pick: "random" },
            },
            {
                id: "rivals",
                make: "rival",
                at: "start",
                count: 3,
                where: { anchor: "grid", pick: "even" },
            },
        ],
        rules: [
            {
                id: "gate",
                when: { event: "touch", a: "buggy", b: "tag:gate" },
                do: [{ act: "remove", target: "other" }],
            },
            {
                id: "lap",
                when: { becomes: "count(tag:gate) == 0" },
                do: [
                    { act: "change-stat", stat: "laps", of: "player:1", by: 1 },
                    { act: "spawn", make: "gate", count: 4, at: "checkpoints" },
                ],
            },
            {
                id: "boost",
                when: { event: "touch", a: "buggy", b: "tag:pad" },
                do: [{ act: "boost", target: "self", by: 1.6, seconds: 2 }],
            },
            {
                id: "finish",
                when: { event: "stat-max", stat: "laps" },
                do: [{ act: "win", who: "self" }],
            },
            loseOnTime,
        ],
        controls: [{ id: "drive", scheme: "steer", player: "each" }],
        view: topDown([
            { widget: "counter", stat: { stat: "laps", of: "viewer" }, outOf: 3 },
            { widget: "timer", stat: { stat: "time" } },
        ]),
        look: { world: "dunes", finish: "toy" },
    },
    { seek: ["gate"], expect: "win" },
);

const emberHill = demo(
    "ember-hill",
    "beetles march up the hill in waves and you plant ferns that shoot seeds to stop them reaching the spring",
    facets("defend", "tiles", "place", ["place", "defend", "upgrade"], "survive-waves", [
        "defend",
        "tower",
        "wave",
        "beetle",
        "plant",
        "fern",
        "hill",
        "shoot",
    ]),
    {
        meta: { title: "Ember Hill" },
        players: { seats: [{ id: "p1" }], outcome: { sides: "solo" } },
        spaces: [space("tiles", "gen:grid-room", 4)],
        things: [
            {
                id: "spring",
                count: "one",
                start: { anchor: "exit" },
                tags: ["spring"],
                body: { mode: "none", r: 0.5, sensor: true },
                look: { prop: "spring" },
            },
            {
                id: "ember",
                tags: ["beetle"],
                body: { mode: "grid", r: 0.3, speed: 1.3 },
                look: { character: "ember-beetle" },
                stats: [{ stat: "hp", start: 6 }],
                behaviours: [{ use: "follow-flow", params: { to: "exit", speed: 1 } }],
            },
            {
                id: "shell",
                tags: ["beetle"],
                body: { mode: "grid", r: 0.3, speed: 1 },
                look: { character: "shell-beetle" },
                stats: [
                    { stat: "hp", start: 12 },
                    { stat: "bounty", start: 3 },
                ],
                behaviours: [{ use: "follow-flow", params: { to: "exit", speed: 1 } }],
            },
            {
                id: "fern",
                tags: ["tower"],
                body: { mode: "none", shape: "cell", r: 0.4 },
                look: { character: "fern" },
                behaviours: [
                    {
                        use: "aim-and-throw",
                        params: { among: "tag:beetle", throws: "seed", range: 6, every: 0.5 },
                    },
                ],
            },
            {
                id: "seed",
                tags: ["seed"],
                body: { mode: "ballistic", r: 0.15, sensor: true, speed: 9 },
                look: { part: "seed" },
            },
        ],
        stats: [
            { id: "hearts", on: { kind: "game" }, start: 10, min: 0, max: 10, label: "Hearts" },
            { id: "coins", on: { kind: "game" }, start: 40, min: 0, label: "Coins" },
            { id: "hp", on: { kind: "tag", tag: "beetle" }, start: 5, min: 0 },
            { id: "bounty", on: { kind: "tag", tag: "beetle" }, start: 2, min: 0 },
        ],
        events: [{ id: "wave-start" }],
        schedules: [
            {
                id: "waves",
                clock: { kind: "turn", on: "wave-start" },
                vary: "seed",
                rows: [
                    {
                        at: 1,
                        spawn: {
                            where: { anchor: "entry", pick: "first" },
                            bag: [{ make: "ember", count: [3, 4], gap: 1 }],
                        },
                    },
                    {
                        at: 2,
                        spawn: {
                            where: { anchor: "entry", pick: "first" },
                            bag: [
                                { make: "ember", count: [3, 5], gap: 1 },
                                { make: "shell", count: [1, 2], gap: 1 },
                            ],
                        },
                    },
                    {
                        at: 3,
                        spawn: {
                            where: { anchor: "entry", pick: "first" },
                            bag: [{ make: "shell", count: [2, 3], gap: 1 }],
                        },
                    },
                ],
            },
        ],
        rules: [
            {
                id: "call",
                when: { event: "choice", control: "call-wave" },
                do: [{ act: "emit", event: "wave-start" }],
            },
            {
                id: "break-over",
                when: { every: 20, on: "game" },
                do: [{ act: "emit", event: "wave-start" }],
            },
            {
                id: "pay",
                when: { event: "place", option: "fern" },
                do: [{ act: "change-stat", stat: "coins", by: -10 }],
            },
            {
                id: "sting",
                when: { event: "touch", a: "tag:seed", b: "tag:beetle" },
                do: [
                    { act: "change-stat", stat: "hp", of: "other", by: -2 },
                    { act: "remove", target: "self" },
                ],
            },
            {
                id: "down",
                when: { event: "stat-zero", stat: "hp" },
                do: [
                    { act: "change-stat", stat: "coins", by: "bounty" },
                    { act: "remove", target: "self" },
                ],
            },
            {
                id: "bite",
                when: { event: "touch", a: "tag:beetle", b: "spring" },
                do: [
                    { act: "change-stat", stat: "hearts", by: -1 },
                    { act: "remove", target: "self" },
                ],
            },
            {
                id: "win",
                when: { becomes: "schedule-done(waves) && count(tag:beetle) == 0" },
                do: [{ act: "win", who: "player:1" }],
            },
            { id: "lose", when: { event: "stat-zero", stat: "hearts" }, do: [{ act: "lose" }] },
        ],
        controls: [
            {
                id: "plant",
                scheme: "place",
                player: "each",
                palette: [{ id: "fern", thing: "fern", cost: 10 }],
                open: "coins >= 10",
            },
            {
                id: "call-wave",
                scheme: "choose",
                player: "each",
                options: [
                    { id: "go", text: "Next wave" },
                    { id: "wait", text: "Wait" },
                ],
            },
        ],
        view: topDown([
            { widget: "hearts", stat: { stat: "hearts" } },
            { widget: "counter", stat: { stat: "coins" } },
        ]),
        look: { world: "ember-hill", finish: "chalk" },
    },
    {
        seek: [],
        choices: [
            { at: 0.5, control: "plant", verb: "place", option: "fern" },
            { at: 1, control: "plant", verb: "place", option: "fern" },
            { at: 1.5, control: "plant", verb: "place", option: "fern" },
            { at: 2, control: "plant", verb: "place", option: "fern" },
            { at: 3, control: "call-wave", verb: "select", option: "go" },
            { at: 25, control: "call-wave", verb: "select", option: "go" },
            { at: 50, control: "call-wave", verb: "select", option: "go" },
        ],
        expect: "win",
    },
);

const nightLibrary = demo(
    "night-library",
    "a spooky library at night where you find two halves of a key, pick a door and crack the code before the candle burns out",
    facets(
        "story-and-puzzle",
        "rooms",
        "character",
        ["explore", "combine", "choose", "code"],
        "ending",
        ["library", "story", "key", "code", "door", "candle", "spooky", "book", "ending"],
    ),
    {
        meta: { title: "The Night Library" },
        players: solo("reader"),
        spaces: [space("rooms", "gen:rooms", 6)],
        things: [
            hero("reader", "free2d", 5, "reader"),
            item("half-a", ["key-half"], "key-half-a"),
            item("half-b", ["key-half"], "key-half-b"),
            { id: "brass-key", tags: ["key"], body: { mode: "none" }, look: { part: "brass-key" } },
        ],
        stats: [
            {
                id: "candle",
                on: { kind: "game" },
                start: 120,
                min: 0,
                perSecond: -1,
                label: "Candle",
            },
        ],
        slots: [
            {
                id: "bag",
                on: { kind: "game" },
                capacity: 2,
                accepts: ["key-half", "key"],
                combine: [{ a: "half-a", b: "half-b", makes: "brass-key" }],
            },
        ],
        graphs: [
            {
                id: "story",
                on: { kind: "game" },
                start: "hall",
                nodes: [
                    { id: "hall", text: "The library is dark. Something glints on the shelves." },
                    { id: "reading-room", text: "Two doors. One creaks, one hums." },
                    { id: "vault", text: "A lock with three dials." },
                    {
                        id: "bright-ending",
                        text: "The lamps come on. You found the lost book.",
                        ending: true,
                    },
                    { id: "dark-ending", text: "The candle went out.", ending: true },
                ],
                edges: [{ from: "hall", to: "reading-room", on: "slot-combined" }],
            },
        ],
        spawners: [
            {
                id: "halves",
                make: [{ thing: "half-a", weight: 1 }],
                at: "start",
                count: 1,
                where: { anchor: "props", pick: "even" },
            },
            {
                id: "halves-b",
                make: "half-b",
                at: "start",
                count: 1,
                where: { anchor: "props", pick: "even" },
            },
        ],
        rules: [
            {
                id: "take",
                when: { event: "touch", a: "reader", b: "tag:key-half" },
                do: [{ act: "put-in-slot", slot: "bag", item: "other" }],
            },
            {
                id: "join",
                when: { event: "slot-full", slot: "bag" },
                do: [{ act: "combine", slot: "bag" }],
            },
            {
                id: "door",
                when: { event: "choice", control: "doors", option: "hum" },
                if: "at-node(story, reading-room)",
                do: [{ act: "go-to-node", graph: "story", node: "vault" }],
            },
            {
                id: "dials",
                when: { event: "choice", control: "lock", verb: "confirm" },
                if: "at-node(story, vault) && event(option) == code(4, 1, 7)",
                do: [{ act: "go-to-node", graph: "story", node: "bright-ending" }],
            },
            {
                id: "found",
                when: { event: "graph-ended", graph: "story", node: "bright-ending" },
                do: [{ act: "win", who: "player:1" }],
            },
            {
                id: "dark",
                when: { event: "stat-zero", stat: "candle" },
                do: [{ act: "go-to-node", graph: "story", node: "dark-ending" }, { act: "lose" }],
            },
        ],
        controls: [
            ...character,
            {
                id: "doors",
                scheme: "choose",
                player: "each",
                options: [
                    { id: "creak", text: "The creaky door" },
                    { id: "hum", text: "The humming door" },
                ],
                open: "at-node(story, reading-room)",
            },
            {
                id: "lock",
                scheme: "code",
                player: "each",
                length: 3,
                alphabet: 10,
                open: "at-node(story, vault)",
            },
        ],
        view: {
            camera: { kind: "side", follow: "hero(viewer)" },
            hud: [{ widget: "meter", stat: { stat: "candle" } }, { widget: "bag" }],
            panels: [{ graph: "story" }],
        },
        look: { world: "library", finish: "storybook" },
    },
    {
        seek: ["key-half"],
        choices: [
            { at: 25, control: "doors", verb: "select", option: "hum" },
            { at: 27, control: "lock", verb: "confirm", option: [4, 1, 7] },
        ],
        expect: "win",
    },
);

const rooftopBeat = demo(
    "rooftop-beat",
    "a music game on the rooftops where notes fall down and you catch them on the beat",
    facets("music", "lanes", "lanes", ["catch", "rhythm"], "survive-chart", [
        "music",
        "beat",
        "rhythm",
        "note",
        "song",
        "dance",
        "rooftop",
        "lane",
    ]),
    {
        meta: { title: "Rooftop Beat" },
        players: solo("catcher"),
        spaces: [space("lanes", "gen:lane-sheet", 1, { lanes: 4 })],
        things: [
            hero("catcher", "free2d", 9, "street-cat"),
            {
                id: "note",
                tags: ["note"],
                body: { mode: "ballistic", r: 0.35, sensor: true, speed: 3 },
                look: { part: "note" },
                behaviours: [{ use: "fall", params: { speed: 1 } }],
            },
            {
                id: "edge",
                tags: ["edge"],
                body: { mode: "none", r: 0.3, sensor: true },
                look: { prop: "gutter" },
            },
        ],
        stats: [
            { id: "meter", on: { kind: "game" }, start: 6, min: 0, max: 10, label: "Street meter" },
            { id: "combo", on: { kind: "player" }, start: 0, min: 0, label: "Combo" },
        ],
        schedules: [
            {
                id: "chart",
                clock: { kind: "beat", bpm: 120 },
                rows: Array.from({ length: 24 }, (_, i) => ({
                    at: 4 + i * 2,
                    spawn: {
                        make: "note",
                        count: 1,
                        where: { anchor: "lane-tops", pick: "random" as const },
                    },
                })),
            },
        ],
        spawners: [
            {
                id: "gutters",
                make: "edge",
                at: "start",
                count: 4,
                where: { anchor: "lane-bottom", pick: "even" },
            },
        ],
        rules: [
            {
                id: "hit",
                when: { event: "touch", a: "catcher", b: "tag:note" },
                do: [
                    { act: "change-stat", stat: "combo", by: 1 },
                    { act: "change-stat", stat: "meter", by: 1 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "miss",
                when: { event: "touch", a: "tag:note", b: "tag:edge" },
                do: [
                    { act: "change-stat", stat: "meter", by: -2 },
                    { act: "set-stat", stat: "combo", of: "player:1", to: 0 },
                    { act: "remove", target: "self" },
                ],
            },
            {
                id: "encore",
                when: { becomes: "schedule-done(chart) && count(tag:note) == 0" },
                do: [{ act: "win", who: "player:1" }],
            },
            { id: "boo", when: { event: "stat-zero", stat: "meter" }, do: [{ act: "lose" }] },
        ],
        controls: [{ id: "play", scheme: "lanes", player: "each", lanes: 4 }],
        view: {
            camera: { kind: "fixed" },
            hud: [
                { widget: "meter", stat: { stat: "meter" } },
                { widget: "counter", stat: { stat: "combo", of: "viewer" } },
                { widget: "lanes" },
            ],
        },
        look: { world: "rooftops", finish: "chalk" },
    },
    { seek: ["note"], expect: "win" },
);

const pillowFight = demo(
    "pillow-fight",
    "a pillow fight with my sister where we both run for the pillows and first to five wins",
    facets(
        "sports-and-party",
        "side",
        "character",
        ["run", "grab", "race"],
        "first-to",
        ["pillow", "fight", "two", "player", "sister", "brother", "friend", "party", "versus"],
        2,
    ),
    {
        meta: { title: "Pillow Fight" },
        players: {
            seats: [
                { id: "p1", hero: "kid" },
                { id: "p2", hero: "kid", controller: "cpu" },
            ],
            outcome: { sides: "seats", end: "first-win" },
        },
        spaces: [space("free", "gen:arena", 8)],
        things: [
            {
                id: "kid",
                count: "per-seat",
                start: { anchor: "seat-starts" },
                tags: ["kid"],
                body: { mode: "free2d", r: 0.4, speed: 5 },
                look: { character: "pyjama-kid" },
                behaviours: [
                    {
                        use: "seek",
                        params: { target: "nearest(tag:pillow, from: self)", speed: 0.6 },
                    },
                ],
            },
            item("pillow", ["pillow"], "pillow", 0.4),
        ],
        stats: [
            { id: "points", on: { kind: "player" }, start: 0, min: 0, max: 5, label: "Points" },
        ],
        spawners: [
            {
                id: "pillows",
                make: "pillow",
                at: { every: 1.5 },
                limit: 4,
                where: { anchor: "open-ground", pick: "random" },
            },
        ],
        rules: [
            {
                id: "grab",
                when: { event: "touch", a: "tag:kid", b: "tag:pillow" },
                do: [
                    { act: "change-stat", stat: "points", by: 1 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "first",
                when: { becomes: "points >= 5", each: "each-player" },
                do: [{ act: "win", who: "self" }],
            },
        ],
        controls: character,
        view: {
            camera: { kind: "fixed" },
            hud: [{ widget: "scores", stat: { stat: "points", of: "each-player" } }],
        },
        look: { world: "bedroom", finish: "toy" },
    },
    { seek: ["pillow"], expect: "win" },
);

// ---------- the five one-course families: collectibles, a timer and one hazard each ----------

function course(
    id: string,
    prompt: string,
    family: string,
    mode: Thing["body"]["mode"],
    heroLook: string,
    pickup: string,
    hazard: string,
    world: string,
    words: string[],
    spaceKind: Space["kind"],
    gen: string,
): Demo {
    return demo(
        id,
        prompt,
        facets(family, spaceKind, "character", ["move", "collect", "dodge"], "collect", words),
        {
            meta: {
                title: id
                    .split("-")
                    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                    .join(" "),
            },
            players: solo("runner"),
            spaces: [space(spaceKind, gen, id.length)],
            things: [
                hero("runner", mode, 5, heroLook),
                item("pickup", ["pickup"], pickup),
                {
                    id: "hazard",
                    tags: ["hazard"],
                    body: { mode: "free2d", r: 0.45, speed: 1.5 },
                    look: { part: hazard },
                    behaviours: [{ use: "wander", params: { speed: 1 } }],
                },
            ],
            stats: [
                { id: "got", on: { kind: "player" }, start: 0, min: 0, label: "Collected" },
                { id: "hearts", on: { kind: "player" }, start: 3, min: 0, max: 3 },
                timeStat(90),
            ],
            spawners: [
                {
                    id: "pickups",
                    make: "pickup",
                    at: "start",
                    count: 8,
                    where: { anchor: "open-ground", pick: "even" },
                },
                {
                    id: "hazards",
                    make: "hazard",
                    at: "start",
                    count: 2,
                    where: { anchor: "edge", pick: "even" },
                },
            ],
            rules: [
                {
                    id: "pick",
                    when: { event: "touch", a: "runner", b: "tag:pickup" },
                    do: [
                        { act: "change-stat", stat: "got", by: 1 },
                        { act: "remove", target: "other" },
                    ],
                },
                {
                    id: "ouch",
                    when: { event: "touch", a: "runner", b: "tag:hazard" },
                    do: [
                        { act: "change-stat", stat: "hearts", by: -1 },
                        { act: "respawn", target: "self" },
                    ],
                },
                {
                    id: "done",
                    when: { event: "stat-changed", stat: "got", of: "each-player" },
                    if: "got >= 8",
                    do: [{ act: "win", who: "self" }],
                },
                { id: "out", when: { event: "stat-zero", stat: "hearts" }, do: [{ act: "lose" }] },
                loseOnTime,
            ],
            controls: character,
            view: {
                camera: { kind: "chase", follow: "hero(viewer)" },
                hud: [
                    { widget: "counter", stat: { stat: "got", of: "viewer" }, outOf: 8 },
                    { widget: "timer", stat: { stat: "time" } },
                ],
            },
            look: { world, finish: "clay" },
        },
        { seek: ["pickup"], avoid: ["hazard"], expect: "win" },
    );
}

const runner3d = course(
    "runner",
    "a 3d runner where you run along and grab coins and jump over the rolling barrels",
    "run",
    "char3d",
    "fox-runner",
    "coin",
    "barrel",
    "city",
    ["run", "runner", "coin", "3d", "jump", "barrel"],
    "free",
    "gen:open-field",
);
const marble = course(
    "marble",
    "roll a marble around a maze and pick up gems but don't fall in the holes",
    "roll",
    "forces",
    "marble",
    "gem",
    "hole",
    "toy-room",
    ["marble", "roll", "ball", "gem", "maze", "tilt"],
    "heightfield",
    "gen:open-field",
);
const planet = course(
    "planet",
    "walk around a tiny planet collecting stars while meteors roll about",
    "explore",
    "char3d",
    "astronaut",
    "star",
    "meteor",
    "space",
    ["planet", "space", "astronaut", "star", "meteor", "tiny"],
    "free",
    "gen:open-field",
);
const glider = course(
    "glider",
    "glide through the sky and fly through the rings and ride the updrafts",
    "fly-and-float",
    "forces",
    "glider",
    "ring",
    "storm-bird",
    "sky-harbour",
    ["glide", "glider", "fly", "ring", "updraft", "sky", "bird"],
    "sky",
    "gen:open-field",
);
const pond = course(
    "pond",
    "swim around the pond as a little fish eating bubbles and hide from the big pike",
    "swim",
    "forces",
    "minnow",
    "bubble",
    "pike",
    "pond",
    ["swim", "fish", "pond", "water", "bubble", "pike", "underwater"],
    "free",
    "gen:garden-yard",
);

// ---------- the last five ----------

const toyKart = demo(
    "toy-kart-race",
    "a toy kart race where your kart runs on a wind up spring and you grab keys to wind it up and dodge marbles",
    facets("race", "track", "steer", ["drive", "collect", "dodge"], "laps", [
        "toy",
        "kart",
        "race",
        "wind",
        "spring",
        "key",
        "marble",
        "lap",
    ]),
    {
        meta: { title: "Toy Kart Race" },
        players: solo("kart"),
        spaces: [space("track", "gen:race-track", 13)],
        things: [
            hero("kart", "vehicle", 6, "tin-kart"),
            item("gate", ["gate"], "flag", 0.9),
            item("key", ["key"], "wind-key"),
            {
                id: "marble",
                tags: ["marble"],
                body: { mode: "free2d", r: 0.35, speed: 2 },
                look: { part: "marble" },
                behaviours: [{ use: "wander", params: { speed: 1 } }],
            },
        ],
        stats: [
            { id: "laps", on: { kind: "player" }, start: 0, min: 0, max: 2, label: "Laps" },
            {
                id: "spring",
                on: { kind: "player" },
                start: 30,
                min: 0,
                max: 40,
                perSecond: -1,
                label: "Wind-up",
            },
        ],
        spawners: [
            {
                id: "gates",
                make: "gate",
                at: "start",
                count: 4,
                where: { anchor: "checkpoints", pick: "even" },
            },
            {
                id: "keys",
                make: "key",
                at: { every: 4 },
                limit: 3,
                where: { anchor: "track-side", pick: "random" },
            },
            {
                id: "marbles",
                make: "marble",
                at: { every: 5 },
                limit: 3,
                where: { anchor: "track-side", pick: "random" },
            },
        ],
        rules: [
            {
                id: "gate",
                when: { event: "touch", a: "kart", b: "tag:gate" },
                do: [
                    { act: "remove", target: "other" },
                    { act: "change-stat", stat: "spring", by: 6 },
                ],
            },
            {
                id: "lap",
                when: { becomes: "count(tag:gate) == 0" },
                do: [
                    { act: "change-stat", stat: "laps", of: "player:1", by: 1 },
                    { act: "spawn", make: "gate", count: 4, at: "checkpoints" },
                ],
            },
            {
                id: "wind",
                when: { event: "touch", a: "kart", b: "tag:key" },
                do: [
                    { act: "change-stat", stat: "spring", by: 8 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "bump",
                when: { event: "touch", a: "kart", b: "tag:marble" },
                do: [{ act: "change-stat", stat: "spring", by: -3 }],
            },
            {
                id: "finish",
                when: { event: "stat-max", stat: "laps" },
                do: [{ act: "win", who: "self" }],
            },
            { id: "unwound", when: { event: "stat-zero", stat: "spring" }, do: [{ act: "lose" }] },
        ],
        controls: [{ id: "drive", scheme: "steer", player: "each" }],
        view: topDown([
            { widget: "counter", stat: { stat: "laps", of: "viewer" }, outOf: 2 },
            { widget: "meter", stat: { stat: "spring", of: "viewer" } },
        ]),
        look: { world: "toy-room", finish: "toy" },
    },
    { seek: ["gate", "key"], avoid: ["marble"], expect: "win" },
);

const skyCrane = demo(
    "sky-crane",
    "you drive a crane and drop boxes onto airships when they dock and the wind gets stronger",
    facets("build-and-stack", "side", "place", ["drop", "stack", "time"], "deliver", [
        "crane",
        "drop",
        "box",
        "airship",
        "dock",
        "wind",
        "deliver",
    ]),
    {
        meta: { title: "Sky Crane" },
        players: { seats: [{ id: "p1" }], outcome: { sides: "solo" } },
        spaces: [space("side", "gen:build-site", 10)],
        things: [
            {
                id: "crate",
                tags: ["crate"],
                body: { mode: "rope", r: 0.5 },
                look: { shape: "crate" },
            },
        ],
        stats: [
            { id: "delivered", on: { kind: "game" }, start: 0, min: 0, max: 6, label: "Delivered" },
            { id: "streak", on: { kind: "game" }, start: 0, min: 0, label: "Perfect drops" },
            { id: "docked", on: { kind: "game" }, start: 0, min: 0, max: 1 },
            timeStat(75),
        ],
        events: [{ id: "dock" }, { id: "undock" }],
        schedules: [
            {
                id: "ships",
                clock: { kind: "time" },
                repeat: 6,
                rows: [
                    { at: 2, emit: "dock" },
                    { at: 8, emit: "undock" },
                ],
            },
        ],
        rules: [
            {
                id: "arrive",
                when: { event: "dock" },
                do: [{ act: "set-stat", stat: "docked", to: 1 }],
            },
            {
                id: "leave",
                when: { event: "undock" },
                do: [{ act: "set-stat", stat: "docked", to: 0 }],
            },
            {
                id: "drop",
                when: { event: "place", option: "crate" },
                if: "docked == 1",
                do: [
                    { act: "change-stat", stat: "delivered", by: 1 },
                    { act: "change-stat", stat: "streak", by: 1 },
                    { act: "set-stat", stat: "docked", to: 0 },
                ],
            },
            {
                id: "splash",
                when: { event: "place", option: "crate" },
                if: "docked == 0",
                do: [
                    { act: "set-stat", stat: "streak", to: 0 },
                    { act: "remove", target: "self" },
                ],
            },
            {
                id: "done",
                when: { becomes: "delivered >= 6" },
                do: [{ act: "win", who: "player:1" }],
            },
            loseOnTime,
        ],
        controls: [
            {
                id: "drop",
                scheme: "place",
                player: "each",
                palette: [{ id: "crate", thing: "crate" }],
            },
        ],
        view: {
            camera: { kind: "side" },
            hud: [
                { widget: "counter", stat: { stat: "delivered" }, outOf: 6 },
                { widget: "counter", stat: { stat: "streak" } },
            ],
        },
        look: { world: "sky-harbour", finish: "paper" },
    },
    {
        seek: [],
        choices: Array.from({ length: 6 }, (_, i) => ({
            at: 4 + i * 9,
            control: "drop",
            verb: "place" as const,
            option: "crate",
        })),
        expect: "win",
    },
);

const volcanoTemple = demo(
    "volcano-temple",
    "explore a volcano temple, step on the stone plates to open the door and dodge the fire jets",
    facets("puzzle-and-explore", "tiles", "character", ["explore", "step", "dodge"], "reach", [
        "volcano",
        "temple",
        "fire",
        "plate",
        "door",
        "explore",
        "lava",
    ]),
    {
        meta: { title: "Volcano Temple" },
        players: solo("explorer"),
        spaces: [space("tiles", "gen:grid-room", 12)],
        things: [
            hero("explorer", "grid", 4, "explorer"),
            item("plate", ["plate"], "stone-plate", 0.35),
            {
                id: "gate",
                count: "one",
                start: { anchor: "exit" },
                tags: ["gate"],
                body: { mode: "none", r: 0.5, sensor: true },
                look: { prop: "temple-door" },
            },
            {
                id: "jet",
                tags: ["fire"],
                body: { mode: "none", r: 0.4, sensor: true },
                look: { part: "fire-jet" },
                stats: [{ stat: "life", start: 2 }],
            },
        ],
        stats: [
            { id: "plates", on: { kind: "game" }, start: 0, min: 0, max: 3, label: "Plates" },
            { id: "hearts", on: { kind: "player" }, start: 3, min: 0, max: 3, label: "Hearts" },
            { id: "life", on: { kind: "thing", thing: "jet" }, start: 2, min: 0, perSecond: -1 },
            timeStat(120),
        ],
        schedules: [
            {
                id: "jets",
                clock: { kind: "time" },
                repeat: 10,
                rows: [
                    {
                        at: 3,
                        spawn: {
                            make: "jet",
                            count: 2,
                            where: { anchor: "cells", pick: "random" },
                        },
                    },
                ],
            },
        ],
        spawners: [
            {
                id: "plates",
                make: "plate",
                at: "start",
                count: 3,
                where: { anchor: "targets", pick: "even" },
            },
        ],
        rules: [
            {
                id: "step",
                when: { event: "touch", a: "explorer", b: "tag:plate" },
                do: [
                    { act: "change-stat", stat: "plates", by: 1 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "burn",
                when: { event: "touch", a: "explorer", b: "tag:fire" },
                do: [{ act: "change-stat", stat: "hearts", by: -1 }],
            },
            {
                id: "fade",
                when: { event: "stat-zero", stat: "life" },
                do: [{ act: "remove", target: "self" }],
            },
            {
                id: "out",
                when: { event: "touch", a: "explorer", b: "gate" },
                if: "plates >= 3",
                do: [{ act: "win" }],
            },
            { id: "lose", when: { event: "stat-zero", stat: "hearts" }, do: [{ act: "lose" }] },
            loseOnTime,
        ],
        controls: character,
        view: {
            camera: { kind: "iso", follow: "hero(viewer)" },
            hud: [
                { widget: "hearts", stat: { stat: "hearts", of: "viewer" } },
                { widget: "counter", stat: { stat: "plates" }, outOf: 3 },
            ],
        },
        look: { world: "temple", finish: "clay" },
    },
    { seek: ["plate", "gate"], avoid: ["fire"], expect: "win" },
);

const snowballFort = demo(
    "snowball-fort",
    "a snowball fight from a snow fort where you scoop snow and throw snowballs at the sprites before the sun comes up",
    facets("blast-and-battle", "free", "aim", ["throw", "collect", "hide"], "clear", [
        "snow",
        "snowball",
        "throw",
        "fort",
        "fight",
        "sprite",
        "winter",
    ]),
    {
        meta: { title: "Snowball Fort" },
        players: solo("kid"),
        spaces: [space("free", "gen:open-field", 15)],
        things: [
            hero("kid", "char3d", 4.5, "bundled-kid"),
            item("pile", ["snow"], "snow-pile", 0.5),
            {
                id: "sprite",
                tags: ["sprite"],
                body: { mode: "free2d", r: 0.45, speed: 1.2 },
                look: { character: "frost-sprite" },
                stats: [{ stat: "hp", start: 2 }],
                behaviours: [{ use: "wander", params: { speed: 0.5 } }],
            },
            {
                id: "snowball",
                tags: ["snowball"],
                body: { mode: "free2d", r: 0.2, sensor: true, speed: 9 },
                look: { part: "snowball" },
                behaviours: [
                    {
                        use: "seek",
                        params: { target: "nearest(tag:sprite, from: self)", speed: 1 },
                    },
                ],
            },
        ],
        stats: [
            { id: "ammo", on: { kind: "player" }, start: 0, min: 0, max: 9, label: "Snowballs" },
            { id: "hp", on: { kind: "thing", thing: "sprite" }, start: 2, min: 0 },
            {
                id: "sunrise",
                on: { kind: "game" },
                start: 100,
                min: 0,
                perSecond: -1,
                label: "Sunrise",
            },
        ],
        spawners: [
            {
                id: "piles",
                make: "pile",
                at: { every: 3 },
                limit: 3,
                where: { anchor: "open-ground", pick: "random" },
            },
            {
                id: "sprites",
                make: "sprite",
                at: "start",
                count: 4,
                where: { anchor: "far-end", pick: "first" },
            },
        ],
        rules: [
            {
                id: "scoop",
                when: { event: "touch", a: "kid", b: "tag:snow" },
                do: [
                    { act: "change-stat", stat: "ammo", by: 3 },
                    { act: "remove", target: "other" },
                ],
            },
            {
                id: "throw",
                when: { event: "choice", control: "aim", verb: "confirm" },
                if: "ammo of owner(self) > 0",
                do: [
                    { act: "change-stat", stat: "ammo", of: "owner(self)", by: -1 },
                    { act: "spawn", make: "snowball", near: "self" },
                ],
            },
            {
                id: "splat",
                when: { event: "touch", a: "tag:snowball", b: "tag:sprite" },
                do: [
                    { act: "change-stat", stat: "hp", of: "other", by: -1 },
                    { act: "remove", target: "self" },
                ],
            },
            {
                id: "melt",
                when: { event: "stat-zero", stat: "hp" },
                do: [{ act: "remove", target: "self" }],
            },
            {
                id: "clear",
                when: { becomes: "count(tag:sprite) == 0" },
                do: [{ act: "win", who: "player:1" }],
            },
            { id: "dawn", when: { event: "stat-zero", stat: "sunrise" }, do: [{ act: "lose" }] },
        ],
        controls: [...character, { id: "aim", scheme: "aim", player: "each" }],
        view: {
            camera: { kind: "firstPerson", follow: "hero(viewer)" },
            hud: [
                { widget: "counter", stat: { stat: "ammo", of: "viewer" } },
                { widget: "timer", stat: { stat: "sunrise" } },
            ],
        },
        look: { world: "snow-fort", finish: "paper" },
    },
    {
        seek: ["snow"],
        choices: Array.from({ length: 14 }, (_, i) => ({
            at: 8 + i * 2,
            control: "aim",
            verb: "confirm" as const,
            option: "go",
        })),
        expect: "win",
    },
);

const lanternCanal = demo(
    "lantern-canal",
    "lantern boats float down the canal and you flip the gate so each colour goes to the right dock",
    facets("sort", "free", "choose", ["sort", "switch", "route"], "sort-waves", [
        "sort",
        "boat",
        "canal",
        "lantern",
        "gate",
        "colour",
        "dock",
        "route",
    ]),
    {
        meta: { title: "Lantern Canal" },
        players: { seats: [{ id: "p1" }], outcome: { sides: "solo" } },
        spaces: [space("free", "gen:canal", 14)],
        things: [
            {
                id: "red-boat",
                tags: ["boat", "red"],
                body: { mode: "path", r: 0.4, speed: 2 },
                look: { character: "red-lantern-boat" },
                behaviours: [{ use: "follow-flow", params: { to: "docks", speed: 1 } }],
            },
            {
                id: "blue-boat",
                tags: ["boat", "blue"],
                body: { mode: "path", r: 0.4, speed: 2 },
                look: { character: "blue-lantern-boat" },
                behaviours: [{ use: "follow-flow", params: { to: "docks", speed: 1 } }],
            },
            {
                id: "dock",
                count: "one",
                start: { anchor: "docks" },
                tags: ["dock"],
                body: { mode: "none", r: 0.6, sensor: true },
                look: { prop: "dock" },
            },
        ],
        stats: [
            { id: "sorted", on: { kind: "game" }, start: 0, min: 0, label: "Sorted" },
            { id: "mixups", on: { kind: "game" }, start: 3, min: 0, max: 3, label: "Mix-ups left" },
        ],
        states: [
            {
                id: "gate",
                on: { kind: "game" },
                start: "red",
                states: [{ id: "red" }, { id: "blue" }],
                transitions: [],
            },
        ],
        schedules: [
            {
                id: "waves",
                clock: { kind: "time" },
                rows: [
                    { at: 2, spawn: { make: "red-boat", count: 1, where: { anchor: "entry" } } },
                    { at: 4, spawn: { make: "red-boat", count: 1, where: { anchor: "entry" } } },
                    { at: 6, spawn: { make: "red-boat", count: 1, where: { anchor: "entry" } } },
                    { at: 24, spawn: { make: "blue-boat", count: 1, where: { anchor: "entry" } } },
                    { at: 26, spawn: { make: "blue-boat", count: 1, where: { anchor: "entry" } } },
                    { at: 28, spawn: { make: "blue-boat", count: 1, where: { anchor: "entry" } } },
                ],
            },
        ],
        rules: [
            {
                id: "flip",
                when: { event: "choice", control: "gate-switch" },
                if: "event(option) == red",
                do: [{ act: "set-state", machine: "gate", to: "red", of: "game" }],
            },
            {
                id: "flop",
                when: { event: "choice", control: "gate-switch" },
                if: "event(option) == blue",
                do: [{ act: "set-state", machine: "gate", to: "blue", of: "game" }],
            },
            {
                id: "right",
                when: { event: "touch", a: "tag:boat", b: "dock" },
                if: "(has-tag(self, red) && in-state(game, gate, red)) || (has-tag(self, blue) && in-state(game, gate, blue))",
                do: [
                    { act: "change-stat", stat: "sorted", by: 1 },
                    { act: "remove", target: "self" },
                ],
            },
            {
                id: "wrong",
                when: { event: "touch", a: "tag:boat", b: "dock" },
                if: "!((has-tag(self, red) && in-state(game, gate, red)) || (has-tag(self, blue) && in-state(game, gate, blue)))",
                do: [
                    { act: "change-stat", stat: "mixups", by: -1 },
                    { act: "remove", target: "self" },
                ],
            },
            {
                id: "calm",
                when: { becomes: "schedule-done(waves) && count(tag:boat) == 0 && mixups > 0" },
                do: [{ act: "win", who: "player:1" }],
            },
            { id: "muddle", when: { event: "stat-zero", stat: "mixups" }, do: [{ act: "lose" }] },
        ],
        controls: [
            {
                id: "gate-switch",
                scheme: "choose",
                player: "each",
                options: [
                    { id: "red", text: "Red dock" },
                    { id: "blue", text: "Blue dock" },
                ],
            },
        ],
        view: {
            camera: { kind: "topDown" },
            hud: [
                { widget: "counter", stat: { stat: "sorted" } },
                { widget: "hearts", stat: { stat: "mixups" } },
            ],
        },
        look: { world: "canal", finish: "paper" },
    },
    {
        seek: [],
        choices: [
            { at: 1, control: "gate-switch", verb: "select", option: "red" },
            { at: 20, control: "gate-switch", verb: "select", option: "blue" },
        ],
        expect: "win",
    },
);

export const DEMOS: Demo[] = [
    dayAndNight,
    stormKite,
    eggGarden,
    moonTower,
    icePush,
    duneLoop,
    emberHill,
    nightLibrary,
    rooftopBeat,
    pillowFight,
    runner3d,
    marble,
    planet,
    glider,
    pond,
    toyKart,
    skyCrane,
    volcanoTemple,
    snowballFort,
    lanternCanal,
];

// Presets cut from the demos (releases-and-turns.md section 7.1, proposed there): each is a bundle
// of blocks the model may insert whole, with the controls its rules answer to.
export type PresetBlocks = Partial<
    Pick<
        Recipe,
        "things" | "stats" | "rules" | "states" | "spawners" | "schedules" | "events" | "controls"
    >
>;

// `needs` names presets inserted with this one because its rules act on their things.
export interface Preset {
    id: string;
    doc: string;
    from: string;
    needs: string[];
    blocks: PresetBlocks;
}

function cut(
    id: string,
    doc: string,
    from: Demo,
    things: string[],
    stats: string[],
    rules: string[],
    extra: Omit<PresetBlocks, "things" | "stats" | "rules"> = {},
    needs: string[] = [],
): Preset {
    const r = from.recipe;
    return {
        id,
        doc,
        from: from.id,
        needs,
        blocks: {
            things: r.things.filter((t) => things.includes(t.id)),
            stats: r.stats.filter((s) => stats.includes(s.id)),
            rules: r.rules.filter((x) => rules.includes(x.id)),
            ...extra,
        },
    };
}

export const PRESETS: Preset[] = [
    cut(
        "pickup-counter",
        "things to collect that add to a player counter",
        eggGarden,
        ["egg"],
        ["eggs"],
        ["pick"],
        { spawners: (eggGarden.recipe.spawners ?? []).filter((s) => s.id === "eggs") },
    ),
    cut(
        "patrol-chaser",
        "a guard that patrols and chases the hero when it sees them",
        eggGarden,
        ["fox"],
        ["hearts"],
        ["caught"],
        { states: eggGarden.recipe.states ?? [] },
    ),
    cut(
        "countdown",
        "a game timer that loses the round at zero",
        eggGarden,
        [],
        ["time"],
        ["time-up"],
    ),
    cut("hearts", "hearts that lose the round at zero", eggGarden, [], ["hearts"], ["lose"]),
    cut(
        "wave-row",
        "waves of walkers on a turn clock, called by the player",
        emberHill,
        ["ember", "shell", "spring"],
        ["hp", "bounty", "hearts", "coins"],
        ["call", "bite", "down"],
        {
            schedules: emberHill.recipe.schedules ?? [],
            events: emberHill.recipe.events ?? [],
            controls: emberHill.recipe.controls.filter((c) => c.id === "call-wave"),
        },
    ),
    cut(
        "shooter-tower",
        "a placeable tower that throws at the nearest walker in range",
        emberHill,
        ["fern", "seed"],
        ["coins", "hp"],
        ["pay", "sting"],
        { controls: emberHill.recipe.controls.filter((c) => c.id === "plant") },
        ["wave-row"],
    ),
    cut(
        "falling-lane",
        "things that fall down lanes on a rate",
        stormKite,
        ["ribbon", "cloud"],
        [],
        [],
        { spawners: stormKite.recipe.spawners ?? [] },
    ),
    cut(
        "shield-charge",
        "a shield earned every few pickups",
        stormKite,
        [],
        ["charge", "shield"],
        ["shield-up", "block"],
        {},
        ["falling-lane"],
    ),
    cut(
        "lap-gates",
        "gates that count a lap when all are passed",
        duneLoop,
        ["gate"],
        ["laps"],
        ["gate", "lap", "finish"],
        { spawners: (duneLoop.recipe.spawners ?? []).filter((s) => s.id === "gates") },
    ),
    cut("boost-pad", "pads that boost the hero for a moment", duneLoop, ["pad"], [], ["boost"]),
    cut(
        "day-night-switch",
        "a switch that turns the world to night",
        dayAndNight,
        ["switch"],
        [],
        ["flip"],
        { states: dayAndNight.recipe.states ?? [] },
    ),
    cut(
        "beat-chart",
        "notes on a beat clock and a meter that falls on misses",
        rooftopBeat,
        ["note", "edge"],
        ["meter", "combo"],
        ["hit", "miss", "boo"],
        { schedules: rooftopBeat.recipe.schedules ?? [] },
    ),
    cut(
        "hazard-hurts",
        "hazards that cost the hero a heart, and the round is lost at zero",
        runner3d,
        ["hazard"],
        ["hearts"],
        ["ouch", "out"],
        { spawners: (runner3d.recipe.spawners ?? []).filter((s) => s.id === "hazards") },
    ),
    cut(
        "push-to-spots",
        "blocks the hero pushes onto spots, won when every spot is filled",
        icePush,
        ["ice", "spot"],
        ["placed"],
        ["shove", "land", "solved"],
        { spawners: icePush.recipe.spawners ?? [] },
    ),
    cut(
        "throw-at-targets",
        "the hero scoops ammo and throws at targets until none are left",
        snowballFort,
        ["pile", "sprite", "snowball"],
        ["ammo", "hp"],
        ["scoop", "throw", "splat", "melt", "clear"],
        {
            spawners: snowballFort.recipe.spawners ?? [],
            controls: snowballFort.recipe.controls.filter((c) => c.id === "aim"),
        },
    ),
    cut(
        "pressure-plates",
        "plates the hero steps on, counted toward a goal",
        volcanoTemple,
        ["plate"],
        ["plates"],
        ["step"],
        { spawners: (volcanoTemple.recipe.spawners ?? []).filter((s) => s.id === "plates") },
    ),
];
