// render.wasm: frames in, pixels out, on the CPU backend or WebGL2 meshes.

import { Instance } from "./wasm.ts";

export type Backend = "cpu" | "webgl2";

export class Renderer {
    readonly #wasm: Instance;

    constructor(wasm: Instance) {
        this.#wasm = wasm;
    }

    // Takes a frame from `Game.frame()`; `alpha` blends from the previous frame, 0 to 1.
    frame(frame: Uint8Array, alpha: number): number {
        this.#wasm.write(this.#wasm.call("render_in_ptr", frame.length), frame);
        const milli = Math.round(Math.min(Math.max(alpha, 0), 1) * 1000);
        return this.#wasm.call("render_frame", milli);
    }

    // The current frame drawn as RGBA pixels, `width` by `height`.
    still(width: number, height: number): Uint8Array {
        const length = this.#wasm.call("render_still", width, height);
        return this.#wasm.read(this.#wasm.call("render_out_ptr"), length);
    }

    // The thing under a pixel, or 0xFFFFFFFF for none.
    pick(x: number, y: number, width: number, height: number): number {
        return this.#wasm.call("render_pick", x, y, width, height);
    }
}

export async function loadRender(backend: Backend): Promise<Renderer> {
    const wasm = await Instance.create("render");
    wasm.call("render_new", backend === "cpu" ? 1 : 2);
    return new Renderer(wasm);
}
