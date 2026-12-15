import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../backend");
const venvPython = path.join(BACKEND_DIR, ".venv/bin/python");
/** The backend interpreter: E2E_PYTHON, else backend/.venv, else `python` (CI). */
export const PYTHON = process.env.E2E_PYTHON ?? (existsSync(venvPython) ? venvPython : "python");
