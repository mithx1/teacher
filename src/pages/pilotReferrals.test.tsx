// @vitest-environment happy-dom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PilotReferral } from '../api/referrals';
import { PilotPrincipalPage } from './principal/PilotPrincipalPage';
import { OfficeNotice } from './student/StudentHome';
import { PilotBehaviorPage } from './teacher/PilotBehaviorPage';

const session = { accessToken: 'access', refreshToken: 'refresh', expiresAt: 2_000_000_000_000 };
vi.mock('../data/store', async () => {
  const { createDemoState } = await import('../data/demoData');
  const state = createDemoState();
  return {
    useStore: () => ({
      state,
      productionMode: true,
      productionSession: session,
      principal: true,
      databaseStatus: 'principal',
    }),
  };
});

const referral = (overrides: Partial<PilotReferral> = {}): PilotReferral => ({
  id: 'case-1',
  classId: 'math9-rizal',
  studentId: 's1',
  subject: 'Mathematics 9',
  section: 'Rizal',
  studentName: 'Sample Student',
  teacherName: 'Sample Teacher',
  category: 'disruption',
  occurredAt: '2026-11-30T01:00:00Z',
  location: '',
  description: 'Interrupted the lesson.',
  immediateAction: '',
  stage: 'submitted',
  visit: null,
  sentAt: null,
  waitingForTeacher: false,
  events: [
    { id: 'event-1', action: 'submitted', actorName: 'Sample Teacher', note: '', occurredAt: '2026-11-30T01:05:00Z' },
  ],
  ...overrides,
});

