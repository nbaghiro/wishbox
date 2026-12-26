// The spike's one model transport (build-plan.md D27): every live call runs on the founder's
// signed-in subscriptions, Claude through `claude -p` and OpenAI through `codex exec`, never an
// API key. Claude's cost comes from `total_cost_usd`; Codex's from its token counts at list price.
// Wall-clock times measured through the CLIs include process start-up and are not representative.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

export interface Usage {
    input: number;
    cacheRead: number;
    cacheWrite: number;
    output: number;
}

export interface Answer {
    ok: boolean;
    structured: unknown;
    text: string;
    usd: number;
    usage: Usage;
    wallMs: number;
    apiMs: number;
    turns: number;
    timedOut: boolean;
    retries: number;
    error: string | undefined;
    // A subscription usage limit or a refused login; the run stops rather than retrying.
    fatal: boolean;
}

export interface ClaudeRequest {
    model: string;
    system: string;
    prompt: string;
    effort: "low" | "medium" | "high";
    schema?: Record<string, unknown>;
    // A local stdio MCP server for the unit's own tools, as a command and its arguments.
    mcp?: { command: string; args: string[] };
    maxTurns: number;
    maxUsd: number;
    deadlineMs: number;
}

export interface CodexRequest {
    model: string;
    prompt: string;
    schema: Record<string, unknown>;
    effort: "low" | "medium" | "high";
    deadlineMs: number;
}

// US$ per million tokens for the Codex judge, OpenAI's list price for gpt-6.3-astra as of
// 2026-12-26: input, cached input, output.
const CODEX_PRICE: Record<string, { input: number; cached: number; output: number }> = {
    "gpt-6.3-astra": { input: 8, cached: 0.4, output: 40 },
};

const RETRIES = 3;
const RETRY_STATUS = new Set([429, 500, 502, 503, 529]);
const FATAL =
    /usage limit|rate limit reached for|not logged in|please run \/login|invalid api key/i;

const wait = (ms: number): Promise<void> =>
    new Promise((done) => {
        setTimeout(done, ms);
    });

const empty = (): Usage => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });

// The children never see an API key, so both CLIs fall back to the signed-in subscription.
function childEnv(): NodeJS.ProcessEnv {
    const env = { ...process.env };
    delete env["ANTHROPIC_API_KEY"];
    delete env["ANTHROPIC_AUTH_TOKEN"];
    delete env["OPENAI_API_KEY"];
    delete env["CLAUDECODE"];
    return env;
}

interface Exit {
    stdout: string;
    stderr: string;
    code: number | null;
    timedOut: boolean;
    wallMs: number;
}

