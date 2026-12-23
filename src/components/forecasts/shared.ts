import type { ScenarioModel } from "@/lib/forecast";

// Shape returned by GET /api/v1/scenarios.
export interface Scenario { id: string; name: string; model: ScenarioModel; shared: boolean; version: number; updatedAt: string; owner: string; mine: boolean }
