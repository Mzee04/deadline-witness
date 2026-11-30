import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exportReportJson, exportReportText } from "../public/display.js";
import { decide } from "../src/core/verdict.js";

const dir = "fixtures/regression";
const files = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();

describe("regression fixtures", () => {
  it("packs the required verdict and edge cases", () => {
    const names = files.map((name) => name.replace(/\.json$/, ""));
    expect(names).toEqual(
      expect.arrayContaining([
        "on-time-demo",
        "late-receipt",
        "inconclusive-skew",
        "contradictory-pair",
        "inclusive-deadline",
        "late-1ms-after-deadline",
        "unbounded-email-note",
        "iana-pst",
      ]),
    );
  });

  for (const file of files) {
    it(`matches decide() and the stored export for ${file}`, () => {
      const fixture = JSON.parse(readFileSync(`${dir}/${file}`, "utf8"));
      const report = decide(fixture.case);
      expect(report).toEqual(fixture.expected);
      expect(exportReportJson(report)).toBe(fixture.exportJson);
      expect(exportReportText(report)).toBe(fixture.exportText);
    });
  }
});
