import { useEffect, useState } from 'react';
import type { AuthSession } from '../api/auth';
import { errorMessage } from '../api/http';
import {
  deletePilotMedicalRecord,
  deletePilotMedicalDocument,
  downloadPilotMedicalDocument,
  listPilotMedicalRecords,
  loadPilotStudentProfile,
  savePilotMedicalRecord,
  updatePilotStudentProfile,
  type PilotMedicalInput,
  type PilotMedicalRecord,
  type PilotProfileInput,
  type PilotStudentProfile,
} from '../api/pilotStudents';

const fields: Array<{ key: keyof PilotProfileInput; label: string; required?: boolean; type?: string; maxLength?: number }> = [
  { key: 'firstName', label: 'First name', required: true, maxLength: 80 },
  { key: 'middleName', label: 'Middle name', maxLength: 80 },
  { key: 'lastName', label: 'Last name', required: true, maxLength: 80 },
  { key: 'birthDate', label: 'Birthday', required: true, type: 'date' },
  { key: 'address', label: 'Address', required: true, maxLength: 500 },
  { key: 'studentPhone', label: 'Student phone', maxLength: 40 },
  { key: 'primaryName', label: 'Primary contact name', required: true, maxLength: 160 },
  { key: 'primaryRelationship', label: 'Relationship to primary contact', required: true, maxLength: 80 },
  { key: 'primaryPhone', label: 'Primary contact phone', required: true, maxLength: 40 },
  { key: 'secondaryName', label: 'Secondary contact name', maxLength: 160 },
  { key: 'secondaryRelationship', label: 'Relationship to secondary contact', maxLength: 80 },
  { key: 'secondaryPhone', label: 'Secondary contact phone', maxLength: 40 },
];

function readDocument(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !reader.result.includes(',')) {
        reject(new Error('The document could not be read.'));
      } else {
        resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      }
    };
    reader.onerror = () => reject(new Error('The document could not be read.'));
    reader.readAsDataURL(file);
  });
}

