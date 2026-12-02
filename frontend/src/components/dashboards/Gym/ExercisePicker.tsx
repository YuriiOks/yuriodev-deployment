import React, { useId, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { fill } from '../../../services/dashboards/calendarLabels';
import type { Exercise } from '../../../services/dashboards/gymApi';
import { matchExercises } from '../../../services/dashboards/gymModel';
import ExerciseForm from './ExerciseForm';
import styles from './Gym.module.css';

export interface ExercisePickerProps {
  readonly exercises: readonly Exercise[];
  /** The ids of the exercises done lately, most recent first: what is offered before anything is typed. */
  readonly recentIds: readonly string[];
  /** An exercise was chosen from the catalogue, or has just been added. */
  readonly onPick: (exercise: Exercise) => void;
}

/**
 * A combobox over the catalogue: the matches (at most eight) show while the field is focused or typed in, the arrow keys move through them,
 * Enter chooses, Escape closes; the last row adds what was typed as a new exercise, which opens the exercise form (the new one is chosen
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
  const [newName, setNewName] = useState('');

  const typed = query.trim();
  const matches = matchExercises(exercises, recentIds, query);
  const exact = matches.some((exercise) => exercise.name.toLocaleLowerCase() === typed.toLocaleLowerCase());
  const offerNew = typed !== '' && !exact;
  // The rows of the list: the matches, then the offer to add what was typed.
  const rowCount = matches.length + (offerNew ? 1 : 0);
  const current = rowCount === 0 ? -1 : Math.min(active, rowCount - 1);
  const optionId = (index: number) => `${listId}-${index}`;

  const openNew = () => {
    setNewName(typed);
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
        <ExerciseForm
          exercise={null}
          initialName={newName}
          onCancel={() => setAdding(false)}
          onDone={(made) => {
            onPick(made);
            setAdding(false);
            setQuery('');
          }}
        />
      )}
    </div>
  );
};

export default ExercisePicker;
