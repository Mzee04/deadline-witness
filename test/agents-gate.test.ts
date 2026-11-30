import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const agents = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");

function section(title: string): string {
  const start = agents.indexOf(`## ${title}`);
  expect(start).toBeGreaterThanOrEqual(0);
  const rest = agents.slice(start + 3);
  const next = rest.search(/\n## /);
  return next === -1 ? agents.slice(start) : agents.slice(start, start + 3 + next);
}

describe("AGENTS.md quality gate", () => {
  const gate = section("Quality gate");

  it("defines valid findings and protects the verdict files", () => {
    expect(gate).toContain("A finding is **valid** unless the human has rejected it.");
    expect(gate).toContain("Every valid High or Medium Qodo finding of any type (Bug, Rule violation, Requirement gap) is fixed");
    expect(gate).toContain("src/core/verdict.ts");
    expect(gate).toContain("src/core/intersect.ts");
    expect(gate).toContain("src/core/types.ts");
    expect(gate).toContain("need a human review");
  });

  it("requires a listed reason and a human confirmation for any High or Medium dismissal", () => {
    expect(gate).toContain("Every High or Medium finding that is not fixed must be listed in the report with a reason.");
    expect(gate).toContain("The human must confirm each dismissal before the task is done.");
  });

  it("flags Low findings and leaves Low rule violations for a human", () => {
    expect(gate).toContain("Every Low finding is reported to the human.");
    expect(gate).toContain("Low rule violations stay unchanged unless the human asks otherwise.");
  });

  it("requires verify and a review of the current pull request head", () => {
    expect(gate).toContain("`npm run verify`");
    expect(gate).toContain("the latest finished review must cover the current head commit");
  });
});
