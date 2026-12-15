import { isTeacherOperationInput, isUuid } from './teacher_operations_input.ts';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

const workspaceId = '00000000-0000-4000-8000-000000000301';
const classId = '00000000-0000-4000-8000-000000000701';
const periodId = '00000000-0000-4000-8000-000000000601';
const operationId = '00000000-0000-4000-8000-000000000901';

Deno.test('accepts the five teacher operations', () => {
  const inputs = [
    {
      action: 'createClass',
      operationId,
      workspaceId,
      subject: 'Math 9',
      section: 'Rizal',
      schoolYear: '2026–2027',
      schemeId: 'deped-jhs-math-sci',
      autoRelease: true,
    },
    {
      action: 'addStudents',
      classId,
      students: [{ firstName: 'Ana', lastName: 'Reyes', email: 'ana@example.invalid' }],
    },
    {
      action: 'createAssessment',
      operationId,
      classId,
      periodId,
      title: 'Quiz 1',
      categoryId: 'ww',
      maxPoints: 20,
    },
    { action: 'releaseAssessment', assessmentId: periodId },
    { action: 'setAutoRelease', classId, autoRelease: false },
  ];
  for (const input of inputs) assert(isTeacherOperationInput(input), 'expected valid input');
});

Deno.test('rejects malformed and unbounded fields', () => {
  assert(!isUuid('not-a-uuid'), 'expected UUID validation');
  assert(!isTeacherOperationInput(null), 'expected object validation');
  assert(
    !isTeacherOperationInput({
      action: 'createClass',
      operationId,
      workspaceId,
      subject: ' ',
      section: 'Rizal',
      schoolYear: '2026–2027',
      schemeId: 'deped-jhs-math-sci',
    }),
    'expected blank subject rejection',
  );
  assert(
    !isTeacherOperationInput({
      action: 'createClass',
      operationId,
      workspaceId,
      subject: 'Math 9',
      section: 'Rizal',
      schoolYear: '2026–2027',
      schemeId: 'unknown-scheme',
    }),
    'expected grading scheme validation',
  );
  assert(
    !isTeacherOperationInput({
      action: 'addStudents',
      classId,
      students: [{ firstName: 'Ana', lastName: 'Reyes', email: 'invalid' }],
    }),
    'expected email validation',
  );
  assert(
    !isTeacherOperationInput({
      action: 'createAssessment',
      operationId,
      classId,
      periodId,
      title: 'Quiz',
      categoryId: 'other',
      maxPoints: 10,
    }),
    'expected category validation',
  );
  assert(
    !isTeacherOperationInput({
      action: 'createAssessment',
      operationId,
      classId,
      periodId,
      title: 'Quiz',
      categoryId: 'ww',
      maxPoints: Number.POSITIVE_INFINITY,
    }),
    'expected finite score validation',
  );
});