function exec(command: string, args: string[], cwd: string, deadlineMs: number): Promise<Exit> {
    return new Promise((done, fail) => {
        const t0 = performance.now();
        const child = spawn(command, args, {
            cwd,
            env: childEnv(),
            stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        let timedOut = false;
        child.stdout.on("data", (b: Buffer) => {
            stdout += b.toString();
        });
        child.stderr.on("data", (b: Buffer) => {
            stderr += b.toString();
        });
        const timer = setTimeout(() => {
            timedOut = true;
            child.kill("SIGTERM");
        }, deadlineMs);
        child.on("error", (e) => {
            clearTimeout(timer);
            fail(e);
        });
        child.on("close", (code) => {
            clearTimeout(timer);
            done({ stdout, stderr, code, timedOut, wallMs: performance.now() - t0 });
        });
    });
}

interface ClaudeResult {
    is_error?: boolean;
    subtype?: string;
    result?: string;
    structured_output?: unknown;
    total_cost_usd?: number;
    duration_api_ms?: number;
    num_turns?: number;
    api_error_status?: number | null;
    usage?: {
        input_tokens?: number;
        output_tokens?: number;
        cache_read_input_tokens?: number;
        cache_creation_input_tokens?: number;
    };
}

function claudeArgs(req: ClaudeRequest, dir: string): string[] {
    const args = [
        "-p",
        "--model",
        req.model,
        "--system-prompt",
        req.system,
        "--tools",
        "",
        "--strict-mcp-config",
        "--setting-sources",
        "",
        "--no-session-persistence",
        "--output-format",
        "json",
        "--effort",
        req.effort,
        "--max-turns",
        String(req.maxTurns),
        "--max-budget-usd",
        String(req.maxUsd),
    ];
    if (req.schema !== undefined) {
        args.push("--json-schema", JSON.stringify(req.schema));
    }
    if (req.mcp !== undefined) {
        const config = join(dir, "mcp.json");
        writeFileSync(
            config,
            JSON.stringify({ mcpServers: { spike: { type: "stdio", ...req.mcp } } }),
        );
        args.push("--mcp-config", config, "--allowedTools", "mcp__spike");
    }
    args.push("--", req.prompt);
    return args;
}

// One Claude call through `claude -p`. An overloaded or rate-limited reply is retried up to three
// times after a doubling pause; the time recorded is the attempt that answered.
export async function askClaude(req: ClaudeRequest): Promise<Answer> {
    const dir = mkdtempSync(join(tmpdir(), "p0-8-"));
    let usd = 0;
    try {
        for (let attempt = 0; ; attempt++) {
            const out = await exec("claude", claudeArgs(req, dir), dir, req.deadlineMs);
            let parsed: ClaudeResult | undefined;
            try {
                parsed = JSON.parse(out.stdout) as ClaudeResult;
            } catch {
                parsed = undefined;
            }
            usd += parsed?.total_cost_usd ?? 0;
            const u = parsed?.usage;
            const usage: Usage = {
                input: u?.input_tokens ?? 0,
                cacheRead: u?.cache_read_input_tokens ?? 0,
                cacheWrite: u?.cache_creation_input_tokens ?? 0,
                output: u?.output_tokens ?? 0,
            };
            const failed = out.timedOut || parsed === undefined || parsed.is_error === true;
            const reason = out.timedOut
                ? "deadline"
                : parsed === undefined
                  ? `no result (exit ${String(out.code)}): ${out.stderr.slice(0, 300)}`
                  : parsed.is_error === true
                    ? `${parsed.subtype ?? "error"}: ${(parsed.result ?? "").slice(0, 300)}`
                    : undefined;
            const status = parsed?.api_error_status ?? undefined;
            const fatal = reason !== undefined && FATAL.test(reason);
            if (
                failed &&
                !out.timedOut &&
                !fatal &&
                status !== undefined &&
                RETRY_STATUS.has(status) &&
                attempt < RETRIES
            ) {
                await wait(4000 * 2 ** attempt);
                continue;
            }
            return {
                ok: !failed,
                structured: parsed?.structured_output,
                text: parsed?.result ?? "",
                usd,
                usage,
                wallMs: out.wallMs,
                apiMs: parsed?.duration_api_ms ?? 0,
                turns: parsed?.num_turns ?? 0,
                timedOut: out.timedOut,
                retries: attempt,
                error: reason,
                fatal,
            };
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

interface CodexEvent {
    type?: string;
    item?: { type?: string; text?: string };
    usage?: {
        input_tokens?: number;
        cached_input_tokens?: number;
        output_tokens?: number;
        reasoning_output_tokens?: number;
    };
    message?: string;
}

// The most a Codex judge call is reserved at before it is sent.
export const CODEX_RESERVE_USD = 0.5;

// One Codex call through `codex exec`, read-only and ephemeral. Reasoning tokens are priced as
// output on top of the output count, so the figure errs high.
export async function askCodex(req: CodexRequest): Promise<Answer> {
    const dir = mkdtempSync(join(tmpdir(), "p0-8-"));
    const price = CODEX_PRICE[req.model];
    if (price === undefined) {
        throw new Error(`no list price for ${req.model}`);
    }
    try {
        const schema = join(dir, "schema.json");
        writeFileSync(schema, JSON.stringify(req.schema));
        const out = await exec(
            "codex",
            [
                "exec",
                "--ephemeral",
                "--skip-git-repo-check",
                "-s",
                "read-only",
                "--json",
                "--output-schema",
                schema,
                "-m",
                req.model,
                "-c",
                `model_reasoning_effort="${req.effort}"`,
                req.prompt,
            ],
            dir,
            req.deadlineMs,
        );
        const usage = empty();
        let text = "";
        let error: string | undefined;
        for (const line of out.stdout.split("\n")) {
            let e: CodexEvent;
            try {
                e = JSON.parse(line) as CodexEvent;
            } catch {
                continue;
            }
            if (e.type === "item.completed" && e.item?.type === "agent_message") {
                text = e.item.text ?? "";
            }
            if (e.type === "turn.completed" && e.usage !== undefined) {
                const cached = e.usage.cached_input_tokens ?? 0;
                usage.input += (e.usage.input_tokens ?? 0) - cached;
                usage.cacheRead += cached;
                usage.output +=
                    (e.usage.output_tokens ?? 0) + (e.usage.reasoning_output_tokens ?? 0);
            }
            if (e.type === "error" || e.type === "turn.failed") {
                error = e.message ?? line.slice(0, 300);
            }
        }
        const usd =
            (usage.input * price.input +
                usage.cacheRead * price.cached +
                usage.output * price.output) /
            1e6;
        let structured: unknown;
        try {
            structured = JSON.parse(text);
        } catch {
            structured = undefined;
        }
        const ok = !out.timedOut && error === undefined && structured !== undefined;
        return {
            ok,
            structured,
            text,
            usd,
            usage,
            wallMs: out.wallMs,
            apiMs: 0,
            turns: 1,
            timedOut: out.timedOut,
            retries: 0,
            error: out.timedOut ? "deadline" : error,
            fatal: error !== undefined && FATAL.test(error),
        };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
