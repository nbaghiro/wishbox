import { readdirSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../src/index.ts";

// The e2e framework HAR-10 builds in harness/flows (build-plan.md 5.2, 6.3): Playwright against
// the real stack from infra/compose.yaml, no route interception, and fixtures that start the stack
// and seed data. `test` and `expect` come from the package's entry file.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

// The host port infra/compose.yaml publishes for a service's container port.
function published(service: string, container: number): number {
    const lines = readFileSync(join(root, "infra/compose.yaml"), "utf8").split("\n");
    const start = lines.indexOf(`    ${service}:`);
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => /^ {0,4}\S/.test(line));
    const block = start < 0 ? "" : rest.slice(0, end < 0 ? rest.length : end).join("\n");
    const port = new RegExp(String.raw`"127\.0\.0\.1:(\d+):${String(container)}"`).exec(block)?.[1];
    if (port === undefined) {
        throw new Error(`infra/compose.yaml publishes no port for ${service}:${String(container)}`);
    }
    return Number(port);
}

function reachable(url: string): Promise<boolean> {
    const { hostname, port } = new URL(url);
    return new Promise((done) => {
        const socket = connect({ host: hostname, port: Number(port) });
        socket.setTimeout(5000);
        socket.once("connect", () => {
            socket.end();
            done(true);
        });
        socket.once("timeout", () => {
            socket.destroy();
            done(false);
        });
        socket.once("error", () => {
            done(false);
        });
    });
}

test.describe("the flows framework (HAR-10)", () => {
    test("starts the stack from infra/compose.yaml and gives each service's address", async ({
        stack,
    }) => {
        const wanted: [string, string, number][] = [
            [stack.postgres, "postgres", published("postgres", 5432)],
            [stack.storage, "storage", published("storage", 9000)],
            [stack.mailpit, "mailpit", published("mailpit", 8025)],
        ];
        for (const [url, service, port] of wanted) {
            const parsed = new URL(url);
            expect(parsed.hostname, service).toBe("127.0.0.1");
            expect(Number(parsed.port), service).toBe(port);
            expect(await reachable(url), `${service} at ${url}`).toBe(true);
        }
        expect(new URL(stack.postgres).protocol).toBe("postgres:");
    });

    test("seeds the corpus recipes by name, as the files hold them", ({ corpus }) => {
        const folder = join(root, "harness/corpus/recipes");
        const files = readdirSync(folder)
            .filter((name) => name.endsWith(".json"))
            .map((name) => name.slice(0, -".json".length))
            .sort();
        expect(corpus.names()).toEqual(files);
        for (const name of files) {
            const text = readFileSync(join(folder, `${name}.json`), "utf8");
            expect(corpus.recipe(name), name).toEqual(JSON.parse(text));
        }
        expect(() => corpus.recipe("no-such-recipe")).toThrow(/no-such-recipe/);
    });

    // 6.3: no route interception, so every flow talks to the real server.
    test("refuses to intercept a route on the page or its context", async ({ page }) => {
        await expect(page.route("**/*", (route) => route.continue())).rejects.toThrow(/intercept/i);
        await expect(page.context().route("**/*", (route) => route.continue())).rejects.toThrow(
            /intercept/i,
        );
        await expect(page.routeFromHAR(join(root, "missing.har"))).rejects.toThrow(/intercept/i);
    });

    // 6.3 holds for every page and context, including those a flow opens itself.
    test("refuses to intercept a route on a page or context the flow opens", async ({
        browser,
        context,
    }) => {
        const opened = await context.newPage();
        const own = await browser.newContext();
        const ownPage = await own.newPage();
        const direct = await browser.newPage();
        try {
            const targets = [opened, own, ownPage, direct, direct.context()];
            for (const [i, target] of targets.entries()) {
                await expect(
                    target.route("**/*", (route) => route.continue()),
                    String(i),
                ).rejects.toThrow(/intercept/i);
                await expect(
                    target.routeFromHAR(join(root, "missing.har")),
                    String(i),
                ).rejects.toThrow(/intercept/i);
                await expect(
                    target.routeWebSocket("**/*", (ws) => ws.close()),
                    String(i),
                ).rejects.toThrow(/intercept/i);
            }
        } finally {
            await direct.context().close();
            await own.close();
        }
    });
});
