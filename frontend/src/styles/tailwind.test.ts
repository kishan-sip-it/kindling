// Build check: Tailwind 3 cannot add an opacity modifier (`bg-ink/40`) to a
// colour defined as a plain `var(--x)`. It silently emits no CSS, so the
// element renders transparent (the K12 overlay bug). Guard against both the
// pattern in source and a missing overlay rule in the compiled CSS.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { describe, expect, it } from "vitest";
import config from "../../tailwind.config";

const ROOT = join(__dirname, "..", "..");
const SRC = join(ROOT, "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

async function compile(classes: string): Promise<string> {
  const result = await postcss([
    tailwindcss({ ...config, content: [{ raw: `<div class="${classes}"></div>`, extension: "html" }] }),
  ]).process("@tailwind utilities;", { from: undefined });
  return result.css;
}

describe("tailwind colours", () => {
  it("never uses an opacity modifier on a var() theme colour", () => {
    const colours = Object.keys(config.theme.extend.colors).join("|");
    const pattern = new RegExp(`(?<![\\w-])[a-z-]+-(?:${colours})(?:-[\\w-]+)?/\\d+\\b`, "g");
    const hits = sourceFiles(SRC).flatMap((file) =>
      (readFileSync(file, "utf8").match(pattern) ?? []).map((m) => `${relative(ROOT, file)}: ${m}`),
    );
    expect(hits).toEqual([]);
  });

  it("gives the dialog and sheet overlay a background", async () => {
    for (const file of ["ui/Dialog.tsx", "ui/Sheet.tsx"]) {
      const overlay = readFileSync(join(SRC, file), "utf8").match(/<RD\.Overlay className="([^"]+)"/);
      expect(overlay, file).not.toBeNull();
      const css = await compile(overlay![1]);
      expect(css, file).toMatch(/background-color:\s*var\(--scrim\)/);
    }
  });

  it("defines a non-transparent scrim in every theme", () => {
    const tokens = readFileSync(join(SRC, "styles", "tokens.css"), "utf8");
    const scrims = [...tokens.matchAll(/--scrim:\s*rgb\(\d+ \d+ \d+ \/ (0?\.\d+|1)\);/g)].map((m) => Number(m[1]));
    expect(scrims).toHaveLength(3); // light, dark, system-dark
    scrims.forEach((alpha) => expect(alpha).toBeGreaterThan(0));
  });
});
