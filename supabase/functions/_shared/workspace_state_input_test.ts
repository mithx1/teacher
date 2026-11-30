import { assert, assertFalse } from 'jsr:@std/assert';
import { isWorkspaceStateInput } from './workspace_state_input.ts';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const validState = {
  version: 3,
  role: 'teacher',
  activeTeacherId: 'teacher-1',
  viewAsStudentId: 'student-1',
  students: [{
    id: 'student-1',
    firstName: 'Student',
    lastName: 'One',
    email: 'student@example.com',
    status: 'active',
  }],
  classes: [{
    id: 'class-1',
    subject: 'Math',
    section: 'A',
    schoolYear: '2026-2027',
    schemeId: 'deped-jhs-math-sci',
    periods: [{ id: 'q1', name: 'Quarter 1' }],
    autoRelease: false,
    studentIds: ['student-1'],
    teacherId: 'teacher-1',
    room: '101',
    schedules: [],
  }],
  assessments: [],
  teachers: [{ id: 'teacher-1', name: 'Teacher' }],
  scores: {},
  seen: {},
  attendance: {},
  behaviorReferrals: [],
};

Deno.test('accepts a complete demo state for a workspace', () => {
  assert(isWorkspaceStateInput({ workspaceId, state: validState, expectedUpdatedAt: null }));
});

Deno.test('rejects partial and oversized demo state', () => {
  assertFalse(isWorkspaceStateInput({ workspaceId, state: { version: 3 } }));
  assertFalse(isWorkspaceStateInput({
    workspaceId: 'not-a-uuid',
    state: validState,
    expectedUpdatedAt: null,
  }));
  assertFalse(isWorkspaceStateInput({
    workspaceId,
    state: { ...validState, padding: 'x'.repeat(1_048_577) },
    expectedUpdatedAt: null,
  }));
  assertFalse(isWorkspaceStateInput({
    workspaceId,
    state: { ...validState, classes: [{ ...validState.classes[0], periods: [] }] },
    expectedUpdatedAt: null,
  }));
});
