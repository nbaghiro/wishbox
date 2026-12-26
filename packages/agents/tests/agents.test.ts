import type { TurnEvent } from "@wishbox/protocol";
import { describe, expect, it } from "vitest";
import { cassetteModel, runTurn } from "../src/index.ts";

async function events(iterable: AsyncIterable<TurnEvent>): Promise<TurnEvent[]> {
    const found: TurnEvent[] = [];
    for await (const event of iterable) {
        found.push(event);
    }
    return found;
}

describe("runTurn", () => {
    const turn = { id: "t1", gameId: "g1", text: "make it rain" };

    it("starts and finishes a turn the model answers", async () => {
        const model = cassetteModel({ "make it rain": "ok" });
        expect(await events(runTurn({ familyId: "f1" }, turn, { model }))).toEqual([
            { kind: "started", turnId: "t1" },
            { kind: "finished", turnId: "t1" },
        ]);
    });

    it("fails a turn the model can't answer", async () => {
        const model = cassetteModel({});
        const found = await events(runTurn({ familyId: "f1" }, turn, { model }));
        expect(found[0]).toEqual({ kind: "started", turnId: "t1" });
        expect(found[1]?.kind).toBe("failed");
    });
});
