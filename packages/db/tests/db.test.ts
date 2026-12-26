import { describe, expect, it } from "vitest";
import { migrations, nextJobState } from "../src/index.ts";

describe("the job queue's states", () => {
    it("claims a queued job and settles a claimed one", () => {
        expect(nextJobState("queued", true)).toBe("claimed");
        expect(nextJobState("claimed", true)).toBe("done");
        expect(nextJobState("claimed", false)).toBe("failed");
    });

    it("keeps a settled job settled", () => {
        expect(nextJobState("done", false)).toBe("done");
        expect(nextJobState("failed", true)).toBe("failed");
    });

    it("has no migrations yet", () => {
        expect(migrations).toEqual([]);
    });
});
