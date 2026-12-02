import React, { useId, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { fill } from '../../../services/dashboards/calendarLabels';
import { ApiError } from '../../../services/dashboards/liveApi';
import { createExercise, EQUIPMENT, MUSCLES, type Equipment, type Exercise, type MuscleId } from '../../../services/dashboards/gymApi';
import { matchExercises } from '../../../services/dashboards/gymModel';
import { parseKg } from '../../../services/dashboards/gymWeight';
import styles from './Gym.module.css';

export interface ExercisePickerProps {
  readonly exercises: readonly Exercise[];
  /** The ids of the exercises done lately, most recent first: what is offered before anything is typed. */
  readonly recentIds: readonly string[];
  /** An exercise was chosen from the catalogue, or has just been added. */
  readonly onPick: (exercise: Exercise) => void;
}

type Failure = 'exists' | 'failed' | 'name' | 'bar' | null;

const MAX_BAR_G = 100_000;

/** The picker sits inside the workout's form: Enter in its fields must not save the workout. */
const noSubmit = (event: React.KeyboardEvent) => {
  if (event.key === 'Enter') event.preventDefault();
};

const without = (list: readonly MuscleId[], muscle: MuscleId): MuscleId[] => list.filter((entry) => entry !== muscle);

/**
 * A combobox over the catalogue: the matches (at most eight) show while the field is focused or typed in, the arrow keys move through them,
 * Enter chooses, Escape closes; the last row adds what was typed as a new exercise, which opens a small inline form (the new one is chosen
 * at once).
 */
const ExercisePicker: React.FC<ExercisePickerProps> = ({ exercises, recentIds, onPick }) => {
  const { t } = useDashboardLang();
  const f = t.gym.form;
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [equipment, setEquipment] = useState<Equipment>('machine');
  const [perSide, setPerSide] = useState(false);
  const [bar, setBar] = useState('');
  const [primary, setPrimary] = useState<readonly MuscleId[]>([]);
  const [secondary, setSecondary] = useState<readonly MuscleId[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);

  const typed = query.trim();
  const matches = matchExercises(exercises, recentIds, query);
  const exact = matches.some((exercise) => exercise.name.toLocaleLowerCase() === typed.toLocaleLowerCase());
  const offerNew = typed !== '' && !exact;
  // The rows of the list: the matches, then the offer to add what was typed.
  const rowCount = matches.length + (offerNew ? 1 : 0);
  const current = rowCount === 0 ? -1 : Math.min(active, rowCount - 1);
  const optionId = (index: number) => `${listId}-${index}`;

  const openNew = () => {
    setName(typed);
    setFailure(null);
    setAdding(true);
    setOpen(false);
  };

  const choose = (index: number) => {
    if (index < matches.length) {
      onPick(matches[index]);
      setQuery('');
      setOpen(false);
      setActive(0);
    } else {
      openNew();
    }
  };

  const keys = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (open && current >= 0) choose(current);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (rowCount > 0) setActive((current + (event.key === 'ArrowDown' ? 1 : rowCount - 1)) % rowCount);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    }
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
    const barText = bar.trim();
    const barG = barText === '' ? null : parseKg(barText);
    if (barText !== '' && (barG === null || barG > MAX_BAR_G)) {
      setFailure('bar');
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const made = await createExercise({
        name: name.trim(),
        equipment,
        per_side: perSide,
        ...(barG === null ? {} : { bar_g: barG }),
        muscles: [...primary.map((muscle) => ({ muscle, role: 'primary' as const })), ...secondary.map((muscle) => ({ muscle, role: 'secondary' as const }))],
      });
      onPick(made);
      setAdding(false);
      setQuery('');
      setName('');
      setBar('');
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
      <div className={styles.comboRow}>
        <div className={styles.combo}>
          <label className={styles.field}>
            <span className={styles.label}>{f.findExercise}</span>
            <input
              type="text"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={open && current >= 0 ? optionId(current) : undefined}
              autoComplete="off"
              className={styles.input}
              value={query}
              placeholder={f.searchPlaceholder}
              onFocus={() => setOpen(true)}
              onBlur={() => setOpen(false)}
              onKeyDown={keys}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
                setOpen(true);
              }}
            />
          </label>
          {open && (
            <ul id={listId} role="listbox" aria-label={f.findExercise} className={styles.listbox}>
              {typed === '' && matches.length > 0 && recentIds.length > 0 && (
                <li role="presentation" className={styles.listHint}>
                  {f.pickerRecent}
                </li>
              )}
              {matches.map((exercise, index) => (
                <li
                  key={exercise.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === current}
                  className={styles.option}
                  data-active={index === current}
                  // The field must keep its focus while a row is pressed, or the list would close before the click lands.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(index)}
                >
                  <span>{exercise.name}</span>
                  <span className={styles.meta}>
                    {t.gym.equipment[exercise.equipment]}
                    {exercise.archived ? ` · ${f.archivedTag}` : ''}
                  </span>
                </li>
              ))}
              {matches.length === 0 && typed !== '' && (
                <li role="presentation" className={styles.listHint}>
                  {f.noMatch}
                </li>
              )}
              {offerNew && (
                <li
                  id={optionId(matches.length)}
                  role="option"
                  aria-selected={matches.length === current}
                  className={styles.option}
                  data-active={matches.length === current}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(matches.length)}
                >
                  <span>{fill(f.pickerAddNew, { name: typed })}</span>
                </li>
              )}
            </ul>
          )}
        </div>
        {!adding && (
          <button type="button" className={styles.secondary} onClick={openNew}>
            {f.newExercise}
          </button>
        )}
      </div>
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
          <label className={styles.field}>
            <span className={styles.label}>{f.newBar}</span>
            <input type="text" inputMode="decimal" className={styles.input} value={bar} onKeyDown={noSubmit} onChange={(event) => setBar(event.target.value)} />
          </label>
          {musclePicks('primary', f.newPrimary, primary)}
          {musclePicks('secondary', f.newSecondary, secondary)}
          {failure && (
            <p role="alert" className={styles.error}>
              {failure === 'exists' ? f.newExists : failure === 'name' ? f.newNameNeeded : failure === 'bar' ? f.newBarBad : f.newFailed}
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
