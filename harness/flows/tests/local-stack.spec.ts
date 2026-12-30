import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// OPS-1 (build-plan.md 5.2): `pnpm dev` brings the local stack up on the O16 ports, 8470 web,
// 8472 server, 8473 Postgres 18, 8474 and 8475 object storage, 8476 and 8477 Mailpit and 8478
// the fault proxy, and runs `apps/live` under `wrangler dev` (6.1, monorepo.md).

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const host = "127.0.0.1";

function text(path: string): string {
    return readFileSync(join(root, path), "utf8");
}

let dev: ChildProcess | undefined;
let output = "";
let exited: number | null | undefined;

function alive(): void {
    if (exited !== undefined) {
        throw new Error(
            `pnpm dev exited with ${String(exited)} before the stack was up:\n${output}`,
        );
    }
}

type Recorded = { path: string; calls: () => string[] };

// A folder put first on pnpm dev's PATH with one command in it, which appends its arguments to
// a log and then runs the given shell body.
function recorded(command: string, body: string): Recorded {
    const bin = mkdtempSync(join(tmpdir(), "wishbox-ops1-"));
    const log = join(bin, `${command}.log`);
    writeFileSync(log, "");
    writeFileSync(join(bin, command), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n${body}\n`);
    chmodSync(join(bin, command), 0o755);
    return {
        path: `${bin}${delimiter}${process.env["PATH"] ?? ""}`,
        calls: () =>
            readFileSync(log, "utf8")
                .split("\n")
                .filter((line) => line.length > 0),
    };
}

function realCommand(command: string): string {
    return execFileSync("sh", ["-c", `command -v ${command}`], { encoding: "utf8" }).trim();
}

async function startDev(path: string): Promise<void> {
    output = "";
    exited = undefined;
    const child = spawn("pnpm", ["run", "dev"], {
        cwd: root,
        detached: true,
        stdio: "pipe",
        env: { ...process.env, PATH: path },
    });
    child.stdout.on("data", (data: Buffer) => {
        output += data.toString("utf8");
    });
    child.stderr.on("data", (data: Buffer) => {
        output += data.toString("utf8");
    });
    child.once("exit", (code) => {
        exited = code;
    });
    dev = child;
    await until("the web app on 8470", async () => {
        const response = await fetch(`http://${host}:8470/`);
        if (!response.ok) {
            throw new Error(`8470 answered ${String(response.status)}`);
        }
    });
}

async function stopDev(): Promise<void> {
    const child = dev;
    if (child?.pid === undefined || exited !== undefined) {
        return;
    }
    const gone = new Promise((done) => child.once("exit", done));
    process.kill(-child.pid, "SIGTERM");
    await gone;
}

async function until<T>(what: string, probe: () => Promise<T>, ms = 300_000): Promise<T> {
    const deadline = Date.now() + ms;
    let last: unknown;
    while (Date.now() < deadline) {
        alive();
        try {
            return await probe();
        } catch (error) {
            last = error;
        }
        await new Promise((done) => setTimeout(done, 1_000));
    }
    throw new Error(`${what} didn't come up within ${String(ms)} ms: ${String(last)}\n${output}`);
}

// Postgres answers an SSLRequest with one byte, S or N, before any authentication.
function postgresAnswer(port: number): Promise<string> {
    return new Promise((done, fail) => {
        const socket = connect(port, host);
        socket.setTimeout(3_000, () => {
            socket.destroy(new Error("timed out"));
        });
        socket.once("error", fail);
        socket.once("connect", () => {
            socket.write(Buffer.from([0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f]));
        });
        socket.once("data", (data) => {
            socket.destroy();
            done(data.toString("latin1", 0, 1));
        });
    });
}