export function PilotStudentDetails({
  session, studentId, classId, editable,
}: {
  session: AuthSession;
  studentId: string;
  classId?: string;
  editable: boolean;
}) {
  const [profile, setProfile] = useState<PilotStudentProfile | null>(null);
  const [draft, setDraft] = useState<PilotProfileInput | null>(null);
  const [records, setRecords] = useState<PilotMedicalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<PilotMedicalRecord | null>(null);
  const [kind, setKind] = useState<'condition' | 'allergy'>('condition');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [replaceDocumentId, setReplaceDocumentId] = useState('');
  const [fileKey, setFileKey] = useState(0);

  useEffect(() => {
    let active = true;
    setProfile(null);
    setDraft(null);
    setRecords([]);
    setLoading(true);
    setError('');
    void Promise.all([
      loadPilotStudentProfile(session, studentId, classId),
      listPilotMedicalRecords(session, studentId, classId),
    ]).then(([nextProfile, nextRecords]) => {
      if (!active) return;
      setProfile(nextProfile);
      setDraft(nextProfile);
      setRecords(nextRecords);
    }).catch((caught: unknown) => {
      if (active) setError(errorMessage(caught));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [session, studentId, classId]);

  function resetMedical() {
    setEditing(null);
    setKind('condition');
    setDescription('');
    setFile(null);
    setReplaceDocumentId('');
    setFileKey((current) => current + 1);
  }

  async function saveProfile() {
    if (!draft) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const saved = await updatePilotStudentProfile(session, studentId, draft);
      setProfile(saved);
      setDraft(saved);
      setStatus('Profile saved.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function saveMedical() {
    setBusy(true);
    setError('');
    setStatus('');
    let saved = false;
    try {
      if (kind === 'condition' && !file && !editing) {
        throw new Error('Attach a document for this medical condition.');
      }
      if (file && kind === 'condition' && (file.size === 0 || file.size > 5 * 1024 * 1024 ||
          !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type))) {
        throw new Error('Attach a PDF, JPEG or PNG document no larger than 5 MB.');
      }
      const input: PilotMedicalInput = { id: editing?.id, kind, description };
      if (file && kind === 'condition') {
        input.fileName = file.name;
        input.fileType = file.type;
        input.data = await readDocument(file);
        if (replaceDocumentId) input.documentId = replaceDocumentId;
      }
      await savePilotMedicalRecord(session, studentId, input);
      saved = true;
      resetMedical();
      setRecords(await listPilotMedicalRecords(session, studentId, classId));
      setStatus('Medical information saved.');
    } catch (caught) {
      setError(saved ? `The change was saved, but the list could not be refreshed. ${errorMessage(caught)}` : errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function deleteMedical(record: PilotMedicalRecord) {
    if (!window.confirm('Remove this entry and its documents?')) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await deletePilotMedicalRecord(session, studentId, record.id);
      setRecords((current) => current.filter((item) => item.id !== record.id));
      if (editing?.id === record.id) resetMedical();
      setStatus('Medical information removed.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function deleteDocument(record: PilotMedicalRecord, documentId: string) {
    if (!window.confirm('Remove this document?')) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await deletePilotMedicalDocument(session, studentId, record.id, documentId);
      setRecords((current) => current.map((item) => item.id === record.id
        ? { ...item, documents: item.documents.filter((document) => document.id !== documentId) }
        : item));
      if (editing?.id === record.id) resetMedical();
      setStatus('Document removed.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function download(recordId: string, documentId: string) {
    setBusy(true);
    setError('');
    try {
      const documentData = await downloadPilotMedicalDocument(session, studentId, recordId, documentId, classId);
      const bytes = Uint8Array.from(atob(documentData.data), (character) => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: documentData.type }));
      const link = document.createElement('a');
      link.href = url;
      link.download = documentData.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="student-details-h">
      <h2 id="student-details-h">Student details</h2>
      {loading && <p role="status">Loading student details…</p>}
      {error && <p role="alert" className="error-text">{error}</p>}
      {status && <p role="status">{status}</p>}
      {profile && draft && (
        <>
          <p>Only synthetic information and documents may be used in this pilot.</p>
          {editable ? (
            <form onSubmit={(event) => { event.preventDefault(); void saveProfile(); }}>
              <p>Birthday, address and the primary contact are required. Complete all secondary contact fields if provided.</p>
              {fields.map((field) => (
                <label key={field.key} className="field">{field.label}
                  <input
                    type={field.type ?? 'text'} value={draft[field.key] ?? ''}
                    required={field.required} maxLength={field.maxLength} disabled={busy}
                    onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
                  />
                </label>
              ))}
              <button type="submit" className="react-aria-Button primary" disabled={busy}>Save profile</button>
            </form>
          ) : (
            <dl>
              {fields.map((field) => (
                <div key={field.key}><dt>{field.label}</dt><dd>{profile[field.key] || 'Not provided'}</dd></div>
              ))}
            </dl>
          )}
          <section aria-labelledby="medical-h">
            <h3 id="medical-h">Medical information</h3>
            {records.length === 0 && <p>No medical information recorded.</p>}
            <ul>
              {records.map((record) => (
                <li key={record.id}>
                  <strong>{record.kind === 'condition' ? 'Medical condition' : 'Allergy'}:</strong> {record.description}
                  {record.documents.map((document) => (
                    <span key={document.id}>
                      <button type="button" className="react-aria-Button small" disabled={busy} onClick={() => void download(record.id, document.id)}>Download {document.name}</button>
                      {editable && record.documents.length > 1 && <button type="button" className="react-aria-Button small" disabled={busy} aria-label={`Remove document ${document.name}`} onClick={() => void deleteDocument(record, document.id)}>Remove document</button>}
                    </span>
                  ))}
                  {editable && (
                    <>
                      <button type="button" className="react-aria-Button small" disabled={busy} aria-label={`Edit ${record.kind}: ${record.description}`} onClick={() => {
                        setEditing(record); setKind(record.kind); setDescription(record.description); setFile(null); setReplaceDocumentId(''); setFileKey((current) => current + 1);
                      }}>Edit</button>
                      <button type="button" className="react-aria-Button small" disabled={busy} aria-label={`Remove ${record.kind}: ${record.description}`} onClick={() => void deleteMedical(record)}>Remove</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            {editable && (
              <form onSubmit={(event) => { event.preventDefault(); void saveMedical(); }}>
                <h4>{editing ? 'Edit medical information' : 'Add medical information'}</h4>
                <label className="field">Type
                  <select value={kind} disabled={busy || Boolean(editing)} onChange={(event) => setKind(event.target.value === 'allergy' ? 'allergy' : 'condition')}>
                    <option value="condition">Medical condition</option>
                    <option value="allergy">Allergy</option>
                  </select>
                </label>
                <label className="field">Description
                  <input required maxLength={500} value={description} disabled={busy} onChange={(event) => setDescription(event.target.value)} />
                </label>
                {kind === 'condition' && (
                  <>
                    {editing && <label className="field">Document action
                      <select value={replaceDocumentId} disabled={busy} onChange={(event) => setReplaceDocumentId(event.target.value)}>
                        <option value="">Add another document</option>
                        {editing.documents.map((document) => <option key={document.id} value={document.id}>Replace {document.name}</option>)}
                      </select>
                    </label>}
                    <label className="field">{editing ? 'Document (optional)' : 'Required document (PDF, JPEG or PNG; maximum 5 MB)'}
                      <input key={fileKey} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required={!editing || Boolean(replaceDocumentId)} disabled={busy} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                    </label>
                  </>
                )}
                <button type="submit" className="react-aria-Button primary" disabled={busy}>Save medical information</button>
                {editing && <button type="button" className="react-aria-Button" disabled={busy} onClick={resetMedical}>Cancel editing</button>}
              </form>
            )}
          </section>
        </>
      )}
    </section>
  );
}
