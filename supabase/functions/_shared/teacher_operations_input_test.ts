import { isTeacherOperationInput, isUuid } from './teacher_operations_input.ts';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

const workspaceId = '00000000-0000-4000-8000-000000000301';
const classId = '00000000-0000-4000-8000-000000000701';
const periodId = '00000000-0000-4000-8000-000000000601';
const operationId = '00000000-0000-4000-8000-000000000901';

Deno.test('accepts teacher operations and the school attendance class list', () => {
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
      students: [{ firstName: 'Ana', middleName: 'Maria', lastName: 'Reyes', email: 'ana@example.invalid' }],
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
    {
      action: 'setGradingScheme',
      classId,
      schemeId: 'deped-jhs-math-sci',
      scheme: {
        id: 'deped-jhs-math-sci',
        name: 'Math and Science',
        categories: [
          { id: 'ww', name: 'Written Work', weight: 40 },
          { id: 'pt', name: 'Performance Tasks', weight: 40 },
          { id: 'qa', name: 'Quarterly Assessment', weight: 20 },
        ],
        passingGrade: 75,
        initialGradeDecimals: 2,
        descriptors: [],
      },
    },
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
      schemeId: '',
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
  assert(
    !isTeacherOperationInput({
      action: 'setGradingScheme',
      classId,
      schemeId: 'deped-jhs-math-sci',
      scheme: {
        id: 'deped-jhs-math-sci',
        name: 'Math',
        categories: [
          { id: 'ww', name: 'Written Work', weight: 50 },
          { id: 'pt', name: 'Performance Tasks', weight: 50 },
          { id: 'qa', name: 'Quarterly Assessment', weight: 20 },
        ],
        passingGrade: 75,
        initialGradeDecimals: 2,
        descriptors: [{ min: 90, label: 'Outstanding' }, { min: 90, label: 'Duplicate' }],
      },
    }),
    'expected malformed scheme rejection',
  );
});

Deno.test('validates attendance operations and period boundaries', () => {
  assert(
    isTeacherOperationInput({ action: 'listSchoolAttendanceClasses' }),
    'expected admin class list operation',
  );
  const schedule = {
    action: 'saveAttendanceSchedule', classId, scheduleId: periodId,
    editing: false, weekday: 1, startTime: '08:00', endTime: '09:00',
  };
  assert(isTeacherOperationInput(schedule), 'expected valid schedule');
  assert(!isTeacherOperationInput({ ...schedule, endTime: '08:00' }), 'expected end after start');
  assert(!isTeacherOperationInput({ ...schedule, weekday: 7 }), 'expected valid weekday');
  assert(!isTeacherOperationInput({ ...schedule, startTime: '24:00' }), 'expected valid time');
  assert(!isTeacherOperationInput({ ...schedule, editing: undefined }), 'expected edit intent');
  const mark = {
    action: 'markAttendance', classId, scheduleId: periodId,
    date: '2026-11-30', studentId: operationId, status: 'absent',
  };
  assert(isTeacherOperationInput(mark), 'expected valid attendance');
  assert(isTeacherOperationInput({ ...mark, status: 'excused' }), 'expected excused attendance');
  assert(!isTeacherOperationInput({ ...mark, date: '2026-02-30' }), 'expected real date');
  assert(!isTeacherOperationInput({ ...mark, status: 'unmarked' }), 'expected valid status');
  assert(!isTeacherOperationInput({ ...mark, studentId: 'other' }), 'expected student UUID');
  assert(isTeacherOperationInput({ ...mark, action: 'clearAttendance' }), 'expected valid clear');
  assert(!isTeacherOperationInput({ ...mark, action: 'clearAttendance', studentId: 'other' }), 'expected valid clear target');
  assert(
    isTeacherOperationInput({ action: 'markUnmarkedPresent', classId, scheduleId: periodId, date: '2026-11-30' }),
    'expected valid bulk attendance',
  );
  assert(!isTeacherOperationInput({ action: 'setAttendanceRoom', classId, room: ' ' }), 'expected nonblank room');
});
