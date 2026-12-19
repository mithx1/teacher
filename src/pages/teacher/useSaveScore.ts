import { saveProductionScore } from '../../api/production';
import { useStore } from '../../data/store';

/** Saves one score in demo or production mode; throws on failure so callers can show the error. */
export function useSaveScore() {
  const { dispatch, productionMode, productionSession } = useStore();
  return async (assessmentId: string, studentId: string, points: number | null, comment: string) => {
    if (productionMode && productionSession) {
      const saved = await saveProductionScore(productionSession, {
        assessmentId,
        studentUserId: studentId,
        points,
        comment,
        note: 'Updated during teacher pilot.',
      });
      dispatch({ type: 'setScore', assessmentId, studentId, points: saved.points, comment: saved.comment, serverState: saved });
    } else {
      dispatch({ type: 'setScore', assessmentId, studentId, points, comment });
    }
  };
}
