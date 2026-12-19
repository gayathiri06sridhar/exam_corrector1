import { describe, expect, it } from "vitest";
import { csvEscape, histogram, letterGrade, matchStudent, normaliseScores, parseStudentList, percent, summarise, sumScores } from "./grading";

describe("normaliseScores", () => {
  const criteria = [{ id: "a", maxMarks: 5 }, { id: "b", maxMarks: 3 }];
  it("clamps to [0, max], rounds to half marks and fills missing criteria with 0", () => {
    const out = normaliseScores(criteria, [{ criterionId: "a", awarded: 7.2 }, { criterionId: "zzz", awarded: 2 }]);
    expect(out.map(s => s.awarded)).toEqual([5, 0]);
    expect(normaliseScores(criteria, [{ criterionId: "b", awarded: 1.3 }])[1].awarded).toBe(1.5);
    expect(normaliseScores(criteria, [{ criterionId: "b", awarded: -2 }])[1].awarded).toBe(0);
  });
  it("sums with float safety", () => expect(sumScores([{ awarded: 0.1 }, { awarded: 0.2 }])).toBe(0.3));
});

describe("grades and statistics", () => {
  it("maps percentages to letters and respects the pass mark", () => {
    expect(letterGrade(95)).toBe("A+");
    expect(letterGrade(72)).toBe("B");
    expect(letterGrade(45)).toBe("E");
    expect(letterGrade(45, 50)).toBe("F");
  });
  it("summarises a class", () => {
    const s = summarise([40, 60, 80, 100], 50);
    expect(s).toMatchObject({ count: 4, mean: 70, median: 70, min: 40, max: 100, passRate: 75 });
    expect(summarise([]).count).toBe(0);
  });
  it("buckets a histogram with 100 in the top band", () => {
    const h = histogram([0, 9, 10, 99, 100]);
    expect(h[0].count).toBe(2);
    expect(h[1].count).toBe(1);
    expect(h[9].count).toBe(2);
  });
  it("computes percent safely", () => {
    expect(percent(7, 8)).toBe(87.5);
    expect(percent(1, 0)).toBe(0);
  });
});

describe("parseStudentList", () => {
  it("parses comma, tab and semicolon lists and skips headers", () => {
    expect(parseStudentList("Name, Roll\nAsha Kumar, 01\nBen\tB2\n\nChen; 3")).toEqual([
      { name: "Asha Kumar", rollNumber: "01" },
      { name: "Ben", rollNumber: "B2" },
      { name: "Chen", rollNumber: "3" },
    ]);
  });
});

describe("matchStudent", () => {
  const students = [
    { id: "1", name: "Asha Kumar", rollNumber: "07" },
    { id: "2", name: "Ben Ortiz", rollNumber: "12" },
    { id: "3", name: "Ben Ortiz Jr", rollNumber: "" },
  ];
  it("matches by roll number token, ignoring leading zeros", () => {
    expect(matchStudent("7_page1.jpg", students)?.id).toBe("1");
    expect(matchStudent("scan-012.pdf", students)?.id).toBe("2");
  });
  it("matches by unique full name and rejects ambiguity", () => {
    expect(matchStudent("asha-kumar.pdf", students)?.id).toBe("1");
    expect(matchStudent("Ben Ortiz.pdf", students)?.id).toBe("2");
    expect(matchStudent("ben ortiz jr p1.jpg", students)?.id).toBe("3");
    expect(matchStudent("Asha + Ben Ortiz.pdf", [{ id: "a", name: "Asha", rollNumber: "" }, { id: "b", name: "Ben Ortiz", rollNumber: "" }])).toBeNull();
    expect(matchStudent("Ann and Bob.pdf", [{ id: "a", name: "Ann", rollNumber: "" }, { id: "b", name: "Bob", rollNumber: "" }])).toBeNull();
    expect(matchStudent("unknown.pdf", students)).toBeNull();
  });
});

describe("csvEscape", () => {
  it("quotes values with commas, quotes and newlines", () => {
    expect(csvEscape('a,"b"')).toBe('"a,""b"""');
    expect(csvEscape("plain")).toBe("plain");
    expect(csvEscape(null)).toBe("");
  });
});
