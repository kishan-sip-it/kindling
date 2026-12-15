// Fresh kindling_e2e_test database for every run: refuses any other host or
// name, drops and recreates the public schema, runs alembic upgrade head,
// creates the E2E admin and seeds the sample data into workspace `main`.
import { execFileSync } from "node:child_process";
import { ADMIN } from "./fixtures";
import { BACKEND_DIR as backend, PYTHON } from "./python";

export default function globalSetup() {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set. Run: eval \"$(backend/scripts/test-db.sh env)\"");
  const parsed = new URL(url.replace(/^postgresql\+psycopg:/, "postgresql:"));
  if (!["127.0.0.1", "localhost"].includes(parsed.hostname) || parsed.pathname !== "/kindling_e2e_test") {
    throw new Error("Refusing to run E2E: E2E_DATABASE_URL must be a local kindling_e2e_test database.");
  }
  const env: NodeJS.ProcessEnv = { ...process.env, APP_ENV: "test", DATABASE_URL: url, JWT_SECRET_KEY: "e2e-only-jwt-secret-0123456789abcdefghijklmn" };
  delete env.DATABASE_URL_UNPOOLED;
  const run = (args: string[], input?: string) =>
    execFileSync(PYTHON, args, { cwd: backend, env, input, stdio: [input === undefined ? "ignore" : "pipe", "ignore", "inherit"] });
  run([
    "-c",
    "import os, sqlalchemy as sa\n" +
      "from app.database import normalize_db_url\n" +
      "e = sa.create_engine(normalize_db_url(os.environ['DATABASE_URL']))\n" +
      "with e.begin() as c:\n" +
      "    c.execute(sa.text('DROP SCHEMA public CASCADE'))\n" +
      "    c.execute(sa.text('CREATE SCHEMA public'))\n",
  ]);
  run(["-m", "alembic", "upgrade", "head"]);
  run(["-m", "app.cli", "create-admin", "--email", ADMIN.email, "--name", ADMIN.name, "--workspace", "main", "--password-stdin"], ADMIN.password + "\n");
  run(["-m", "app.cli", "seed-sample", "--workspace", "main"]);
}
