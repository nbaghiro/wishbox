// @wishbox/flows: the e2e framework (build-plan.md 5.2 HAR-10, 6.3). Flows run against the real
// stack from infra/compose.yaml, never intercept a route, and take the stack and the corpus as
// fixtures.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, type Browser, type BrowserContext, type Page } from "@playwright/test";
import type { Recipe } from "@wishbox/spec";

export { expect } from "@playwright/test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export interface Stack {
    readonly postgres: string;
    readonly storage: string;
    readonly mailpit: string;
}

export interface Corpus {
    names(): string[];
    recipe(name: string): Recipe;
}

function docker(file: string, args: string[]): string {
    return execFileSync("docker", ["compose", "-f", file, ...args], {
        cwd: root,
        encoding: "utf8",
    }).trim();
}

// The host address compose publishes for a service's container port.
function address(file: string, service: string, port: number): string {
    const published = docker(file, ["port", service, String(port)]).split("\n")[0] ?? "";
    const at = published.lastIndexOf(":");
    if (at < 0) {
        throw new Error(`${file} publishes no port for ${service}:${String(port)}`);
    }
    return `127.0.0.1:${published.slice(at + 1)}`;
}

function listening(host: string): Promise<boolean> {
    const { hostname, port } = new URL(`tcp://${host}`);
    return new Promise((done) => {
        const socket = connect({ host: hostname, port: Number(port) });
        socket.setTimeout(1000);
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

async function ready(hosts: string[]): Promise<void> {
    const deadline = Date.now() + 120_000;
    for (const host of hosts) {
        while (!(await listening(host))) {
            if (Date.now() > deadline) {
                throw new Error(`the stack's ${host} never started listening`);
            }
            await new Promise((done) => setTimeout(done, 500));
        }
    }
}

async function startStack(file: string): Promise<Stack> {
    docker(file, ["up", "-d", "--wait", "postgres", "storage", "mailpit"]);
    const postgres = address(file, "postgres", 5432);
    const storage = address(file, "storage", 9000);
    const mailpit = address(file, "mailpit", 8025);
    await ready([postgres, storage, mailpit]);
    return {
        postgres: `postgres://wishbox:wishbox@${postgres}/wishbox`,
        storage: `http://${storage}`,
        mailpit: `http://${mailpit}`,
    };
}

function readCorpus(folder: string): Corpus {
    const names = readdirSync(folder)
        .filter((name) => name.endsWith(".json"))
        .map((name) => name.slice(0, -".json".length))
        .sort();
    const recipes = new Map<string, string>(
        names.map((name) => [name, readFileSync(join(folder, `${name}.json`), "utf8")]),
    );
    return {
        names: () => [...names],
        recipe: (name) => {
            const text = recipes.get(name);
            if (text === undefined) {
                throw new Error(`${folder} holds no recipe ${name}`);
            }
            return JSON.parse(text) as Recipe;
        },
    };
}

// 6.3: every flow talks to the real server, so route interception is refused on every page and
// context, including those a flow opens itself.
function refuseRoutes(target: Page | BrowserContext): void {
    const refused = (): Promise<never> =>
        Promise.reject(new Error("flows can't intercept routes: they run on the real stack"));
    Object.assign(target, { route: refused, routeFromHAR: refused, routeWebSocket: refused });
}

function refuseInContext(context: BrowserContext): BrowserContext {
    refuseRoutes(context);
    for (const page of context.pages()) {
        refuseRoutes(page);
    }
    context.on("page", refuseRoutes);
    const newPage = context.newPage.bind(context);
    Object.assign(context, {
        newPage: async (): Promise<Page> => {
            const page = await newPage();
            refuseRoutes(page);
            return page;
        },
    });
    return context;
}

function refuseInBrowser(browser: Browser): Browser {
    const newContext = browser.newContext.bind(browser);
    const newPage = browser.newPage.bind(browser);
    Object.assign(browser, {
        newContext: async (
            ...options: Parameters<Browser["newContext"]>
        ): Promise<BrowserContext> => refuseInContext(await newContext(...options)),
        newPage: async (...options: Parameters<Browser["newPage"]>): Promise<Page> => {
            const page = await newPage(...options);
            refuseInContext(page.context());
            refuseRoutes(page);
            return page;
        },
    });
    return browser;
}

interface Options {
    composeFile: string;
    corpusFolder: string;
}

export const test = base.extend<{ corpus: Corpus }, Options & { stack: Stack }>({
    composeFile: [join(root, "infra/compose.yaml"), { option: true, scope: "worker" }],
    corpusFolder: [join(root, "harness/corpus/recipes"), { option: true, scope: "worker" }],
    stack: [
        async ({ composeFile }, use) => {
            await use(await startStack(composeFile));
        },
        { scope: "worker", timeout: 600_000 },
    ],
    corpus: async ({ corpusFolder }, use) => {
        await use(readCorpus(corpusFolder));
    },
    browser: [
        async ({ browser }, use) => {
            await use(refuseInBrowser(browser));
        },
        { scope: "worker" },
    ],
    context: async ({ context }, use) => {
        await use(refuseInContext(context));
    },
    page: async ({ page }, use) => {
        refuseRoutes(page);
        await use(page);
    },
});