describe('pilot behavior referrals', () => {
  let container: HTMLDivElement;
  let root: Root;
  let referrals: PilotReferral[];
  let posts: Array<Record<string, unknown>>;
  let onPost: (body: Record<string, unknown>) => Response;

  beforeEach(() => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    referrals = [];
    posts = [];
    onPost = () => new Response(JSON.stringify(referrals[0] ?? {}));
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return new Response(JSON.stringify(referrals));
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posts.push(body);
      return onPost(body);
    }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const render = (page: ReactNode) =>
    act(async () => root.render(<MemoryRouter>{page}</MemoryRouter>));
  const buttons = () => [...container.querySelectorAll('button')].map((item) => item.textContent);
  const click = (text: string) => act(async () => {
    const found = [...container.querySelectorAll('button')].find((item) => item.textContent === text);
    if (!found) throw new Error(`Missing button: ${text}`);
    found.click();
  });
  const fill = (selector: string, value: string) => act(async () => {
    const field = container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(selector)!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  const submitForm = (selector: string) => act(async () => {
    container.querySelector(selector)!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  const fillReport = async () => {
    await fill('#referral-class', 'math9-rizal');
    await fill('#referral-student', 's1');
    expect(container.querySelector<HTMLInputElement>('#referral-date')!.value).toBe('');
    await fill('#referral-date', '2026-11-30T09:00');
    await fill('#referral-category', 'disruption');
    await fill('#referral-location', 'Room 1');
    await fill('#referral-description', 'Interrupted the lesson.');
    await act(async () => container.querySelector<HTMLInputElement>('input[type=radio]')!.click());
  };

  it('retries a failed report with the same ID and keeps what the teacher wrote', async () => {
    await render(<PilotBehaviorPage />);
    onPost = () => new Response('{"error":"principal_not_configured"}', { status: 409 });
    await fillReport();
    await submitForm('.form-card form');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Nothing was submitted');
    expect(container.querySelector<HTMLTextAreaElement>('#referral-description')!.value)
      .toBe('Interrupted the lesson.');

    onPost = () => new Response(JSON.stringify(referral()));
    await submitForm('.form-card form');
    expect(posts).toHaveLength(2);
    expect(posts[1]).toMatchObject({ operation: 'submit', studentId: 's1', occurredAt: '2026-11-30T01:00:00.000Z', sendToOffice: true });
    expect(posts[1].referralId).toBe(posts[0].referralId);
    expect(container.querySelector<HTMLTextAreaElement>('#referral-description')!.value).toBe('');
  });

  it('requires a nonblank location and submits optional other behavior details', async () => {
    await render(<PilotBehaviorPage />);
    await fillReport();
    const location = container.querySelector<HTMLInputElement>('#referral-location')!;
    expect(location.required).toBe(true);
    await fill('#referral-location', '   ');
    expect(location.checkValidity()).toBe(false);
    await fill('#referral-location', '  Hallway  ');
    expect(location.checkValidity()).toBe(true);
    expect(container.querySelector('#referral-other-category')).toBeNull();
    await fill('#referral-category', 'other');
    await fill('#referral-other-category', '  Leaving class  ');
    await submitForm('.form-card form');
    expect(posts[0]).toMatchObject({
      category: 'other', otherCategory: 'Leaving class', location: 'Hallway',
    });
    expect(container.querySelector('#referral-other-category')).toBeNull();
  });

  it('shows other behavior details to the principal and reporting teacher', async () => {
    referrals = [referral({ category: 'other', otherCategory: 'Leaving class' })];
    await render(<PilotPrincipalPage />);
    expect(container.textContent).toContain('Other: Leaving class');
    await render(<PilotBehaviorPage />);
    expect(container.textContent).toContain('Other: Leaving class');
  });

  it('treats a report as submitted when only the response was lost', async () => {
    await render(<PilotBehaviorPage />);
    onPost = (body) => {
      referrals = [referral({
        id: String(body.referralId),
        location: 'Room 1',
        visit: 'returned',
        sentAt: '2026-11-30T01:05:00Z',
      })];
      throw new Error('Connection lost');
    };
    await fillReport();
    await submitForm('.form-card form');
    expect(container.querySelector('[role=alert]')).toBeNull();
    expect(container.textContent).toContain('Report submitted.');
    expect(container.querySelector<HTMLTextAreaElement>('#referral-description')!.value).toBe('');
  });

  it('keeps edited other details when both submission responses are lost', async () => {
    await render(<PilotBehaviorPage />);
    const respond = globalThis.fetch;
    let online = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (!online && init?.method !== 'POST') throw new Error('Offline');
      return respond(url, init);
    }));
    onPost = (body) => {
      referrals = [referral({
        id: String(body.referralId),
        category: 'other',
        otherCategory: 'Leaving class',
        location: 'Room 1',
        visit: 'sent',
        sentAt: '2026-11-30T01:05:00Z',
      })];
      throw new Error('Connection lost');
    };
    await fillReport();
    await fill('#referral-category', 'other');
    await fill('#referral-other-category', 'Leaving class');
    await submitForm('.form-card form');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('may already have been saved');

    await fill('#referral-other-category', 'Late arrival');
    online = true;
    onPost = () => { throw new Error('Connection lost'); };
    await submitForm('.form-card form');
    expect(posts).toHaveLength(2);
    expect(posts[1].referralId).toBe(posts[0].referralId);
    expect(container.querySelector('[role=alert]')?.textContent).toContain('may already have been saved');
    expect(container.textContent).not.toContain('Report submitted.');
    expect(container.querySelector<HTMLInputElement>('#referral-other-category')!.value).toBe('Late arrival');
  });

  it.each([
    ['class', { classId: 'different' }],
    ['student', { studentId: 'different' }],
    ['category', { category: 'other' }],
    ['other details', { otherCategory: 'different' }],
    ['time', { occurredAt: '2026-11-30T02:00:00Z' }],
    ['location', { location: 'different' }],
    ['description', { description: 'different' }],
    ['immediate action', { immediateAction: 'different' }],
    ['office visit', { visit: null, sentAt: null }],
  ] satisfies Array<[string, Partial<PilotReferral>]>)(
    'does not confirm a lost response when the saved %s differs',
    async (_field, changed) => {
      await render(<PilotBehaviorPage />);
      onPost = (body) => {
        referrals = [referral({
          id: String(body.referralId),
          location: 'Room 1',
          visit: 'sent',
          sentAt: '2026-11-30T01:05:00Z',
          ...changed,
        })];
        throw new Error('Connection lost');
      };
      await fillReport();
      await submitForm('.form-card form');
      expect(container.querySelector('[role=alert]')?.textContent).toContain('may already have been saved');
      expect(container.textContent).not.toContain('Report submitted.');
      expect(container.querySelector<HTMLTextAreaElement>('#referral-description')!.value)
        .toBe('Interrupted the lesson.');
    },
  );

  it('does not claim a changed report was submitted when the server rejects it', async () => {
    await render(<PilotBehaviorPage />);
    const respond = globalThis.fetch;
    let online = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (!online && init?.method !== 'POST') throw new Error('Offline');
      return respond(url, init);
    }));
    onPost = (body) => {
      referrals = [referral({ id: String(body.referralId) })];
      throw new Error('Connection lost');
    };
    await fillReport();
    const choose = (index: number) => act(async () =>
      container.querySelectorAll<HTMLInputElement>('input[type=radio]')[index].click());
    await choose(1);
    await submitForm('.form-card form');

    online = true;
    onPost = () => new Response('{"error":"operation_target_mismatch"}', { status: 409 });
    await choose(0);
    await submitForm('.form-card form');
    expect(posts.map((body) => body.sendToOffice)).toEqual([false, true]);
    expect(container.querySelector('[role=alert]')?.textContent).toContain('already used with different details');
    expect(container.textContent).not.toContain('on the way');
    expect(container.querySelector<HTMLTextAreaElement>('#referral-description')!.value)
      .toBe('Interrupted the lesson.');
  });

  it('offers only the steps that are valid for the visit and viewer', async () => {
    referrals = [referral({ stage: 'in_review', visit: 'sent', sentAt: '2026-11-30T01:05:00Z' })];
    await render(<PilotPrincipalPage />);
    expect(buttons()).toEqual(['Refresh', 'Mark arrived', 'Cancel visit']);
    expect(container.querySelector('option[value=close]')).toBeNull();

    referrals = [referral({ stage: 'in_review', visit: 'arrived' })];
    await click('Refresh');
    expect(buttons()).toEqual(['Refresh', 'Mark returned']);
  });

  it('keeps the case open and the unsaved note when a refresh moves the case', async () => {
    referrals = [referral({ stage: 'in_review', visit: 'arrived' })];
    await render(<PilotPrincipalPage />);
    await act(async () => {
      const details = container.querySelector<HTMLDetailsElement>('.referral-card details')!;
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
    });
    await fill('#note-case-1-action', 'private_note');
    await fill('#note-case-1', 'Draft note');
    referrals = [referral({ stage: 'in_review', visit: 'returned' })];
    await click('Refresh');
    expect(container.querySelector<HTMLTextAreaElement>('#note-case-1')!.value).toBe('Draft note');
    const isOpen = () => container.querySelector<HTMLDetailsElement>('.referral-card details')!.open;
    expect(isOpen()).toBe(true);

    await submitForm('.principal-action');
    expect(posts[0]).toMatchObject({ action: 'private_note', note: 'Draft note' });
    expect(isOpen()).toBe(true);
  });

  it('closes against the latest entry the principal has seen', async () => {
    referrals = [referral({
      stage: 'in_review',
      events: [...referral().events, {
        id: 'event-2', action: 'start_review', actorName: 'Principal', note: '', occurredAt: '2026-11-30T02:00:00Z',
      }],
    })];
    await render(<PilotPrincipalPage />);
    await fill('#note-case-1-action', 'close');
    await fill('#note-case-1', 'Spoke with the student.');
    onPost = () => new Response('{"error":"referral_changed"}', { status: 409 });
    await submitForm('.principal-action');
    expect(posts[0]).toMatchObject({
      operation: 'act', action: 'close', note: 'Spoke with the student.', lastEventId: 'event-2',
    });
    expect(container.querySelector('[role=alert]')?.textContent).toContain('changed since you opened it');
  });

  it('refreshes the principal page while it is open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await render(<PilotPrincipalPage />);
    referrals = [referral()];
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(container.textContent).toContain('New reports (1)');
  });

  it('shows a student the office notice only when the server says so', async () => {
    let goToOffice = false;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ goToOffice }))));
    await render(<OfficeNotice session={session} />);
    expect(container.textContent).toBe('');
    goToOffice = true;
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(container.textContent).toBe('Please go to the principal’s office now.');
  });
});
