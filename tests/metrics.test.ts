import { describe, expect, it } from "vitest";
import type { DemoDataBundle } from "@/data/types";
import { buildLocalBrief } from "@/lib/local-brief";
import { computeHealth } from "@/lib/metrics";
import { freshSeedBundle } from "@/lib/seed";

const seed = freshSeedBundle();
const empty: DemoDataBundle = { ...seed, financeLedger: [], receivables: [], opportunities: [], operationMetrics: [], projects: [], actions: [] };

describe("company health", () => {
  it("does not score an empty company as healthy", () => {
    const health = computeHealth(empty);
    expect(health).toMatchObject({ overall: null, status: "No data" });
    expect(buildLocalBrief(empty, [], health, []).headline).toContain("not enough data");
  });
  it("averages only the areas that have data", () => {
    const health = computeHealth({ ...empty, projects: seed.projects });
    expect(health.overall).toBe(health.dimensions.find((d) => d.key === "projects")!.score);
    expect(health.dimensions.filter((d) => d.score === null)).toHaveLength(3);
  });
  it("still scores every area of the sample company", () => {
    expect(computeHealth(seed).dimensions.every((d) => d.score !== null)).toBe(true);
  });
});
