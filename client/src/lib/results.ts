export type ResultStudent = { id: string; score: number | null };

export function calculateBatchSummary(students: ResultStudent[]) {
  const evaluated = students.filter(student => typeof student.score === "number");
  const totalStudents = students.length;
  const averageScore = evaluated.length ? Math.round(evaluated.reduce((total, student) => total + (student.score ?? 0), 0) / evaluated.length) : 0;
  const passedStudents = evaluated.filter(student => (student.score ?? 0) >= 40).length;
  const passPercentage = evaluated.length ? Math.round((passedStudents / evaluated.length) * 100) : 0;
  return { totalStudents, evaluatedStudents: evaluated.length, averageScore, passedStudents, passPercentage };
}
