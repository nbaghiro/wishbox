import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve, type Running } from "../src/app.ts";

const here = dirname(fileURLToPath(import.meta.url));
const recipe: unknown = JSON.parse(
    readFileSync(resolve(here, "../../../harness/corpus/recipes/skeleton-win.json"), "utf8"),
);

let running: Running;
let base: string;

beforeAll(async () => {
    const web = mkdtempSync(join(tmpdir(), "wishbox-web-"));
    writeFileSync(join(web, "index.html"), "<p>home</p>");
    writeFileSync(join(web, "app.js"), "export {};");
    running = await serve(0, web, 1);
    base = `http://127.0.0.1:${String(running.port)}`;
});

afterAll(async () => {
    await running.close();
});

function post(body: string): Promise<Response> {
    return fetch(`${base}/api/review`, { method: "POST", body });
}

describe("the server's api role", () => {
    it("reviews the one-step win through review.wasm in a worker and gives Proved", async () => {
        const response = await post(JSON.stringify({ recipe, seed: "7" }));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ claims: [1] });
    });

    it("refuses a body that isn't a review request", async () => {
        expect((await post("{")).status).toBe(400);
        expect((await post(JSON.stringify({ recipe, seed: "x" }))).status).toBe(400);
        expect((await post("x".repeat((1 << 20) + 1))).status).toBe(413);
    });

    it("gives a 500 when the review fails", async () => {
        const response = await post(JSON.stringify({ recipe: { format: "nope" }, seed: "7" }));
        expect(response.status).toBe(500);
    });
});

describe("the web app's files", () => {
    it("serves the home page and files by type, and 404s the rest", async () => {
        const home = await fetch(`${base}/`);
        expect(home.headers.get("content-type")).toContain("text/html");
        expect(await home.text()).toBe("<p>home</p>");
        const script = await fetch(`${base}/app.js?v=1`);
        expect(script.headers.get("content-type")).toBe("text/javascript");
        expect((await fetch(`${base}/missing.txt`)).status).toBe(404);
        expect((await fetch(`${base}/..%2f..%2fetc%2fpasswd`)).status).toBe(404);
    });

    it("refuses a raw path out of the web folder", async () => {
        const status = await new Promise<number | undefined>((done, fail) => {
            const req = request(`${base}/`, { path: "/../../etc/hosts" }, (res) => {
                res.resume();
                done(res.statusCode);
            });
            req.on("error", fail);
            req.end();
        });
        expect(status).toBe(404);
    });
});
