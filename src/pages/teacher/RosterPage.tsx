import { useState } from 'react';
import { Button, Input, Label, Text, TextArea, TextField } from 'react-aria-components';
import { Link, useParams } from 'react-router';
import { errorMessage } from '../../api/http';
import { addProductionStudents } from '../../api/production';
import { Badge, ClassNav, PageHeading, Status, usePageTitle } from '../../components/common';
import { MAX_ROSTER_ROWS, parseRoster, validateRoster } from '../../data/rosterImport';
import { classStudents, getTeacherClass } from '../../data/selectors';
import { useStore } from '../../data/store';
import { NotFound } from '../NotFound';

const SAMPLE = `First name\tMiddle name\tLast name\tEmail
Carlo\tJose\tVillanueva\tcarlo.villanueva@example.com
Bea\tMaria\tAquino\tbea.aquino@example.com
Liza\tAnne\tTorres\tliza.torres@example.com`;

const FIELD_LABELS = { firstName: 'First name', middleName: 'Middle name', lastName: 'Last name', email: 'Email' };

interface DraftRow {
  id: number;
  firstName: string;
  middleName: string;
  lastName: string;
  email: string;
}

let nextRowId = 0;
const blankRow = (): DraftRow => ({ id: nextRowId++, firstName: '', middleName: '', lastName: '', email: '' });
const isBlank = (r: DraftRow) => !r.firstName.trim() && !r.middleName.trim() && !r.lastName.trim() && !r.email.trim();

