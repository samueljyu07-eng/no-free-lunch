/**
 * Starts a throwaway Postgres 17 (embedded-postgres: real Postgres binaries, no
 * Docker), applies the Supabase stand-in and every migration, and exposes the
 * URL to the tests. Set TEST_DATABASE_URL to use an existing empty database instead.
 */
import EmbeddedPostgres from "embedded-postgres";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import type { TestProject } from "vitest/node";

const ROOT = join(import.meta.dirname, "..");
const PORT = 54329;

export default async function setup(project: TestProject) {
  let url = process.env.TEST_DATABASE_URL;
  let stop = async () => {};

  if (!url) {
    const dir = mkdtempSync(join(tmpdir(), "nfl-pg-"));
    const db = new EmbeddedPostgres({
      databaseDir: dir,
      user: "postgres",
      password: "postgres",
      port: PORT,
      persistent: false,
      onLog: () => {},
    });
    await db.initialise();
    await db.start();
    await db.createDatabase("nfl_test");
    url = `postgres://postgres:postgres@localhost:${PORT}/nfl_test`;
    stop = async () => {
      await db.stop();
      rmSync(dir, { recursive: true, force: true });
    };
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query(readFileSync(join(ROOT, "tests/supabase-stub.sql"), "utf8"));
  const migrations = readdirSync(join(ROOT, "migrations")).filter((f) => f.endsWith(".sql")).sort();
  for (const m of migrations) {
    try {
      await client.query(readFileSync(join(ROOT, "migrations", m), "utf8"));
    } catch (e) {
      throw new Error(`migration ${m} failed: ${(e as Error).message}`);
    }
  }
  await client.end();

  project.provide("databaseUrl", url);
  return stop;
}

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}
