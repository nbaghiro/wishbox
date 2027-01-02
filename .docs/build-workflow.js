export const meta = {
    name: "wishbox-build",
    description: "Build Wishbox from build-plan.md, unit by unit, tests first, stopping at each founder gate",
    whenToUse: "Run from the wishbox repo root after the founder approves the previous gate in .docs/plan-status.json",
    phases: [
        { title: "Sync", detail: "check the unit and gate lists against build-plan.md; stop on any difference" },
        { title: "Status", detail: "read .docs/plan-status.json: units done, gates approved" },
        { title: "Build batch", detail: "up to three units in parallel: tests, build, verify, then integrate" },
        { title: "Gate report", detail: "write the milestone report for the founder and stop" },
    ],
};

// Draft. Not run. See build-plan.md section 7.6 for the one-time setup before a first run.
// UNITS and GATES mirror build-plan.md sections 4.1, 5.2 and 7.2, lanes mirror section 5.1, and
// the ADR gate mirrors section 7.6. The "Sync" phase below checks them against the plan in the
// repo and stops if they differ, so this list can't silently drift.

const REPO = (args && args.repo) || ".";
const RUST_HOME = (args && args.rustHome) || "";
const MAX_BATCHES = (args && args.maxBatches) || 40;
// Units running at once. Each unit builds Rust in its own worktree, so memory, not CPU, sets the
// limit on one machine; three, since five mutation runs at once overloaded the founder's Mac
// (decided 2026-12-29). Raise it with args.parallel on a bigger one.
// Units the founder is holding back, for example until they approve a spend.
const HELD = new Set((args && args.hold) || []);
// Founder actions a gate may pass without. build-plan.md 4.1 lets P0-7 finish late (decided
// 2026-12-27): no devices are bought, and G0's report names its actions still open.
const LATE = new Set(["P0-7"]);
const PER_BATCH = (args && args.parallel) || 3;

// Gates in order. "R0" is the R0 checks on Naib's devices after G3 (releases-and-turns.md 1.3);
// "LIVE" is live play at home (L1) and with friends (L3), built after G4 inside R1 (build-plan.md O27).
const GATES = [
    { id: "G0", milestone: "M0", title: "Phase 0" },
    { id: "G1", milestone: "M1", title: "The engine runs the two slice bases (the goose's top-down collect game and Lantern Peaks), a typed sentence becomes a playable game, and the first family playtest has run on it" },
    { id: "G2", milestone: "M2", title: "Lumen and mechanics on real games" },
    { id: "G3", milestone: "M3", title: "A kid can make, change and play a game in the wave 1 families" },
    { id: "R0", milestone: "R0", title: "The R0 checks on Naib's devices, the home build" },
    { id: "G4", milestone: "M4", title: "Ready for families, one of the eight R1 gates in releases-and-turns.md section 1.4" },
    { id: "LIVE", milestone: "R1", title: "Live play at home (L1) and with friends (L3), inside R1" },
];

// kind "build": tests first, then build, then verify.
// kind "spike": throwaway code and measurements written into a report, then verify.
// kind "outside": done outside this workflow and recorded in .docs/plan-status.json (the ADRs).
// kind "founder": Naib's own actions, recorded in .docs/plan-status.json.
// Later-wave units (suffix L) are done wave by wave in the order of build-plan.md 5.3.3,
// and count as done only when every wave from 2 to 5 has passed.
// The units that start M1 (and APP-1) wait on Phase 0 without the late founder actions, so M1 can
// start while P0-7 is still open (decided by Naib, 2026-12-29).
const P0 = ["P0-1", "P0-2", "P0-3", "P0-4", "P0-5", "P0-6", "P0-7", "P0-8", "P0-9"].filter((id) => !LATE.has(id));

// The start gate is split (build-plan.md 7.6, decided by Naib on 2026-12-25). Naib records each
// merged ADR in .docs/plan-status.json as "ADR-NNN". The engine ADRs start Phase 0 and the engine
// lanes, and P0-1 counts as done once all of them are recorded. Every other ADR gates only its
// own lane, and ADR 020 (the calendar) gates M2 onward. The lane mapping is in 7.6 (decided 2026-12-31).
const ENGINE_ADRS = ["ADR-001", "ADR-002", "ADR-003", "ADR-004", "ADR-005", "ADR-010", "ADR-011", "ADR-019"];
const LANE_ADRS = {
    DOC: [],
    SCH: [],
    SIM: [],
    MEC: [],
    LUM: ["ADR-016"],
    REN: ["ADR-012"],
    DAT: ["ADR-006", "ADR-007", "ADR-008"],
    TRN: ["ADR-017", "ADR-018"],
    IMG: ["ADR-014"],
    LIV: ["ADR-009"],
    WPK: ["ADR-015"],
    APP: ["ADR-012", "ADR-013"],
    HAR: ["ADR-021", "ADR-022"],
    OPS: ["ADR-008", "ADR-021"],
    CON: ["ADR-022"],
    PIL: ["ADR-017"],
};
const CALENDAR_ADR = "ADR-020";

function adrsFor(u) {
    if (u.m === "M0") {
        return ENGINE_ADRS;
    }
    const lane = LANE_ADRS[u.lane] || [];
    const calendar = u.m === "M1" ? [] : [CALENDAR_ADR];
    return ENGINE_ADRS.concat(lane, calendar);
}

