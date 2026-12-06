import { describe, expect, it } from "vitest";
import {
  countByMapCohort,
  DEFAULT_MAP_COHORTS,
  type MapCohortId,
  matchesMapCohorts,
} from "./map-cohorts";

describe("map-cohorts", () => {
  const pins: { id: string; cohorts: MapCohortId[] }[] = [
    { id: "p1", cohorts: ["trusted", "ma-earth-r3"] },
    { id: "p2", cohorts: ["restorlife"] },
    { id: "p3", cohorts: ["gainforest"] },
    { id: "p4", cohorts: [] },
  ];

  it("shows all four curated cohorts by default and hides unbadged items until Other is toggled", () => {
    const defaults = new Set<MapCohortId>(DEFAULT_MAP_COHORTS);
    expect(pins.filter((p) => matchesMapCohorts(p.cohorts, defaults)).map((p) => p.id)).toEqual([
      "p1",
      "p2",
      "p3",
    ]);

    const withOther = new Set<MapCohortId>([...DEFAULT_MAP_COHORTS, "other"]);
    expect(pins.filter((p) => matchesMapCohorts(p.cohorts, withOther)).map((p) => p.id)).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
    ]);
  });

  it("isolates individual cohorts cleanly even when a pin belongs to multiple cohorts", () => {
    const onlyR3 = new Set<MapCohortId>(["ma-earth-r3"]);
    expect(pins.filter((p) => matchesMapCohorts(p.cohorts, onlyR3)).map((p) => p.id)).toEqual([
      "p1",
    ]);

    const onlyRestor = new Set<MapCohortId>(["restorlife"]);
    expect(pins.filter((p) => matchesMapCohorts(p.cohorts, onlyRestor)).map((p) => p.id)).toEqual([
      "p2",
    ]);
  });

  it("counts overlapping cohorts accurately and classifies empty cohort lists under other", () => {
    expect(countByMapCohort(pins)).toEqual({
      trusted: 1,
      restorlife: 1,
      "ma-earth-r3": 1,
      gainforest: 1,
      other: 1,
    });
  });
});
