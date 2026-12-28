import base from "./stryker.config.js";

// For a package whose tests run its command line in a child process. The command runner passes
// the active mutant to every process through the environment, so mutants in the command line are
// tested too; per-test coverage can't see a child process, so every test runs for every mutant.
export default {
    ...base,
    testRunner: "command",
    commandRunner: { command: "vitest run --bail 1 --maxWorkers 1 --test-timeout=30000" },
    coverageAnalysis: "off",
};
