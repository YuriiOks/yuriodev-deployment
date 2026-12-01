import React, { useEffect, useRef, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { createWorkout, replaceWorkout, type Exercise, type Workout } from '../../../services/dashboards/gymApi';
import { buildInput, draftFromWorkout, emptyDraft, emptySet, newEntry, type Draft, type DraftEntry, type DraftProblem, type DraftSet } from '../../../services/dashboards/gymModel';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import ExercisePicker from './ExercisePicker';
import styles from './Gym.module.css';

export interface GymLogProps {
  readonly exercises: Kept<Exercise[]>;
  /** The workout being edited (its Save is a PUT), or null for a new one. */
  readonly editing: Workout | null;
  /** Today as "YYYY-MM-DD", the default date of a new workout. */
  readonly today: string;
  readonly onCancelEdit: () => void;
  /** The workout was saved: the page asks for its lists again. */
  readonly onSaved: () => Promise<void>;
  /** An exercise was added to the catalogue. */
  readonly onExerciseAdded: () => Promise<void>;
}

interface FormProps {
  readonly exercises: readonly Exercise[];
  readonly editing: Workout | null;
  readonly today: string;
  readonly onCancelEdit: () => void;
  readonly onDone: () => Promise<void>;
  readonly onExerciseAdded: () => Promise<void>;
}

const FEELS = [1, 2, 3, 4, 5] as const;

const patchEntry = (draft: Draft, key: string, change: (entry: DraftEntry) => DraftEntry): Draft => ({ ...draft, entries: draft.entries.map((entry) => (entry.key === key ? change(entry) : entry)) });

const patchSet = (entry: DraftEntry, key: string, change: Partial<DraftSet>): DraftEntry => ({ ...entry, sets: entry.sets.map((set) => (set.key === key ? { ...set, ...change } : set)) });

const WorkoutForm: React.FC<FormProps> = ({ exercises, editing, today, onCancelEdit, onDone, onExerciseAdded }) => {
  const { t } = useDashboardLang();
  const f = t.gym.form;
  const [draft, setDraft] = useState<Draft>(() => (editing ? draftFromWorkout(editing) : emptyDraft(today)));
  const [problem, setProblem] = useState<DraftProblem | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const add = (exercise: Exercise) => {
    setDraft((current) => ({ ...current, entries: [...current.entries, newEntry(exercise.id, exercise.name)] }));
    setProblem(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const built = buildInput(draft);
    if (!built.ok) {
      setProblem(built.problem);
      return;
    }
    setProblem(null);
    setFailed(false);
    setSaving(true);
    try {
      if (editing) await replaceWorkout(editing.id, built.input);
      else await createWorkout(built.input);
    } catch {
      setFailed(true);
      setSaving(false);
      return;
    }
    await onDone();
  };

  return (
    <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
      <div className={styles.fields}>
        <label className={styles.field}>
          <span className={styles.label}>{f.day}</span>
          <input type="date" className={styles.input} value={draft.day} onChange={(event) => setDraft({ ...draft, day: event.target.value })} />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{f.workoutTitle}</span>
          <input type="text" className={styles.input} value={draft.title} maxLength={80} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
        </label>
      </div>

      <ExercisePicker
        exercises={exercises}
        onPick={(exercise) => {
          add(exercise);
          // A new exercise is in the catalogue now: the list is asked for again.
          if (!exercises.some((known) => known.id === exercise.id)) void onExerciseAdded();
        }}
      />

      {draft.entries.length > 0 && (
        <ul className={styles.sets} aria-label={f.entries}>
          {draft.entries.map((entry) => {
            const perSide = exercises.find((known) => known.id === entry.exerciseId)?.perSide === true;
            return (
              <li key={entry.key}>
                <fieldset className={styles.entry}>
                  <legend className={styles.entryName}>{entry.exerciseName}</legend>
                  <div className={styles.entryHead}>
                    <span className={styles.meta}>{perSide ? f.perSideHint : ''}</span>
                    <button type="button" className={styles.ghost} aria-label={`${f.removeExercise}: ${entry.exerciseName}`} onClick={() => setDraft({ ...draft, entries: draft.entries.filter((other) => other.key !== entry.key) })}>
                      {f.removeExercise}
                    </button>
                  </div>
                  <label className={styles.field}>
                    <span className={styles.label}>{f.setup}</span>
                    <input type="text" className={styles.input} value={entry.setup} maxLength={200} placeholder={f.setupPlaceholder} onChange={(event) => setDraft(patchEntry(draft, entry.key, (own) => ({ ...own, setup: event.target.value })))} />
                  </label>
                  <ul className={styles.sets}>
                    {entry.sets.map((set, index) => (
                      <li key={set.key}>
                        <div role="group" aria-label={fill(f.setN, { n: index + 1 })} className={styles.setRow}>
                          <label className={styles.field}>
                            <span className={styles.label}>{f.weight}</span>
                            <input type="text" inputMode="decimal" className={styles.input} value={set.weight} onChange={(event) => setDraft(patchEntry(draft, entry.key, (own) => patchSet(own, set.key, { weight: event.target.value })))} />
                          </label>
                          <label className={styles.field}>
                            <span className={styles.label}>{f.reps}</span>
                            <input type="text" inputMode="numeric" className={styles.input} value={set.reps} onChange={(event) => setDraft(patchEntry(draft, entry.key, (own) => patchSet(own, set.key, { reps: event.target.value })))} />
                          </label>
                          <label className={styles.field}>
                            <span className={styles.label}>{f.level}</span>
                            <input type="text" inputMode="numeric" className={styles.input} value={set.level} onChange={(event) => setDraft(patchEntry(draft, entry.key, (own) => patchSet(own, set.key, { level: event.target.value })))} />
                          </label>
                          <div className={styles.setRowActions}>
                            <label className={styles.check}>
                              <input type="checkbox" checked={set.warmup} onChange={(event) => setDraft(patchEntry(draft, entry.key, (own) => patchSet(own, set.key, { warmup: event.target.checked })))} />
                              <span>{f.warmup}</span>
                            </label>
                            <button
                              type="button"
                              className={styles.ghost}
                              aria-label={`${f.removeSet} ${index + 1}`}
                              disabled={entry.sets.length === 1}
                              onClick={() => setDraft(patchEntry(draft, entry.key, (own) => ({ ...own, sets: own.sets.filter((other) => other.key !== set.key) })))}
                            >
                              {f.removeSet}
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className={styles.actions}>
                    <button type="button" className={styles.secondary} onClick={() => setDraft(patchEntry(draft, entry.key, (own) => ({ ...own, sets: [...own.sets, emptySet()] })))}>
                      {f.addSet}
                    </button>
                    <button
                      type="button"
                      className={styles.ghost}
                      onClick={() =>
                        setDraft(
                          patchEntry(draft, entry.key, (own) => {
                            const last = own.sets[own.sets.length - 1];
                            return { ...own, sets: [...own.sets, { ...last, key: emptySet().key }] };
                          }),
                        )
                      }
                    >
                      {f.copySet}
                    </button>
                  </div>
                </fieldset>
              </li>
            );
          })}
        </ul>
      )}

      <fieldset className={styles.feel}>
        <legend className={styles.legend}>{f.feel}</legend>
        {FEELS.map((n) => (
          <label key={n} className={styles.feelOption}>
            <input type="radio" name="gym-feel" checked={draft.feel === n} onChange={() => setDraft({ ...draft, feel: n })} />
            <span>{fill(f.feelOption, { n })}</span>
          </label>
        ))}
      </fieldset>

      <label className={styles.field}>
        <span className={styles.label}>{f.workoutNote}</span>
        <textarea className={styles.textarea} value={draft.note} maxLength={1000} onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
      </label>

      {problem && (
        <p role="alert" className={styles.error}>
          {f.problems[problem]}
        </p>
      )}
      {failed && (
        <p role="alert" className={styles.error}>
          {f.saveFailed}
        </p>
      )}
      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={saving}>
          {saving ? f.saving : editing ? f.saveEdit : f.save}
        </button>
        {editing && (
          <button type="button" className={styles.ghost} onClick={onCancelEdit}>
            {f.cancelEdit}
          </button>
        )}
      </div>
    </form>
  );
};

/** The "Log a workout" panel: the form for a new workout, or for the one being edited. The form is remounted (a new key) after every save and every change of what is edited, so it never keeps what was typed for another workout. */
const GymLog: React.FC<GymLogProps> = ({ exercises, editing, today, onCancelEdit, onSaved, onExerciseAdded }) => {
  const { t } = useDashboardLang();
  const f = t.gym.form;
  const [version, setVersion] = useState(0);
  const [saved, setSaved] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // Choosing "edit" on a workout brings the reader to the form.
  useEffect(() => {
    if (editing) heading.current?.focus();
  }, [editing]);
  const done = async () => {
    setSaved(true);
    setVersion((n) => n + 1);
    await onSaved();
  };
  return (
    <section aria-labelledby="gym-log-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-log-title" ref={heading} tabIndex={-1} className={styles.title}>
          {editing ? f.titleEdit : f.title}
        </h2>
      </div>
      <div className={styles.body}>
        {exercises.status === 'loading' && <LoadingBlock rows={3} />}
        {exercises.status === 'error' && <InlineError message={f.exercisesFailed} onRetry={() => void exercises.reload()} />}
        {exercises.value && <WorkoutForm key={`${editing?.id ?? 'new'}-${version}`} exercises={exercises.value} editing={editing} today={today} onCancelEdit={onCancelEdit} onDone={done} onExerciseAdded={onExerciseAdded} />}
        <p role="status" className={styles.ok}>
          {saved && !editing ? f.saved : ''}
        </p>
      </div>
    </section>
  );
};

export default GymLog;
