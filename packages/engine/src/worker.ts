// One engine-pool worker thread: runs each review job to the end and posts the output back.

import { parentPort } from "node:worker_threads";
import type { JobMessage, ResultMessage } from "./pool.ts";
import { loadReview } from "./sim.ts";

const POLL_UNITS = 10_000;
const RUNNING = 1;

async function run(job: JobMessage): Promise<ResultMessage> {
    const reviewer = await loadReview(job.recipe, job.seed);
    const begun = (await reviewer.begin(job.config)) & 0xffff;
    if (begun !== 0) {
        return { id: job.id, error: `review_begin gave status 0x${begun.toString(16)}` };
    }
    let state = RUNNING;
    while (state === RUNNING) {
        state = (await reviewer.poll(POLL_UNITS)) & 0xff;
    }
    return { id: job.id, output: await reviewer.output() };
}

parentPort?.on("message", (job: JobMessage) => {
    run(job)
        .then((result) => parentPort?.postMessage(result))
        .catch((error: unknown) => {
            parentPort?.postMessage({ id: job.id, error: String(error) });
        });
});