// One SMTP session that sends a message, waiting for each reply code before the next command.
function sendMail(port: number, from: string, to: string, subject: string): Promise<string[]> {
    const steps: { send: string | null; expect: string }[] = [
        { send: null, expect: "220" },
        { send: "EHLO wishbox.localhost", expect: "250" },
        { send: `MAIL FROM:<${from}>`, expect: "250" },
        { send: `RCPT TO:<${to}>`, expect: "250" },
        { send: "DATA", expect: "354" },
        {
            send: [`From: <${from}>`, `To: <${to}>`, `Subject: ${subject}`, "", "OPS-1", "."].join(
                "\r\n",
            ),
            expect: "250",
        },
        { send: "QUIT", expect: "221" },
    ];
    return new Promise((done, fail) => {
        const socket = connect(port, host);
        const replies: string[] = [];
        let buffer = "";
        let step = 0;
        socket.setTimeout(5_000, () => {
            socket.destroy(new Error(`timed out after ${replies.join(" | ")}`));
        });
        socket.once("error", fail);
        socket.on("data", (data) => {
            buffer += data.toString("utf8");
            const lines = buffer.split("\r\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) {
                if (/^\d{3}-/.test(line)) {
                    continue;
                }
                replies.push(line);
                const want = steps[step];
                if (want === undefined || !line.startsWith(want.expect)) {
                    socket.destroy();
                    fail(new Error(`unexpected SMTP reply: ${replies.join(" | ")}`));
                    return;
                }
                step += 1;
                const next = steps[step];
                if (next === undefined) {
                    socket.end();
                    done(replies);
                    return;
                }
                if (next.send !== null) {
                    socket.write(`${next.send}\r\n`);
                }
            }
        });
    });
}

function sha256(data: string | Buffer): string {
    return createHash("sha256").update(data).digest("hex");
}

function hmac(key: string | Buffer, data: string): Buffer {
    return createHmac("sha256", key).update(data).digest();
}

// The storage credentials the local stack sets in infra/compose.yaml.
function storageKeys(): { access: string; secret: string } {
    const compose = text("infra/compose.yaml");
    const access = /^\s+\w*ACCESS_KEY\w*:\s*"?([^"\s]+)"?\s*$/m.exec(compose)?.[1];
    const secret = /^\s+\w*SECRET_KEY\w*:\s*"?([^"\s]+)"?\s*$/m.exec(compose)?.[1];
    if (access === undefined || secret === undefined) {
        throw new Error("infra/compose.yaml sets no storage access and secret key");
    }
    return { access, secret };
}

// An S3 request on the object storage port, signed with AWS Signature Version 4.
async function s3(method: string, path: string, body = ""): Promise<Response> {
    const { access, secret } = storageKeys();
    const stamp = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const day = stamp.slice(0, 8);
    const region = "us-east-1";
    const payload = sha256(body);
    const authority = `${host}:8474`;
    const signed = "host;x-amz-content-sha256;x-amz-date";
    const headers = `host:${authority}\nx-amz-content-sha256:${payload}\nx-amz-date:${stamp}\n`;
    const canonical = [method, path, "", headers, signed, payload].join("\n");
    const scope = `${day}/${region}/s3/aws4_request`;
    const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(canonical)].join("\n");
    const key = ["s3", "aws4_request"].reduce(
        (k, part) => hmac(k, part),
        hmac(hmac(`AWS4${secret}`, day), region),
    );
    const signature = hmac(key, toSign).toString("hex");
    return fetch(`http://${authority}${path}`, {
        method,
        ...(method === "PUT" && body.length > 0 ? { body } : {}),
        headers: {
            "x-amz-date": stamp,
            "x-amz-content-sha256": payload,
            authorization: `AWS4-HMAC-SHA256 Credential=${access}/${scope}, SignedHeaders=${signed}, Signature=${signature}`,
        },
    });
}

