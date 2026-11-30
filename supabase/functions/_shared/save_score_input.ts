export interface SaveScoreInput {
  assessmentId: string;
  studentUserId: string;
  points: number | null;
  comment: string;
  note?: string;
}

export const isSaveScoreInput = (value: unknown): value is SaveScoreInput => {
  if (!value || typeof value !== 'object') return false;
  const input = value as Partial<SaveScoreInput>;
  return (
    typeof input.assessmentId === 'string' &&
    input.assessmentId.length > 0 &&
    typeof input.studentUserId === 'string' &&
    input.studentUserId.length > 0 &&
    (
      input.points === null ||
      typeof input.points === 'number' && Number.isFinite(input.points)
    ) &&
    typeof input.comment === 'string' &&
    input.comment.length <= 2000 &&
    (
      input.note === undefined ||
      typeof input.note === 'string' && input.note.length <= 500
    )
  );
};
