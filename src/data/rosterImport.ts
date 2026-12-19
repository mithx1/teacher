// Roster paste/CSV parsing with row-by-row validation (ADR-010).
// Accepts rows copied from Excel/Google Sheets (tab-separated) or simple CSV, in either
//   First name | Last name | Email      or      Full name | Email
// A header row (containing "email") is skipped.

export interface RosterRow {
  line: number;
  firstName: string;
  middleName?: string;
  lastName: string;
  email: string;
  errors: string[];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TEST_EMAIL = /^[^\s@]+@(?:example\.(?:com|net|org)|(?:[^.\s@]+\.)+(?:test|invalid|example))$/i;
export const MAX_ROSTER_ROWS = 100;
const MAX_NAME_LENGTH = 80; // matches the database limit

function splitLine(line: string): string[] {
  if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
  // Simple CSV: supports "quoted, values" without escaped quotes.
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else current += ch;
  }
  cells.push(current.trim());
  return cells;
}

export function parseRoster(text: string, existingEmails: string[]): RosterRow[] {
  const rows: Omit<RosterRow, 'errors'>[] = [];

  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const cells = splitLine(raw);
    while (cells.length > 1 && cells[cells.length - 1] === '') cells.pop(); // trailing empty columns
    if (rows.length === 0 && cells.some((c) => /e-?mail/i.test(c))) return; // header row

    let firstName = '';
    let middleName = '';
    let lastName = '';
    let email = '';
    if (cells.length >= 4) {
      [firstName, middleName, lastName, email] = cells;
    } else if (cells.length === 3) {
      [firstName, lastName, email] = cells;
    } else if (cells.length === 2) {
      const name = cells[0];
      email = cells[1];
      if (name.includes(',')) {
        // "Dela Cruz, Juan"
        const [last, first] = name.split(',').map((s) => s.trim());
        firstName = first ?? '';
        lastName = last ?? '';
      } else {
        const parts = name.split(/\s+/);
        firstName = parts.shift() ?? '';
        lastName = parts.join(' ');
      }
    } else {
      email = cells[0]?.includes('@') ? cells[0] : '';
      firstName = email ? '' : (cells[0] ?? '');
    }

    rows.push({ line: i + 1, firstName, middleName, lastName, email });
  });
  return validateRoster(rows, existingEmails);
}

/** Checks rows entered by hand or parsed from a paste. `line` is shown in duplicate messages. */
export function validateRoster(input: Omit<RosterRow, 'errors'>[], existingEmails: string[], syntheticOnly = false): RosterRow[] {
  const existing = new Set(existingEmails.map((e) => e.toLowerCase()));
  const seen = new Map<string, number>();
  return input.map((row, index) => {
    const firstName = row.firstName.trim();
    const middleName = row.middleName?.trim() ?? '';
    const lastName = row.lastName.trim();
    const email = row.email.trim();
    const errors: string[] = [];
    if (!firstName) errors.push('Missing first name');
    if (!lastName) errors.push('Missing last name');
    if ([firstName, middleName, lastName].some((name) => name.length > MAX_NAME_LENGTH)) {
      errors.push(`Names can be at most ${MAX_NAME_LENGTH} characters`);
    }
    if (!email) errors.push('Missing email');
    else if (!EMAIL.test(email)) errors.push('Email looks invalid');
    else if (syntheticOnly && !TEST_EMAIL.test(email)) errors.push('Use a reserved test email domain');
    const lower = email.toLowerCase();
    if (email && existing.has(lower)) errors.push('Already on this roster');
    if (email && seen.has(lower)) errors.push(`Duplicate of row ${seen.get(lower)}`);
    if (email && !seen.has(lower)) seen.set(lower, row.line);
    if (index >= MAX_ROSTER_ROWS) {
      errors.push(`Only ${MAX_ROSTER_ROWS} rows can be added at once`);
    }
    return { line: row.line, firstName, middleName, lastName, email, errors };
  });
}
