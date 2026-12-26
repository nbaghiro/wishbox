// The play surface: steps a game at 60 Hz and paints each frame through a renderer.

import type { Renderer } from "./render.ts";
import type { Game } from "./sim.ts";

export type Paint = (pixels: Uint8Array, width: number, height: number) => void;

export class Stage {
    readonly #game: Game;
    readonly #renderer: Renderer;
    readonly #paint: Paint;

    constructor(game: Game, renderer: Renderer, paint: Paint) {
        this.#game = game;
        this.#renderer = renderer;
        this.#paint = paint;
    }

    // Runs `steps` steps and paints the frame they end on; gives the StepResult.
    advance(steps: number, width: number, height: number): number {
        const result = this.#game.step(steps);
        this.draw(width, height);
        return result;
    }

    draw(width: number, height: number): void {
        this.#renderer.frame(this.#game.frame(), 1);
        this.#paint(this.#renderer.still(width, height), width, height);
    }
}
