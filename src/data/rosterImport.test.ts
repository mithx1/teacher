import { describe, expect, it } from 'vitest';
import { MAX_ROSTER_ROWS, parseRoster, validateRoster } from './rosterImport';
import { createDemoState } from './demoData';
import { reducer } from './store';

describe('parseRoster', () => {
  it('parses tab-separated rows pasted from a spreadsheet, skipping the header', () => {
    const rows = parseRoster('First\tLast\tEmail\nJuan\tDela Cruz\tjuan@example.com\nIsabel\tPeña\tisabel@example.com', []);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ firstName: 'Isabel', lastName: 'Peña', email: 'isabel@example.com', errors: [] });
  });

  it('parses an optional middle name in four-column roster rows', () => {
    const [row] = parseRoster('Juan\tMiguel\tDela Cruz\tjuan@example.com', []);
    expect(row).toMatchObject({
      firstName: 'Juan',
      middleName: 'Miguel',
      lastName: 'Dela Cruz',
      email: 'juan@example.com',
      errors: [],
    });
  });

  it('parses "Last, First" names in two-column CSV', () => {
    const [row] = parseRoster('"Dela Cruz, Juan",juan@example.com', []);
    expect(row).toMatchObject({ firstName: 'Juan', lastName: 'Dela Cruz', errors: [] });
  });

  it('parses "First Last" names', () => {
    const [row] = parseRoster('Maria Clara Santos\tmaria@example.com', []);
    expect(row).toMatchObject({ firstName: 'Maria', lastName: 'Clara Santos' });
  });

  it('flags invalid, duplicate, existing and missing values per row', () => {
    const rows = parseRoster(
      ['Ana\tBautista\tana@example', 'Jose\tReyes\tjose@example.com', 'Jose\tReyes\tJOSE@example.com', 'Miguel\tGarcia\tmiguel@example.com', '\tRamos\tpaolo@example.com'].join('\n'),
      ['miguel@example.com'],
    );
    expect(rows.map((r) => r.errors)).toEqual([
      ['Email looks invalid'],
      [],
      ['Duplicate of row 2'],
      ['Already on this roster'],
      ['Missing first name'],
    ]);
  });

  it('flags names longer than the database allows', () => {
    const [row] = parseRoster(`${'A'.repeat(81)}\tDela Cruz\tjuan@example.com`, []);
    expect(row.errors).toContain('Names can be at most 80 characters');
  });

  it('ignores blank lines', () => {
    expect(parseRoster('\n\nJuan\tDela Cruz\tjuan@example.com\n\n', [])).toHaveLength(1);
  });

  it('marks rows beyond the supported batch size as invalid', () => {
    const rows = Array.from(
      { length: MAX_ROSTER_ROWS + 1 },
      (_, index) => `Student\t${index}\tstudent${index}@example.com`,
    );
    const parsed = parseRoster(rows.join('\n'), []);

    expect(parsed.slice(0, MAX_ROSTER_ROWS).every((row) => row.errors.length === 0)).toBe(true);
    expect(parsed[MAX_ROSTER_ROWS].errors).toContain(`Only ${MAX_ROSTER_ROWS} rows can be added at once`);
  });

  it('links an existing student by email when adding them to another class', () => {
    const state = createDemoState();
    const originalStudentCount = state.students.length;
    state.classes[1].studentIds = state.classes[1].studentIds.filter((id) => id !== 's1');

    const next = reducer(state, {
      type: 'addStudents',
      classId: 'eng9-rizal',
      students: [{ firstName: 'Juan', lastName: 'Dela Cruz', email: 'JUAN.DELACRUZ@example.com' }],
    });

    expect(next.students).toHaveLength(originalStudentCount);
    expect(next.classes[1].studentIds).toContain('s1');
  });

  it('updates middle name when linking an existing student by email', () => {
    const state = createDemoState();

    const next = reducer(state, {
      type: 'addStudents',
      classId: 'eng9-rizal',
      students: [{
        firstName: 'Juan',
        middleName: 'Miguel',
        lastName: 'Dela Cruz',
        email: 'JUAN.DELACRUZ@example.com',
      }],
    });

    expect(next.students.find((student) => student.id === 's1')?.middleName).toBe('Miguel');
  });
});

describe('validateRoster', () => {
  it('restricts pilot roster emails to reserved test domains', () => {
    const emails = [
      'a@example.com', 'b@EXAMPLE.NET', 'c@example.org', 'd@school.test',
      'e@school.example.invalid', 'f@school.example', 'g@gmail.com',
      'h@notexample.com', 'i@school.test.com', 'j@test',
    ];
    const rows = validateRoster(
      emails.map((email, index) => ({ line: index + 1, firstName: 'Test', lastName: 'Student', email })),
      [],
      true,
    );
    expect(rows.map((row) => row.errors.length === 0)).toEqual([
      true, true, true, true, true, true, false, false, false, false,
    ]);
    expect(validateRoster([{ line: 1, firstName: 'Test', lastName: 'Student', email: 'g@gmail.com' }], [])[0].errors).toEqual([]);
  });

  it('trims typed rows and reports duplicates by table row number', () => {
    const rows = validateRoster(
      [
        { line: 1, firstName: ' Juan ', lastName: 'Dela Cruz', email: 'juan@example.com ' },
        { line: 3, firstName: 'Juana', lastName: 'Cruz', email: 'JUAN@example.com' },
        { line: 4, firstName: 'Ana', lastName: '', email: 'ana@example.com' },
      ],
      [],
    );
    expect(rows[0]).toMatchObject({ firstName: 'Juan', email: 'juan@example.com', errors: [] });
    expect(rows[1].errors).toEqual(['Duplicate of row 1']);
    expect(rows[2].errors).toEqual(['Missing last name']);
  });
});
