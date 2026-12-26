// Solid components and tokens for the Wishbox app.

import { createSignal } from "solid-js";

export const tokens = {
    radius: 12,
    gap: 8,
    focusRing: 3,
} as const;

export interface Toggle {
    on(): boolean;
    flip(): void;
}

export function createToggle(initial: boolean): Toggle {
    const [on, setOn] = createSignal(initial);
    return { on, flip: () => setOn((v) => !v) };
}
