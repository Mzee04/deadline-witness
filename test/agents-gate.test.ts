import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const agents = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");

describe("AGENTS.md quality gate", () => {
  it("requires High and Medium findings of every type to be fixed", () => {
    expect(agents).toMatch(/## Quality gate/);
    expect(agents).toMatch(/High or Medium/);
    expect(agents).toMatch(/Bug/);
    expect(agents).toMatch(/Rule violation/);
    expect(agents).toMatch(/Requirement gap/);
  });

  it("flags Low findings and leaves Low rule violations for a human", () => {
    expect(agents).toMatch(/Low finding/);
    expect(agents).toMatch(/Low rule violations stay unchanged/);
  });

  it("requires verify and a review of the current pull request head", () => {
    expect(agents).toMatch(/npm run verify/);
    expect(agents).toMatch(/current head/);
  });
});
