import { readFileSync } from "node:fs";
import { parse } from "smol-toml";

// Run from a package folder. The break threshold is the mutation floor in budgets.toml.
const budgets = parse(readFileSync(new URL("../../budgets.toml", import.meta.url), "utf8"));
const coverage = budgets["coverage"];
const floor =
    typeof coverage === "object" && "mutation_changed" in coverage
        ? Number(coverage["mutation_changed"])
        : Number.NaN;
if (!Number.isFinite(floor)) {
    throw new Error("budgets.toml: [coverage] mutation_changed must be a number");
}
const percent = Math.round(floor * 100);

export default {
    testRunner: "vitest",
    plugins: [import.meta.resolve("@stryker-mutator/vitest-runner")],
    mutate: ["src/**/*.ts"],
    coverageAnalysis: "perTest",
    reporters: ["clear-text", "progress", "json"],
    jsonReporter: { fileName: "reports/mutation/mutation.json" },
    incrementalFile: "reports/mutation/incremental.json",
    tempDirName: ".stryker-tmp",
    inPlace: true,
    disableTypeChecks: false,
    thresholds: { high: 90, low: percent, break: percent },
};
