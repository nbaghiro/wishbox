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
import { type Server, connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// OPS-1 (build-plan.md 5.2): `pnpm dev` brings the local stack up on the O16 ports, 8470 web,
// 8472 server, 8473 Postgres 18, 8474 and 8475 object storage, 8476 and 8477 Mailpit and 8478
// the fault proxy, and runs `apps/live` under `wrangler dev` on 8480 (6.1, monorepo.md).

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

function spawnDev(path: string): void {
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
}

async function startDev(path: string): Promise<void> {
    spawnDev(path);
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

// O16 gives apps/live port 8480 of the block 8470 to 8480, named live.wishbox in local.yaml.
const LIVE_PORT = 8480;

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

// The process's working folder, resolved, or "" once the process is gone.
function workingFolder(pid: number): string {
    try {
        const listing = execFileSync("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], {
            encoding: "utf8",
        });
        const folder = /^n(.+)$/m.exec(listing)?.[1];
        return folder === undefined ? "" : realpathSync(folder);
    } catch {
        return "";
    }
}

const live = join(root, "apps/live");

type StandIn = { path: string; undo: () => void };

// Until apps/live exists (LIV-3), a bare package stands in for it and a wrangler on PATH that
// waits stands in for the CLI, so the tests see what pnpm dev starts once the Worker lands. They
// check the command, folder and port only: running the Worker in workerd is owed at LIV-3.
function standInLive(): StandIn {
    const manifest = join(live, "package.json");
    if (existsSync(manifest)) {
        return { path: process.env["PATH"] ?? "", undo: () => undefined };
    }
    const made = existsSync(live) ? "manifest" : "folder";
    mkdirSync(live, { recursive: true });
    writeFileSync(manifest, `${JSON.stringify({ name: "@wishbox/live", private: true })}\n`);
    return {
        path: recorded("wrangler", "sleep 3600").path,
        undo: () => {
            rmSync(made === "folder" ? live : manifest, { recursive: true, force: true });
        },
    };
}

test.describe("pnpm dev runs apps/live under wrangler dev (OPS-1)", () => {
    test.describe.configure({ mode: "serial", timeout: 600_000 });

    let standIn: StandIn | undefined;

    test.beforeAll(async () => {
        standIn = standInLive();
        await startDev(standIn.path);
    });

    test.afterAll(async () => {
        await stopDev();
        standIn?.undo();
    });

    test("runs apps/live under wrangler dev on 8480, its O16 port", () => {
        const processes = descendants(dev?.pid ?? 0);
        const wrangler = processes.find((p) => /wrangler\S*\s+dev\b/.test(p.command));
        const seen = processes.map((p) => p.command).join("\n");
        expect(wrangler, `pnpm dev's processes:\n${seen}`).toBeDefined();
        expect(workingFolder(wrangler?.pid ?? 0)).toBe(realpathSync(live));
        const port = Number(/--port[=\s]+(\d+)/.exec(wrangler?.command ?? "")?.[1] ?? Number.NaN);
        expect(port).toBe(LIVE_PORT);
        expect(text("local.yaml")).toMatch(
            new RegExp(String.raw`^\s+live\.wishbox:\s*${String(LIVE_PORT)}\b`, "m"),
        );
        alive();
    });
});

// The processes pnpm dev starts, found by command and working folder so the search also sees
// the ones left behind once pnpm dev itself has gone: the web app's watch build in apps/web, the
// server from the root and wrangler dev in apps/live.
function leftovers(): { pid: number; command: string }[] {
    const folders = [root, join(root, "apps/web"), live].map((folder) =>
        existsSync(folder) ? realpathSync(folder) : folder,
    );
    return execFileSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8" })
        .split("\n")
        .map((line) => /^\s*(\d+)\s+(.*)$/.exec(line))
        .filter((match) => match !== null)
        .map((match) => ({ pid: Number(match[1]), command: match[2] ?? "" }))
        .filter((entry) =>
            /\bbuild\b.*--watch|apps\/server\/src\/main\.ts|wrangler\S*\s+dev\b|^sleep 3600$/.test(
                entry.command,
            ),
        )
        .filter((entry) => folders.includes(workingFolder(entry.pid)));
}

function answers(port: number): Promise<boolean> {
    return new Promise((done) => {
        const socket = connect(port, host);
        socket.setTimeout(3_000, () => {
            socket.destroy();
            done(false);
        });
        socket.once("error", () => {
            done(false);
        });
        socket.once("connect", () => {
            socket.destroy();
            done(true);
        });
    });
}

test.describe("pnpm dev stops what it started when 8470 is taken (OPS-1)", () => {
    test.describe.configure({ mode: "serial", timeout: 600_000 });

    let standIn: StandIn | undefined;
    let holder: Server | undefined;

    test.beforeAll(async () => {
        standIn = standInLive();
        const server = createServer((socket) => {
            socket.destroy();
        });
        holder = server;
        await new Promise<void>((done, fail) => {
            server.once("error", fail);
            server.listen(8470, host, done);
        });
        spawnDev(standIn.path);
    });

    test.afterAll(async () => {
        for (const entry of leftovers()) {
            process.kill(entry.pid, "SIGKILL");
        }
        await new Promise((done) => {
            if (holder === undefined) {
                done(undefined);
            } else {
                holder.close(done);
            }
        });
        standIn?.undo();
    });

    test("exits with an error and leaves none of its processes running", async () => {
        const deadline = Date.now() + 300_000;
        while (exited === undefined && Date.now() < deadline) {
            await new Promise((done) => setTimeout(done, 1_000));
        }
        expect(exited, `pnpm dev kept running with 8470 taken:\n${output}`).toBeDefined();
        expect(exited).not.toBe(0);
        expect(output).toContain("8470");
        await expect
            .poll(() => leftovers().map((entry) => `${String(entry.pid)} ${entry.command}`), {
                message: "pnpm dev left these running",
                timeout: 30_000,
            })
            .toEqual([]);
        await expect.poll(() => answers(8472), { timeout: 30_000 }).toBe(false);
    });
});
