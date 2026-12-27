// The module API for major 1: the call table the compiler emits from, which mirrors the
// registry in crates/script by id, and the declarations modules are type-checked against.

export const API_MAJOR = 1;

// What a value is on the interpreter's stack. A vec is three values, and so is an event handed
// to onEvent (its self, other and instigator); `payload` is a count and four values, `vars` a
// count and three; `need`, `stream` and `say` are indices into the header.
export type Kind =
    | "num"
    | "int"
    | "bool"
    | "entity"
    | "vec"
    | "owner"
    | "action"
    | "dir"
    | "cell"
    | "steer"
    | "stream"
    | "say"
    | "need"
    | "state"
    | "payload"
    | "vars"
    | "void"
    | "entities"
    | "points"
    | "event"
    | "events";

export interface Call {
    readonly id: number;
    readonly args: readonly Kind[];
    readonly ret: Kind;
}

const call = (id: number, args: readonly Kind[], ret: Kind): Call => ({ id, args, ret });

export const CALLS: Readonly<Record<string, Call>> = {
    step: call(1, [], "int"),
    "stat.get": call(10, ["need", "owner"], "num"),
    "stat.change": call(11, ["need", "owner", "num"], "void"),
    "stat.set": call(12, ["need", "owner", "num"], "void"),
    "stat.move": call(13, ["need", "owner", "owner", "num"], "void"),
    "slot.items": call(14, ["entity", "need"], "entities"),
    "slot.count": call(15, ["entity", "need"], "int"),
    "slot.has": call(16, ["entity", "need", "entity"], "bool"),
    "slot.put": call(17, ["entity", "need", "entity"], "bool"),
    "slot.take": call(18, ["entity", "need"], "entity"),
    "slot.consume": call(19, ["entity", "need"], "void"),
    "machine.is": call(20, ["entity", "need", "state"], "bool"),
    "machine.timeIn": call(21, ["entity", "need"], "num"),
    "machine.set": call(22, ["entity", "need", "state"], "void"),
    emit: call(23, ["need", "payload"], "void"),
    "thing.all": call(24, ["need"], "entities"),
    "thing.count": call(25, ["need"], "int"),
    spawn: call(26, ["need", "vec"], "entity"),
    remove: call(27, ["need", "entity"], "void"),
    select: call(28, ["entity", "need"], "entity"),
    "tag.indexIn": call(29, ["entity", "need"], "int"),
    "anchor.points": call(30, ["need"], "points"),
    say: call(31, ["say", "vars"], "void"),
    pos: call(32, ["entity"], "vec"),
    "steer.towards": call(33, ["vec"], "steer"),
    "steer.away": call(34, ["vec"], "steer"),
    "steer.hold": call(35, [], "steer"),
    "steer.none": call(36, [], "steer"),
    "move.impulse": call(37, ["entity", "vec"], "void"),
    "move.channel": call(38, ["entity", "vec", "num"], "void"),
    "move.override": call(39, ["entity", "vec"], "void"),
    "move.towards": call(40, ["entity", "vec", "num"], "void"),
    "move.teleport": call(41, ["entity", "vec"], "void"),
    "move.tween": call(42, ["entity", "vec", "num"], "void"),
    "move.moveCells": call(43, ["entity", "dir", "int", "num"], "void"),
    "move.busy": call(44, ["entity"], "bool"),
    "grid.dirOf": call(45, ["action"], "dir"),
    "grid.cellOf": call(46, ["entity"], "cell"),
    "grid.step": call(47, ["cell", "dir"], "cell"),
    "grid.open": call(48, ["cell"], "bool"),
    "vec.of": call(49, ["num", "num", "num"], "vec"),
    "vec.distance": call(50, ["vec", "vec"], "num"),
    "vec.lerp": call(51, ["vec", "vec", "num"], "vec"),
    "vec.add": call(52, ["vec", "vec"], "vec"),
    "vec.sub": call(53, ["vec", "vec"], "vec"),
    "vec.scale": call(54, ["vec", "num"], "vec"),
    "vec.length": call(55, ["vec"], "num"),
    "contacts.on": call(56, ["entity"], "entities"),
    owner: call(57, ["entity"], "owner"),
    dt: call(58, [], "num"),
    "random.int": call(59, ["stream", "int", "int"], "int"),
    "random.num": call(60, ["stream"], "num"),
    "math.sin": call(61, ["num"], "num"),
    "math.cos": call(62, ["num"], "num"),
    "math.sqrt": call(63, ["num"], "num"),
    "math.abs": call(64, ["num"], "num"),
    "math.floor": call(65, ["num"], "num"),
    "math.min": call(66, ["num", "num"], "num"),
    "math.max": call(67, ["num", "num"], "num"),
    "math.clamp": call(68, ["num", "num", "num"], "num"),
};

