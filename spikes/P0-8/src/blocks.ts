// The block schema as the spike reads it: the eleven blocks of engine-flexibility.md section 5.3
// and the `players`, `events`, `spaces`, `look`, `text`, `meta` and `modules` sections, in the
// stored forms of rules.md and things-and-players.md. A draft may write the text forms of
// selectors, conditions and numeric parameters; the validator parses them into these trees.

export type Id = string;

export type Selector =
    | { sel: "self" | "other" | "game" | "instigator" | "each-player" | "each-team" | "viewer" }
    | { sel: "owner" | "hero"; of?: Selector }
    | { sel: "team-of" | "members"; of: Selector }
    | { sel: "player"; seat: Id }
    | { sel: "team"; team: Id }
    | { sel: "thing"; thing: Id }
    | { sel: "tag"; tag: Id }
    | { sel: "event"; field: "item" | "with" }
    | { sel: "query"; query: Id; params: Record<string, Param> };

export interface StatRef {
    stat: Id;
    of?: Selector;
}

export type Cond =
    | number
    | boolean
    | { stat: Id; of?: Selector }
    | { agg: "sum" | "min" | "max"; over: StatRef }
    | { agg: "count"; of: Selector }
    | { agg: "any" | "all"; of: Selector; where: Cond }
    | { event: string }
    | { code: number[] }
    | { match: string; is: Id }
    | { query: Id; params: Record<string, Param> }
    | { atom: Id; params: Record<string, Param> }
    | { math: "+" | "-" | "*" | "min" | "max"; args: Cond[] }
    | { cmp: "<" | "<=" | "==" | "!=" | ">=" | ">"; l: Cond; r: Cond }
    | { and: Cond[] }
    | { or: Cond[] }
    | { not: Cond };

export type Param = Cond | Selector | Id;

// Draft inputs: the text a model or a hand-written recipe may use in place of a tree.
export type SelectorInput = Selector | string;
export type CondInput = Cond | string;

export type Owner =
    | { kind: "game" }
    | { kind: "player" }
    | { kind: "team" }
    | { kind: "thing"; thing: Id }
    | { kind: "tag"; tag: Id };

export type PhysicsMode =
    | "none"
    | "path"
    | "grid"
    | "plat2d"
    | "free2d"
    | "char3d"
    | "vehicle"
    | "forces"
    | "rigid"
    | "rope"
    | "ballistic";

export interface Body {
    mode: PhysicsMode;
    r?: number;
    shape?: "cell";
    sensor?: boolean;
    speed?: number;
    jump?: number;
}

export interface Look {
    character?: Id;
    part?: Id;
    prop?: Id;
    shape?: Id;
    tint?: Id;
}

export interface BehaviourEntry {
    id?: Id;
    use: Id;
    params?: Record<string, unknown>;
}

export interface Thing {
    id: Id;
    count?: "one" | "per-seat" | "many";
    start?: { anchor: Id; space?: Id };
    tags: Id[];
    body: Body;
    look: Look;
    stats?: { stat: Id; start?: number; min?: number; max?: number }[];
    behaviours?: BehaviourEntry[];
    combine?: "blend" | "first";
}

export interface Stat {
    id: Id;
    on: Owner;
    start: number;
    min?: number;
    max?: number;
    perSecond?: number;
    label?: string;
}

export type Trigger =
    | ({ event: Id } & Record<string, unknown>)
    | { every: number; on: SelectorInput }
    | { becomes: CondInput; each?: SelectorInput };

export type Action = { id?: Id; act: Id } & Record<string, unknown>;

export interface Rule {
    id: Id;
    label?: string;
    phase?: "first" | "main" | "last";
    priority?: number;
    when: Trigger;
    if?: CondInput;
    do: Action[];
}

export interface StateDef {
    id: Id;
    behaviours?: BehaviourEntry[];
    leaveAfter?: number;
}

export interface Transition {
    id?: Id;
    from: Id;
    to: Id;
    if?: CondInput;
    after?: number;
    on?: Id;
}

export interface StatesBlock {
    id: Id;
    on: Owner;
    start: Id;
    states: StateDef[];
    transitions: Transition[];
}

export interface Where {
    anchor: Id;
    pick?: "random" | "even" | "first";
}

export interface BagEntry {
    make: Id;
    count: number | [number, number];
    gap: number | [number, number];
    stats?: { stat: Id; start: number }[];
}

export interface ScheduleRow {
    id?: Id;
    at: number;
    emit?: Id;
    spawn?: { make?: Id; count?: number; where: Where; bag?: BagEntry[] };
}

