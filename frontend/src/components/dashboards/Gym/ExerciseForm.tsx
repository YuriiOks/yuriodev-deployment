import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { ApiError } from '../../../services/dashboards/liveApi';
import { createExercise, EQUIPMENT, MUSCLES, updateExercise, type Equipment, type Exercise, type MuscleId } from '../../../services/dashboards/gymApi';
import { formatKg, parseKg } from '../../../services/dashboards/gymWeight';
import styles from './Gym.module.css';

export interface ExerciseFormProps {
  /** The exercise being edited, or null to add a new one. */
  readonly exercise: Exercise | null;
  /** The name typed in the picker: where a new exercise's name starts. */
  readonly initialName: string;
  /** The exercise was saved (added or changed). */
  readonly onDone: (exercise: Exercise) => void;
  readonly onCancel: () => void;
}

type Failure = 'exists' | 'failed' | 'name' | 'bar' | null;

const MAX_BAR_G = 100_000;

/** The form sits inside the workout's form: Enter in its fields must not save the workout. */
const noSubmit = (event: React.KeyboardEvent) => {
  if (event.key === 'Enter') event.preventDefault();
};

const without = (list: readonly MuscleId[], muscle: MuscleId): MuscleId[] => list.filter((entry) => entry !== muscle);

const musclesOf = (exercise: Exercise | null, role: 'primary' | 'secondary'): MuscleId[] => (exercise ? exercise.muscles.filter((entry) => entry.role === role).map((entry) => entry.muscle) : []);

/** Adds an exercise to the catalogue, or edits one (name, equipment, per hand or side, the bar's weight, its muscles). */
const ExerciseForm: React.FC<ExerciseFormProps> = ({ exercise, initialName, onDone, onCancel }) => {
  const { t } = useDashboardLang();
  const f = t.gym.form;
  const [name, setName] = useState(exercise ? exercise.name : initialName);
  const [equipment, setEquipment] = useState<Equipment>(exercise ? exercise.equipment : 'machine');
  const [perSide, setPerSide] = useState(exercise ? exercise.perSide : false);
  const [archived, setArchived] = useState(exercise ? exercise.archived : false);
  const [bar, setBar] = useState(exercise?.barG ? formatKg(exercise.barG) : '');
  const [primary, setPrimary] = useState<readonly MuscleId[]>(musclesOf(exercise, 'primary'));
  const [secondary, setSecondary] = useState<readonly MuscleId[]>(musclesOf(exercise, 'secondary'));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);

  const toggle = (muscle: MuscleId, role: 'primary' | 'secondary') => {
    const mine = role === 'primary' ? primary : secondary;
    const set = role === 'primary' ? setPrimary : setSecondary;
    const other = role === 'primary' ? setSecondary : setPrimary;
    if (mine.includes(muscle)) {
      set(without(mine, muscle));
    } else {
      set([...mine, muscle]);
      other((list) => without(list, muscle));
    }
  };

  const save = async () => {
    if (name.trim() === '') {
      setFailure('name');
      return;
    }
    const barText = bar.trim();
    const barG = barText === '' ? null : parseKg(barText);
    if (barText !== '' && (barG === null || barG > MAX_BAR_G)) {
      setFailure('bar');
      return;
    }
    const muscles = [...primary.map((muscle) => ({ muscle, role: 'primary' as const })), ...secondary.map((muscle) => ({ muscle, role: 'secondary' as const }))];
    setBusy(true);
    setFailure(null);
    try {
      const saved = exercise
        ? await updateExercise(exercise.id, { name: name.trim(), equipment, per_side: perSide, bar_g: barG, archived, muscles })
        : await createExercise({ name: name.trim(), equipment, per_side: perSide, ...(barG === null ? {} : { bar_g: barG }), muscles });
      onDone(saved);
    } catch (error) {
      setFailure(error instanceof ApiError && error.code === 'exercise_exists' ? 'exists' : 'failed');
    } finally {
      setBusy(false);
    }
  };

  const musclePicks = (role: 'primary' | 'secondary', legend: string, chosen: readonly MuscleId[]) => (
    <fieldset className={styles.musclePick}>
      <legend className={styles.legend}>{legend}</legend>
      {MUSCLES.map((muscle) => (
        <label key={muscle} className={styles.muscleChip}>
          <input type="checkbox" checked={chosen.includes(muscle)} onChange={() => toggle(muscle, role)} />
          <span>{t.gym.muscles[muscle]}</span>
        </label>
      ))}
    </fieldset>
  );

  return (
    <div className={styles.newBox} role="group" aria-label={exercise ? f.editExercise : f.newExercise}>
      <label className={styles.field}>
        <span className={styles.label}>{f.newName}</span>
        <input type="text" className={styles.input} value={name} maxLength={60} onKeyDown={noSubmit} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>{f.newEquipment}</span>
        <select className={styles.select} value={equipment} onChange={(event) => setEquipment(event.target.value as Equipment)}>
          {EQUIPMENT.map((kind) => (
            <option key={kind} value={kind}>
              {t.gym.equipment[kind]}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={perSide} onChange={(event) => setPerSide(event.target.checked)} />
        <span>{f.newPerSide}</span>
      </label>
      <label className={styles.field}>
        <span className={styles.label}>{f.newBar}</span>
        <input type="text" inputMode="decimal" className={styles.input} value={bar} onKeyDown={noSubmit} onChange={(event) => setBar(event.target.value)} />
      </label>
      {exercise && (
        <label className={styles.check}>
          <input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} />
          <span>{f.archiveIt}</span>
        </label>
      )}
      {musclePicks('primary', f.newPrimary, primary)}
      {musclePicks('secondary', f.newSecondary, secondary)}
      {failure && (
        <p role="alert" className={styles.error}>
          {failure === 'exists' ? f.newExists : failure === 'name' ? f.newNameNeeded : failure === 'bar' ? f.newBarBad : f.newFailed}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} disabled={busy} onClick={() => void save()}>
          {exercise ? f.editSave : f.newSave}
        </button>
        <button type="button" className={styles.ghost} onClick={onCancel}>
          {f.newCancel}
        </button>
      </div>
    </div>
  );
};

export default ExerciseForm;
