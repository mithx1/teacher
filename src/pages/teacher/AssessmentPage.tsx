import { useRef, useState } from 'react';
import { Button, FieldError, Input, Label, TextArea, TextField } from 'react-aria-components';
import { Link, useParams } from 'react-router';
import { releaseProductionAssessment, saveProductionScore } from '../../api/production';
import { Badge, PageHeading, Status, usePageTitle } from '../../components/common';
import { classStudents, formatDate, fullName, getTeacherClass } from '../../data/selectors';
import { useStore } from '../../data/store';
import { scoreKey, type Assessment, type Score, type Student } from '../../data/types';
import { getTemplate } from '../../grading/templates';
import { NotFound } from '../NotFound';

export function AssessmentPage() {
  const { classId = '', assessmentId = '' } = useParams();
  const { state, dispatch, productionMode, productionSession } = useStore();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const cls = getTeacherClass(state, classId);
  const assessment = state.assessments.find((a) => a.id === assessmentId && a.classId === classId);
  usePageTitle(assessment?.title ?? 'Assessment');
  if (!cls || !assessment) return <NotFound />;

  const category = getTemplate(cls.schemeId).categories.find((c) => c.id === assessment.categoryId);
  const students = classStudents(state, cls);

  return (
    <>
      <p className="breadcrumb">
        <Link to={`/teacher/classes/${cls.id}`}>
          ← {cls.subject} – {cls.section}
        </Link>
      </p>
      <PageHeading sub={`${category?.name ?? ''} · ${assessment.maxPoints} points`}>{assessment.title}</PageHeading>

      <div className="release-box">
        {assessment.releasedAt ? (
          <p>
            <Badge tone="released">Released {formatDate(assessment.releasedAt)}</Badge> Students can see these scores.
            If you change a score now, the student sees an "Updated" marker.
          </p>
        ) : (
          <>
            <p>
              <Badge tone="draft">Draft</Badge>{' '}
              {cls.autoRelease
                ? 'This class releases scores automatically, so saving a score releases this assessment.'
                : "Students can't see these scores until you release them."}
            </p>
            {!cls.autoRelease && (
              <Button
                className="react-aria-Button primary"
                onPress={async () => {
                  setError('');
                  try {
                    if (productionMode && productionSession) {
                      const saved = await releaseProductionAssessment(productionSession, assessment.id);
                      dispatch({ type: 'release', assessmentId: assessment.id, releasedAt: saved.releasedAt });
                    } else {
                      dispatch({ type: 'release', assessmentId: assessment.id });
                    }
                    setStatus('Released to students.');
                  } catch (caught) {
                    setError(errorMessage(caught));
                  }
                }}
              >
                Release to students
              </Button>
            )}
          </>
        )}
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      <Status message={status} />

      <p className="muted small-text">Scores save when you leave a field. Comments are optional and released with the score.</p>
      <ul className="score-list">
        {students.map((s) => (
          <ScoreRow
            key={s.id}
            assessment={assessment}
            student={s}
            score={state.scores[scoreKey(assessment.id, s.id)]}
            onSave={async (points, comment) => {
              setError('');
              try {
                if (productionMode && productionSession) {
                  const saved = await saveProductionScore(productionSession, {
                    assessmentId: assessment.id,
                    studentUserId: s.id,
                    points,
                    comment,
                    note: 'Updated during teacher pilot.',
                  });
                  dispatch({
                    type: 'setScore',
                    assessmentId: assessment.id,
                    studentId: s.id,
                    points: saved.points,
                    comment: saved.comment,
                    serverState: saved,
                  });
                } else {
                  dispatch({ type: 'setScore', assessmentId: assessment.id, studentId: s.id, points, comment });
                }
                setStatus(`Saved for ${fullName(s)}.`);
              } catch (caught) {
                setError(errorMessage(caught));
              }
            }}
          />
        ))}
      </ul>
    </>
  );
}

function ScoreRow({
  assessment,
  student,
  score,
  onSave,
}: {
  assessment: Assessment;
  student: Student;
  score: Score | undefined;
  onSave: (points: number | null, comment: string) => Promise<void>;
}) {
  const [points, setPoints] = useState(score?.points?.toString() ?? '');
  const [comment, setComment] = useState(score?.comment ?? '');
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef(false);
  const parsed = points.trim() === '' ? null : Number(points);
  const error =
    parsed !== null && (!Number.isFinite(parsed) || parsed < 0 || parsed > assessment.maxPoints)
      ? `Enter a number from 0 to ${assessment.maxPoints}`
      : undefined;

  const commit = async () => {
    if (error || saveInFlight.current) return;
    const changed = parsed !== (score?.points ?? null) || comment.trim() !== (score?.comment ?? '');
    if (!changed) return;
    saveInFlight.current = true;
    setSaving(true);
    try {
      await onSave(parsed, comment.trim());
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <li>
      <fieldset className="score-row">
        <legend>
          {fullName(student)}
          {score?.updatedAfterReleaseAt && (
            <>
              {' '}
              <Badge tone="updated">Updated {formatDate(score.updatedAfterReleaseAt)}</Badge>
            </>
          )}
        </legend>
        <TextField
          value={points}
          onChange={setPoints}
          onBlur={commit}
          inputMode="decimal"
          isInvalid={Boolean(error)}
          isDisabled={saving}
          className="react-aria-TextField score-field"
        >
          <Label>Score (out of {assessment.maxPoints})</Label>
          <Input />
          <FieldError>{error}</FieldError>
        </TextField>
        <TextField
          value={comment}
          onChange={setComment}
          onBlur={commit}
          isDisabled={saving}
          className="react-aria-TextField comment-field"
        >
          <Label>Comment for student (optional)</Label>
          <TextArea rows={2} maxLength={2000} />
        </TextField>
      </fieldset>
    </li>
  );
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'The score could not be saved.';
