export type { Exception, Violation } from "./scan.ts";
export {
    listFiles,
    parseExceptions,
    readExceptions,
    scanFile,
    scanRepo,
    scanStaged,
} from "./scan.ts";
export type { Invariant, KnownFailure, Outcome } from "./registry.ts";
export {
    checkInvariants,
    checkKnownFailures,
    parseInvariants,
    parseKnownFailures,
} from "./registry.ts";
export { driftCheck } from "./drift.ts";
export { inlineTests, protectedBuildChanges, protectedChanges, testTrailer } from "./protect.ts";
export type { CoverageGroup } from "./coverage.ts";
export { checkCoverage, coverageGroups, readCoverage } from "./coverage.ts";
