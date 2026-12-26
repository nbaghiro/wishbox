// The one deployable: the web app's files, the api role and the engine pool.

import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EnginePool } from "@wishbox/engine";
import { handler } from "./app.ts";

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env["PORT"] ?? "8472");
const web = resolve(join(here, "../../web/dist"));
const pool = new EnginePool(2);

const server = createServer(handler({ pool, web }));
server.listen(port, "127.0.0.1", () => {
    process.stdout.write(`wishbox server on http://127.0.0.1:${String(port)}\n`);
});

process.on("SIGTERM", () => {
    server.close();
    pool.close().catch(() => {
        process.exitCode = 1;
    });
});