// Calls read as properties: `ctx.dt` and `ctx.step`.
export const PROPERTIES: ReadonlySet<string> = new Set(["dt", "step"]);

// The pad actions a module may declare, numbered from 1 as sim::ACTIONS numbers them.
export const ACTIONS: readonly string[] = ["left", "right", "up", "down", "jump", "use"];

// Each need kind's number and its access names, each one bit in order.
export const NEEDS: Readonly<
    Record<string, { readonly kind: number; readonly access: readonly string[] }>
> = {
    stat: { kind: 1, access: ["read", "change", "set", "move"] },
    slot: { kind: 2, access: ["read", "put", "take", "consume"] },
    machine: { kind: 3, access: ["read", "set"] },
    event: { kind: 4, access: ["on", "emit"] },
    thing: { kind: 5, access: ["read", "spawn", "remove"] },
    selector: { kind: 6, access: ["read", "move"] },
    tags: { kind: 7, access: ["read"] },
    anchor: { kind: 8, access: ["read"] },
};

// State field element kinds, as Op::Field numbers them.
export const ELEMENTS: Readonly<Record<string, number>> = {
    int: 1,
    num: 2,
    bool: 3,
    entity: 4,
    vec: 5,
};

// The globals a module sees, and nothing else: no Math, Date, Promise or host objects.
export const LIB = `
interface Array<T> { readonly length: number; [n: number]: T; [Symbol.iterator](): IterableIterator<T>; }
interface ReadonlyArray<T> { readonly length: number; readonly [n: number]: T; [Symbol.iterator](): IterableIterator<T>; }
interface Boolean {}
interface Function {}
interface CallableFunction {}
interface NewableFunction {}
interface IArguments {}
interface Number {}
interface Object {}
interface RegExp {}
interface String {}
interface TemplateStringsArray {}
interface SymbolConstructor { readonly iterator: unique symbol; }
declare var Symbol: SymbolConstructor;
interface IteratorResult<T> { done?: boolean; value: T; }
interface Iterator<T> { next(): IteratorResult<T>; }
interface IterableIterator<T> extends Iterator<T> { [Symbol.iterator](): IterableIterator<T>; }
type int = number;
type Readonly<T> = { readonly [P in keyof T]: T[P] };
type Record<K extends string, T> = { [P in K]: T };
`;

