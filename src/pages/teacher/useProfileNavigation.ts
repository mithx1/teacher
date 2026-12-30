import { useEffect, useRef, type MouseEvent } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '../../api/http';

export function useProfileNavigation(setError: (message: string) => void, setStatus: (message: string) => void) {
  const scoreAreaRef = useRef<HTMLElement>(null);
  const pending = useRef(new Set<Promise<void>>());
  const failed = useRef(new Map<string, string>());
  const edits = useRef(0);
  const attempt = useRef(0);
  const mounted = useRef(true);
  const navigate = useNavigate();

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function trackSave(key: string, save: Promise<void>) {
    pending.current.add(save);
    void save.then(
      () => { pending.current.delete(save); failed.current.delete(key); },
      (error: unknown) => { pending.current.delete(save); failed.current.set(key, errorMessage(error)); },
    );
    return save;
  }

  async function openProfile(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const currentAttempt = ++attempt.current;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.matches('input, textarea') && scoreAreaRef.current?.contains(active)) {
      active.blur();
    }
    const invalid = scoreAreaRef.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
    if (invalid) {
      event.preventDefault();
      setError('Fix invalid scores before opening a student profile.');
      invalid.focus();
      return;
    }
    if (pending.current.size === 0 && failed.current.size === 0) return;
    event.preventDefault();
    const editsAtClick = edits.current;
    if (pending.current.size > 0) setStatus('Saving scores before opening the student profile…');
    while (pending.current.size > 0) {
      await Promise.allSettled([...pending.current]);
    }
    if (!mounted.current || currentAttempt !== attempt.current) return;
    setStatus('');
    if (failed.current.size > 0) {
      setError(`${failed.current.values().next().value} Retry or undo the unsaved changes before opening a student profile.`);
      return;
    }
    if (edits.current !== editsAtClick) {
      setStatus('Finish saving your changes, then open the student profile.');
      return;
    }
    void navigate(path);
  }

  return {
    scoreAreaRef,
    trackSave,
    openProfile,
    clearFailure: (key: string) => { failed.current.delete(key); },
    onScoreChange: () => { edits.current += 1; },
  };
}