export interface Schedule {
    id: Id;
    clock: { kind: "time" } | { kind: "beat"; bpm: number } | { kind: "turn"; on: Id };
    vary?: "seed";
    repeat?: number;
    rows: ScheduleRow[];
}

export interface Spawner {
    id: Id;
    make: Id | { thing: Id; weight: number }[];
    at: "start" | "rule" | { every: number };
    count?: number;
    limit?: number;
    where: Where;
}

export interface SlotsBlock {
    id: Id;
    on: Owner;
    capacity: number;
    accepts?: Id[];
    combine?: { a: Id; b: Id; makes: Id }[];
}

export interface GraphNode {
    id: Id;
    text?: string;
    ending?: boolean;
}

export interface GraphEdge {
    id?: Id;
    from: Id;
    to: Id;
    if?: CondInput;
    on?: Id;
    text?: string;
}

export interface Graph {
    id: Id;
    on: Owner;
    start: Id;
    nodes: GraphNode[];
    edges: GraphEdge[];
}

export type Scheme =
    | "character"
    | "cursor"
    | "place"
    | "choose"
    | "code"
    | "bag"
    | "lanes"
    | "steer"
    | "aim"
    | "watch";

export interface Control {
    id: Id;
    scheme: Scheme;
    // "each", or one seat id.
    player: Id;
    options?: { id: Id; text: string }[];
    length?: number;
    alphabet?: number;
    palette?: { id: Id; thing: Id; cost?: number }[];
    lanes?: number;
    slots?: Id;
    open?: CondInput;
    graded?: boolean;
}

export interface HudEntry {
    id?: Id;
    widget: Id;
    stat?: { stat: Id; of?: SelectorInput };
    outOf?: number;
    when?: CondInput;
    icon?: Id;
}

export interface View {
    camera: { kind: Id; follow?: SelectorInput };
    hud: HudEntry[];
    panels?: { id?: Id; graph: Id; node?: Id }[];
}

export interface Space {
    id: Id;
    kind: "free" | "tiles" | "side" | "lanes" | "rooms" | "track" | "heightfield" | "board" | "sky";
    layout: { generator: Id; version: string; seed: number; params: Record<string, unknown> };
}

export interface ModuleEntry {
    id: Id;
    on: Owner;
    source: string;
    binds: Record<string, Id>;
}

export interface Seat {
    id: Id;
    hero?: Id;
    controller?: "pad" | "cpu";
}

export interface Recipe {
    meta: { title: string; goal?: "none" };
    players: {
        seats: Seat[];
        teams?: { id: Id; seats: Id[] }[];
        outcome: { sides: "solo" | "seats" | "teams"; end?: "first-win" | "last-standing" };
    };
    spaces: Space[];
    things: Thing[];
    stats: Stat[];
    events?: { id: Id }[];
    rules: Rule[];
    states?: StatesBlock[];
    schedules?: Schedule[];
    spawners?: Spawner[];
    slots?: SlotsBlock[];
    graphs?: Graph[];
    controls: Control[];
    view: View;
    look: { world: Id; finish?: Id };
    modules?: ModuleEntry[];
}

// The top-level collections ops address by id (things-and-players.md section 7.5).
export const COLLECTIONS = [
    "things",
    "stats",
    "events",
    "rules",
    "states",
    "schedules",
    "spawners",
    "slots",
    "graphs",
    "controls",
    "spaces",
    "modules",
] as const;

export type Collection = (typeof COLLECTIONS)[number];

export type Op =
    | { op: "set"; path: string; to: unknown }
    | { op: "add"; collection: Collection; value: unknown }
    | { op: "remove"; collection: Collection; id: Id };

// The facets a base is indexed by (game-taxonomy.md), used by version 1 and its word fallback.
export interface Facets {
    family: string;
    space: string;
    control: string;
    verbs: string[];
    goal: string;
    players: number;
    words: string[];
}

export interface Demo {
    id: Id;
    prompt: string;
    facets: Facets;
    recipe: Recipe;
    bot: BotPlan;
}

// How the scripted bot plays a demo: what it walks towards, what it avoids, and timed choices.
export interface BotPlan {
    seek: Id[];
    avoid?: Id[];
    choices?: {
        at: number;
        control: Id;
        verb: "select" | "confirm" | "place";
        option: Id | number[];
    }[];
    jumpEvery?: number;
    // A slide puzzle: the bot searches for pushes that leave a `block` on every `onto`.
    slide?: { block: Id; onto: Id };
    expect: "win" | "lose" | "end";
}
