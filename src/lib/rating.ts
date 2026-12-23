export type Rating = "green" | "amber" | "red";
export const rate = (value: number, k: { direction: "higher" | "lower"; target: number; amber: number }): Rating =>
  k.direction === "higher" ? (value >= k.target ? "green" : value >= k.amber ? "amber" : "red") : value <= k.target ? "green" : value <= k.amber ? "amber" : "red";
