// Smoke test: every route renders with the demo data without throwing,
// and the student view never shows draft assessments.
import { renderToReadableStream, renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { RouteErrorBoundary } from './components/Layout';
import { StoreProvider } from './data/store';
import { createDemoState } from './data/demoData';
import type { DemoState } from './data/types';

const render = async (path: string, activeTeacherId = 't1', initialState: DemoState = createDemoState()) => {
  const stream = await renderToReadableStream(
    <StoreProvider initialState={{ ...initialState, activeTeacherId }}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </StoreProvider>,
  );
  await stream.allReady;
  return new Response(stream).text();
};

describe('routes render', () => {
  it('shows navigation and a concise class-first teacher home', async () => {
    const html = await render('/teacher');
    expect(html).toContain('aria-label="Open navigation menu"');
    expect(html).toContain('aria-controls="app-navigation"');
    expect(html).toContain('Main navigation');
    expect(html).toContain('aria-label="Your classes"');
    expect(html).toContain('Open gradebook for Mathematics 9');
    expect(html).not.toContain('href="/teacher/attendance"');
    expect(html).not.toContain('href="/teacher/roster"');
    expect(html).toContain('badge-warn');
    expect(html).toContain('drafts');
    expect(html).not.toContain('Teaching overview');
    expect(html).not.toContain('Submit a report to the principal');
  });

  it.each([
    '/teacher',
    '/teacher/behavior',
    '/teacher/classes/math9-rizal',
    '/teacher/classes/math9-rizal/assessments/m-quiz1',
    '/teacher/classes/math9-rizal/attendance',
    '/teacher/classes/math9-rizal/roster',
    '/teacher/classes/math9-rizal/students/s1',
    '/teacher/classes/math9-rizal/scheme',
    '/student',
    '/student/attendance',
    '/student/classes/math9-rizal',
    '/principal',
    '/nope',
  ])('%s', async (path) => {
    const html = await render(path);
    expect(html).toContain('Demo with fake data');
    expect(html).toContain('<h1');
  });

  it('opens the class page on the editable student-by-assignment grid', async () => {
    const html = await render('/teacher/classes/math9-rizal');
    expect(html).toContain('aria-label="Quiz 1: Quadratic equations score for');
    expect(html).toContain('By category');
  });

  it('shows recovery UI after a route render fails', () => {
    const boundary = new RouteErrorBoundary({ children: null });
    boundary.state = RouteErrorBoundary.getDerivedStateFromError();
    const html = renderToString(boundary.render());

    expect(html).toContain('This page could not be loaded');
    expect(html).toContain('Reload page');
  });

  it('shows sign-in first and keeps the fake-data demo optional', async () => {
    const html = await render('/production');
    expect(html).toContain('app-header auth-header');
    expect(html).not.toContain('Demo with fake data');
    expect(html).not.toContain('View as');
  });

  it('renders an invalid recovery link message instead of not found', async () => {
    const html = await render('/reset-password');
    expect(html).toContain('This reset link is invalid or expired.');
    expect(html).not.toContain('Page not found');
    expect(html).not.toContain('Demo with fake data');
    expect(html).not.toContain('View as');
  });

  it('teacher gradebook shows drafts and grades', async () => {
    const html = await render('/teacher/classes/math9-rizal');
    expect(html).toContain('Seatwork 1');
    expect(html).toContain('Draft');
  });

  it('grading scheme page offers a change action', async () => {
    const html = await render('/teacher/classes/math9-rizal/scheme');
    expect(html).toContain('Change grading scheme');
  });

  it('roster page offers manual and bulk entry', async () => {
    const html = await render('/teacher/classes/math9-rizal/roster');
    expect(html).toContain('+ Add row');
    expect(html).toContain('Add <!-- -->0<!-- --> <!-- -->students');
    expect(html).toContain('Paste many students');
  });

  it('does not offer roster editing in the signed-in pilot', async () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => JSON.stringify({
        accessToken: 'test', refreshToken: 'test', expiresAt: Date.now() + 60_000,
      }),
    });
    try {
      const html = await render('/teacher/classes/math9-rizal/roster');
      expect(html).toContain('Contact the school admin');
      expect(html).not.toContain('Paste many students');
      expect(html).not.toContain('+ Add row');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not show one teacher another teacher’s class route', async () => {
    expect(await render('/teacher/classes/eng9-rizal', 't1')).toContain('Page not found');
    expect(await render('/teacher/classes/math9-rizal', 't2')).toContain('Page not found');
  });

  it('limits student profiles to the teacher’s class and enrolled students', async () => {
    const state = createDemoState();
    state.classes[0].studentIds = state.classes[0].studentIds.filter((id) => id !== 's1');
    expect(await render('/teacher/classes/math9-rizal/students/s1', 't1', state)).toContain('Page not found');
    expect(await render('/teacher/classes/math9-rizal/students/unknown')).toContain('Page not found');
    expect(await render('/teacher/classes/math9-rizal/students/s1', 't2')).toContain('Page not found');
    expect(await render('/teacher/classes/eng9-rizal/students/s1', 't1')).toContain('Page not found');
  });

  it('links students from teacher class screens using the current class', async () => {
    for (const path of [
      '/teacher/classes/math9-rizal',
      '/teacher/classes/math9-rizal/roster',
      '/teacher/classes/math9-rizal/assessments/m-quiz1',
      '/teacher/classes/math9-rizal/attendance',
    ]) {
      expect(await render(path)).toContain('href="/teacher/classes/math9-rizal/students/s1"');
    }
    const alerts = await render('/teacher/classes/eng9-rizal/attendance', 't2');
    expect(alerts).toContain('href="/teacher/classes/eng9-rizal/students/s2"');
  });

  it('shows a loading state while the pilot workspace is being loaded', async () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => JSON.stringify({
        accessToken: 'test', refreshToken: 'test', expiresAt: Date.now() + 60_000,
      }),
    });
    try {
      const html = await render('/teacher/classes/math9-rizal/students/s1');
      expect(html).toContain('Loading student profile');
      expect(html).not.toContain('Page not found');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('student view shows only released work, with "so far" context and markers', async () => {
    const html = await render('/student/classes/math9-rizal');
    expect(html).toContain('Quiz 1: Quadratic equations');
    expect(html).not.toContain('Seatwork 1');
    expect(html).not.toContain('Quarterly exam');
    expect(html).toContain('Based on <!-- -->3<!-- --> scored assignments out of <!-- -->6<!-- --> created.');
    expect(html).toContain('Updated');
    expect(html).toContain('New');
    expect(html).toContain('Re-checked item 7');
  });

  it('shows schedule-based attendance and earlier-period alerts', async () => {
    const html = await render('/teacher/classes/eng9-rizal/attendance', 't2');
    expect(html).toContain('Period roll call');
    expect(html).toContain('Room 204');
    expect(html).toContain('Maria Santos');
    expect(html).toContain('Absent');
    expect(html).toContain('Mathematics 9');
    expect(html).toContain('Not marked');
  });

  it('routes signed-in teachers to the pilot attendance screen, not demo sharing', async () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => JSON.stringify({
        accessToken: 'test', refreshToken: 'test', expiresAt: Date.now() + 60_000,
      }),
    });
    try {
      const html = await render('/teacher/classes/math9-rizal/attendance');
      expect(html).toContain('Teacher pilot.');
      expect(html).toContain('href="/teacher/attendance"');
      expect(html).toContain('href="/teacher/roster"');
      expect(html).toContain('Loading attendance');
      expect(html).not.toContain('Earlier-period follow-up');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('student attendance shows only the selected student’s own schedule and status', async () => {
    const html = await render('/student/attendance');
    expect(html).toContain('My attendance');
    expect(html).toContain('Mathematics 9');
    expect(html).toContain('Present');
    expect(html).toContain('English 9');
    expect(html).toContain('Not marked');
  });

  it('shows the behavior referral workflow to teachers and the principal', async () => {
    const teacherHtml = await render('/teacher/behavior');
    expect(teacherHtml).toContain('Behavior / office referral');
    expect(teacherHtml).toContain('Add a report');

    const principalHtml = await render('/principal');
    expect(principalHtml).toContain('Behavior referrals');
    expect(principalHtml).toContain('Principal action');
    expect(principalHtml).toContain('Current document and progress history');
  });
});
