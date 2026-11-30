// Smoke test: every route renders with the demo data without throwing,
// and the student view never shows draft assessments.
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from './App';
import { StoreProvider } from './data/store';
import { createDemoState } from './data/demoData';

const render = (path: string, activeTeacherId = 't1') =>
  renderToString(
    <StoreProvider initialState={{ ...createDemoState(), activeTeacherId }}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </StoreProvider>,
  );

describe('routes render', () => {
  it.each([
    '/teacher',
    '/teacher/behavior',
    '/teacher/classes/math9-rizal',
    '/teacher/classes/math9-rizal/assessments/m-quiz1',
    '/teacher/classes/math9-rizal/attendance',
    '/teacher/classes/math9-rizal/roster',
    '/teacher/classes/math9-rizal/scheme',
    '/student',
    '/student/attendance',
    '/student/classes/math9-rizal',
    '/principal',
    '/production',
    '/nope',
  ])('%s', (path) => {
    const html = render(path);
    expect(html).toContain('Demo with fake data');
    expect(html).toContain('<h1');
  });

  it('teacher gradebook shows drafts and grades', () => {
    const html = render('/teacher/classes/math9-rizal');
    expect(html).toContain('Seatwork 1');
    expect(html).toContain('Draft');
  });

  it('does not show one teacher another teacher’s class route', () => {
    expect(render('/teacher/classes/eng9-rizal', 't1')).toContain('Page not found');
    expect(render('/teacher/classes/math9-rizal', 't2')).toContain('Page not found');
  });

  it('student view shows only released work, with "so far" context and markers', () => {
    const html = render('/student/classes/math9-rizal');
    expect(html).toContain('Quiz 1: Quadratic equations');
    expect(html).not.toContain('Seatwork 1');
    expect(html).not.toContain('Quarterly exam');
    expect(html).toContain('Based on <!-- -->3<!-- --> of <!-- -->6<!-- --> assessments');
    expect(html).toContain('Updated');
    expect(html).toContain('New');
    expect(html).toContain('Re-checked item 7');
  });

  it('shows schedule-based attendance and earlier-period alerts', () => {
    const html = render('/teacher/classes/eng9-rizal/attendance', 't2');
    expect(html).toContain('Period roll call');
    expect(html).toContain('Room 204');
    expect(html).toContain('Maria Santos');
    expect(html).toContain('Absent');
    expect(html).toContain('Mathematics 9');
    expect(html).toContain('Not marked');
  });

  it('student attendance shows only the selected student’s own schedule and status', () => {
    const html = render('/student/attendance');
    expect(html).toContain('My attendance');
    expect(html).toContain('Mathematics 9');
    expect(html).toContain('Present');
    expect(html).toContain('English 9');
    expect(html).toContain('Not marked');
  });

  it('shows the behavior referral workflow to teachers and the principal', () => {
    const teacherHtml = render('/teacher/behavior');
    expect(teacherHtml).toContain('Behavior / office referral');
    expect(teacherHtml).toContain('Add a report');

    const principalHtml = render('/principal');
    expect(principalHtml).toContain('Behavior referrals');
    expect(principalHtml).toContain('Principal action');
    expect(principalHtml).toContain('Current document and progress history');
  });
});
