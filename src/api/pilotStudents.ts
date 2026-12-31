import type { AuthSession } from './auth';
import { request } from './production';

export interface PilotStudentSummary {
  id: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  email: string;
  complete: boolean;
  classIds: string[];
}

export interface PilotStudentProfile {
  studentId: string;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  email: string;
  birthDate: string | null;
  address: string | null;
  studentPhone: string | null;
  primaryName: string | null;
  primaryRelationship: string | null;
  primaryPhone: string | null;
  secondaryName: string | null;
  secondaryRelationship: string | null;
  secondaryPhone: string | null;
}

export type PilotProfileInput = Omit<PilotStudentProfile, 'studentId' | 'email'>;

export interface PilotMedicalRecord {
  id: string;
  kind: 'condition' | 'allergy';
  description: string;
  documents: Array<{ id: string; name: string; type: string }>;
}

export interface PilotMedicalInput {
  id?: string;
  kind: 'condition' | 'allergy';
  description: string;
  documentId?: string;
  fileName?: string;
  fileType?: string;
  data?: string;
}

const DOCUMENT_TRANSFER_TIMEOUT_MS = 120_000;

const action = <T>(session: AuthSession, input: object, readOnly = false, timeoutMs?: number) =>
  request<T>(session, 'pilot-students', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  }, readOnly, timeoutMs);

export const listPilotStudents = (session: AuthSession) =>
  action<PilotStudentSummary[]>(session, { action: 'list' }, true);

export const importPilotStudents = (
  session: AuthSession,
  classId: string,
  students: Array<{ firstName: string; middleName?: string; lastName: string; email: string }>,
) => action<string[]>(session, { action: 'import', classId, students });

export const enrollPilotStudent = (session: AuthSession, classId: string, studentId: string) =>
  action<null>(session, { action: 'enroll', classId, studentId });

export const loadPilotStudentProfile = (session: AuthSession, studentId: string, classId?: string) =>
  action<PilotStudentProfile>(session, { action: 'profile', studentId, classId }, true);

export const updatePilotStudentProfile = (session: AuthSession, studentId: string, profile: PilotProfileInput) =>
  action<PilotStudentProfile>(session, { action: 'updateProfile', studentId, profile });

export const listPilotMedicalRecords = (session: AuthSession, studentId: string, classId?: string) =>
  action<PilotMedicalRecord[]>(session, { action: 'medicalList', studentId, classId }, true);

export const savePilotMedicalRecord = (session: AuthSession, studentId: string, record: PilotMedicalInput) =>
  action<string>(session, { action: 'medicalSave', studentId, record }, false, record.data ? DOCUMENT_TRANSFER_TIMEOUT_MS : undefined);

export const deletePilotMedicalRecord = (session: AuthSession, studentId: string, recordId: string) =>
  action<boolean>(session, { action: 'medicalDelete', studentId, recordId });

export const deletePilotMedicalDocument = (session: AuthSession, studentId: string, recordId: string, documentId: string) =>
  action<boolean>(session, { action: 'medicalDeleteDocument', studentId, recordId, documentId });

export const downloadPilotMedicalDocument = (session: AuthSession, studentId: string, recordId: string, documentId: string, classId?: string) =>
  action<{ name: string; type: string; data: string }>(
    session, { action: 'medicalDownload', studentId, recordId, documentId, classId }, true, DOCUMENT_TRANSFER_TIMEOUT_MS,
  );
