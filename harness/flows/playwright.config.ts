import { defineConfig } from "@playwright/test";

const port = 8479;

export default defineConfig({
    testDir: "tests",
    outputDir: "../../target/flows-results",
    timeout: 60_000,
    forbidOnly: true,
    use: { baseURL: `http://127.0.0.1:${String(port)}` },
    // `pnpm dev` rebuilds apps/web/dist, which the server on 8479 serves to the other flows, so
    // the local stack flow runs after them.
    projects: [
        { name: "flows", testIgnore: "local-stack.spec.ts" },
        { name: "local stack", testMatch: "local-stack.spec.ts", dependencies: ["flows"] },
    ],
    webServer: {
        command: [
            "pnpm --dir ../../packages/engine run build",
            "pnpm --dir ../../apps/web run build",
            "node ../../apps/server/src/main.ts",
        ].join(" && "),
        env: { PORT: String(port) },
        url: `http://127.0.0.1:${String(port)}/`,
        reuseExistingServer: false,
        timeout: 600_000,
    },
});