test.describe("pnpm dev brings the local stack up on the O16 ports (OPS-1)", () => {
    test.describe.configure({ mode: "serial", timeout: 600_000 });

    // docker is recorded on its way to the real binary, because the containers may already be up
    // and a running stack alone doesn't show that pnpm dev started it.
    let docker: Recorded | undefined;

    test.beforeAll(async () => {
        docker = recorded("docker", `exec '${realCommand("docker")}' "$@"`);
        await startDev(docker.path);
    });

    test.afterAll(async () => {
        await stopDev();
    });

    test("serves Postgres 18 on 8473", async () => {
        const answer = await until("Postgres on 8473", () => postgresAnswer(8473));
        expect(["S", "N"]).toContain(answer);
        const version = execFileSync(
            "docker",
            [
                "compose",
                "-f",
                "infra/compose.yaml",
                "exec",
                "-T",
                "postgres",
                "psql",
                "-U",
                "wishbox",
                "-d",
                "wishbox",
                "-tAc",
                "show server_version",
            ],
            { cwd: root, encoding: "utf8" },
        ).trim();
        expect(version).toMatch(/^18\./);
        alive();
    });

    test("serves S3 object storage on 8474 and its second port on 8475", async () => {
        const anonymous = await until("object storage on 8474", () =>
            fetch(`http://${host}:8474/`),
        );
        expect(anonymous.status).toBe(403);
        expect(await anonymous.text()).toMatch(/<Error>[\s\S]*<Code>\w+<\/Code>/);

        const bucket = `ops1-${randomUUID()}`;
        const object = `/${bucket}/hello.txt`;
        expect((await s3("PUT", `/${bucket}`)).status).toBe(200);
        expect((await s3("PUT", object, "a wish")).status).toBe(200);
        const read = await s3("GET", object);
        expect(read.status).toBe(200);
        expect(await read.text()).toBe("a wish");
        expect((await s3("DELETE", object)).status).toBe(204);
        expect((await s3("DELETE", `/${bucket}`)).status).toBe(204);

        const panel = await until("object storage on 8475", () => fetch(`http://${host}:8475/`));
        expect(panel.status).toBeLessThan(500);
        alive();
    });

    test("catches mail on 8476 and shows it through Mailpit on 8477", async () => {
        const subject = `OPS-1 ${randomUUID()}`;
        const replies = await until("Mailpit SMTP on 8476", () =>
            sendMail(8476, "grown-up@wishbox.localhost", "family@wishbox.localhost", subject),
        );
        expect(replies[0]).toMatch(/^220 /);
        type Listing = { messages: { ID: string; Subject: string }[] };
        const found = await until("the message in Mailpit on 8477", async () => {
            const response = await fetch(`http://${host}:8477/api/v1/messages`);
            const listing = (await response.json()) as Listing;
            const message = listing.messages.find((m) => m.Subject === subject);
            if (message === undefined) {
                throw new Error("not yet delivered");
            }
            return message;
        });
        expect(found.Subject).toBe(subject);
        const removed = await fetch(`http://${host}:8477/api/v1/messages`, {
            method: "DELETE",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ IDs: [found.ID] }),
        });
        expect(removed.ok).toBe(true);
        alive();
    });

    test("runs the fault proxy's API on 8478", async () => {
        const version = await until("the fault proxy on 8478", async () => {
            const response = await fetch(`http://${host}:8478/version`);
            return (await response.json()) as { version?: string };
        });
        expect(version.version ?? "").toMatch(/^\d+\.\d+\.\d+/);
        const proxies = await fetch(`http://${host}:8478/proxies`);
        expect(proxies.ok).toBe(true);
        expect(typeof (await proxies.json())).toBe("object");
        alive();
    });

    test("serves the web app on 8470 and the server on 8472", async ({ page }) => {
        const server = await until("the server on 8472", () => fetch(`http://${host}:8472/`));
        expect(server.status).toBeLessThan(500);

        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        const answered = page.waitForResponse(
            (response) => response.request().method() === "POST" && /review/.test(response.url()),
            { timeout: 120_000 },
        );
        await page.goto(`http://${host}:8470/`);
        await expect(page.getByTestId("stage")).toBeVisible();
        expect((await answered).ok()).toBe(true);
        expect(errors).toEqual([]);
        alive();
    });

    test("brings the compose stack up itself", () => {
        const calls = docker?.calls() ?? [];
        const up = calls.find((call) => /\bcompose\b.*\bup\b/.test(call));
        expect(up, `pnpm dev ran docker with:\n${calls.join("\n")}`).toBeDefined();
        expect(up).toContain("infra/compose.yaml");
        alive();
    });
});

