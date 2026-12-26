// A minimal stdio MCP server, enough for `claude -p --mcp-config` to list and call the version 2
// loop's tools: newline-delimited JSON-RPC with initialize, tools/list, tools/call and ping.

import { createInterface } from "node:readline";

export interface ToolDef {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
}

export interface ToolReply {
    text: string;
    isError: boolean;
    // A PNG sent beside the text, base64.
    png?: string;
}

interface Request {
    jsonrpc: "2.0";
    id?: number | string;
    method: string;
    params?: Record<string, unknown>;
}

function send(message: Record<string, unknown>): void {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
}

export async function serve(
    tools: ToolDef[],
    call: (name: string, input: Record<string, unknown>) => ToolReply | Promise<ToolReply>,
): Promise<void> {
    const lines = createInterface({ input: process.stdin });
    for await (const line of lines) {
        if (line.trim() === "") {
            continue;
        }
        let req: Request;
        try {
            req = JSON.parse(line) as Request;
        } catch {
            send({ id: null, error: { code: -32700, message: "parse error" } });
            continue;
        }
        if (req.id === undefined) {
            continue;
        }
        if (req.method === "initialize") {
            const version = req.params?.["protocolVersion"];
            send({
                id: req.id,
                result: {
                    protocolVersion: typeof version === "string" ? version : "2025-06-18",
                    capabilities: { tools: {} },
                    serverInfo: { name: "spike", version: "0.0.0" },
                },
            });
        } else if (req.method === "tools/list") {
            send({ id: req.id, result: { tools } });
        } else if (req.method === "tools/call") {
            const raw = req.params?.["name"];
            const name = typeof raw === "string" ? raw : "";
            const args = req.params?.["arguments"];
            const input =
                typeof args === "object" && args !== null ? (args as Record<string, unknown>) : {};
            const reply = await call(name, input);
            const content: Record<string, string>[] = [{ type: "text", text: reply.text }];
            if (reply.png !== undefined) {
                content.push({ type: "image", data: reply.png, mimeType: "image/png" });
            }
            send({ id: req.id, result: { content, isError: reply.isError } });
        } else if (req.method === "ping") {
            send({ id: req.id, result: {} });
        } else {
            send({ id: req.id, error: { code: -32601, message: `no method ${req.method}` } });
        }
    }
}
