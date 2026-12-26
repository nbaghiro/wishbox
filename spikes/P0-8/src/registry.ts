// A registry stub: the atoms the twenty demos need, with parameter domains, the `effects` the
// static pass reads (lumen-composed.md section 3.3) and the anchors each layout generator
// declares. `origin: "spec"` atoms are named in engine-flexibility.md section 5.4 or the specs;
// `origin: "spike"` atoms were added here because a demo needed one the specs don't list.

type Origin = "spec" | "spike";

export type Domain =
    | { kind: "selector" }
    | { kind: "stat" }
    | { kind: "num"; min?: number; max?: number }
    | { kind: "expr" }
    | { kind: "cond" }
    | { kind: "ref"; of: string }
    | { kind: "enum"; values: string[] }
    | { kind: "text" };

export interface ParamSpec {
    name: string;
    domain: Domain;
    optional?: boolean;
    one?: boolean;
}

interface ActionEffects {
    stats?: { param: string; access: "change" | "set" | "move" }[];
    removes?: string;
    spawns?: string;
    ends?: "win" | "lose" | "end";
}

export interface AtomSpec {
    name: string;
    origin: Origin;
    doc: string;
    params: ParamSpec[];
    effects?: ActionEffects;
}

const sel = (name: string, optional = false, one = false): ParamSpec => ({
    name,
    domain: { kind: "selector" },
    optional,
    one,
});
const num = (name: string, min?: number, max?: number, optional = false): ParamSpec => ({
    name,
    domain: {
        kind: "num",
        ...(min === undefined ? {} : { min }),
        ...(max === undefined ? {} : { max }),
    },
    optional,
});
const ref = (name: string, of: string, optional = false): ParamSpec => ({
    name,
    domain: { kind: "ref", of },
    optional,
});

export const EVENTS: AtomSpec[] = [
    {
        name: "touch",
        origin: "spec",
        doc: "two bodies start to overlap",
        params: [sel("a"), sel("b")],
    },
    {
        name: "hit",
        origin: "spec",
        doc: "a projectile is blocked",
        params: [sel("by"), sel("on", true)],
    },
    {
        name: "collect",
        origin: "spec",
        doc: "an item is collected",
        params: [sel("by"), sel("item")],
    },
    { name: "hurt", origin: "spec", doc: "a thing is hurt", params: [sel("who"), sel("by", true)] },
    {
        name: "stat-zero",
        origin: "spec",
        doc: "a stat falls to its minimum",
        params: [ref("stat", "stat"), sel("of", true)],
    },
    {
        name: "stat-max",
        origin: "spec",
        doc: "a stat reaches its maximum",
        params: [ref("stat", "stat"), sel("of", true)],
    },
    {
        name: "stat-changed",
        origin: "spec",
        doc: "a stat changes",
        params: [ref("stat", "stat"), sel("of", true)],
    },
    { name: "removed", origin: "spec", doc: "an instance is removed", params: [sel("who")] },
    { name: "spawned", origin: "spec", doc: "an instance is made", params: [sel("who")] },
    {
        name: "state-entered",
        origin: "spec",
        doc: "a machine enters a state",
        params: [ref("machine", "machine"), ref("state", "state", true)],
    },
    {
        name: "state-timeout",
        origin: "spec",
        doc: "a state's leaveAfter passes",
        params: [ref("machine", "machine", true)],
    },
    {
        name: "choice",
        origin: "spec",
        doc: "a seat chooses on a control",
        params: [
            ref("control", "control", true),
            {
                name: "verb",
                domain: {
                    kind: "enum",
                    values: ["select", "confirm", "pick", "use", "drop", "combine"],
                },
                optional: true,
            },
            ref("option", "option", true),
        ],
    },
    {
        name: "place",
        origin: "spec",
        doc: "a seat places from a palette",
        params: [
            sel("player", true),
            ref("control", "control", true),
            ref("option", "option", true),
        ],
    },
    {
        name: "input",
        origin: "spec",
        doc: "a seat presses an input",
        params: [sel("player", true)],
    },
    {
        name: "schedule-entry",
        origin: "spec",
        doc: "a schedule row is due",
        params: [ref("schedule", "schedule", true)],
    },
    {
        name: "schedule-end",
        origin: "spec",
        doc: "a schedule's last row finished",
        params: [ref("schedule", "schedule", true)],
    },
    {
        name: "beat",
        origin: "spec",
        doc: "a beat clock ticks",
        params: [ref("schedule", "schedule", true)],
    },
    {
        name: "enter-node",
        origin: "spec",
        doc: "a graph enters a node",
        params: [ref("graph", "graph"), ref("node", "node", true)],
    },
    {
        name: "graph-ended",
        origin: "spec",
        doc: "a graph reached an ending",
        params: [ref("graph", "graph"), ref("node", "node", true)],
    },
    { name: "seat-join", origin: "spec", doc: "a seat joins", params: [sel("player", true)] },
    {
        name: "slot-full",
        origin: "spec",
        doc: "a container fills",
        params: [ref("slot", "slots"), sel("of", true)],
    },
    {
        name: "slot-put",
        origin: "spec",
        doc: "an item is put in a container",
        params: [ref("slot", "slots"), sel("of", true), sel("item", true)],
    },
    {
        name: "slot-combined",
        origin: "spec",
        doc: "two items combine into one",
        params: [ref("slot", "slots"), sel("of", true), ref("makes", "thing", true)],
    },
];

