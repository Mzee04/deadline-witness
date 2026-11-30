import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const toml = readFileSync(new URL("../.pr_agent.toml", import.meta.url), "utf8");
const agents = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");

describe("Qodo reviewer configuration", () => {
  it("uses the documented review_agent guideline keys", () => {
    expect(toml).toContain("[review_agent]");
    expect(toml).toContain("issues_user_guidelines");
    expect(toml).toContain("compliance_user_guidelines");
  });

  it("keeps Rule 5 and the protected engine files in the compliance guidelines", () => {
    const start = toml.indexOf("compliance_user_guidelines");
    expect(start).toBeGreaterThanOrEqual(0);
    const section = toml.slice(start, toml.indexOf('"""', start + 40) + 3);
    expect(section).toContain("Rule 5");
    expect(section).toContain("src/core/types.ts");
    expect(section).toContain("src/core/verdict.ts");
    expect(section).toContain("src/core/intersect.ts");
    expect(section).toMatch(/human review/i);
    expect(section).toContain("cannot waive Rule 5");
  });

  it("does not claim test-only cache hooks already exist", () => {
    expect(toml).not.toMatch(/formatterCacheSize and formatterCacheHas exist/);
    expect(agents).toContain("## Qodo review");
    expect(agents).toContain("cannot waive Rule 5");
  });
});
