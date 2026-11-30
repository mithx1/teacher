import { isSaveScoreInput } from './save_score_input.ts';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

Deno.test('accepts a valid score save', () => {
  assert(
    isSaveScoreInput({
      assessmentId: 'assessment-id',
      studentUserId: 'student-id',
      points: 18.5,
      comment: 'Good work',
      note: 'Corrected after review',
    }),
    'expected a valid score save',
  );
});

Deno.test('accepts an unscored result', () => {
  assert(
    isSaveScoreInput({
      assessmentId: 'assessment-id',
      studentUserId: 'student-id',
      points: null,
      comment: '',
    }),
    'expected a null score',
  );
});

Deno.test('rejects malformed or non-finite scores', () => {
  const invalid = [
    null,
    {},
    {
      assessmentId: '',
      studentUserId: 'student-id',
      points: 5,
      comment: '',
    },
    {
      assessmentId: 'assessment-id',
      studentUserId: 'student-id',
      points: Number.NaN,
      comment: '',
    },
  ];
  for (const input of invalid) {
    assert(!isSaveScoreInput(input), 'expected malformed input to be rejected');
  }
});

Deno.test('rejects oversized text fields', () => {
  assert(
    !isSaveScoreInput({
      assessmentId: 'assessment-id',
      studentUserId: 'student-id',
      points: 10,
      comment: 'x'.repeat(2001),
    }),
    'expected an oversized comment to be rejected',
  );
  assert(
    !isSaveScoreInput({
      assessmentId: 'assessment-id',
      studentUserId: 'student-id',
      points: 10,
      comment: '',
      note: 'x'.repeat(501),
    }),
    'expected an oversized note to be rejected',
  );
});