export const CONDITION_ATOMS: AtomSpec[] = [
    {
        name: "has-tag",
        origin: "spec",
        doc: "an instance carries a tag",
        params: [sel("of", false, true), ref("tag", "tag")],
    },
    {
        name: "in-slot",
        origin: "spec",
        doc: "an item is in a container",
        params: [sel("item", false, true), ref("slot", "slots")],
    },
    {
        name: "slot-is-full",
        origin: "spec",
        doc: "a container is full",
        params: [ref("slot", "slots"), sel("of", true, true)],
    },
    {
        name: "in-range",
        origin: "spec",
        doc: "two instances are within a distance",
        params: [sel("of", false, true), sel("to", false, true), num("r", 0, 40)],
    },
    {
        name: "can-see",
        origin: "spec",
        doc: "line of sight between two instances",
        params: [sel("of", false, true), sel("to", false, true), num("r", 0, 40, true)],
    },
    {
        name: "in-state",
        origin: "spec",
        doc: "a machine is in a state",
        params: [sel("of", false, true), ref("machine", "machine"), ref("state", "state")],
    },
    {
        name: "at-node",
        origin: "spec",
        doc: "a graph is at a node",
        params: [ref("graph", "graph"), ref("node", "node")],
    },
    {
        name: "at-ending",
        origin: "spec",
        doc: "a graph is at an ending",
        params: [ref("graph", "graph")],
    },
    {
        name: "schedule-done",
        origin: "spec",
        doc: "a schedule has finished",
        params: [ref("schedule", "schedule")],
    },
    {
        name: "schedule-idle",
        origin: "spec",
        doc: "no bag row is still spawning",
        params: [ref("schedule", "schedule")],
    },
    { name: "chance", origin: "spec", doc: "a seeded draw", params: [num("p", 0, 1)] },
];

export const QUERIES: AtomSpec[] = [
    {
        name: "nearest",
        origin: "spec",
        doc: "the nearest member of a set",
        params: [sel("among"), sel("from", false, true)],
    },
    {
        name: "in-radius",
        origin: "spec",
        doc: "members of a set within a radius",
        params: [sel("of", false, true), num("r", 0, 40), sel("among")],
    },
    {
        name: "distance",
        origin: "spec",
        doc: "distance between two instances",
        params: [sel("of", false, true), sel("to", false, true)],
    },
    {
        name: "contents",
        origin: "spec",
        doc: "a container's items in put-in order",
        params: [ref("slot", "slots"), sel("of", true, true)],
    },
];