// wishbox-mechanics.d.ts for API major 1: what the model writes against.
export const DECLARATIONS: string = `declare module "@wishbox/mechanics" {
    /** An instance of a thing, or the game for a module on the game. */
    export type Entity = number & { readonly __entity: unique symbol };
    /** A player seat, or nobody. */
    export type Owner = number & { readonly __owner: unique symbol };
    /** A grid direction: left, right, up or down. */
    export type Dir = number & { readonly __dir: unique symbol };
    /** A grid cell, one world unit square. */
    export type Cell = number & { readonly __cell: unique symbol };
    /** What onSteer returns. */
    export type Steer = { readonly __steer: unique symbol };
    export type Stream = number & { readonly __stream: unique symbol };
    export type Say = number & { readonly __say: unique symbol };
    export interface Vec3 { readonly x: number; readonly y: number; readonly z: number; }
    export type Action = "left" | "right" | "up" | "down" | "jump" | "use";
    /** A list with a fixed capacity; writing past it faults. */
    export interface List<T> {
        readonly length: number;
        [i: number]: T;
        push(v: T): void;
        [Symbol.iterator](): IterableIterator<T>;
    }

    export interface ParamDecl { readonly __param: unique symbol }
    export interface StateDecl<T> { readonly __state: T }
    export interface StatNeed { readonly __stat: unique symbol }
    export interface SlotNeed { readonly __slot: unique symbol }
    export interface MachineNeed<S extends string> { readonly __machine: S }
    export interface EventNeed { readonly __event: unique symbol }
    export interface ThingNeed { readonly __thing: unique symbol }
    export interface SelectorNeed { readonly __selector: unique symbol }
    export interface TagsNeed { readonly __tags: unique symbol }
    export interface AnchorNeed { readonly __anchor: unique symbol }
    export type NeedDecl =
        | StatNeed | SlotNeed | MachineNeed<string> | EventNeed | ThingNeed | SelectorNeed | TagsNeed | AnchorNeed;

    export const param: {
        /** A choice of values, its starting value and a label the player sees. */
        stops(values: readonly number[], value: number, label: string): ParamDecl;
        range(min: number, max: number, value: number, label: string): ParamDecl;
    };
    export const state: {
        int(): StateDecl<int>;
        num(): StateDecl<number>;
        bool(): StateDecl<boolean>;
        vec(): StateDecl<Vec3>;
        entity(): StateDecl<Entity | null>;
    };
    export const list: {
        int(capacity: number): StateDecl<List<int>>;
        num(capacity: number): StateDecl<List<number>>;
        bool(capacity: number): StateDecl<List<boolean>>;
        entity(capacity: number): StateDecl<List<Entity>>;
        vec(capacity: number): StateDecl<List<Vec3>>;
    };
    export const need: {
        stat(o: {
            owner: "player" | "game" | "instance" | "team";
            access: readonly ("read" | "change" | "set" | "move")[];
            sign?: "up" | "down" | "any";
            most?: number;
        }): StatNeed;
        slot(o: { access: readonly ("read" | "put" | "take" | "consume")[] }): SlotNeed;
        machine<const S extends string>(o: { states: readonly S[]; access: readonly ("read" | "set")[] }): MachineNeed<S>;
        event(o: { dir: "on" | "emit"; payload?: Readonly<Record<string, "int" | "num">> }): EventNeed;
        thing(o: { access: readonly ("read" | "spawn" | "remove")[]; limit?: number }): ThingNeed;
        selector(o: { returns: "instance"; most?: number; access?: readonly ("read" | "move")[] }): SelectorNeed;
        tags(o: { most: number }): TagsNeed;
        anchor(): AnchorNeed;
    };

    /** An event bound with \`on\`, as onEvent receives it. */
    export interface Event {
        readonly self: Entity | null;
        readonly other: Entity | null;
        readonly instigator: Owner;
    }

    export interface Read {
        readonly field: "position" | "velocity" | "facing" | "contacts" | "grid" | "input";
        readonly of: string;
    }

    export interface Ctx {
        /** The length of a step in seconds. */
        readonly dt: number;
        /** The step being run. */
        readonly step: int;
        pos(e: Entity): Vec3;
        owner(e: Entity): Owner;
        select(self: Entity, need: SelectorNeed): Entity | null;
        emit(need: EventNeed, payload: Readonly<Record<string, number>>): void;
        spawn(need: ThingNeed, at: Vec3): Entity | null;
        remove(need: ThingNeed, e: Entity): void;
        say(key: Say, a?: number, b?: number, c?: number): void;
        readonly stat: {
            get(need: StatNeed, owner: Owner): number;
            change(need: StatNeed, owner: Owner, amount: number): void;
            set(need: StatNeed, owner: Owner, value: number): void;
            move(need: StatNeed, from: Owner, to: Owner, amount: number): void;
        };
        readonly slot: {
            items(holder: Entity, need: SlotNeed): readonly Entity[];
            count(holder: Entity, need: SlotNeed): int;
            has(holder: Entity, need: SlotNeed, item: Entity): boolean;
            put(holder: Entity, need: SlotNeed, item: Entity): boolean;
            take(holder: Entity, need: SlotNeed): Entity | null;
            consume(holder: Entity, need: SlotNeed): void;
        };
        readonly machine: {
            is<S extends string>(e: Entity, need: MachineNeed<S>, state: S): boolean;
            timeIn<S extends string>(e: Entity, need: MachineNeed<S>): number;
            set<S extends string>(e: Entity, need: MachineNeed<S>, state: S): void;
        };
        readonly thing: {
            all(need: ThingNeed): readonly Entity[];
            count(need: ThingNeed): int;
        };
        readonly tag: { indexIn(e: Entity, need: TagsNeed): int };
        readonly anchor: { points(need: AnchorNeed): readonly Vec3[] };
        readonly steer: {
            towards(p: Vec3): Steer;
            away(p: Vec3): Steer;
            hold(): Steer;
            none(): Steer;
        };
        readonly move: {
            impulse(e: Entity, v: Vec3): void;
            channel(e: Entity, v: Vec3, seconds: number): void;
            override(e: Entity, v: Vec3): void;
            towards(e: Entity, p: Vec3, speed: number): void;
            teleport(e: Entity, p: Vec3): void;
            tween(e: Entity, p: Vec3, seconds: number): void;
            moveCells(e: Entity, dir: Dir, cells: int, speed: number): void;
            busy(e: Entity): boolean;
        };
        readonly grid: {
            dirOf(a: Action): Dir;
            cellOf(e: Entity): Cell;
            step(c: Cell, d: Dir): Cell;
            open(c: Cell): boolean;
        };
        readonly vec: {
            of(x: number, y: number, z: number): Vec3;
            distance(a: Vec3, b: Vec3): number;
            lerp(a: Vec3, b: Vec3, t: number): Vec3;
            add(a: Vec3, b: Vec3): Vec3;
            sub(a: Vec3, b: Vec3): Vec3;
            scale(a: Vec3, k: number): Vec3;
            length(a: Vec3): number;
        };
        readonly contacts: { on(e: Entity): readonly Entity[] };
        readonly random: {
            int(stream: Stream, lo: int, hi: int): int;
            num(stream: Stream): number;
        };
        readonly math: {
            sin(x: number): number;
            cos(x: number): number;
            sqrt(x: number): number;
            abs(x: number): number;
            floor(x: number): number;
            min(a: number, b: number): number;
            max(a: number, b: number): number;
            clamp(x: number, lo: number, hi: number): number;
        };
    }

    export type StateOf<S> = { -readonly [K in keyof S]: S[K] extends StateDecl<infer T> ? T : never };
    export type Self<P, N, S, R extends string, T> = Entity & {
        readonly params: { readonly [K in keyof P]: number };
        readonly needs: N;
        readonly state: StateOf<S>;
        readonly random: { readonly [K in R]: Stream };
        readonly text: { readonly [K in keyof T]: Say };
    };

    export interface Mechanic { readonly __mechanic: unique symbol }

    export function mechanic<
        const P extends Readonly<Record<string, ParamDecl>>,
        const N extends Readonly<Record<string, NeedDecl>>,
        const S extends Readonly<Record<string, StateDecl<unknown>>>,
        const R extends string,
        const T extends Readonly<Record<string, string>>,
        const I extends Action,
    >(def: {
        name: string;
        about: string;
        attach: "instance" | "game";
        params: P;
        needs: N;
        state: S;
        reads: readonly Read[];
        inputs: readonly I[];
        moves: Readonly<Record<string, string>>;
        random: readonly R[];
        says: T;
        onInput?(ctx: Ctx, self: Self<P, N, S, R, T>, action: I): void;
        onStep?(ctx: Ctx, self: Self<P, N, S, R, T>): void;
        onSteer?(ctx: Ctx, self: Self<P, N, S, R, T>): Steer;
        onContact?(ctx: Ctx, self: Self<P, N, S, R, T>, contacts: readonly Entity[]): void;
        onEvent?(ctx: Ctx, self: Self<P, N, S, R, T>, events: readonly Event[]): void;
    }): Mechanic;
}
`;