// O16 gives the stack the block 8470 to 8479 and names each port in local.yaml. pnpm dev's own
// services hold 8470 and 8472 to 8478.
const BLOCK = { from: 8470, to: 8479 };
const TAKEN = [8470, 8472, 8473, 8474, 8475, 8476, 8477, 8478];

// Every process below pnpm dev, by pid, with its command line. pnpm runs each script in a
// process group of its own, so this follows parent pids.
function descendants(top: number): { pid: number; command: string }[] {
    const table = execFileSync("ps", ["-A", "-o", "pid=,ppid=,command="], { encoding: "utf8" })
        .split("\n")
        .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
        .filter((match) => match !== null)
        .map((match) => ({
            pid: Number(match[1]),
            parent: Number(match[2]),
            command: match[3] ?? "",
        }));
    const found: { pid: number; command: string }[] = [];
    const parents = [top];
    for (let parent = parents.pop(); parent !== undefined; parent = parents.pop()) {
        for (const row of table.filter((entry) => entry.parent === parent)) {
            found.push({ pid: row.pid, command: row.command });
            parents.push(row.pid);
        }
    }
    return found;
}

function workingFolder(pid: number): string {
    const listing = execFileSync("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], {
        encoding: "utf8",
    });
    return /^n(.+)$/m.exec(listing)?.[1] ?? "";
}

test.describe("pnpm dev runs apps/live under wrangler dev (OPS-1)", () => {
    test.describe.configure({ mode: "serial", timeout: 600_000 });

    const live = join(root, "apps/live");
    const manifest = join(live, "package.json");
    let made: "folder" | "manifest" | undefined;

    // Until apps/live exists, a bare package stands in for it and a wrangler on PATH that waits
    // stands in for the CLI, so the test sees what pnpm dev starts once the Worker lands.
    test.beforeAll(async () => {
        let path = process.env["PATH"] ?? "";
        if (!existsSync(manifest)) {
            made = existsSync(live) ? "manifest" : "folder";
            mkdirSync(live, { recursive: true });
            writeFileSync(
                manifest,
                `${JSON.stringify({ name: "@wishbox/live", private: true })}\n`,
            );
            path = recorded("wrangler", "sleep 3600").path;
        }
        await startDev(path);
    });

    test.afterAll(async () => {
        await stopDev();
        if (made === "folder") {
            rmSync(live, { recursive: true, force: true });
        } else if (made === "manifest") {
            rmSync(manifest, { force: true });
        }
    });

    test("runs apps/live under wrangler dev on a free port of the O16 block", () => {
        const processes = descendants(dev?.pid ?? 0);
        const wrangler = processes.find((p) => /wrangler\S*\s+dev\b/.test(p.command));
        const seen = processes.map((p) => p.command).join("\n");
        expect(wrangler, `pnpm dev's processes:\n${seen}`).toBeDefined();
        expect(realpathSync(workingFolder(wrangler?.pid ?? 0))).toBe(realpathSync(live));
        const port = Number(/--port[=\s]+(\d+)/.exec(wrangler?.command ?? "")?.[1] ?? Number.NaN);
        expect(port).toBeGreaterThanOrEqual(BLOCK.from);
        expect(port).toBeLessThanOrEqual(BLOCK.to);
        expect(TAKEN).not.toContain(port);
        expect(text("local.yaml")).toMatch(
            new RegExp(String.raw`^\s+[\w.-]+:\s*${String(port)}\b`, "m"),
        );
        alive();
    });
});