export const ACTIONS: AtomSpec[] = [
    {
        name: "change-stat",
        origin: "spec",
        doc: "add `by` to a stat",
        params: [ref("stat", "stat"), sel("of", true), { name: "by", domain: { kind: "expr" } }],
        effects: { stats: [{ param: "stat", access: "change" }] },
    },
    {
        name: "set-stat",
        origin: "spec",
        doc: "set a stat to `to`",
        params: [ref("stat", "stat"), sel("of", true), { name: "to", domain: { kind: "expr" } }],
        effects: { stats: [{ param: "stat", access: "set" }] },
    },
    {
        name: "move-stat",
        origin: "spec",
        doc: "move `by` (or all) from one stat to another, conserving",
        params: [
            { name: "from", domain: { kind: "stat" } },
            { name: "to", domain: { kind: "stat" } },
            { name: "by", domain: { kind: "expr" } },
        ],
        effects: {
            stats: [
                { param: "from", access: "move" },
                { param: "to", access: "move" },
            ],
        },
    },
    {
        name: "spawn",
        origin: "spec",
        doc: "make instances of a thing at an anchor or a selector's position",
        params: [
            ref("make", "thing"),
            num("count", 1, 20, true),
            ref("at", "anchor", true),
            sel("near", true, true),
        ],
        effects: { spawns: "make" },
    },
    {
        name: "respawn",
        origin: "spec",
        doc: "send an instance back to its start",
        params: [sel("target")],
    },
    {
        name: "remove",
        origin: "spec",
        doc: "remove instances",
        params: [sel("target")],
        effects: { removes: "target" },
    },
    {
        name: "put-in-slot",
        origin: "spec",
        doc: "put an item in a container",
        params: [ref("slot", "slots"), sel("item", false, true), sel("of", true, true)],
    },
    {
        name: "combine",
        origin: "spec",
        doc: "combine two held items by the container's rule",
        params: [ref("slot", "slots"), sel("of", true, true)],
    },
    {
        name: "set-state",
        origin: "spec",
        doc: "move a machine to a state",
        params: [ref("machine", "machine"), ref("to", "state"), sel("of", true)],
    },
    {
        name: "go-to-node",
        origin: "spec",
        doc: "move a graph to a node",
        params: [ref("graph", "graph"), ref("node", "node")],
    },
    {
        name: "emit",
        origin: "spec",
        doc: "raise a game-defined event",
        params: [ref("event", "event"), sel("self", true, true), sel("other", true, true)],
    },
    {
        name: "say",
        origin: "spec",
        doc: "show a short line",
        params: [{ name: "text", domain: { kind: "text" } }],
    },
    {
        name: "play-effect",
        origin: "spec",
        doc: "play a look effect",
        params: [{ name: "fx", domain: { kind: "text" } }],
    },
    {
        name: "push",
        origin: "spike",
        doc: "slide a grid body one cell, or until blocked",
        params: [
            sel("target"),
            sel("from", false, true),
            { name: "until", domain: { kind: "enum", values: ["one", "blocked"] }, optional: true },
        ],
    },
    {
        name: "boost",
        origin: "spike",
        doc: "multiply a body's speed for some seconds",
        params: [sel("target"), num("by", 1, 3), num("seconds", 0, 10)],
    },
    {
        name: "win",
        origin: "spec",
        doc: "claim a win",
        params: [sel("who", true)],
        effects: { ends: "win" },
    },
    {
        name: "lose",
        origin: "spec",
        doc: "claim a loss",
        params: [sel("who", true)],
        effects: { ends: "lose" },
    },
    { name: "end", origin: "spec", doc: "close the round", params: [], effects: { ends: "end" } },
];

export const BEHAVIOURS: AtomSpec[] = [
    {
        name: "patrol",
        origin: "spec",
        doc: "walk back and forth",
        params: [num("range", 0, 20), num("speed", 0, 2, true)],
    },
    {
        name: "chase",
        origin: "spec",
        doc: "run at a target",
        params: [sel("target", false, true), num("speed", 0, 2, true), num("range", 0, 40, true)],
    },
    {
        name: "seek",
        origin: "spec",
        doc: "walk towards a target",
        params: [sel("target", false, true), num("speed", 0, 2, true)],
    },
    {
        name: "flee",
        origin: "spec",
        doc: "run from a target",
        params: [sel("from", false, true), num("speed", 0, 2, true)],
    },
    { name: "wander", origin: "spec", doc: "drift about", params: [num("speed", 0, 2, true)] },
    {
        name: "follow-path",
        origin: "spec",
        doc: "ride the space's path at speed",
        params: [num("speed", 0, 2, true)],
    },
    {
        name: "follow-flow",
        origin: "spec",
        doc: "follow the flow field to an anchor",
        params: [ref("to", "anchor"), num("speed", 0, 2, true)],
    },
    {
        name: "aim-and-throw",
        origin: "spec",
        doc: "throw a thing at the nearest target in range",
        params: [sel("among"), ref("throws", "thing"), num("range", 0, 20), num("every", 0.1, 10)],
    },
    {
        name: "fall",
        origin: "spike",
        doc: "move down the screen at a speed",
        params: [num("speed", 0, 3, true)],
    },
    {
        name: "scroll",
        origin: "spike",
        doc: "move towards the hero side at a speed (auto-scroll)",
        params: [num("speed", 0, 3, true)],
    },
];

export const WIDGETS = [
    "counter",
    "meter",
    "hearts",
    "timer",
    "label",
    "scores",
    "preview",
    "lanes",
    "choices",
    "panel",
    "palette",
    "code",
    "bag",
];

export const SCHEMES = [
    "character",
    "cursor",
    "place",
    "choose",
    "code",
    "bag",
    "lanes",
    "steer",
    "aim",
    "watch",
];

export interface GeneratorSpec {
    name: string;
    origin: Origin;
    kinds: string[];
    anchors: string[];
}

