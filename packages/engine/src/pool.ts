// The server's engine pool: review.wasm instances in worker threads, one job at a time each.

import type { Recipe } from "@wishbox/spec";
import type { Worker } from "node:worker_threads";

export interface ReviewJob {
    readonly recipe: Recipe;
    readonly seed: bigint;
    readonly config: Uint8Array;
}

export interface JobMessage extends ReviewJob {
    readonly id: number;
}

export type ResultMessage =
    | { readonly id: number; readonly output: Uint8Array }
    | { readonly id: number; readonly error: string };

interface Waiting {
    resolve(output: Uint8Array): void;
    reject(error: Error): void;
}

export class EnginePool {
    readonly #size: number;
    #workers: Promise<Worker[]> | undefined;
    #next = 0;
    #jobs = 0;
    readonly #waiting = new Map<number, Waiting>();

    constructor(size: number) {
        if (!Number.isInteger(size) || size < 1) {
            throw new Error("an engine pool needs at least one worker");
        }
        this.#size = size;
    }

    async #start(): Promise<Worker[]> {
        const { Worker } = await import("node:worker_threads");
        const workers: Worker[] = [];
        for (let n = 0; n < this.#size; n += 1) {
            const worker = new Worker(new URL("./worker.ts", import.meta.url));
            worker.on("message", (message: ResultMessage) => {
                this.#settle(message);
            });
            worker.on("error", (error: Error) => {
                for (const waiting of this.#waiting.values()) {
                    waiting.reject(error);
                }
                this.#waiting.clear();
            });
            worker.unref();
            workers.push(worker);
        }
        return workers;
    }

    #settle(message: ResultMessage): void {
        const waiting = this.#waiting.get(message.id);
        this.#waiting.delete(message.id);
        if ("output" in message) {
            waiting?.resolve(message.output);
        } else {
            waiting?.reject(new Error(message.error));
        }
    }

    // Reviews a recipe and gives the ReviewOut bytes (spec/abi-v1.md 12.4).
    async review(job: ReviewJob): Promise<Uint8Array> {
        this.#workers ??= this.#start();
        const workers = await this.#workers;
        const worker = workers[this.#next % workers.length];
        this.#next += 1;
        if (worker === undefined) {
            throw new Error("the engine pool has no workers");
        }
        this.#jobs += 1;
        const id = this.#jobs;
        const message: JobMessage = { id, ...job };
        return new Promise((resolve, reject) => {
            this.#waiting.set(id, { resolve, reject });
            worker.postMessage(message);
        });
    }

    async close(): Promise<void> {
        const workers = this.#workers === undefined ? [] : await this.#workers;
        this.#workers = undefined;
        await Promise.all(workers.map((w) => w.terminate()));
    }
}
