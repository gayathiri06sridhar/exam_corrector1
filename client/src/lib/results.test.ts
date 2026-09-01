import { describe, expect, it } from "vitest";
import { calculateBatchSummary } from "./results";

describe("calculateBatchSummary", () => {
  it("calculates average and pass metrics from completed student scores", () => {
    expect(calculateBatchSummary([
      { id: "a", score: 88 },
      { id: "b", score: 44 },
      { id: "c", score: 30 },
      { id: "d", score: null },
    ])).toEqual({ totalStudents: 4, evaluatedStudents: 3, averageScore: 54, passedStudents: 2, passPercentage: 67 });
  });
});