export const GENERATORS: GeneratorSpec[] = [
    {
        name: "gen:garden-yard",
        origin: "spec",
        kinds: ["free"],
        anchors: ["seat-starts", "open-ground", "pond", "nest-spot", "hiding", "edge"],
    },
    {
        name: "gen:open-field",
        origin: "spec",
        kinds: ["free", "sky", "heightfield"],
        anchors: ["seat-starts", "open-ground", "edge", "centre", "far-end"],
    },
    {
        name: "gen:race-track",
        origin: "spec",
        kinds: ["track"],
        anchors: ["seat-starts", "grid", "track-side", "checkpoints", "finish"],
    },
    {
        name: "gen:platform-run",
        origin: "spec",
        kinds: ["side"],
        anchors: ["seat-starts", "ledges", "ground", "goal", "switch-spot"],
    },
    {
        name: "gen:rooms",
        origin: "spec",
        kinds: ["rooms"],
        anchors: ["seat-starts", "entry", "props", "exit"],
    },
    {
        name: "gen:grid-room",
        origin: "spike",
        kinds: ["tiles"],
        anchors: ["seat-starts", "cells", "targets", "entry", "exit", "build-cells"],
    },
    {
        name: "gen:lane-sheet",
        origin: "spike",
        kinds: ["lanes"],
        anchors: ["seat-starts", "lane-tops", "lane-bottom"],
    },
    {
        name: "gen:arena",
        origin: "spike",
        kinds: ["side", "free"],
        anchors: ["seat-starts", "open-ground", "centre", "edge"],
    },
    {
        name: "gen:sky-lane",
        origin: "spike",
        kinds: ["sky"],
        anchors: ["seat-starts", "lane-ahead", "open-ground"],
    },
    {
        name: "gen:canal",
        origin: "spike",
        kinds: ["free"],
        anchors: ["seat-starts", "entry", "docks", "gates"],
    },
    {
        name: "gen:build-site",
        origin: "spike",
        kinds: ["side"],
        anchors: ["seat-starts", "pad", "sky-top", "docks"],
    },
];

// What each anchor is for, so a preset cut from one demo binds to another base's layout: where
// seats start, an area things spread over, one spot, or where things come in.
export type AnchorRole = "start" | "area" | "spot" | "entry";

export const ANCHOR_ROLES: Record<string, AnchorRole> = {
    "seat-starts": "start",
    "open-ground": "area",
    ground: "area",
    ledges: "area",
    cells: "area",
    "build-cells": "area",
    grid: "area",
    props: "area",
    hiding: "area",
    "track-side": "area",
    "lane-bottom": "area",
    docks: "spot",
    "switch-spot": "spot",
    "nest-spot": "spot",
    pond: "spot",
    centre: "spot",
    goal: "spot",
    finish: "spot",
    exit: "spot",
    pad: "spot",
    "far-end": "spot",
    targets: "spot",
    checkpoints: "spot",
    gates: "spot",
    edge: "entry",
    entry: "entry",
    "lane-tops": "entry",
    "lane-ahead": "entry",
    "sky-top": "entry",
};

export const LIBRARY = {
    worlds: [
        "garden",
        "storm-sky",
        "night-garden",
        "moon",
        "ice-cave",
        "dunes",
        "ember-hill",
        "library",
        "rooftops",
        "bedroom",
        "meadow",
        "toy-room",
        "sky-harbour",
        "temple",
        "snow-fort",
        "canal",
        "space",
        "pond",
        "city",
    ],
    finishes: ["storybook", "clay", "paper", "pixel", "chalk", "toy"],
};

export function atomNamed(list: AtomSpec[], name: string): AtomSpec | undefined {
    return list.find((a) => a.name === name);
}

export function generatorNamed(name: string): GeneratorSpec | undefined {
    return GENERATORS.find((g) => g.name === name);
}

function line(a: AtomSpec): string {
    const ps = a.params.map((p) => `${p.name}${p.optional === true ? "?" : ""}`).join(", ");
    return `- ${a.name}(${ps}): ${a.doc}`;
}

// The prompt index of engine-flexibility.md section 7.4: one line per atom, generated here.
export function registryIndex(): string {
    return [
        "Events:",
        ...EVENTS.map(line),
        "Condition atoms:",
        ...CONDITION_ATOMS.map(line),
        "Queries:",
        ...QUERIES.map(line),
        "Actions:",
        ...ACTIONS.map(line),
        "Behaviours:",
        ...BEHAVIOURS.map(line),
        `Widgets: ${WIDGETS.join(", ")}`,
        `Control schemes: ${SCHEMES.join(", ")}`,
        "Layout generators (kinds; anchors with their role):",
        ...GENERATORS.map(
            (g) =>
                `- ${g.name} (${g.kinds.join("/")}; ${g.anchors.map((a) => `${a} ${ANCHOR_ROLES[a] ?? "area"}`).join(", ")})`,
        ),
        `Worlds: ${LIBRARY.worlds.join(", ")}`,
        `Finishes: ${LIBRARY.finishes.join(", ")}`,
    ].join("\n");
}
