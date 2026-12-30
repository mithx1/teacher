import { useRef, useState } from 'react';
import { Button, FieldError, Input, Label, TextArea, TextField } from 'react-aria-components';
import { Link, useParams } from 'react-router';
import { releaseProductionAssessment } from '../../api/production';
import { Badge, PageHeading, Status, usePageTitle } from '../../components/common';
import { classStudents, formatDate, fullName, getClassScheme, getTeacherClass } from '../../data/selectors';
import { useStore } from '../../data/store';
import { scoreKey, type Assessment, type Score, type Student } from '../../data/types';
import { NotFound } from '../NotFound';
import { errorMessage } from '../../api/http';
import { useSaveScore } from './useSaveScore';
import { useProfileNavigation } from './useProfileNavigation';

export function AssessmentPage() {
  const { classId = '', assessmentId = '' } = useParams();
  const { state, dispatch, productionMode, productionSession } = useStore();
  const saveScore = useSaveScore();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const { scoreAreaRef, trackSave, openProfile, clearFailure, onScoreChange } = useProfileNavigation(setError, setStatus);
  const cls = getTeacherClass(state, classId);
  const assessment = state.assessments.find((a) => a.id === assessmentId && a.classId === classId);
  usePageTitle(assessment?.title ?? 'Assignment');
  if (!cls || !assessment) return <NotFound />;

  const category = getClassScheme(cls).categories.find((c) => c.id === assessment.categoryId);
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
                ? 'This class releases scores automatically, so saving a score releases this assignment.'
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
      <ul className="score-list" ref={(element) => { scoreAreaRef.current = element; }}>
        {students.map((s) => (
          <ScoreRow
            key={s.id}
            assessment={assessment}
            student={s}
            score={state.scores[scoreKey(assessment.id, s.id)]}
            onScoreChange={onScoreChange}
            onOpenProfile={openProfile}
            onUnchanged={() => clearFailure(scoreKey(assessment.id, s.id))}
            onSave={async (points, comment) => {
              setError('');
              try {
                await trackSave(scoreKey(assessment.id, s.id), saveScore(assessment.id, s.id, points, comment));
                setStatus(`Saved for ${fullName(s)}.`);
              } catch (caught) {
                setError(errorMessage(caught));
                throw caught;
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
  onScoreChange,
  onOpenProfile,
  onUnchanged,
  onSave,
}: {
  assessment: Assessment;
  student: Student;
  score: Score | undefined;
  onScoreChange: () => void;
  onOpenProfile: ReturnType<typeof useProfileNavigation>['openProfile'];
  onUnchanged: () => void;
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
    if (!changed) {
      onUnchanged();
      return;
    }
    saveInFlight.current = true;
    setSaving(true);
    try {
      await onSave(parsed, comment.trim());
    } catch {
      // The page displays the save error and keeps the entered values.
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <li>
      <fieldset className="score-row">
        <legend>
          <Link
            to={`/teacher/classes/${assessment.classId}/students/${student.id}`}
            onClick={(event) => void onOpenProfile(event, `/teacher/classes/${assessment.classId}/students/${student.id}`)}
          >{fullName(student)}</Link>
          {score?.updatedAfterReleaseAt && (
            <>
              {' '}
              <Badge tone="updated">Updated {formatDate(score.updatedAfterReleaseAt)}</Badge>
            </>
          )}
        </legend>
        <TextField
          value={points}
          onChange={(value) => { onScoreChange(); setPoints(value); }}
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
          onChange={(value) => { onScoreChange(); setComment(value); }}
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
