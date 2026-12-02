import React, { useEffect, useRef, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { createWorkout, KINDS, replaceWorkout, type Exercise, type Workout } from '../../../services/dashboards/gymApi';
import { buildInput, draftFromWorkout, emptyDraft, emptySet, lastSetsOf, newEntry, recentExerciseIds, sideKind, type Draft, type DraftEntry, type DraftProblem, type DraftSet } from '../../../services/dashboards/gymModel';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import ExerciseForm from './ExerciseForm';
import ExercisePicker from './ExercisePicker';
import styles from './Gym.module.css';

export interface GymLogProps {
  readonly exercises: Kept<Exercise[]>;
  /** The recent workouts (newest first): where "repeat last time" and the picker's recent exercises come from. */
  readonly workouts: readonly Workout[];
  /** The owner's limitations from the profile: shown as a quiet line, nothing more. */
  readonly limitations: string | null;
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
  readonly workouts: readonly Workout[];
  readonly editing: Workout | null;
  readonly today: string;
  readonly onCancelEdit: () => void;
  readonly onDone: () => Promise<void>;
  readonly onExerciseAdded: () => Promise<void>;
}

const FEELS = [1, 2, 3, 4, 5] as const;

const patchEntry = (draft: Draft, key: string, change: (entry: DraftEntry) => DraftEntry): Draft => ({ ...draft, entries: draft.entries.map((entry) => (entry.key === key ? change(entry) : entry)) });

const patchSet = (entry: DraftEntry, key: string, change: Partial<DraftSet>): DraftEntry => ({ ...entry, sets: entry.sets.map((set) => (set.key === key ? { ...set, ...change } : set)) });

const WorkoutForm: React.FC<FormProps> = ({ exercises, workouts, editing, today, onCancelEdit, onDone, onExerciseAdded }) => {
  const { t } = useDashboardLang();
  const f = t.gym.form;
  const [draft, setDraft] = useState<Draft>(() => (editing ? draftFromWorkout(editing) : emptyDraft(today)));
  const [problem, setProblem] = useState<DraftProblem | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The id of the exercise whose form is open under its entry. */
  const [changing, setChanging] = useState<string | null>(null);

  const add =(exercise: Exercise) => {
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

      <fieldset className={styles.feel}>
        <legend className={styles.legend}>{f.kind}</legend>
        {KINDS.map((kind) => (
          <label key={kind} className={styles.feelOption}>
            <input type="radio" name="gym-kind" checked={draft.kind === kind} onChange={() => setDraft({ ...draft, kind })} />
            <span>{t.gym.kinds[kind]}</span>
          </label>
        ))}
        {draft.kind !== 'strength' && (
          <label className={styles.inlineField}>
            <span className={styles.label}>{f.duration}</span>
            <input type="text" inputMode="numeric" className={styles.cell} value={draft.duration} onChange={(event) => setDraft({ ...draft, duration: event.target.value })} />
          </label>
        )}
      </fieldset>

      {/* A stretch or cardio session is a duration and a note: no exercise rows. */}
      {draft.kind === 'strength' && (
        <ExercisePicker
          exercises={exercises}
          recentIds={recentExerciseIds(workouts)}
          onPick={(exercise) => {
            add(exercise);
            // A new exercise is in the catalogue now: the list is asked for again.
            if (!exercises.some((known) => known.id === exercise.id)) void onExerciseAdded();
          }}
        />
      )}

      {draft.kind === 'strength' && draft.entries.length > 0 && (
        <ul className={styles.entries} aria-label={f.entries}>
          {draft.entries.map((entry) => {
            const known = exercises.find((exercise) => exercise.id === entry.exerciseId);
            const side = known ? sideKind(known) : null;
            const hasLast = lastSetsOf(workouts, entry.exerciseId) !== null;
            return (
              <li key={entry.key}>
                <fieldset className={styles.entry}>
                  <legend className={styles.entryName}>{entry.exerciseName}</legend>
                  <div className={styles.entryHead}>
                    <span className={styles.meta}>{side === 'hand' ? f.perHandHint : side === 'side' ? f.perSideHint : ''}</span>
                    <div className={styles.setRowActions}>
                      {known && (
                        <button type="button" className={styles.ghost} aria-expanded={changing === known.id} aria-label={`${f.editOpen}: ${entry.exerciseName}`} onClick={() => setChanging(changing === known.id ? null : known.id)}>
                          {f.editOpen}
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.ghost}
                        disabled={!hasLast}
                        title={hasLast ? undefined : f.repeatNone}
                        aria-label={`${f.repeatLast}: ${entry.exerciseName}`}
                        onClick={() => {
                          const last = lastSetsOf(workouts, entry.exerciseId);
                          if (last) setDraft(patchEntry(draft, entry.key, (own) => ({ ...own, sets: last })));
                        }}
                      >
                        {f.repeatLast}
                      </button>
                      <button type="button" className={styles.ghost} aria-label={`${f.removeExercise}: ${entry.exerciseName}`} onClick={() => setDraft({ ...draft, entries: draft.entries.filter((other) => other.key !== entry.key) })}>
                        {f.removeExercise}
                      </button>
                    </div>
                  </div>
                  {known && changing === known.id && (
                    <ExerciseForm
                      exercise={known}
                      initialName={known.name}
                      onCancel={() => setChanging(null)}
                      onDone={() => {
                        setChanging(null);
                        // The catalogue changed: asked for again, so the hints (per hand or side) follow.
                        void onExerciseAdded();
                      }}
                    />
                  )}
                  <label className={styles.field}>
                    <span className={styles.label}>{f.setup}</span>
                    <input type="text" className={styles.input} value={entry.setup} maxLength={200} placeholder={f.setupPlaceholder} onChange={(event) => setDraft(patchEntry(draft, entry.key, (own) => ({ ...own, setup: event.target.value })))} />
                  </label>
                  <div className={styles.setHead} aria-hidden="true">
                    <span />
                    <span>{f.weight}</span>
                    <span>{f.reps}</span>
                    <span>{f.level}</span>
                    <span />
                  </div>
                  <ul className={styles.sets}>
                    {entry.sets.map((set, index) => (
                      <li key={set.key}>
                        <div role="group" aria-label={fill(f.setN, { n: index + 1 })} className={styles.setRow}>
                          <span className={styles.setNo} aria-hidden="true">
                            {index + 1}
                          </span>
                          <input type="text" inputMode="decimal" aria-label={f.weight} className={styles.cell} value={set.weight} onChange={(event) => setDraft(patchEntry(draft, entry.key, (own) => patchSet(own, set.key, { weight: event.target.value })))} />
                          <input type="text" inputMode="numeric" aria-label={f.reps} className={styles.cell} value={set.reps} onChange={(event) => setDraft(patchEntry(draft, entry.key, (own) => patchSet(own, set.key, { reps: event.target.value })))} />
                          <input type="text" inputMode="numeric" aria-label={f.level} className={styles.cell} value={set.level} onChange={(event) => setDraft(patchEntry(draft, entry.key, (own) => patchSet(own, set.key, { level: event.target.value })))} />
                          <span className={styles.setRowActions}>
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
                              ×
                            </button>
                          </span>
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
        <textarea className={styles.textarea} rows={2} value={draft.note} maxLength={1000} onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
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
const GymLog: React.FC<GymLogProps> = ({ exercises, workouts, limitations, editing, today, onCancelEdit, onSaved, onExerciseAdded }) => {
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
        {limitations && <p className={styles.meta}>{fill(f.limitationsLine, { text: limitations })}</p>}
        {exercises.status === 'loading' && <LoadingBlock rows={3} />}
        {exercises.status === 'error' && <InlineError message={f.exercisesFailed} onRetry={() => void exercises.reload()} />}
        {exercises.value && <WorkoutForm key={`${editing?.id ?? 'new'}-${version}`} exercises={exercises.value} workouts={workouts} editing={editing} today={today} onCancelEdit={onCancelEdit} onDone={done} onExerciseAdded={onExerciseAdded} />}
        <p role="status" className={styles.ok}>
          {saved && !editing ? f.saved : ''}
        </p>
      </div>
    </section>
  );
};

export default GymLog;
