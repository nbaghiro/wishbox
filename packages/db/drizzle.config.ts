import { defineConfig } from "drizzle-kit";

const url = new URL(
    process.env["DATABASE_URL"] ?? "postgres://wishbox:wishbox@127.0.0.1:8473/wishbox",
);
// Migration 0003 puts the app schema first on the database's search_path, so migrations run
// with public alone and create their objects there.
url.searchParams.set("options", "-c search_path=public");

export default defineConfig({
    dialect: "postgresql",
    schema: "./src/schema.ts",
    out: "./migrations",
    dbCredentials: { url: url.toString() },
    migrations: { schema: "drizzle", table: "migrations" },
});
