import { isSaveScoreInput } from './save_score_input.ts';

const assessmentId = '00000000-0000-4000-8000-000000000501';
const studentUserId = '00000000-0000-4000-8000-000000000801';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

Deno.test('accepts a valid score save', () => {
  assert(
    isSaveScoreInput({
      assessmentId,
      studentUserId,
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
      assessmentId,
      studentUserId,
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
      studentUserId,
      points: 5,
      comment: '',
    },
    {
      assessmentId,
      studentUserId,
      points: Number.NaN,
      comment: '',
    },
    {
      assessmentId: 'assessment-id',
      studentUserId,
      points: 5,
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
      assessmentId,
      studentUserId,
      points: 10,
      comment: 'x'.repeat(2001),
    }),
    'expected an oversized comment to be rejected',
  );
  assert(
    !isSaveScoreInput({
      assessmentId,
      studentUserId,
      points: 10,
      comment: '',
      note: 'x'.repeat(501),
    }),
    'expected an oversized note to be rejected',
  );
});

Deno.test('rejects points the database would round or overflow', () => {
  for (const points of [7.1234, -1, 1000000]) {
    assert(
      !isSaveScoreInput({ assessmentId, studentUserId, points, comment: '' }),
      `expected ${points} to be rejected`,
    );
  }
  assert(
    isSaveScoreInput({ assessmentId, studentUserId, points: 999999.999, comment: '' }),
    'expected the largest stored value to be accepted',
  );
});