const UNITS = [
    { id: "P0-1", m: "M0", lane: "DOC", kind: "outside", deps: [] },
    { id: "P0-2", m: "M0", lane: "OPS", kind: "build", deps: ["P0-1"] },
    { id: "P0-3", m: "M0", lane: "SIM", kind: "build", deps: ["P0-2"] },
    { id: "P0-4", m: "M0", lane: "MEC", kind: "build", deps: ["P0-3"] },
    { id: "P0-5", m: "M0", lane: "HAR", kind: "build", deps: ["P0-3", "P0-4"] },
    { id: "P0-6", m: "M0", lane: "HAR", kind: "build", deps: ["P0-3"] },
    { id: "P0-7", m: "M0", lane: "PIL", kind: "founder", deps: [] },
    { id: "P0-8", m: "M0", lane: "CON", kind: "spike", deps: ["P0-2"] },
    { id: "P0-9", m: "M0", lane: "LUM", kind: "spike", deps: ["P0-3"] },

    { id: "SCH-1", m: "M1", lane: "SCH", kind: "build", deps: P0 },
    // SCH-2, SIM-4, SIM-5, SIM-6, SIM-9, TRN-11a and TRN-11c each run as a slice part and a rest
    // part, so the first version waits only on what the slice uses (decided by Naib, 2027-01-01).
    { id: "SCH-2a", m: "M1", lane: "SCH", kind: "build", deps: ["SCH-1"] },
    { id: "SCH-2b", m: "M1", lane: "SCH", kind: "build", deps: ["SCH-2a"] },
    { id: "SCH-3", m: "M1", lane: "SCH", kind: "build", deps: ["SCH-1"] },
    { id: "SCH-8", m: "M1", lane: "SCH", kind: "build", deps: ["SCH-1"] },
    { id: "SCH-9", m: "M1", lane: "SCH", kind: "build", deps: ["SCH-1"] },
    { id: "SCH-4", m: "M1", lane: "SCH", kind: "build", deps: ["SCH-2a", "SCH-3"] },
    { id: "SCH-5", m: "M1", lane: "SCH", kind: "build", deps: ["SCH-2b"] },
    { id: "SCH-6", m: "M1", lane: "SCH", kind: "build", deps: ["SCH-2b", "SCH-9"] },
    { id: "SCH-7", m: "M1", lane: "SCH", kind: "build", deps: ["SCH-2b"] },
    { id: "SCH-10", m: "M1", lane: "SCH", kind: "build", deps: ["SCH-2b", "SCH-9"] },
    { id: "SIM-1", m: "M1", lane: "SIM", kind: "build", deps: P0 },
    { id: "SIM-2", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-1", "SCH-4"] },
    { id: "SIM-3", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-2"] },
    { id: "SIM-4a", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-3", "CON-1"] },
    { id: "SIM-4b", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-4a"] },
    { id: "SIM-5a", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-4a"] },
    { id: "SIM-5b", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-5a", "SIM-4b", "SIM-7"] },
    { id: "SIM-6a", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-5a", "SCH-9", "CON-1", "SCH-10"] },
    { id: "SIM-6b", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-6a", "SIM-5b", "SCH-10"] },
    { id: "SIM-7", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-3", "SIM-4a"] },
    { id: "SIM-8", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-6a", "SIM-7", "CON-1"] },
    { id: "SIM-9a", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-7"] },
    { id: "SIM-9b", m: "M1", lane: "SIM", kind: "build", deps: ["SIM-9a"] },
    { id: "DAT-1", m: "M1", lane: "DAT", kind: "build", deps: P0 },
    { id: "DAT-2", m: "M1", lane: "DAT", kind: "build", deps: ["SCH-6"] },
    { id: "DAT-3", m: "M1", lane: "DAT", kind: "build", deps: ["DAT-1", "SCH-3"] },
    { id: "REN-1", m: "M1", lane: "REN", kind: "build", deps: ["SIM-7"] },
    { id: "REN-2", m: "M1", lane: "REN", kind: "build", deps: ["REN-1"] },
    { id: "HAR-1", m: "M1", lane: "HAR", kind: "build", deps: P0 },
    { id: "HAR-2", m: "M1", lane: "HAR", kind: "build", deps: ["DAT-2"] },
    { id: "HAR-6", m: "M1", lane: "HAR", kind: "build", deps: ["SIM-9b", "SIM-6a"] },
    { id: "HAR-10", m: "M1", lane: "HAR", kind: "build", deps: P0 },
    { id: "HAR-11", m: "M1", lane: "HAR", kind: "build", deps: ["HAR-2"] },
    { id: "HAR-12", m: "M1", lane: "HAR", kind: "build", deps: ["HAR-11"] },
    { id: "OPS-1", m: "M1", lane: "OPS", kind: "build", deps: P0 },
    { id: "OPS-7", m: "M1", lane: "OPS", kind: "build", deps: ["P0-2"] },
    { id: "CON-1", m: "M1", lane: "CON", kind: "build", deps: ["SCH-9"] },
    { id: "CON-5", m: "M1", lane: "CON", kind: "build", deps: ["SIM-6b"] },
    // TRN-11 runs as three units: the server and web parts without the model calls (TRN-11a1), the
    // model calls through to a committed version (TRN-11a2), then the last part that waits for the sim
    // and carries the acceptance that needs the game to play (TRN-11b).
    { id: "TRN-11a1", m: "M1", lane: "TRN", kind: "build", deps: ["SCH-2b", "DAT-2", "DAT-3", "CON-1"] },
    { id: "TRN-11a2", m: "M1", lane: "TRN", kind: "build", deps: ["TRN-11a1", "HAR-11"] },
    { id: "TRN-11b", m: "M1", lane: "TRN", kind: "build", deps: ["TRN-11a2", "SIM-6a", "SIM-9a", "HAR-12"] },
    // The family-test kit and the first family playtest on the slice (decided 2026-12-28).
    { id: "TRN-11c1", m: "M1", lane: "TRN", kind: "build", deps: ["TRN-11a2", "HAR-12"] },
    { id: "TRN-11c2", m: "M1", lane: "TRN", kind: "build", deps: ["TRN-11b", "TRN-11c1"] },
    { id: "PIL-7", m: "M1", lane: "PIL", kind: "founder", deps: ["TRN-11c2"] },

    { id: "MEC-1", m: "M2", lane: "MEC", kind: "build", deps: ["P0-4", "SIM-3"] },
    { id: "MEC-2", m: "M2", lane: "MEC", kind: "build", deps: ["MEC-1", "SCH-6"] },
    { id: "MEC-3", m: "M2", lane: "MEC", kind: "build", deps: ["MEC-2"] },
    { id: "MEC-4", m: "M2", lane: "MEC", kind: "build", deps: ["MEC-3", "LUM-1"] },
    { id: "MEC-5", m: "M2", lane: "MEC", kind: "build", deps: ["MEC-4", "LUM-5"] },
    { id: "MEC-6", m: "M2", lane: "MEC", kind: "build", deps: ["MEC-3"] },
    { id: "LUM-1", m: "M2", lane: "LUM", kind: "build", deps: ["SIM-6b"] },
    { id: "LUM-2", m: "M2", lane: "LUM", kind: "build", deps: ["LUM-1"] },
    { id: "LUM-3", m: "M2", lane: "LUM", kind: "build", deps: ["LUM-2"] },
    { id: "LUM-10", m: "M2", lane: "LUM", kind: "build", deps: ["SCH-10", "MEC-1"] },
    { id: "LUM-11", m: "M2", lane: "LUM", kind: "build", deps: ["LUM-10"] },
    { id: "LUM-4", m: "M2", lane: "LUM", kind: "build", deps: ["LUM-3", "LUM-11", "MEC-1"] },
    { id: "LUM-5", m: "M2", lane: "LUM", kind: "build", deps: ["LUM-4"] },
    { id: "LUM-6", m: "M2", lane: "LUM", kind: "build", deps: ["LUM-4"] },
    { id: "LUM-7", m: "M2", lane: "LUM", kind: "build", deps: ["LUM-5"] },
    { id: "LUM-8", m: "M2", lane: "LUM", kind: "build", deps: ["LUM-3", "DAT-4"] },
    { id: "LUM-9", m: "M2", lane: "LUM", kind: "build", deps: ["REN-6"] },
    { id: "LUM-12", m: "M2", lane: "LUM", kind: "build", deps: ["LUM-11", "LUM-3"] },
    { id: "LUM-14", m: "M2", lane: "LUM", kind: "build", deps: ["LUM-12", "CON-8"] },
    { id: "REN-3", m: "M2", lane: "REN", kind: "build", deps: ["REN-1"] },
    { id: "REN-4", m: "M2", lane: "REN", kind: "build", deps: ["REN-1"] },
    { id: "REN-5", m: "M2", lane: "REN", kind: "build", deps: ["REN-4"] },
    { id: "REN-6", m: "M2", lane: "REN", kind: "build", deps: ["REN-2"] },
    { id: "REN-9", m: "M2", lane: "REN", kind: "build", deps: ["REN-4"] },
    { id: "DAT-4", m: "M2", lane: "DAT", kind: "build", deps: ["DAT-3"] },
    { id: "DAT-5", m: "M2", lane: "DAT", kind: "build", deps: ["DAT-1"] },
    { id: "DAT-8", m: "M2", lane: "DAT", kind: "build", deps: ["DAT-4"] },
    { id: "APP-1", m: "M2", lane: "APP", kind: "build", deps: P0 },
    { id: "APP-2", m: "M2", lane: "APP", kind: "build", deps: ["DAT-2", "SIM-9b"] },
    { id: "HAR-13", m: "M3", lane: "HAR", kind: "build", deps: ["HAR-12", "TRN-11b"] },
    { id: "HAR-3", m: "M2", lane: "HAR", kind: "build", deps: ["HAR-1", "DAT-3"] },
    { id: "HAR-4", m: "M2", lane: "HAR", kind: "build", deps: ["HAR-1"] },
    { id: "HAR-7", m: "M2", lane: "HAR", kind: "build", deps: ["SIM-9b"] },
    { id: "HAR-8", m: "M2", lane: "HAR", kind: "build", deps: ["MEC-1"] },
    { id: "CON-2", m: "M2", lane: "CON", kind: "build", deps: ["REN-2"] },
    { id: "CON-3", m: "M2", lane: "CON", kind: "build", deps: ["REN-2"] },
    { id: "CON-8", m: "M2", lane: "CON", kind: "build", deps: ["SIM-6b", "SCH-9"] },
    { id: "IMG-1", m: "M2", lane: "IMG", kind: "build", deps: ["DAT-4"] },
    { id: "IMG-2", m: "M2", lane: "IMG", kind: "build", deps: ["SCH-2b", "SCH-8"] },
    { id: "IMG-4", m: "M2", lane: "IMG", kind: "build", deps: ["REN-2"] },
    { id: "IMG-6", m: "M2", lane: "IMG", kind: "build", deps: ["IMG-1", "DAT-8"] },

    { id: "TRN-1", m: "M3", lane: "TRN", kind: "build", deps: ["DAT-3", "TRN-11b"] },
    { id: "TRN-2", m: "M3", lane: "TRN", kind: "build", deps: ["TRN-1"] },
    { id: "TRN-3", m: "M3", lane: "TRN", kind: "build", deps: ["TRN-2"] },
    { id: "TRN-4", m: "M3", lane: "TRN", kind: "build", deps: ["TRN-3", "SCH-7"] },
    { id: "TRN-5", m: "M3", lane: "TRN", kind: "build", deps: ["SIM-6b", "LUM-2"] },
    { id: "TRN-6", m: "M3", lane: "TRN", kind: "build", deps: ["TRN-4", "MEC-5"] },
    { id: "TRN-7", m: "M3", lane: "TRN", kind: "build", deps: ["TRN-4", "DAT-4"] },
    { id: "TRN-8", m: "M3", lane: "TRN", kind: "build", deps: ["TRN-5", "TRN-7", "TRN-11b", "LUM-8"] },
    { id: "TRN-9", m: "M3", lane: "TRN", kind: "build", deps: ["TRN-1"] },
    { id: "TRN-10", m: "M3", lane: "TRN", kind: "build", deps: ["TRN-7"] },
    { id: "APP-3", m: "M3", lane: "APP", kind: "build", deps: ["APP-1", "APP-2", "REN-5"] },
    { id: "APP-4", m: "M3", lane: "APP", kind: "build", deps: ["APP-3", "LUM-7"] },
    { id: "APP-5", m: "M3", lane: "APP", kind: "build", deps: ["APP-3"] },
    { id: "APP-6", m: "M3", lane: "APP", kind: "build", deps: ["APP-1", "DAT-5"] },
    { id: "APP-9", m: "M3", lane: "APP", kind: "build", deps: ["APP-3", "REN-1", "REN-3"] },
    { id: "REN-7", m: "M3", lane: "REN", kind: "build", deps: ["REN-5", "APP-9"] },
    { id: "REN-8", m: "M3", lane: "REN", kind: "build", deps: ["REN-6", "REN-2"] },
    { id: "DAT-9", m: "M3", lane: "DAT", kind: "build", deps: ["DAT-4", "LUM-8"] },
    { id: "HAR-5", m: "M3", lane: "HAR", kind: "build", deps: ["APP-3", "TRN-1", "HAR-10"] },
    { id: "HAR-9", m: "M3", lane: "HAR", kind: "build", deps: ["TRN-4", "CON-6", "HAR-12"] },
    { id: "OPS-2", m: "M3", lane: "OPS", kind: "build", deps: ["DAT-8"] },
    { id: "OPS-3", m: "M3", lane: "OPS", kind: "build", deps: ["OPS-2"] },
    { id: "CON-4", m: "M3", lane: "CON", kind: "build", deps: ["SCH-8"] },
    { id: "CON-6", m: "M3", lane: "CON", kind: "build", deps: ["HAR-2"] },
    { id: "CON-7", m: "M3", lane: "CON", kind: "build", deps: ["APP-4", "CON-5"] },
    { id: "IMG-3", m: "M3", lane: "IMG", kind: "build", deps: ["TRN-2", "LUM-9"] },
    { id: "IMG-7", m: "M3", lane: "IMG", kind: "build", deps: ["DAT-3", "TRN-1", "TRN-7", "APP-2"] },
    { id: "IMG-8", m: "M3", lane: "IMG", kind: "build", deps: ["TRN-9"] },
    { id: "IMG-9", m: "M3", lane: "IMG", kind: "build", deps: ["IMG-1", "IMG-4", "CON-2"] },
    { id: "IMG-10a", m: "M3", lane: "IMG", kind: "build", deps: ["IMG-6", "IMG-7"] },
    { id: "IMG-11", m: "M3", lane: "IMG", kind: "build", deps: ["IMG-1"] },

    { id: "LIV-2", m: "R0", lane: "LIV", kind: "build", deps: ["SIM-9b", "APP-5"] },

    { id: "DAT-6", m: "M4", lane: "DAT", kind: "build", deps: ["DAT-5", "APP-6"] },
    { id: "DAT-7", m: "M4", lane: "DAT", kind: "build", deps: ["DAT-5"] },
    { id: "PIL-1", m: "M4", lane: "PIL", kind: "build", deps: ["DAT-9", "APP-6"] },
    { id: "PIL-2", m: "M4", lane: "PIL", kind: "build", deps: ["PIL-1"] },
    { id: "PIL-3", m: "M4", lane: "PIL", kind: "build", deps: ["DAT-8", "PIL-1"] },
    { id: "PIL-4", m: "M4", lane: "PIL", kind: "build", deps: ["HAR-6", "HAR-7"] },
    { id: "PIL-5", m: "M4", lane: "PIL", kind: "build", deps: ["PIL-1"] },
    { id: "APP-7", m: "M4", lane: "APP", kind: "build", deps: ["PIL-2"] },
    { id: "APP-8", m: "M4", lane: "APP", kind: "build", deps: ["DAT-6"] },
    { id: "OPS-4", m: "M4", lane: "OPS", kind: "build", deps: ["OPS-3"] },
    { id: "OPS-5", m: "M4", lane: "OPS", kind: "build", deps: ["OPS-2"] },
    { id: "OPS-6", m: "M4", lane: "OPS", kind: "build", deps: ["OPS-2"] },
    { id: "LIV-1", m: "M4", lane: "LIV", kind: "build", deps: ["DAT-1", "APP-6", "PIL-2"] },
    { id: "LUM-13", m: "M4", lane: "LUM", kind: "build", deps: ["LUM-5", "LIV-2"] },
    { id: "SIM-10", m: "M4", lane: "SIM", kind: "build", deps: ["SIM-5b"] },
    { id: "SIM-11", m: "M4", lane: "SIM", kind: "build", deps: ["SIM-5b"] },
    { id: "LUM-2L", m: "M4", lane: "LUM", kind: "build", deps: ["LUM-2", "SIM-10", "SIM-11"] },
    { id: "LUM-6L", m: "M4", lane: "LUM", kind: "build", deps: ["LUM-6"] },
    { id: "LUM-12L", m: "M4", lane: "LUM", kind: "build", deps: ["LUM-12"] },
    { id: "CON-8L", m: "M4", lane: "CON", kind: "build", deps: ["CON-8"] },
    { id: "CON-1L", m: "M4", lane: "CON", kind: "build", deps: ["CON-1", "SIM-10", "SIM-11", "LUM-12L"] },
    { id: "CON-7L", m: "M4", lane: "CON", kind: "build", deps: ["CON-7", "CON-1L", "LUM-6L"] },
    { id: "LUM-14L", m: "M4", lane: "LUM", kind: "build", deps: ["LUM-14", "LUM-12L", "CON-8L"] },
    { id: "WPK-1", m: "M4", lane: "WPK", kind: "build", deps: ["SCH-3", "SCH-4", "SIM-5b"] },
    { id: "WPK-2", m: "M4", lane: "WPK", kind: "build", deps: ["WPK-1", "REN-9", "LUM-5"] },
    { id: "WPK-3", m: "M4", lane: "WPK", kind: "build", deps: ["WPK-1", "REN-9"] },
    { id: "WPK-4", m: "M4", lane: "WPK", kind: "build", deps: ["WPK-2", "WPK-3", "IMG-1"] },
    { id: "WPK-5", m: "M4", lane: "WPK", kind: "build", deps: ["WPK-4", "DAT-4", "OPS-2"] },
    { id: "IMG-5", m: "M4", lane: "IMG", kind: "build", deps: ["IMG-4"] },
    { id: "IMG-10b", m: "M4", lane: "IMG", kind: "build", deps: ["IMG-10a", "PIL-2"] },

    { id: "LIV-3", m: "R1", lane: "LIV", kind: "build", deps: ["SIM-9b", "OPS-2"] },
    { id: "LIV-4", m: "R1", lane: "LIV", kind: "build", deps: ["LIV-3", "APP-2"] },
    { id: "LIV-5", m: "R1", lane: "LIV", kind: "build", deps: ["LIV-3", "PIL-2"] },
    { id: "WPK-6", m: "R1", lane: "WPK", kind: "build", deps: ["WPK-5"] },
];

// PIL-6, the staging soak, depends on every other M4 unit.
UNITS.push({
    id: "PIL-6", m: "M4", lane: "PIL", kind: "build",
    deps: UNITS.filter((u) => u.m === "M4").map((u) => u.id),
});

const BY_HAND = new Set(["outside", "founder"]);

// Gates the build waits at for the founder's approval. Every later gate is non-blocking: its
// report is written and recorded as "reported", and the build continues while the founder
// reviews it. A gate the founder lists in "rejected" stops the build (decided 2026-12-25).
const BLOCKING_GATES = new Set(["G0", "G1"]);

const STATUS_SCHEMA = {
    type: "object",
    properties: {
        done: { type: "array", items: { type: "string" } },
        gates: { type: "array", items: { type: "string" } },
        reported: { type: "array", items: { type: "string" } },
        rejected: { type: "array", items: { type: "string" } },
        clean: { type: "boolean" },
        notes: { type: "string" },
    },
    required: ["done", "gates", "reported", "rejected", "clean"],
};

const SYNC_SCHEMA = {
    type: "object",
    properties: {
        matches: { type: "boolean" },
        blocking: { type: "array", items: { type: "string" } },
        wording: { type: "array", items: { type: "string" } },
    },
    required: ["matches", "blocking", "wording"],
};

const SPIKE_SCHEMA = {
    type: "object",
    properties: {
        branch: { type: "string" },
        report: { type: "string" },
        targetsMet: { type: "boolean" },
        notes: { type: "string" },
    },
    required: ["branch", "report", "targetsMet"],
};

const TESTS_SCHEMA = {
    type: "object",
    properties: {
        branch: { type: "string" },
        files: { type: "array", items: { type: "string" } },
        failForTheRightReason: { type: "boolean" },
        testsCommit: { type: "string" },
        notes: { type: "string" },
        founderQuestion: { type: "string" },
    },
    required: ["branch", "files", "failForTheRightReason", "testsCommit"],
};

const BUILD_SCHEMA = {
    type: "object",
    properties: {
        branch: { type: "string" },
        tiersGreen: { type: "boolean" },
        interfaceChangeNeeded: { type: "boolean" },
        selfCheck: { type: "string" },
        notes: { type: "string" },
        founderQuestion: { type: "string" },
    },
    required: ["branch", "tiersGreen", "interfaceChangeNeeded"],
};

const VERIFY_SCHEMA = {
    type: "object",
    properties: {
        pass: { type: "boolean" },
        criteria: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    criterion: { type: "string" },
                    met: { type: "boolean" },
                    evidence: { type: "string" },
                },
                required: ["criterion", "met", "evidence"],
            },
        },
        problems: { type: "array", items: { type: "string" } },
        previous: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    problem: { type: "string" },
                    fixed: { type: "boolean" },
                    evidence: { type: "string" },
                },
                required: ["problem", "fixed", "evidence"],
            },
        },
        followUps: { type: "array", items: { type: "string" } },
    },
    required: ["pass", "criteria", "problems", "followUps"],
};

const INTEGRATE_SCHEMA = {
    type: "object",
    properties: {
        merged: { type: "array", items: { type: "string" } },
        mainGreen: { type: "boolean" },
        report: { type: "string" },
        problems: { type: "array", items: { type: "string" } },
    },
    required: ["merged", "mainGreen", "problems"],
};

const GATE_SCHEMA = {
    type: "object",
    properties: {
        report: { type: "string" },
        summary: { type: "string" },
        openDecisions: { type: "array", items: { type: "string" } },
    },
    required: ["report", "summary", "openDecisions"],
};

const FULL_SCHEMA = {
    type: "object",
    properties: {
        green: { type: "boolean" },
        failures: {
            type: "array",
            items: {
                type: "object",
                properties: { suite: { type: "string" }, units: { type: "array", items: { type: "string" } }, problem: { type: "string" } },
                required: ["suite", "units", "problem"],
            },
        },
        report: { type: "string" },
    },
    required: ["green", "failures", "report"],
};

const CONTEXT = `You are working in the Wishbox monorepo at ${REPO}.
Live model calls use the founder's signed-in subscriptions, never an API key (build-plan.md D27).
Claude: \`claude -p --model <id> --system-prompt <text> --json-schema <schema> --tools "" --strict-mcp-config
--setting-sources "" --no-session-persistence --output-format json\`, adding \`--mcp-config\` with a local
MCP server for the unit's own tools in a multi-turn loop; meter cost from \`total_cost_usd\`. OpenAI:
\`codex exec --ephemeral --skip-git-repo-check -s read-only --json --output-schema <file>\`, metered from
its token counts at list price, only where a judge must not be Claude. Keep each run inside its
budgets.toml [cost_usd] cap, pace runs so the build agents keep enough of the shared usage
limits, and mark latency measured through the CLIs as not representative.
The plan of record is .docs/build-plan.md; the layout and rules are .docs/monorepo.md and
CLAUDE.md. The live specs are in .docs/spec/; .docs/design/ is the archive of older design docs.
Read the plan's row for your unit in section 5.2, the resolutions it cites in
section 2, the formats in section 3 and the rules in section 7. Follow the code principles in
the plan's decision D8 exactly: one longer file per concept, one entry file per crate or
package, 4-space indentation, double quotes, comments only where needed, and no suppressions of
any kind. Don't edit files outside the unit's lane except through an approved interface change.${RUST_HOME ? `
Rust: cargo and rustup may not be on PATH. Use the toolchain installed for this build by
prefixing commands with RUSTUP_HOME=${RUST_HOME}/rustup CARGO_HOME=${RUST_HOME}/cargo
PATH=${RUST_HOME}/cargo/bin:$PATH. It has the pinned nightly from rust-toolchain.toml. Don't
install another toolchain.` : ""}
Never report a tier as skipped or green because a tool is missing: report it as not run.`;

function unitBrief(u) {
    return `Unit ${u.id} (lane ${u.lane}, milestone ${u.m}). Its branch is unit/${u.id}.`;
}

// A decision only Naib can make is reported, not guessed; the script logs it as a founder stop.
const FOUNDER_QUESTION = `If the unit needs a decision only Naib can make (a setup approval such as a new
dependency, an account or a spend, a conflict between the plan and a spec, or a change to a frozen
entry file), put the question in founderQuestion, one sentence naming what you need, and otherwise
follow these instructions as written.`;

// The tests, build and fix agents run the quick checks, and only the reviewer runs the heavy
// ones, once per review (decided by Naib, 2027-01-01): a fix round used to wait up to two hours on
// the commit tier and cargo mutants, and the reviewer ran them again anyway.
const QUICK_CHECKS = `\`pnpm validate --tier quick --changed\`, the own tests of every crate and
package you touched (for example \`cargo test --release -p <crate>\` or the package's \`pnpm test\`),
the budgets suite (\`pnpm turbo run budgets\`) if your change could move a size or a budget, and
any specific check the reviewer's problems name, run on just what it names (for a surviving
mutant, \`cargo mutants --file <file>\` or that package's mutation chunk)`;
const HEAVY_LEFT = `Leave the full commit tier, the planted violations, changed-line coverage,
\`cargo mutants --in-diff\` and the mutation chunks to the reviewer, which runs them once, and
name in your report each heavy check you left to it.`;

function selfCheck(testsCommit) {
    return `Before you finish, run these checks and fix what fails, committing the fixes:
${QUICK_CHECKS}, the guard (\`node tools/guard/src/cli.ts --all\` and \`--registry\`), the unit's
acceptance tests and the protected-files check \`guard --protected ${testsCommit}\` run as
CLAUDE.md describes (from a worktree at ${testsCommit}, never the branch's own tools/guard/src).
${HEAVY_LEFT} A check you could pass only by editing a file you may not edit, such as a surviving
mutant that needs a new test, stays failing: name it. Return each check's command and result in
selfCheck.`;
}

// Founder decisions made while a run goes on (decided by Naib, 2027-01-01). The file is local and
// uncommitted, in the main repo's git dir, so every worktree reads the same one and a decision
// needs no relaunch. Rust target dirs live under args.cargoTargets, one per unit, so later rounds
// of a unit build incrementally; the integrate step deletes them. Agents' sandboxes refuse paths
// in the git dir, so pass a folder they may write to; without one, cargo uses each checkout's own.
const GIT_DIR = REPO.startsWith("/") ? `${REPO}/.git` : "$(git rev-parse --git-common-dir)";
const DECISIONS = `${GIT_DIR}/founder-decisions.md`;
const CARGO_TARGETS = (args && args.cargoTargets) || "";
const cargoTarget = (u) => `${CARGO_TARGETS}/${u.id}`;

function decisionsNote(ids) {
    return `First, read ${DECISIONS} if it exists. It is Naib's local, uncommitted file of founder
decisions made during the run. Treat every entry there for ${ids.join(", ")} as a founder decision
or approval, exactly like one given in the workflow's approved or repair args, and where two
entries differ, follow the later one.`;
}

function cargoNote(u, reviewer) {
    if (!CARGO_TARGETS) {
        return "";
    }
    return `For every cargo command you run in your own checkout, set
CARGO_TARGET_DIR=${cargoTarget(u)} in your shell, so each round of this unit builds on the last
one's output.${reviewer ? ` When you build the second checkout for the protected-files check,
use CARGO_TARGET_DIR=${cargoTarget(u)}-base there.` : ""} Set it only in your shell, never in a
committed file or a Cargo config. Run cargo mutants without it (\`env -u CARGO_TARGET_DIR cargo
mutants ...\`), since it builds in scratch copies of its own.`;
}

// Before a unit's tests agent starts, a cheap agent lists what will need Naib: protected files
// the unit will likely change and places where its row and the specs disagree, each with a
// recommended answer (decided by Naib, 2027-01-01). They are logged as founder stops, and the
// unit's agents go ahead on the recommendations unless the decisions file says otherwise.
const PREFLIGHT_SCHEMA = {
    type: "object",
    properties: {
        protectedFiles: {
            type: "array",
            items: {
                type: "object",
                properties: { file: { type: "string" }, why: { type: "string" }, recommended: { type: "string" } },
                required: ["file", "why", "recommended"],
            },
        },
        ambiguities: {
            type: "array",
            items: {
                type: "object",
                properties: { question: { type: "string" }, recommended: { type: "string" } },
                required: ["question", "recommended"],
            },
        },
    },
    required: ["protectedFiles", "ambiguities"],
};

function preflightPrompt(u) {
    return `${CONTEXT}

${unitBrief(u)}

${decisionsNote([u.id])}

You are the pre-flight check for this unit. It runs before the unit's tests agent, so Naib can
answer its questions while the unit builds. Read the unit's row in the plan (section 5.2, or 4.1
for Phase 0), the resolutions it cites and the specs it names, and look at the frozen entry files
and API snapshots of the crates and packages it touches. Don't write code, tests or commits.
Return in protectedFiles every file on CLAUDE.md's list of files agents may not edit that the unit
will likely need to change, with why and the answer you recommend. Leave out what is approved in
advance: the tests, oracles and invariants the tests agent writes, interface additions the row
names (build-plan.md 7.1 item 1), a new package's registration (7.2), and anything the approved
list below or ${DECISIONS} already settles. Return in ambiguities every place where the row and the
specs disagree, or leave open a choice that changes what gets built or tested, each with the answer
you recommend and the section that supports it. One sentence per question; empty lists if there is
nothing.${approvalNote(u)}`;
}

const preflights = new Map();
const preflightOpen = new Map();
function runPreflight(u) {
    if (!preflights.has(u.id)) {
        const job = retrying(preflightPrompt(u), {
            label: `${u.id} pre-flight`,
            phase: u.phaseTitle || batchTitle,
            schema: PREFLIGHT_SCHEMA,
            effort: "low",
        }).catch(() => null).then((found) => {
            if (!found) {
                log(`${u.id} pre-flight didn't return; the unit goes ahead without it.`);
                return [];
            }
            const open = found.protectedFiles
                .map((p) => ({ question: `may ${u.id} change the protected file ${p.file}? ${p.why}`, recommended: p.recommended }))
                .concat(found.ambiguities);
            for (const q of open) {
                founderStop(u, `${q.question} (recommended: ${q.recommended})`);
            }
            preflightOpen.set(u.id, open);
            return open;
        });
        preflights.set(u.id, job);
    }
    return preflights.get(u.id);
}

function preflightNote(u, reviewer = false) {
    const open = preflightOpen.get(u.id);
    if (!open || open.length === 0) {
        return "";
    }
    const how = reviewer
        ? `The unit's agents were told to use each recommendation unless ${DECISIONS} says otherwise,
so a choice that follows one isn't a problem in itself. A change to a protected file still needs a
line for this unit in ${DECISIONS} or an approved entry, even when it follows a recommendation.`
        : `They are still open: use each recommendation unless ${DECISIONS} says otherwise. A change to a
protected file still needs a line for this unit in ${DECISIONS} or an approved entry, even when it
follows a recommendation; without one, don't make it, and put the question in founderQuestion.`;
    return `\n\nOpen founder questions from the pre-flight check: ${JSON.stringify(open)}\n${how}`;
}

function testsPrompt(u) {
    return `${CONTEXT}

${unitBrief(u)}

${decisionsNote([u.id])} ${cargoNote(u, false)}

You write the tests for this unit before anyone implements it. Create branch unit/${u.id} from
main (if it already exists from an earlier run, check it out and continue from it). Write the unit's tests and any new harness oracles named in its acceptance criteria and
in the resolutions it cites, register each invariant in harness/invariants.toml, and commit.
Derive every expectation from the plan and the ADRs, never from existing implementation code.
Use real collaborators only; the allowed stand-ins are listed in the plan's section 6.1.
If the unit adds or changes something a kid, a grown-up or the app can do, also write its
end-to-end coverage (a flow in harness/flows, a session action or oracle in harness/sessions,
or an engine-level flow) and register it in harness/suites.toml, as build-plan.md section 7.3
requires. If the tests call something the unit's row names that the frozen entry file doesn't export yet,
add that interface in the same commit as the tests (decided by Naib, 2026-12-29): the new
exports in the crate's src/lib.rs or the package's src/index.ts, the matching lines in its
public-api.txt or etc/*.api.md, and a placeholder body for each new item that compiles and
passes lint without todo!, unimplemented!, panic or a throw (return a default value), so the
tests compile and fail on their assertions. Only add: never remove or change an existing export
or signature. Inline Rust tests in a src/ file go in this way too, beside the placeholders, so
the build agent replaces only the bodies. Name the interface additions in your notes. Run the
tests and confirm they fail for the right reason (an assertion inside this unit's files), not
because something unrelated is broken. Then run ${QUICK_CHECKS}, expecting only the tests you
wrote to fail. ${HEAVY_LEFT} If the pre-commit hook rejects your commit only because
a test you added or changed fails on purpose, don't use --no-verify: commit that test together
with the smallest build change that makes it pass, name the change in your notes and report that
commit as testsCommit (build-plan.md 7.1, item 2, decided by Naib, 2026-12-30). Before you finish, run
git checkout --detach so the branch is free for the next agent. Return the branch, the files
you wrote, whether they fail for the right reason, and the full SHA of your last commit as
testsCommit. ${FOUNDER_QUESTION}${approvalNote(u)}${preflightNote(u)} ${COMMITS}`;
}

function buildPrompt(u, tests) {
    return `${CONTEXT}

${unitBrief(u)}

${decisionsNote([u.id])} ${cargoNote(u, false)}

Tests for this unit are committed on unit/${u.id}: ${tests.files.join(", ")}. Check out that
branch and implement the unit until its tests and the quick checks below pass. You may not edit
the tests, budgets.toml, corpus expectations, cassettes, known-failures.toml or
tools/guard/exceptions.toml. If the unit can't be done without changing a frozen interface,
stop, commit what you have, and report interfaceChangeNeeded with the change you need. Commit
with single-line imperative messages. If the branch has a work-in-progress commit from a stopped
run, keep what is sound in it and finish from there. ${selfCheck(tests.testsCommit)} Last, run
git checkout --detach. ${FOUNDER_QUESTION}${approvalNote(u)}${preflightNote(u)} ${COMMITS}`;
}

function spikePrompt(u) {
    return `${CONTEXT}

${unitBrief(u)}

${cargoNote(u, false)}

This unit is a throwaway spike (the plan's section 4.1 row for ${u.id}, and the spec it names).
Create branch unit/${u.id} from main, or if it already exists, check it out and continue from the work in progress a stopped run left on it. Put all code under spikes/${u.id}/; nothing outside that
folder may import it. Build what the row lists, run every measurement its exit criteria name,
and write the results to .docs/reports/${u.id}.md, naming the machine, the network and the
workload for every number. Stay inside the live spend cap the row or its spec sets. Say which
targets were met and which were missed, and for a miss, quote the rule the plan gives for it.
Keep claims inside the evidence. Commit, then run git checkout --detach. ${COMMITS}`;
}

const REPAIR_ROUNDS = (args && args.repairRounds) || 2;
const REVIEW_NOTE = (args && args.reviewNote) || "";
// Founder decisions for one unit, keyed by unit id, given to its build agents and reviewers.
const APPROVED = (args && args.approved) || {};
const approvalNote = (u) => (APPROVED[u.id] ? `\n\nApproved by the founder for this unit: ${APPROVED[u.id]}` : "");

const TESTS_FIX_SCHEMA = {
    type: "object",
    properties: {
        changed: { type: "boolean" },
        notes: { type: "string" },
        testsCommit: { type: "string" },
        founderQuestion: { type: "string" },
    },
    required: ["changed", "testsCommit"],
};

function testsFixPrompt(u, problems) {
    return `${CONTEXT}

${unitBrief(u)}

${decisionsNote([u.id])} ${cargoNote(u, false)}

A reviewer rejected this unit. Its problems: ${JSON.stringify(problems)}
You are the tests agent. Check out unit/${u.id}. Fix only the problems that belong to the tests,
harness oracles or invariants: test files that fail lint (fix the test file, never loosen a
config), missing tests that would kill the surviving mutants the reviewer named, tests that echo
the implementation instead of the plan, and missing oracles. If a problem is that the tests call
something the unit's row names but the frozen entry file doesn't export, add that interface the
way a first tests agent would (decided by Naib, 2026-12-29): the exports, the API snapshot lines
and placeholder bodies that compile and pass lint, adding only. Derive every expectation from the
plan and the ADRs. Leave implementation code alone, except as build-plan.md 7.1 item 2 allows
when the hook rejects a test that fails on purpose (decided by Naib, 2026-12-30): then commit
that test with the smallest build change that makes it pass and name the change in your notes.
Before you finish, run ${QUICK_CHECKS}. Fix what fails on the test side, and name in your notes
any failure only the build agent can fix. ${HEAVY_LEFT}
Commit with single-line messages, then run
git checkout --detach. Return whether you changed anything, what, and the full SHA of the
branch's last commit after yours as testsCommit. ${FOUNDER_QUESTION}${approvalNote(u)}${preflightNote(u)}`;
}

function fixPrompt(u, problems, testsCommit) {
    return `${CONTEXT}

${unitBrief(u)}

${decisionsNote([u.id])} ${cargoNote(u, false)}

A reviewer rejected this unit. Its problems: ${JSON.stringify(problems)}
The tests agent has already fixed the test side. You are the build agent. Check out
unit/${u.id} and fix every remaining problem in the implementation and config until its tests
and the checks below pass. Remove any suppression rather than adding one. You may not
edit the tests, budgets.toml, corpus expectations, cassettes, known-failures.toml or
tools/guard/exceptions.toml. If a problem can't be fixed without changing a frozen interface,
report interfaceChangeNeeded. Commit with single-line imperative messages. ${selfCheck(testsCommit)}
Last, run git checkout --detach. ${FOUNDER_QUESTION}${approvalNote(u)}${preflightNote(u)} ${COMMITS}`;
}

// Each review re-checks the previous review's problems and sorts its new findings, so rounds
// converge: only blocking findings fail the unit, and the rest go to .docs/follow-ups.md at merge
// (decided by Naib, 2027-01-01).
function previousNote(previous) {
    return previous.length === 0
        ? ""
        : `

The previous review's problems: ${JSON.stringify(previous)}
Re-check each one first and return it in previous, with fixed true or false and the evidence. One
that isn't fixed stays in problems if it is blocking as defined below, and otherwise moves to
followUps. Then review the whole branch as usual.`;
}

function verifyPrompt(u, testsCommit, previous = []) {
    return `${CONTEXT}

${unitBrief(u)}

${decisionsNote([u.id])} ${cargoNote(u, true)}

You are the reviewer for this unit. You didn't write its tests or its code, and your job is to
find where it falls short. Check out unit/${u.id} detached. Check every acceptance criterion in
the plan's row for this unit, every resolution it cites, and the standard done criteria in
section 7.3: tiers green (run them yourself), public API diff empty or matching an approved
interface PR (an addition the tests commit made counts as approved when it adds only items the
unit's row names and removes or changes no existing export or signature; check that; so does a
unit registering its own new package as build-plan.md 7.2 allows: its pnpm-workspace.yaml entry,
the lockfile change, an allowBuilds entry for an approved dependency, its mutation-chunks.ts
chunks and a root package.json script its row or tests name, when they only add and switch no
check off), budgets met, coverage and mutation floors on changed code, no suppressions, no
mocks, no edits outside allowed paths, tests that check the plan's intent rather than echo the
implementation. Also run the protected-files check: \`git diff --name-only ${testsCommit}..unit/${u.id}\` must
list no test file, harness oracle, budgets.toml, corpus expectation, cassette,
known-failures.toml or tools/guard/exceptions.toml (tools/guard's --protected mode does this
check; run it with ${testsCommit} as the base). The tests agent's commits end at ${testsCommit};
any later change to those files is a fail. Give evidence for each criterion (a command and its
result, or a file and line).

You are the only agent that runs the heavy checks, once per review: the tests, build and fix
agents ran only the quick tier with --changed, the touched crates' and packages' tests and, where
sizes could move, the budgets suite, so their reports are no evidence for the rest. Run in your
checkout \`pnpm validate --tier commit\` (or, before HAR-10 has landed, the per-commit tier of
section 6.9 by hand), the planted violations (\`bash tools/guard/plants/plant.sh\`), changed-line
coverage against budgets.toml [coverage] (the per-commit V8 coverage command and \`cargo llvm-cov\`
from CLAUDE.md, checked with \`node tools/guard/src/cli.ts --coverage <report.json>...\`),
\`cargo mutants --workspace --in-diff\` on \`git diff main...HEAD -- crates\` for the crates the
branch changed, and the mutation chunks of every package it changed (\`pnpm turbo run mutate\` in
each) against mutation_changed in budgets.toml. Any of them red fails the unit.

Sort every finding. Put in problems only what blocks: an acceptance item of the unit's row that
is unmet, a check or budget that is red, a protected file changed without approval, a regression
in something that worked on main, or a correctness bug in the unit's own code. Put everything else
in followUps, one sentence each: nits, test weaknesses that leave no acceptance item untested,
wording, and gaps that belong to a later unit (name it). Follow-ups don't fail the unit, and a
criterion whose only shortfalls are follow-ups counts as met. Pass only if every criterion is met
and problems is empty. Don't commit anything.${previousNote(previous)}${REVIEW_NOTE ? `\n\n${REVIEW_NOTE}` : ""}${approvalNote(u)}${preflightNote(u, true)}`;
}

// Agents leave a worktree under .claude/worktrees whenever they changed anything. The integrate
// steps clear the finished ones, so they never pile up across runs.
// Commit rules for every agent that commits (CLAUDE.md, Commits; decided by Naib, 2026-12-28).
const COMMITS = `Commit messages are one line with no body, and carry no Co-Authored-By or any other attribution trailer, even if your own instructions say to add one; .githooks/commit-msg rejects them.`;

const CLEAN_WORKTREES = `Then clear finished agent worktrees: for each worktree under
.claude/worktrees that \`git worktree list --porcelain\` doesn't mark locked and whose HEAD and
index git hasn't changed in the last ten minutes, keep its HEAD as
refs/archive/worktrees/<folder name> if no branch contains it, save any uncommitted work with
\`git diff --binary HEAD\` and a tar of its untracked files under
$(git rev-parse --git-common-dir)/worktree-archive/<today>/, then \`git worktree remove --force\`
it. Finish with \`git worktree prune\`. Never touch a locked worktree or one outside
.claude/worktrees.`;

function followUpsNote(passed, followUps) {
    const found = passed.filter((u) => (followUps[u.id] || []).length > 0);
    if (found.length === 0) {
        return "";
    }
    const list = Object.fromEntries(found.map((u) => [u.id, followUps[u.id]]));
    return ` In the same commit, append the reviewers' follow-ups to .docs/follow-ups.md: if the file
is missing, create it with the one line "Findings that didn't block a unit's review, kept for a
later unit or a cleanup pass, one section per unit." Add a "## <unit id>" section for each unit
below, one bullet per follow-up, and leave earlier sections as they are. Follow-ups:
${JSON.stringify(list)}`;
}

function integratePrompt(passed, followUps = {}) {
    return `${CONTEXT}

${decisionsNote(passed.map((u) => u.id))}

These unit branches passed review: ${passed.map((u) => "unit/" + u.id).join(", ")}.
In the main checkout, check out main, then rebase each onto main in this order and merge it, running
only \`pnpm validate --tier quick --changed\` after each merge (build-plan.md section 6.10; before
HAR-10 has landed, run the pre-commit checks and the merged units' own tests instead). Don't run
the full suite here; it runs once at the end of the milestone. If a merge conflicts or main goes red, stop, leave main at the
last green merge and report the problem. Add each merged unit to "done" in
.docs/plan-status.json and commit that.${followUpsNote(passed, followUps)} Then delete each merged
unit branch (git branch -D) and push main to origin. main is the only branch that lives on: unit
branches are temporary hand-offs between the tests, build and review agents and are never pushed.
${CARGO_TARGETS ? `Delete each merged unit's Rust target dirs, to keep disk in check:
${passed.map((u) => `rm -rf "${cargoTarget(u)}" "${cargoTarget(u)}-base"`).join("; ")}. ` : ""}${CLEAN_WORKTREES}
Return the units merged and whether main is green. ${COMMITS}`;
}

function fullRunPrompt(gate, attempt) {
    return `${CONTEXT}

Every unit of milestone ${gate.milestone} is merged. This is the milestone's full validation run
(build-plan.md section 6.10), attempt ${attempt}. In the main checkout on main, run
\`pnpm validate --tier commit\` (or, before HAR-10 has landed, the per-commit tier of section 6.9
by hand). Don't fix anything. Return whether it is green, each failing suite with the units its
failure implicates and the problem, and the path of the run's report file.`;
}

function milestoneFixPrompt(gate, failures, role) {
    const who = role === "tests"
        ? "You are the tests agent. Fix only failures that belong to tests, oracles or fixtures, deriving expectations from the plan and the ADRs. Leave implementation code alone."
        : "You are the build agent. The tests agent has already fixed the test side. Fix the implementation until the failing suites pass. You may not edit tests, budgets.toml, corpus expectations, cassettes, known-failures.toml or tools/guard/exceptions.toml.";
    return `${CONTEXT}

Milestone ${gate.milestone}'s full validation run failed: ${JSON.stringify(failures)}
${who} Work on branch fix/${gate.id} (create it from main if it doesn't exist, otherwise check it
out). Run only the failing suites and \`pnpm validate --tier quick --changed\` while you work.
Commit with single-line messages, then run git checkout --detach.`;
}

function fixIntegratePrompt(gate) {
    return `${CONTEXT}

In the main checkout, check out main, rebase fix/${gate.id} onto it and merge it, then run
\`pnpm validate --tier quick --changed\`. If the merge conflicts or main goes red, stop, leave main
at its previous commit and report the problem. Don't change .docs/plan-status.json. Then delete
fix/${gate.id} and push main to origin. ${CLEAN_WORKTREES} Return the branch merged and whether
main is green. ${COMMITS}`;
}

function lateNote(gate) {
    const late = UNITS.filter((u) => u.m === gate.milestone && LATE.has(u.id) && !done.has(u.id)).map((u) => u.id);
    return late.length === 0
        ? ""
        : `\n\n${late.join(", ")} is still open: the founder hasn't recorded it. Say so in the report and
name its actions still open. Every measurement comes from a resource profile (build-plan.md 6.10);
name the profile for each, and list what the family devices should check.`;
}

function gatePrompt(gate) {
    const units = UNITS.filter((u) => u.m === gate.milestone).map((u) => u.id);
    return `${CONTEXT}

Every unit of milestone ${gate.milestone} is merged: ${units.join(", ")}.
Write the gate report for ${gate.id} ("${gate.title}") at .docs/reports/${gate.id}.md for the
founder. Run \`pnpm validate --tier release\` (build-plan.md section 6.10), or the release tier of
section 6.9 by hand before HAR-10 has landed, and report what it measured, naming the device or profile and the workload for every number. Say what was built,
what each gate criterion measured, what failed and was fixed, what is still open, and which
decisions in section 1.3 are now due. Link a preview deployment if one exists. Keep claims
inside the evidence. Commit the report.${BLOCKING_GATES.has(gate.id) ? "" : ` This gate doesn't block: also add "${gate.id}" to "reported" in .docs/plan-status.json (create the key if it's missing), commit, and push main.`}
Don't approve the gate; only the founder does that in .docs/plan-status.json.${lateNote(gate)} ${COMMITS}`;
}

// An agent that comes back null died on an API error after its own retries, which so far has meant
// the network was down (decided by Naib, 2026-12-31). Wait and run the step again, up to six times
// over about 75 minutes, and point the next attempt at any work a cut-off attempt left behind.
const RETRY_WAITS_MIN = [1, 3, 6, 10, 20, 35];
const pause = (min) => new Promise((resolve) => setTimeout(resolve, min * 60000));
const RESUME_NOTE = `An earlier attempt at this step stopped on a network or API error. Before you start, run
git worktree list and check any worktree under .claude/worktrees on this unit's branch or its HEAD
for uncommitted changes (git -C <dir> status). Reuse that work where it fits, commit it from your
own checkout, and leave the old worktree in place.`;
async function retrying(prompt, opts = {}) {
    let result = await agent(prompt, opts);
    for (let i = 0; result === null && i < RETRY_WAITS_MIN.length; i++) {
        const label = opts.label || "agent";
        log(`${label} failed, likely the network; trying again in ${RETRY_WAITS_MIN[i]} min`);
        await pause(RETRY_WAITS_MIN[i]);
        result = await agent(`${prompt}\n\n${RESUME_NOTE}`, { ...opts, label: `${label} retry ${i + 1}` });
    }
    return result;
}

phase("Sync");
const sync = await retrying(
    `${CONTEXT}

Compare this workflow's unit and gate lists with .docs/build-plan.md: every unit in sections 4.1
and 5.2 (including the IMG rows, whose dependencies are in .docs/spec/art-pipeline.md section 14),
its milestone, its dependencies and its lane against
section 5.1, the gate names in section 7.2, and the ADR gate (engine ADRs, per-lane ADRs and the
calendar ADR) against section 7.6. TRN-11 is
split here into TRN-11a1, TRN-11a2 and TRN-11b, and the later-wave rows are LUM-2L, LUM-6L, LUM-12L,
LUM-14L, CON-1L, CON-7L and CON-8L, as section 5.2 names them. Put a difference in "blocking"
only if it changes what gets built or when: a unit missing or extra, a wrong milestone, lane,
kind or dependency, a gate missing, out of order or on the wrong milestone, or a wrong ADR gate.
Put differences in titles, wording or naming in "wording". Set matches to true when "blocking"
is empty. Don't change anything.

Units: ${JSON.stringify(UNITS.map((u) => ({ id: u.id, m: u.m, lane: u.lane, deps: u.deps })))}
Gates: ${JSON.stringify(GATES)}
Engine ADRs: ${JSON.stringify(ENGINE_ADRS)}
Lane ADRs: ${JSON.stringify(LANE_ADRS)}
Calendar ADR, for M2 onward: ${CALENDAR_ADR}`,
    { label: "sync", schema: SYNC_SCHEMA, effort: "high" },
);

if (!sync || sync.blocking.length > 0) {
    log("The workflow's units or gates don't match build-plan.md. Update build-workflow.js first.");
    return { stopped: "sync", blocking: sync ? sync.blocking : ["sync agent failed"], wording: sync ? sync.wording : [] };
}
if (sync.wording.length > 0) {
    log(`Sync: ${sync.wording.length} wording differences, not blocking: ${sync.wording.join(" | ")}`);
}

phase("Status");
const status = await retrying(
    `${CONTEXT}

Read .docs/plan-status.json and git log on main. Return the ids recorded as done (units, and
merged ADRs as ADR-NNN), the gate ids the founder has approved ("gates"), the gate ids whose
report was written without blocking ("reported"), the gate ids the founder rejected
("rejected"; empty lists if a key is missing), and whether the working tree is clean. Don't
change anything.`,
    { label: "status", schema: STATUS_SCHEMA, effort: "low" },
);

if (!status || !status.clean) {
    log("The working tree isn't clean, or the status couldn't be read. Stopping.");
    return { stopped: "status" };
}

const done = new Set(status.done);
const approved = new Set(status.gates);
const reported = new Set(status.reported);
const rejected = status.rejected;
if (rejected.length > 0) {
    log(`The founder rejected ${rejected.join(", ")}. Stopping until the rejection is resolved and removed from .docs/plan-status.json.`);
    return { stopped: "rejected", rejected };
}

const missingEngineAdrs = ENGINE_ADRS.filter((a) => !done.has(a));
if (missingEngineAdrs.length > 0) {
    log(`The engine ADRs aren't all recorded as merged: ${missingEngineAdrs.join(", ")}. Write and merge them outside this workflow first (build-plan.md section 7.6).`);
    return { stopped: "adrs", missing: missingEngineAdrs };
}
done.add("P0-1");

function adrsMissing(u) {
    return adrsFor(u).filter((a) => !done.has(a));
}

function currentGate() {
    for (const gate of GATES) {
        const open = UNITS.filter((u) => u.m === gate.milestone && !done.has(u.id) && !LATE.has(u.id));
        if (open.length > 0 || !(approved.has(gate.id) || reported.has(gate.id))) {
            return gate;
        }
    }
    return null;
}

function previousGateApproved(gate) {
    const index = GATES.findIndex((g) => g.id === gate.id);
    if (index === 0) {
        return true;
    }
    const previous = GATES[index - 1].id;
    return approved.has(previous) || (!BLOCKING_GATES.has(previous) && reported.has(previous));
}

// The first version is the family playtest on the slice. Units on its chain (it and everything
// it depends on, directly or not) run first (build-plan.md 7.6, decided 2026-12-28), the longest
// chain still to go first (decided by Naib, 2026-12-31).
const FIRST_VERSION = "TRN-11c2";
const FIRST = (() => {
    const chain = new Set();
    const walk = (id) => {
        if (chain.has(id)) return;
        chain.add(id);
        const u = UNITS.find((x) => x.id === id);
        if (u) u.deps.forEach(walk);
    };
    walk(FIRST_VERSION);
    return chain;
})();
// The number of units from each chain unit to FIRST_VERSION, counting both ends. A unit's
// dependents on the chain are never done before it, so this is also the chain still to go.
const CHAIN_LENGTH = (() => {
    const length = new Map();
    const measure = (id) => {
        if (!length.has(id)) {
            const after = UNITS.filter((x) => FIRST.has(x.id) && x.deps.includes(id)).map((x) => measure(x.id));
            length.set(id, 1 + Math.max(0, ...after));
        }
        return length.get(id);
    };
    FIRST.forEach(measure);
    return length;
})();
// Units outside M0 and M1 wait until FIRST_VERSION has merged, on top of their ADR gates
// (decided by Naib, 2026-12-31). Set to false to lift the hold.
const HOLD_UNTIL_FIRST_VERSION = true;
const heldForFirstVersion = (u) => HOLD_UNTIL_FIRST_VERSION && u.m !== "M0" && u.m !== "M1" && !done.has(FIRST_VERSION);
// Until FIRST_VERSION has merged, only units on its chain start, and the rest of M1 is parked,
// including units already in progress; their branches and any repair or approved args stay for
// when they resume (decided by Naib, 2027-01-01). args.pathOnly false lifts it.
const PATH_ONLY = !(args && args.pathOnly === false);
const parkedOffPath = (u) => PATH_ONLY && !FIRST.has(u.id) && !done.has(FIRST_VERSION);

function canStart(u, gate) {
    return u.m === gate.milestone && !done.has(u.id) && !BY_HAND.has(u.kind) && !HELD.has(u.id)
        && adrsMissing(u).length === 0 && !heldForFirstVersion(u) && !parkedOffPath(u);
}

// When a unit makes something the family can play, check it runs and tell the founder how to start it
// (decided by Naib, 2026-12-28): the slice on the laptop at TRN-11b, on the family devices at TRN-11c2.
const PLAYABLE = {
    "TRN-11b": "the thin slice, played on this Mac in a browser",
    "TRN-11c2": "the thin slice in family mode, played on the family devices over the home network",
};

const PLAY_SCHEMA = {
    type: "object",
    properties: {
        works: { type: "boolean" },
        start: { type: "string" },
        stop: { type: "string" },
        address: { type: "string" },
        notes: { type: "string" },
    },
    required: ["works", "start", "stop", "address", "notes"],
};

function playPrompt(u) {
    return `${u.id} is merged into main, so ${PLAYABLE[u.id]} can now be played. In the main checkout at ${REPO}, on main, start it exactly as a person would, from a clean shell, with the commands .docs/ and the unit's README give. Check it works: a typed wish becomes a game, the game plays to a win and a loss, and one edit replays${u.id === "TRN-11c2" ? "; open it on the Playwright descriptors for an iPhone, the foldable in both postures and a MacBook through the home-network address, and play one game by touch; record one session and run \`wbx sessions export\` on it" : ""}. Then stop everything you started, leaving the compose volumes. Return the exact commands to start and stop it, the address to open${u.id === "TRN-11c2" ? " on each device and how the grown-up's code is shown" : ""}, what worked, and anything that didn't. Change no files and commit nothing.`;
}

// Chain units come first, longest chain to go first; off-chain units then fill what is left,
// one per lane before a second in any lane.
function readyUnits(gate, limit = PER_BATCH) {
    const ready = UNITS.filter((u) => canStart(u, gate) && u.deps.every((d) => done.has(d)));
    const chain = ready.filter((u) => FIRST.has(u.id));
    chain.sort((a, b) => CHAIN_LENGTH.get(b.id) - CHAIN_LENGTH.get(a.id));
    const picked = chain.slice(0, limit);
    const rest = ready.filter((u) => !FIRST.has(u.id));
    const lanes = new Set(picked.map((u) => u.lane));
    for (const u of rest) {
        if (picked.length < limit && !lanes.has(u.lane)) {
            picked.push(u);
            lanes.add(u.lane);
        }
    }
    for (const u of rest) {
        if (picked.length < limit && !picked.includes(u)) {
            picked.push(u);
        }
    }
    return picked;
}

// A unit that needs Naib is logged with this prefix so a monitor can tell him; the other units
// keep running (decided by Naib, 2026-12-31).
const founderStops = [];
function founderStop(u, question) {
    founderStops.push({ unit: u.id, question });
    log(`FOUNDER STOP: ${u.id}: ${question}`);
}
function noteFounderQuestion(u, result) {
    if (result && result.founderQuestion) {
        founderStop(u, result.founderQuestion);
    }
}
function noteInterfaceChange(u, result) {
    if (result && result.interfaceChangeNeeded) {
        founderStop(u, `approve a frozen interface change: ${result.notes || "see the build agent's notes"}`);
    }
}

// When a chain unit goes to review, the next chain unit's tests may start early in a free slot
// (decided by Naib, 2026-12-31). Its build still waits for the dependency to merge, and a
// refresh pass rebases the early tests onto main and fixes them if the review changed an
// interface. The batch loop sets onReview; earlyTests maps a unit id to { dep, result }.
const earlyTests = new Map();
let onReview = () => {};

function earlyTestsPrompt(u, dep) {
    return `${testsPrompt(u)}

You are writing these tests early. ${u.id} depends on ${dep.id}, which is in review and not merged
yet. Branch from main and write the tests against main's frozen entry files, its approved
interfaces and the plan's rows for both units. You may read unit/${dep.id} to see what it adds,
but don't base on it or copy from it. Leave out a test that needs an item only unit/${dep.id}
adds to an entry file, and name it in your notes. A test that fails only because ${dep.id}'s code
isn't on main yet still fails for the right reason.`;
}

function refreshTestsPrompt(u, depId, early) {
    return `${CONTEXT}

${unitBrief(u)}

${decisionsNote([u.id])} ${cargoNote(u, false)}

You are the tests agent. This unit's tests were written early, while ${depId} was in review: they
are on unit/${u.id}, ending at ${early.testsCommit} (${early.files.join(", ")}). The early agent's
notes: ${early.notes || "none"}. ${depId} has now merged into main. Check out unit/${u.id} and
rebase it onto main, resolving any conflict on the test side only. Compare the entry files and API
snapshots on main with what the tests assume. If ${depId}'s review changed an interface, fix the
tests to match, and write any test the early agent left out, deriving every expectation from the
plan and the ADRs; add interface items the way a first tests agent would. Then run the tests and
confirm they fail for the right reason, and run ${QUICK_CHECKS}, expecting only this unit's tests
to fail. ${HEAVY_LEFT} If the pre-commit hook rejects a commit only because a test
fails on purpose, follow build-plan.md 7.1 item 2 as the first tests agent did, never --no-verify.
Before you finish, run git checkout --detach. Return the branch, the test files, whether they fail
for the right reason, and the full SHA of the branch's last commit as testsCommit.
${FOUNDER_QUESTION}${approvalNote(u)}${preflightNote(u)} ${COMMITS}`;
}

async function runUnit(u) {
    const seeded = args && args.repair && args.repair[u.id];
    if (seeded) {
        return repairUnit(u, { pass: false, problems: seeded }, "main");
    }
    let base = "main";
    if (u.kind === "spike") {
        const spike = await retrying(spikePrompt(u), {
            label: `${u.id} spike`,
            phase: u.phaseTitle || batchTitle,
            schema: SPIKE_SCHEMA,
            isolation: "worktree",
        });
        if (!spike) {
            return { unit: u, pass: false, problems: ["spike agent failed"] };
        }
    } else {
        await runPreflight(u);
        let tests = null;
        const early = earlyTests.get(u.id);
        if (early) {
            const first = await early.result;
            noteFounderQuestion(u, first);
            if (first && first.failForTheRightReason) {
                tests = await retrying(refreshTestsPrompt(u, early.dep, first), {
                    label: `${u.id} tests refresh`,
                    phase: u.phaseTitle || batchTitle,
                    schema: TESTS_SCHEMA,
                    isolation: "worktree",
                });
                noteFounderQuestion(u, tests);
            }
        }
        if (!tests || !tests.failForTheRightReason) {
            tests = await retrying(testsPrompt(u), {
                label: `${u.id} tests`,
                phase: u.phaseTitle || batchTitle,
                schema: TESTS_SCHEMA,
                isolation: "worktree",
            });
            noteFounderQuestion(u, tests);
        }
        if (!tests || !tests.failForTheRightReason) {
            return { unit: u, pass: false, problems: ["tests not ready: " + (tests ? tests.notes : "agent failed")] };
        }
        base = tests.testsCommit;
        const built = await retrying(buildPrompt(u, tests), {
            label: `${u.id} build`,
            phase: u.phaseTitle || batchTitle,
            schema: BUILD_SCHEMA,
            isolation: "worktree",
        });
        noteFounderQuestion(u, built);
        noteInterfaceChange(u, built);
        if (!built || built.interfaceChangeNeeded || !built.tiersGreen) {
            return { unit: u, pass: false, problems: ["build not green: " + (built ? built.notes : "agent failed")] };
        }
    }
    onReview(u);
    const verdict = await retrying(verifyPrompt(u, base, []), {
        label: `${u.id} verify`,
        phase: u.phaseTitle || batchTitle,
        schema: VERIFY_SCHEMA,
        isolation: "worktree",
        effort: "high",
    });
    if (!verdict) {
        return { unit: u, pass: false, problems: ["reviewer failed"] };
    }
    return repairUnit(u, verdict, base);
}

async function repairUnit(u, verdict, firstBase) {
    let base = firstBase;
    let current = verdict;
    const followUps = new Set(verdict.followUps || []);
    for (let round = 1; !current.pass && round <= REPAIR_ROUNDS; round++) {
        log(`${u.id} failed review; repair round ${round} of ${REPAIR_ROUNDS}.`);
        const testsFixed = await retrying(testsFixPrompt(u, current.problems), {
            label: `${u.id} tests fix ${round}`,
            phase: u.phaseTitle || batchTitle,
            schema: TESTS_FIX_SCHEMA,
            isolation: "worktree",
        });
        noteFounderQuestion(u, testsFixed);
        if (testsFixed && testsFixed.testsCommit) {
            base = testsFixed.testsCommit;
        }
        const fixed = await retrying(fixPrompt(u, current.problems, base), {
            label: `${u.id} fix ${round}`,
            phase: u.phaseTitle || batchTitle,
            schema: BUILD_SCHEMA,
            isolation: "worktree",
        });
        noteFounderQuestion(u, fixed);
        noteInterfaceChange(u, fixed);
        if (!fixed || fixed.interfaceChangeNeeded) {
            return { unit: u, pass: false, problems: ["repair stopped: " + (fixed ? fixed.notes : "agent failed")] };
        }
        const again = await retrying(verifyPrompt(u, base, current.problems), {
            label: `${u.id} verify ${round + 1}`,
            phase: u.phaseTitle || batchTitle,
            schema: VERIFY_SCHEMA,
            isolation: "worktree",
            effort: "high",
        });
        if (!again) {
            return { unit: u, pass: false, problems: ["reviewer failed"] };
        }
        current = again;
        (again.followUps || []).forEach((f) => followUps.add(f));
    }
    return { unit: u, pass: current.pass, problems: current.problems, criteria: current.criteria, followUps: [...followUps] };
}

let batchTitle = "Build batch";
const history = [];

for (let batch = 1; batch <= MAX_BATCHES; batch++) {
    const gate = currentGate();
    if (!gate) {
        log("Every gate is approved. The plan is complete.");
        return { complete: true, history };
    }
    if (!previousGateApproved(gate)) {
        log(`Waiting for the founder to approve the gate before ${gate.id}.`);
        return { waitingFor: "approval", history };
    }

    const open = UNITS.filter((u) => u.m === gate.milestone && !done.has(u.id) && !LATE.has(u.id));
    if (open.length === 0) {
        phase("Gate report");
        let full = await retrying(fullRunPrompt(gate, 1), { label: `${gate.id} full run`, schema: FULL_SCHEMA });
        if (full && !full.green) {
            log(`${gate.id} full run failed in ${full.failures.length} suite(s); one repair batch, then one more run.`);
            await retrying(milestoneFixPrompt(gate, full.failures, "tests"), { label: `${gate.id} tests fix`, isolation: "worktree" });
            await retrying(milestoneFixPrompt(gate, full.failures, "build"), { label: `${gate.id} fix`, isolation: "worktree" });
            const merged = await retrying(fixIntegratePrompt(gate), {
                label: `${gate.id} integrate fix`,
                schema: INTEGRATE_SCHEMA,
            });
            if (!merged || !merged.mainGreen) {
                return { stopped: "milestone fix", full, merged, history };
            }
            full = await retrying(fullRunPrompt(gate, 2), { label: `${gate.id} full run 2`, schema: FULL_SCHEMA });
        }
        if (!full || !full.green) {
            log(`${gate.id} full run is still red. Stopping before the gate report.`);
            return { stopped: "full run", full, history };
        }
        const report = await retrying(gatePrompt(gate), { label: `${gate.id} report`, schema: GATE_SCHEMA });
        if (BLOCKING_GATES.has(gate.id)) {
            log(`${gate.id} report written. Approve it in .docs/plan-status.json to continue.`);
            return { waitingFor: gate.id, report, history };
        }
        reported.add(gate.id);
        history.push({ gate: gate.id, reported: true, summary: report ? report.summary : "", openDecisions: report ? report.openDecisions : [] });
        log(`${gate.id} report written; the build continues while the founder reviews it.`);
        continue;
    }

    const units = readyUnits(gate);
    const parked = open.filter((u) => !BY_HAND.has(u.kind) && !HELD.has(u.id) && parkedOffPath(u));
    if (parked.length > 0) {
        const repairs = parked.filter((u) => args && args.repair && args.repair[u.id]).map((u) => u.id);
        log(`Parked until ${FIRST_VERSION} merges (pathOnly): ${parked.map((u) => u.id).join(", ")}.${repairs.length > 0 ? ` Their repair args are kept for when they resume: ${repairs.join(", ")}.` : ""}`);
    }
    const byHand = open.filter((u) => BY_HAND.has(u.kind));
    if (units.length === 0 && byHand.length > 0) {
        log(`Waiting for the founder to record ${byHand.map((u) => u.id).join(", ")} in .docs/plan-status.json.`);
        return { waitingFor: "founder", open: byHand.map((u) => u.id), history };
    }
    const waitingOnAdrs = open.filter(
        (u) => !BY_HAND.has(u.kind) && u.deps.every((d) => done.has(d)) && adrsMissing(u).length > 0,
    );
    const waitingOnFirst = open.filter((u) => !BY_HAND.has(u.kind) && heldForFirstVersion(u));
    if (units.length === 0 && waitingOnAdrs.length === 0 && waitingOnFirst.length > 0) {
        log(`Holding ${waitingOnFirst.map((u) => u.id).join(", ")} until ${FIRST_VERSION} merges (HOLD_UNTIL_FIRST_VERSION).`);
        return { waitingFor: FIRST_VERSION, open: waitingOnFirst.map((u) => u.id), history };
    }
    if (units.length === 0 && waitingOnAdrs.length === 0 && parked.length > 0) {
        log(`No unit on ${FIRST_VERSION}'s chain can start now, and ${parked.length} are parked until it merges. Run with pathOnly false to start them.`);
        return { waitingFor: FIRST_VERSION, parked: parked.map((u) => u.id), open: open.map((u) => u.id), history };
    }
    if (units.length === 0 && waitingOnAdrs.length > 0) {
        const adrs = [...new Set(waitingOnAdrs.flatMap(adrsMissing))];
        log(`Waiting for ADRs ${adrs.join(", ")} before ${waitingOnAdrs.map((u) => u.id).join(", ")} (build-plan.md section 7.6).`);
        return { waitingFor: "adrs", adrs, open: waitingOnAdrs.map((u) => u.id), history };
    }
    if (units.length === 0) {
        log(`No unit in ${gate.milestone} is ready, but ${open.length} are open: ${open.map((u) => u.id).join(", ")}.`);
        return { stopped: "dependencies", open: open.map((u) => u.id), history };
    }

    // Start each unit as soon as its dependencies are merged, up to PER_BATCH at once, and merge
    // each unit as soon as it passes. Merges run one at a time. A failed unit doesn't stop the
    // others; only its dependents wait. The milestone's loop ends when nothing is running and
    // nothing more can start.
    const running = new Map();
    const failed = [];
    const passedIds = [];
    let mergeQueue = Promise.resolve(true);
    let integrationProblem = null;
    const inReview = new Set();
    const startEarlyTests = () => {
        for (const depId of inReview) {
            const dep = UNITS.find((x) => x.id === depId);
            const next = UNITS.filter(
                (d) => FIRST.has(d.id) && d.kind === "build" && d.deps.includes(depId) && canStart(d, gate)
                    && !earlyTests.has(d.id) && !running.has(d.id)
                    && d.deps.every((x) => x === depId || done.has(x)),
            );
            next.sort((a, b) => CHAIN_LENGTH.get(b.id) - CHAIN_LENGTH.get(a.id));
            for (const d of next) {
                if (PER_BATCH - running.size <= 0) {
                    return;
                }
                const key = `${d.id} early tests`;
                d.phaseTitle = `${gate.milestone} ${d.id}`;
                const result = runPreflight(d).then(() => retrying(earlyTestsPrompt(d, dep), {
                    label: key,
                    phase: d.phaseTitle,
                    schema: TESTS_SCHEMA,
                    isolation: "worktree",
                })).catch(() => null);
                earlyTests.set(d.id, { dep: depId, result });
                running.set(key, result.then(() => key));
                log(`${d.id} tests started early while ${depId} is in review.`);
            }
        }
    };
    onReview = (u) => {
        if (FIRST.has(u.id)) {
            inReview.add(u.id);
            startReady();
        }
    };
    const startReady = () => {
        if (integrationProblem) {
            return;
        }
        const slots = PER_BATCH - running.size;
        if (slots <= 0) {
            return;
        }
        const candidates = readyUnits(gate, PER_BATCH + running.size).filter((u) => !running.has(u.id) && !failed.some((f) => f.unit.id === u.id));
        for (const u of candidates.slice(0, slots)) {
            u.phaseTitle = `${gate.milestone} ${u.id}`;
            const job = runUnit(u).catch(() => null).then((r) => {
                inReview.delete(u.id);
                if (!r || !r.pass) {
                    failed.push(r || { unit: u, pass: false, problems: ["unit run failed"] });
                    return;
                }
                mergeQueue = mergeQueue.then(async (ok) => {
                    if (!ok) {
                        return false;
                    }
                    const merge = await retrying(integratePrompt([u], { [u.id]: r.followUps || [] }), {
                        label: `${u.id} integrate`,
                        phase: u.phaseTitle,
                        schema: INTEGRATE_SCHEMA,
                    });
                    if (!merge || !merge.mainGreen) {
                        integrationProblem = merge || { problems: ["integration agent failed"] };
                        return false;
                    }
                    done.add(u.id);
                    passedIds.push(u.id);
                    if (PLAYABLE[u.id]) {
                        const play = await retrying(playPrompt(u), {
                            label: `${u.id} ready to play`,
                            phase: u.phaseTitle,
                            schema: PLAY_SCHEMA,
                        });
                        history.push({ playReady: u.id, what: PLAYABLE[u.id], play });
                        log(`${u.id}: ${PLAYABLE[u.id]} is ready to play. ${play ? play.start : "The check didn't return; start it by hand."}`);
                    }
                    return true;
                });
                return mergeQueue;
            });
            running.set(u.id, job.then(() => u.id));
        }
        startEarlyTests();
    };
    startReady();
    while (running.size > 0) {
        const finished = await Promise.race(running.values());
        running.delete(finished);
        startReady();
    }

    history.push({
        batch,
        milestone: gate.milestone,
        passed: passedIds,
        failed: failed.map((r) => ({ id: r.unit.id, problems: r.problems })),
        founderStops: founderStops.splice(0),
    });

    if (integrationProblem) {
        log("Integration stopped with main at the last green merge.");
        return { stopped: "integration", merge: integrationProblem, history };
    }
    if (failed.length > 0) {
        log(`Stopping: ${failed.length} unit(s) failed review after their repair rounds; every other ready unit ran and passed units are merged.`);
        return { stopped: "review", history };
    }
}

log(`Stopped after ${MAX_BATCHES} batches without reaching a gate.`);
return { stopped: "batch limit", history };
