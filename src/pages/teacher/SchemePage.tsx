import { useState } from 'react';
import { useParams } from 'react-router';
import { setProductionGradingScheme } from '../../api/production';
import { errorMessage } from '../../api/http';
import { ClassNav, PageHeading, usePageTitle } from '../../components/common';
import { getClassScheme, getTeacherClass } from '../../data/selectors';
import { useStore } from '../../data/store';
import type { ClassRoom } from '../../data/types';
import { copyTemplate, TEMPLATES } from '../../grading/templates';
import { validateScheme } from '../../grading/engine';
import type { GradingScheme } from '../../grading/types';
import { NotFound } from '../NotFound';

export function SchemePage() {
  const { classId = '' } = useParams();
  const { state } = useStore();
  const cls = getTeacherClass(state, classId);
  usePageTitle(cls ? `Grading scheme · ${cls.subject} – ${cls.section}` : 'Grading scheme');
  if (!cls) return <NotFound />;
  return <SchemeDetails key={cls.id} cls={cls} />;
}

function SchemeDetails({ cls }: { cls: ClassRoom }) {
  const { dispatch, productionMode, productionSession, reloadProduction } = useStore();
  const scheme = getClassScheme(cls);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<GradingScheme>(() => structuredClone(scheme));
  const [selectedTemplateId, setSelectedTemplateId] = useState(cls.schemeId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const chooseTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    setDraft(copyTemplate(templateId));
  };

  const save = async () => {
    if (busy) return;
    const problems = validateScheme(draft);
    if (problems.length) {
      setError(problems.join(' '));
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (productionMode && productionSession) {
        await setProductionGradingScheme(productionSession, cls.id, {
          schemeId: selectedTemplateId,
          scheme: draft,
        });
        if (!await reloadProduction()) {
          throw new Error('The scheme was saved, but the class could not be refreshed. Reload the page.');
        }
      } else {
        dispatch({
          type: 'setGradingScheme',
          classId: cls.id,
          schemeId: selectedTemplateId,
          override: draft,
        });
      }
      setEditing(false);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading sub={scheme.name}>
        {cls.subject} – {cls.section}
      </PageHeading>
      <ClassNav classId={cls.id} />

      {scheme.note && (
        <p className="warning" role="note">
          <strong>Placeholder:</strong> {scheme.note}
        </p>
      )}

      {!editing ? (
        <button type="button" className="primary" onClick={() => {
          setDraft(structuredClone(scheme));
          setSelectedTemplateId(cls.schemeId);
          setError('');
          setEditing(true);
        }}>
          Change grading scheme
        </button>
      ) : (
        <section aria-labelledby="edit-h">
          <h2 id="edit-h">Change grading scheme</h2>
          <label htmlFor="scheme-template">Template</label>
          <select
            id="scheme-template"
            value={selectedTemplateId}
            onChange={(event) => chooseTemplate(event.target.value)}
          >
            {TEMPLATES.map((template) => (
              <option key={template.id} value={template.id}>{template.name}</option>
            ))}
          </select>
          <p className="warning" role="note">
            Saving recalculates grades from existing scores. Previously released grades remain visible.
          </p>
          <div className="field">
            <label htmlFor="scheme-name">Scheme name</label>
            <input
              id="scheme-name"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </div>
          <fieldset className="scheme-categories">
            <legend>Categories</legend>
            {draft.categories.map((category, index) => (
              <div className="scheme-category-row" key={category.id}>
                <div className="field">
                  <label htmlFor={`category-name-${category.id}`}>Category {index + 1}</label>
                  <input
                    id={`category-name-${category.id}`}
                    value={category.name}
                    onChange={(event) => setDraft({
                      ...draft,
                      categories: draft.categories.map((item) =>
                        item.id === category.id ? { ...item, name: event.target.value } : item
                      ),
                    })}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`category-weight-${category.id}`}>
                    Weight (%)<span className="sr-only"> for category {index + 1}</span>
                  </label>
                  <input
                    id={`category-weight-${category.id}`}
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={category.weight}
                    onChange={(event) => setDraft({
                      ...draft,
                      categories: draft.categories.map((item) =>
                        item.id === category.id ? { ...item, weight: Number(event.target.value) } : item
                      ),
                    })}
                  />
                </div>
              </div>
            ))}
          </fieldset>
          <div className="field">
            <label htmlFor="passing-grade">Passing grade</label>
            <input
              id="passing-grade"
              type="number"
              min="0"
              max="100"
              value={draft.passingGrade}
              onChange={(event) => setDraft({ ...draft, passingGrade: Number(event.target.value) })}
            />
          </div>
          <div className="field">
            <label htmlFor="grade-decimals">Initial grade decimal places</label>
            <input
              id="grade-decimals"
              type="number"
              min="0"
              max="4"
              value={draft.initialGradeDecimals}
              onChange={(event) => setDraft({ ...draft, initialGradeDecimals: Number(event.target.value) })}
            />
          </div>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={Boolean(draft.transmutation)}
              onChange={(event) => setDraft({
                ...draft,
                transmutation: event.target.checked
                  ? copyTemplate(selectedTemplateId).transmutation
                  : undefined,
              })}
            />
            Convert initial grades with a transmutation table
          </label>
          {error && <p className="error-text" role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="button" onClick={() => setEditing(false)} disabled={busy}>Cancel</button>
            <button type="button" className="primary" onClick={save} disabled={busy}>
              {busy ? 'Saving…' : 'Save scheme'}
            </button>
          </div>
        </section>
      )}

      <section aria-labelledby="cat-h">
        <h2 id="cat-h">Categories and weights</h2>
        <div className="table-scroll" role="region" aria-labelledby="cat-h" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col">Weight</th>
              </tr>
            </thead>
            <tbody>
              {scheme.categories.map((c) => (
                <tr key={c.id}>
                  <th scope="row">{c.name}</th>
                  <td>{c.weight}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {cls.schemeOverride && (
          <p className="muted small-text">This scheme has class-specific edits.</p>
        )}
      </section>

      <section aria-labelledby="how-h">
        <h2 id="how-h">How a quarter grade is calculated</h2>
        <ol>
          <li>For each category, add up the points earned and divide by the points possible to get a percentage.</li>
          <li>Multiply each category's percentage by its weight and add them up. This gives the initial grade, rounded to {scheme.initialGradeDecimals} decimal places.</li>
          <li>{scheme.transmutation ? 'Convert the initial grade with the transmutation table' : 'Round the initial grade'} to get the report-card grade. Passing is {scheme.passingGrade}.</li>
          <li>During the quarter, categories with no released scores yet are left out, and the others are scaled up to 100%.</li>
        </ol>
      </section>

      <section aria-labelledby="desc-h">
        <h2 id="desc-h">Descriptors</h2>
        <ul>
          {[...scheme.descriptors]
            .sort((a, b) => b.min - a.min)
            .map((d, i, arr) => (
              <li key={d.label}>
                {d.label}: {i === 0 ? `${d.min}–100` : d.min === 0 ? `below ${arr[i - 1].min}` : `${d.min}–${arr[i - 1].min - 1}`}
              </li>
            ))}
        </ul>
      </section>

      {scheme.transmutation && (
        <details>
          <summary>Show transmutation table ({scheme.transmutation.length} rows)</summary>
          <div className="table-scroll" role="region" aria-label="Transmutation table" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Initial grade</th>
                  <th scope="col">Report-card grade</th>
                </tr>
              </thead>
              <tbody>
                {scheme.transmutation.map((r) => (
                  <tr key={r.grade}>
                    <td>{r.min === r.max ? r.min.toFixed(2) : `${r.min.toFixed(2)}–${r.max.toFixed(2)}`}</td>
                    <td>{r.grade}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}
