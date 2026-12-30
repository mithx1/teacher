import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthSession } from '../api/auth';
import { errorMessage } from '../api/http';
import {
  actOnPilotReferral,
  loadPilotReferrals,
  submitPilotReferral,
  unknownWriteOutcome,
} from '../api/production';
import {
  isStudentOut,
  type NewPilotReferral,
  type PilotReferral,
  type ReferralAction,
} from '../api/referrals';

const REFRESH_MS = 30_000;

export function usePilotReferrals(session: AuthSession | null, view: 'teacher' | 'principal') {
  const [referrals, setReferrals] = useState<PilotReferral[] | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  // A response requested before the latest write or read must not replace newer data.
  const revision = useRef(0);
  const pendingEvent = useRef({ key: '', id: '' });
  // Unsaved notes and open cases survive a refresh that moves a case to another section.
  const openCases = useRef(new Set<string>());
  const drafts = useRef(new Map<string, { action: ReferralAction | ''; note: string }>());

  const refresh = useCallback(async () => {
    if (!session) return;
    const requested = ++revision.current;
    try {
      const next = await loadPilotReferrals(session, view);
      if (requested !== revision.current) return;
      setReferrals(next);
      setUpdatedAt(new Date().toISOString());
      setLoadError('');
      return next;
    } catch (caught) {
      if (requested === revision.current) setLoadError(errorMessage(caught));
    }
  }, [session, view]);

  useEffect(() => {
    setReferrals(null);
    void refresh();
    return () => { revision.current += 1; };
  }, [refresh]);

  const polling = !busy && (view === 'principal' || Boolean(referrals?.some(isStudentOut)));
  useEffect(() => {
    if (!polling) return;
    const refreshIfVisible = () => {
      if (document.visibilityState !== 'hidden') void refresh();
    };
    const timer = setInterval(refreshIfVisible, REFRESH_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [polling, refresh]);

  /** Resolves true once the server confirms the change. */
  const write = async (
    operation: (active: AuthSession) => Promise<unknown>,
    wasSaved: (latest: PilotReferral[]) => boolean,
    success: string,
  ) => {
    if (!session || busy) return false;
    setBusy(true);
    setActionError('');
    setStatus('');
    revision.current += 1;
    let saved = false;
    let failure = '';
    try {
      await operation(session);
      saved = true;
    } catch (caught) {
      failure = errorMessage(caught);
    }
    const latest = await refresh();
    // Only a lost response is uncertain. A rejected change was not saved, even if an earlier one was.
    if (failure === unknownWriteOutcome && latest && wasSaved(latest)) saved = true;
    if (saved) setStatus(success);
    else setActionError(failure);
    setBusy(false);
    return saved;
  };

  const submit = (input: NewPilotReferral) =>
    write(
      (active) => submitPilotReferral(active, input),
      (latest) => latest.some((item) =>
        item.id === input.referralId
        && item.classId === input.classId
        && item.studentId === input.studentId
        && item.category === input.category
        && (item.otherCategory ?? '') === (input.otherCategory?.trim() ?? '')
        && Date.parse(item.occurredAt) === Date.parse(input.occurredAt)
        && item.location === input.location.trim()
        && item.description === input.description.trim()
        && item.immediateAction === input.immediateAction.trim()
        && (input.sendToOffice ? typeof item.sentAt === 'string' : item.sentAt === null)),
      input.sendToOffice
        ? 'Report submitted. The principal can see that the student is on the way.'
        : 'Report submitted to the principal.',
    );

  const act = async (referral: PilotReferral, action: ReferralAction, note = '') => {
    // Repeating an uncertain request with the same ID cannot apply it twice.
    const key = JSON.stringify([referral.id, action, note]);
    if (pendingEvent.current.key !== key) pendingEvent.current = { key, id: crypto.randomUUID() };
    const eventId = pendingEvent.current.id;
    const saved = await write((active) => actOnPilotReferral(active, {
      referralId: referral.id,
      eventId,
      action,
      note,
      ...(action === 'close' ? { lastEventId: referral.events.at(-1)?.id } : {}),
    }), (latest) => latest.some((item) => item.events.some((event) => event.id === eventId)),
    `Saved for ${referral.studentName}.`);
    if (saved) pendingEvent.current = { key: '', id: '' };
    return saved;
  };

  return { referrals, updatedAt, loadError, actionError, status, busy, drafts, openCases, refresh, submit, act };
}