export function RosterPage() {
  const { classId = '' } = useParams();
  const { state, dispatch, productionMode, productionSession, reloadProduction } = useStore();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<DraftRow[]>(() => [blankRow()]);
  const [focusId, setFocusId] = useState<number | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const cls = getTeacherClass(state, classId);
  usePageTitle(cls ? `Roster · ${cls.subject} – ${cls.section}` : 'Roster');
  if (!cls) return <NotFound />;

  const students = classStudents(state, cls);
  const filled = rows.filter((r) => !isBlank(r));
  const results = validateRoster(
    filled.map((r) => ({ ...r, line: rows.indexOf(r) + 1 })),
    students.map((s) => s.email),
    productionMode,
  );
  const checked = new Map(results.map((result, i) => [filled[i].id, result]));
  const valid = results.filter((r) => r.errors.length === 0);
  const invalidCount = results.length - valid.length;

  function addRow() {
    const row = blankRow();
    setRows((current) => [...current, row]);
    setFocusId(row.id);
  }

  function updateRow(id: number, field: keyof Omit<DraftRow, 'id'>, value: string) {
    setRows((current) => current.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  }

  async function save() {
    if (!cls) return;
    const toAdd = valid.map(({ firstName, middleName, lastName, email }) => ({ firstName, middleName, lastName, email }));
    const savedIds = new Set(filled.filter((r) => checked.get(r.id)?.errors.length === 0).map((r) => r.id));
    const count = `${toAdd.length} ${toAdd.length === 1 ? 'student' : 'students'}`;
    setError('');
    setSaving(true);
    try {
      if (productionMode && productionSession) {
        await addProductionStudents(productionSession, cls.id, toAdd);
        const refreshed = await reloadProduction();
        setStatus(refreshed
          ? `Added ${count} to the database.`
          : `Added ${count} to the database. Refresh the page before adding more.`);
      } else {
        dispatch({ type: 'addStudents', classId: cls.id, students: toAdd });
        setStatus(`Added ${count} to the demo.`);
      }
      // Keep rows that still need fixing; otherwise start over with one empty row.
      // Filter current rows, not the ones captured at click time, so edits made during the save survive.
      setRows((current) => {
        const left = current.filter((r) => !isBlank(r) && !savedIds.has(r.id));
        return left.length ? left : [blankRow()];
      });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeading sub={`${students.length} students`}>
        {cls.subject} – {cls.section}
      </PageHeading>
      <ClassNav classId={cls.id} />

      <section aria-labelledby="roster-h">
        <h2 id="roster-h">Roster</h2>
        <div className="table-scroll" role="region" aria-labelledby="roster-h" tabIndex={0}>
          <table className="sticky-first">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Account</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.id}>
                  <th scope="row">
                    <Link to={`/teacher/classes/${cls.id}/students/${s.id}`}>
                      {s.lastName}, {[s.firstName, s.middleName].filter(Boolean).join(' ')}
                    </Link>
                  </th>
                  <td>{s.email}</td>
                  <td>
                    {productionMode
                      ? 'Roster only'
                      : s.status === 'active' ? 'Active' : <Badge tone="draft">Invite sent</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="import-h">
        <h2 id="import-h">Add students</h2>
        <p>
          Type students into the table. Press Enter or <strong>Add row</strong> for another row. Nothing is saved until
          you press <strong>Add students</strong>.
        </p>
        {productionMode && (
          <p>Use invented names and test email domains: example.com, example.net, example.org, or domains ending in .test, .invalid, or .example.</p>
        )}
        {/* Enter in any cell submits this form, which adds a row; saving is a separate button. */}
        {/* noValidate: the browser's email check would block adding rows; validateRoster reports problems instead. */}
        <form noValidate onSubmit={(event) => { event.preventDefault(); addRow(); }}>
          <div className="table-scroll" role="region" aria-labelledby="draft-h" tabIndex={0}>
            <table className="roster-draft">
              <caption id="draft-h" className="sr-only">New students, not saved yet</caption>
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  <th scope="col">First name</th>
                  <th scope="col">Middle name</th>
                  <th scope="col">Last name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Check</th>
                  <th scope="col"><span className="sr-only">Remove</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const result = checked.get(row.id);
                  const n = index + 1;
                  return (
                    <tr key={row.id} className={result?.errors.length ? 'row-error' : undefined}>
                      <td>{n}</td>
                      {(['firstName', 'middleName', 'lastName', 'email'] as const).map((field) => (
                        <td key={field}>
                          <TextField
                            aria-label={`${FIELD_LABELS[field]}, row ${n}`}
                            type={field === 'email' ? 'email' : 'text'}
                            maxLength={field === 'email' ? 254 : 80}
                            value={row[field]}
                            onChange={(value) => updateRow(row.id, field, value)}
                            isDisabled={saving}
                          >
                            <Input autoFocus={field === 'firstName' && row.id === focusId} spellCheck={false} />
                          </TextField>
                        </td>
                      ))}
                      <td>
                        {!result ? '–' : result.errors.length
                          ? <span className="error-text">⚠ {result.errors.join('; ')}</span>
                          : '✓ OK'}
                      </td>
                      <td>
                        <Button
                          className="react-aria-Button small"
                          aria-label={`Remove row ${n}`}
                          isDisabled={saving}
                          onPress={() => setRows((current) => current.length > 1 ? current.filter((r) => r.id !== row.id) : [blankRow()])}
                        >
                          ✕
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="button-row">
            <Button className="react-aria-Button" type="submit" isDisabled={saving}>+ Add row</Button>
            <Button className="react-aria-Button primary" type="button" isDisabled={saving || valid.length === 0} onPress={save}>
              Add {valid.length} {valid.length === 1 ? 'student' : 'students'}
            </Button>
          </div>
        </form>
        {invalidCount > 0 && (
          <p className="error-text">
            {invalidCount} {invalidCount === 1 ? 'row has' : 'rows have'} problems and won't be added. Fix them, or
            continue without them; they stay in the table.
          </p>
        )}
        {error && <p className="error-text" role="alert">{error}</p>}
        <Status message={status} />

        <h3>Paste many students</h3>
        <TextField value={text} onChange={setText} className="react-aria-TextField" isDisabled={saving}>
          <Label>Paste rows here</Label>
          <Text slot="description">
            Copy columns from Excel or Google Sheets: First name, Middle name, Last name, Email (or First name, Last name, Email).
            A middle name is optional. Full name, Email is also supported. A header row is
            fine. Add at most {MAX_ROSTER_ROWS} students at once.
          </Text>
          <TextArea rows={6} spellCheck={false} />
        </TextField>
        <div className="button-row">
          <Button
            className="react-aria-Button primary"
            isDisabled={saving || !text.trim()}
            onPress={() => {
              const pasted = parseRoster(text, []).map(({ firstName, middleName, lastName, email }) => ({ id: nextRowId++, firstName, middleName: middleName ?? '', lastName, email }));
              setRows((current) => [...current.filter((r) => !isBlank(r)), ...pasted]);
              setText('');
            }}
          >
            Put rows in the table
          </Button>
          <Button className="react-aria-Button" isDisabled={saving} onPress={() => setText(SAMPLE)}>
            Fill with sample rows
          </Button>
        </div>
      </section>
    </>
  );
}
