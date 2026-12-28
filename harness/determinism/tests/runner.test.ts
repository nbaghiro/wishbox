import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Recipe } from "@wishbox/spec";
import { describe, expect, it } from "vitest";
import { traceJobs } from "../src/jobs.ts";

// The part of the job format that loads sim.wasm, which stays beside the launchers; the format's
// pure half is tested in @wishbox/trace-compare.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

describe("tracing the jobs the page, the Worker and the apps are sent", () => {
    const recipe = JSON.parse(
        readFileSync(join(root, "harness/corpus/recipes/skeleton.json"), "utf8"),
    ) as Recipe;

    it("answers a job that can't be traced with the run's error, not a throw", async () => {
        const run = await traceJobs(
            [{ recipe, seed: "not a seed", tape: "" }],
            "node runner logic test",
        );
        expect(run.runtime).toBe("node runner logic test");
        expect(run.results).toEqual([]);
        expect(run.error).toMatch(/SyntaxError/);
    });

    it("traces each job on a fresh instance and answers with the runtime it was given", async () => {
        const job = { recipe, seed: "7", tape: "" };
        const run = await traceJobs([job, job], "node runner logic test");
        expect(run.runtime).toBe("node runner logic test");
        expect(run.error).toBeUndefined();
        expect(run.results).toHaveLength(2);
        expect(run.results[0]).toEqual(run.results[1]);
    });
});
