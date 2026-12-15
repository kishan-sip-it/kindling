import { describe, expect, it } from "vitest";
import { STAGES, stageLabel, stageTooltip } from "./stages";

describe("stages", () => {
  it("keeps the order of the pipeline", () => {
    expect(STAGES.map((s) => s.key)).toEqual(["new", "contacted", "qualified", "won", "lost"]);
    expect(STAGES.map((s) => s.heat)).toEqual([1, 2, 3, 4, 0]);
  });
  it("labels themed and plain", () => {
    expect(stageLabel("won", "themed")).toBe("Ablaze");
    expect(stageLabel("won", "plain")).toBe("Won");
    expect(stageLabel("new", "themed")).toBe("Spark");
  });
  it("shows both names in the tooltip", () => {
    expect(stageTooltip("new")).toBe("Spark · New");
    expect(stageTooltip("lost")).toBe("Ash · Lost");
  });
});
