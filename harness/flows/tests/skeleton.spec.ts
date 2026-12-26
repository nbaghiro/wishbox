import { inflateSync } from "node:zlib";
import { expect, test } from "@playwright/test";

function paeth(a: number, b: number, c: number): number {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

// The number of distinct colours in an 8-bit, non-interlaced RGB or RGBA PNG, which is what
// Playwright's screenshots are.
function colours(png: Buffer): number {
    let at = 8;
    let width = 0;
    let channels = 0;
    const data: Buffer[] = [];
    while (at < png.length) {
        const length = png.readUInt32BE(at);
        const type = png.toString("latin1", at + 4, at + 8);
        const body = png.subarray(at + 8, at + 8 + length);
        if (type === "IHDR") {
            width = body.readUInt32BE(0);
            expect(body[8]).toBe(8);
            expect(body[12]).toBe(0);
            channels = body[9] === 6 ? 4 : 3;
        } else if (type === "IDAT") {
            data.push(body);
        }
        at += 12 + length;
    }
    const raw = inflateSync(Buffer.concat(data));
    const stride = width * channels;
    const rows = raw.length / (stride + 1);
    let previous = new Uint8Array(stride);
    const seen = new Set<string>();
    for (let y = 0; y < rows; y += 1) {
        const filter = raw[y * (stride + 1)] ?? 0;
        const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        const row = new Uint8Array(stride);
        for (let x = 0; x < stride; x += 1) {
            const left = x >= channels ? (row[x - channels] ?? 0) : 0;
            const up = previous[x] ?? 0;
            const corner = x >= channels ? (previous[x - channels] ?? 0) : 0;
            const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter] ?? 0;
            row[x] = ((line[x] ?? 0) + predictor) & 0xff;
        }
        for (let x = 0; x < stride; x += channels) {
            seen.add(row.subarray(x, x + channels).join(","));
        }
        previous = row;
    }
    return seen.size;
}

// P0-3's one end-to-end test (ADR 011 Tests and gates): the web app shows the skeleton game on
// the stage through sim.wasm and render.wasm, asks the server to review it, the server's
// engine-pool runs review.wasm in a worker thread, and the verdict comes back to the page. The
// skeleton game's one rule wins at the first step, so the verdict is Proved, whose card says
// "I finished it" (build-plan.md 3.6). No route is intercepted and nothing is stood in.
test("drives web, server, worker and wasm and back with no mocks", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    const review = page.waitForResponse(
        (response) => response.request().method() === "POST" && /review/.test(response.url()),
    );
    await page.goto("/");

    const stage = page.getByTestId("stage");
    await expect(stage).toBeVisible();
    const box = await stage.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(0);
    expect(box?.height ?? 0).toBeGreaterThan(0);

    const answered = await review;
    expect(answered.ok()).toBe(true);
    await expect(page.getByText("I finished it")).toBeVisible();

    expect(colours(await stage.screenshot())).toBeGreaterThan(1);
    expect(errors).toEqual([]);
});
