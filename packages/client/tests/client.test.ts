import { describe, expect, it } from "vitest";
import { createSession, type SessionState } from "../src/index.ts";

describe("createSession", () => {
    it("opens a game, plays and stops, telling each listener", () => {
        let clock = 100;
        const session = createSession({ now: () => clock });
        const seen: SessionState[] = [];
        const unsubscribe = session.subscribe((state) => seen.push(state));

        session.play();
        expect(session.state().playing).toBe(false);

        session.open("g1");
        clock = 250;
        session.play();
        expect(session.state()).toEqual({ gameId: "g1", playing: true, startedAt: 250 });

        session.stop();
        expect(session.state()).toEqual({ gameId: "g1", playing: false, startedAt: undefined });
        expect(seen).toHaveLength(3);

        unsubscribe();
        session.open("g2");
        expect(seen).toHaveLength(3);
    });
});
