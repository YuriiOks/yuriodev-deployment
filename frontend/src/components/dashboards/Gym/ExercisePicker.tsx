import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { ApiError } from '../../../services/dashboards/liveApi';
import { createExercise, EQUIPMENT, MUSCLES, type Equipment, type Exercise, type MuscleId } from '../../../services/dashboards/gymApi';
import styles from './Gym.module.css';

export interface ExercisePickerProps {
  readonly exercises: readonly Exercise[];
  /** An exercise was chosen from the catalogue, or has just been added. */
  readonly onPick: (exercise: Exercise) => void;
}

type Failure = 'exists' | 'failed' | 'name' | null;

/** The picker sits inside the workout's form: Enter in its fields must not save the workout. */
const noSubmit = (event: React.KeyboardEvent) => {
  if (event.key === 'Enter') event.preventDefault();
};

const without =(list: readonly MuscleId[], muscle: MuscleId): MuscleId[] => list.filter((entry) => entry !== muscle);

/** Search over the catalogue, and a small inline form to add an exercise that is not in it; the new one is chosen at once. */
const ExercisePicker: React.FC<ExercisePickerProps> = ({ exercises, onPick }) => {
  const { t } = useDashboardLang();
  const f = t.gym.form;
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [equipment, setEquipment] = useState<Equipment>('machine');
  const [perSide, setPerSide] = useState(false);
  const [primary, setPrimary] = useState<readonly MuscleId[]>([]);
  const [secondary, setSecondary] = useState<readonly MuscleId[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);

  const needle = query.trim().toLocaleLowerCase();
  const matches = exercises.filter((exercise) => needle === '' || exercise.name.toLocaleLowerCase().includes(needle));

  const open = () => {
    setName(query.trim());
    setFailure(null);
    setAdding(true);
  };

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
    setBusy(true);
    setFailure(null);
    try {
      const made = await createExercise({
        name: name.trim(),
        equipment,
        per_side: perSide,
        muscles: [...primary.map((muscle) => ({ muscle, role: 'primary' as const })), ...secondary.map((muscle) => ({ muscle, role: 'secondary' as const }))],
      });
      onPick(made);
      setAdding(false);
      setQuery('');
      setName('');
      setPrimary([]);
      setSecondary([]);
      setPerSide(false);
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
    <div className={styles.picker}>
      <label className={styles.field}>
        <span className={styles.label}>{f.findExercise}</span>
        <input type="search" className={styles.input} value={query} placeholder={f.searchPlaceholder} onKeyDown={noSubmit} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {matches.length > 0 ? (
        <ul className={styles.results}>
          {matches.map((exercise) => (
            <li key={exercise.id}>
              <button type="button" className={styles.result} onClick={() => onPick(exercise)}>
                <span>{exercise.name}</span>
                <span className={styles.meta}>
                  {t.gym.equipment[exercise.equipment]}
                  {exercise.archived ? ` · ${f.archivedTag}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.none}>{f.noMatch}</p>
      )}
      {!adding && (
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={open}>
            {f.newExercise}
          </button>
        </div>
      )}
      {adding && (
        <div className={styles.newBox} role="group" aria-label={f.newExercise}>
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
          {musclePicks('primary', f.newPrimary, primary)}
          {musclePicks('secondary', f.newSecondary, secondary)}
          {failure && (
            <p role="alert" className={styles.error}>
              {failure === 'exists' ? f.newExists : failure === 'name' ? f.newNameNeeded : f.newFailed}
            </p>
          )}
          <div className={styles.actions}>
            <button type="button" className={styles.primary} disabled={busy} onClick={() => void save()}>
              {f.newSave}
            </button>
            <button type="button" className={styles.ghost} onClick={() => setAdding(false)}>
              {f.newCancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ExercisePicker;
