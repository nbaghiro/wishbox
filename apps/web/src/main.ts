/// <reference lib="dom" />
// The home page: the starter game on the stage, and the reviewer's verdict on it from the server.

import { loadRender, loadSim, Stage } from "@wishbox/engine";
import { ClaimClass, isReviewResponse, type ReviewRequest } from "@wishbox/protocol";
import type { Recipe } from "@wishbox/spec";
import starter from "./starter.json" with { type: "json" };

const SEED = 7n;
const JOIN = 1;
const STEPS_PER_FRAME = 1;

const recipe: Recipe = starter;

function element<T extends Element>(selector: string, type: new () => T): T {
    const found = document.querySelector(selector);
    if (!(found instanceof type)) {
        throw new Error(`the page has no ${selector}`);
    }
    return found;
}

async function play(canvas: HTMLCanvasElement): Promise<void> {
    const context = canvas.getContext("2d");
    if (context === null) {
        throw new Error("the stage has no 2D context");
    }
    const game = await loadSim(recipe, SEED);
    game.seatEvent(0, JOIN, 0);
    const stage = new Stage(game, await loadRender("cpu"), (pixels, width, height) => {
        context.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
    });
    stage.draw(canvas.width, canvas.height);
    const tick = (): void => {
        const result = stage.advance(STEPS_PER_FRAME, canvas.width, canvas.height);
        if (result >>> 16 === 0) {
            requestAnimationFrame(tick);
        }
    };
    requestAnimationFrame(tick);
}

async function review(verdict: HTMLElement): Promise<void> {
    const body: ReviewRequest = { recipe, seed: SEED.toString() };
    const response = await fetch("/api/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
    });
    const answer: unknown = await response.json();
    if (!response.ok || !isReviewResponse(answer)) {
        verdict.textContent = "The reviewer couldn't look at this one";
        return;
    }
    verdict.textContent = answer.claims.includes(ClaimClass.Proved)
        ? "I finished it"
        : "I couldn't finish it yet";
}

const canvas = element("[data-testid=stage]", HTMLCanvasElement);
const verdict = element("#verdict", HTMLParagraphElement);
Promise.all([play(canvas), review(verdict)]).catch((error: unknown) => {
    verdict.textContent = `Something went wrong: ${String(error)}`;
});
