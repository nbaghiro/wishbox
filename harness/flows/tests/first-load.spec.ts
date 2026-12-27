import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// P0-6 (build-plan.md 4.1): first-load bytes and time to first frame on the throttled profile,
// which stands in for the tier 3 device until P0-7's devices arrive: 6x CPU throttling and
// software raster (production-plan.md part 4 item 2). The bytes are what the page receives on
// the wire, counted by the browser, against `first_load_tier3` in budgets.toml.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

function sizeLine(name: string): number {
    const budgets = readFileSync(join(root, "budgets.toml"), "utf8");
    const section = /^\[size\][^\n]*\n([\s\S]*?)(?=^\[)/m.exec(budgets)?.[1] ?? "";
    const value = new RegExp(String.raw`^${name}\s*=\s*(\d+)`, "m").exec(section)?.[1];
    if (value === undefined) {
        throw new Error(`budgets.toml [size] has no ${name}`);
    }
    return Number(value);
}

test.use({ launchOptions: { args: ["--disable-gpu"] } });

test("loads the play page within the first-load line on the throttled profile", async ({
    page,
}, testInfo) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });

    let bytes = 0;
    const urls = new Map<string, string>();
    cdp.on("Network.responseReceived", (event) => {
        urls.set(event.requestId, event.response.url);
    });
    const fetched = new Set<string>();
    cdp.on("Network.loadingFinished", (event) => {
        bytes += event.encodedDataLength;
        const url = urls.get(event.requestId) ?? "";
        const name = /\/(sim|review|render|schema)(?:-[^/]*)?\.wasm(?:\?|$)/.exec(url)?.[1];
        if (name !== undefined) {
            fetched.add(name);
        }
    });

    const started = Date.now();
    await page.goto("/");
    await expect(page.getByTestId("stage")).toBeVisible();
    await page.waitForLoadState("networkidle");
    const firstFrameMs = Date.now() - started;
    testInfo.annotations.push({
        type: "time to first frame (ms)",
        description: String(firstFrameMs),
    });
    testInfo.annotations.push({ type: "first-load bytes", description: String(bytes) });

    expect([...fetched].sort()).toEqual(expect.arrayContaining(["render", "sim"]));
    const ceiling = sizeLine("first_load_tier3");
    expect(ceiling, "first_load_tier3 is unset").toBeGreaterThan(0);
    expect(bytes, `first load is ${String(bytes)} bytes`).toBeLessThanOrEqual(ceiling);
});
