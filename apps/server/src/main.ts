// The one deployable: the web app's files, the api role and the engine pool.

import { fileURLToPath } from "node:url";
import { serve } from "./app.ts";

const web = fileURLToPath(new URL("../../web/dist", import.meta.url));
const running = await serve(Number(process.env["PORT"] ?? "8472"), web, 2);
process.stdout.write(`wishbox server on http://127.0.0.1:${String(running.port)}\n`);
process.on("SIGTERM", () => {
    running.close().catch(() => {
        process.exitCode = 1;
    });
});
