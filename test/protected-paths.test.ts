import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const PROTECTED = [
  "src/core/types.ts",
  "src/core/verdict.ts",
  "src/core/intersect.ts",
] as const;

const codeowners = readFileSync(new URL("../.github/CODEOWNERS", import.meta.url), "utf8");
const agents = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");

/** Complete `src/core/*.ts` references in backticks, not substring hits. */
export function namedEnginePaths(section: string): Set<string> {
  return new Set([...section.matchAll(/`src\/core\/[\w.-]+\.ts`/g)].map((m) => m[0].slice(1, -1)));
}

function section(title: string): string {
  const start = agents.indexOf(`## ${title}`);
  if (start < 0) return "";
  const rest = agents.slice(start + 3);
  const next = rest.search(/\n## /);
  return next === -1 ? agents.slice(start) : agents.slice(start, start + 3 + next);
}

describe("protected paths", () => {
  it("CODEOWNERS lists only the three protected engine files, each owned by @Mzee04", () => {
    const lines = codeowners
      .split("\n")
      .map((l) => l.replace(/#.*$/, "").trim())
      .filter(Boolean);
    expect(lines.some((l) => l.startsWith("* "))).toBe(false);
    const entries = lines.map((line) => {
      const [path, ...owners] = line.split(/\s+/);
      return { path, owners };
    });
    const paths = entries.map((e) => e.path);
    expect(paths).toEqual(PROTECTED.map((f) => "/" + f));
    for (const entry of entries) {
      expect(entry.owners).toEqual(["@Mzee04"]);
    }
  });

  it("AGENTS.md Rule 5 and the quality gate name the same protected files", () => {
    const rule5Start = agents.indexOf("5. **Protected verdict code.**");
    expect(rule5Start).toBeGreaterThanOrEqual(0);
    const rule5 = agents.slice(rule5Start, agents.indexOf("## Quality gate"));
    const gate = section("Quality gate");
    expect(namedEnginePaths(rule5)).toEqual(new Set(PROTECTED));
    expect(namedEnginePaths(gate)).toEqual(new Set(PROTECTED));
  });

  it("does not treat a suffixed filename as the protected path", () => {
    const rule5 = agents.slice(
      agents.indexOf("5. **Protected verdict code.**"),
      agents.indexOf("## Quality gate"),
    );
    const tampered = rule5.replace("`src/core/types.ts`", "`src/core/types.ts.bak`");
    expect(namedEnginePaths(tampered).has("src/core/types.ts")).toBe(false);
    expect(namedEnginePaths(tampered)).not.toEqual(new Set(PROTECTED));
  });

  it("documents what is and is not enforced on GitHub", () => {
    expect(agents).toContain("## What is enforced");
    expect(agents).toContain("protect-main");
    expect(agents).toContain("Required code-owner approval is **not** turned on");
    expect(agents).toContain("the GitHub Actions check named `test` must pass");
  });
});
