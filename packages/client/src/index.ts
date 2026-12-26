// Session state for the builder and play: stores and actions, no DOM and no business rules.

export interface SessionDeps {
    readonly now: () => number;
}

export interface SessionState {
    readonly gameId: string | undefined;
    readonly playing: boolean;
    readonly startedAt: number | undefined;
}

export interface Session {
    state(): SessionState;
    subscribe(listener: (state: SessionState) => void): () => void;
    open(gameId: string): void;
    play(): void;
    stop(): void;
}

export function createSession(deps: SessionDeps): Session {
    let state: SessionState = { gameId: undefined, playing: false, startedAt: undefined };
    const listeners = new Set<(state: SessionState) => void>();
    const set = (next: SessionState): void => {
        state = next;
        for (const listener of listeners) {
            listener(state);
        }
    };
    return {
        state: () => state,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        open(gameId) {
            set({ gameId, playing: false, startedAt: undefined });
        },
        play() {
            if (state.gameId !== undefined) {
                set({ ...state, playing: true, startedAt: deps.now() });
            }
        },
        stop() {
            set({ ...state, playing: false, startedAt: undefined });
        },
    };
}
