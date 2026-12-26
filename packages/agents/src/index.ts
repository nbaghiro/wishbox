// One turn, model side: the model client and the turn runner.

import type { Turn, TurnEvent } from "@wishbox/protocol";

export interface ModelClient {
    complete(prompt: string): Promise<string>;
}

// A model client that replays recorded replies by prompt, for tests and offline runs.
export function cassetteModel(replies: Readonly<Record<string, string>>): ModelClient {
    return {
        complete(prompt) {
            const reply = replies[prompt];
            return reply === undefined
                ? Promise.reject(
                      new Error(`the cassette has no reply for ${JSON.stringify(prompt)}`),
                  )
                : Promise.resolve(reply);
        },
    };
}

export interface TurnContext {
    readonly familyId: string;
}

export interface TurnDeps {
    readonly model: ModelClient;
}

export async function* runTurn(
    _ctx: TurnContext,
    turn: Turn,
    deps: TurnDeps,
): AsyncIterable<TurnEvent> {
    yield { kind: "started", turnId: turn.id };
    try {
        await deps.model.complete(turn.text);
        yield { kind: "finished", turnId: turn.id };
    } catch (error) {
        yield {
            kind: "failed",
            turnId: turn.id,
            error: { code: "model", message: String(error) },
        };
    }
}
