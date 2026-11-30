import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const PROTECTED = [
  "src/core/types.ts",
  "src/core/verdict.ts",
  "src/core/intersect.ts",
] as const;

const codeowners = readFileSync(new URL("../.github/CODEOWNERS", import.meta.url), "utf8");
const agents = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");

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
    for (const file of PROTECTED) {
      expect(paths).toContain("/" + file);
    }
    expect(paths).toEqual(PROTECTED.map((f) => "/" + f));
    for (const entry of entries) {
      expect(entry.owners).toEqual(["@Mzee04"]);
    }
  });

  it("AGENTS.md Rule 5 and the quality gate name the same protected files", () => {
    const rule5Start = agents.indexOf("5. **Protected verdict code.**");
    expect(rule5Start).toBeGreaterThanOrEqual(0);
    const rule5 = agents.slice(rule5Start, agents.indexOf("## Quality gate"));
    const gateStart = agents.indexOf("## Quality gate");
    const gateEnd = agents.indexOf("\n## ", gateStart + 3);
    const gate = gateEnd === -1 ? agents.slice(gateStart) : agents.slice(gateStart, gateEnd);
    for (const file of PROTECTED) {
      expect(rule5).toContain(file);
      expect(gate).toContain(file);
    }
  });

  it("documents what is and is not enforced on GitHub", () => {
    expect(agents).toContain("## What is enforced");
    expect(agents).toContain("protect-main");
    expect(agents).toContain("Required code-owner approval is **not** turned on");
    expect(agents).toContain("the GitHub Actions check named `test` must pass");
  });
});
