import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { fill } from '../../../services/dashboards/calendarLabels';
import { deleteComposition, emptyValues, formatFigure, GROUPS, parseFigure, saveComposition, SEGMENT_KEYS, SEGMENTS, type Composition, type FigureKey, type Values } from '../../../services/dashboards/gymComposition';
import { unitText } from './compositionText';
import styles from './Composition.module.css';

export interface CompositionFormProps {
  /** The measurement being edited, or null for a new one. */
  readonly initial: Composition | null;
  /** The day a new measurement starts on. */
  readonly today: string;
  /** The "day time" keys that already have a measurement: choosing one of them replaces it. */
  readonly taken: readonly string[];
  readonly onSaved: () => Promise<void>;
  readonly onCancel: () => void;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

type Typed = Record<FigureKey, string>;

const typedFrom = (values: Values): Typed => {
  const typed = {} as Typed;
  for (const key of Object.keys(values) as FigureKey[]) {
    const value = values[key];
    typed[key] = value === null ? '' : formatFigure(value, key);
  }
  return typed;
};

/** The add and edit form: the day and time, then every figure in collapsible groups. Every figure is optional; what is typed is read by integer maths. */
const CompositionForm: React.FC<CompositionFormProps> = ({ initial, today, taken, onSaved, onCancel }) => {
  const { t } = useDashboardLang();
  const c = t.gym.composition;
  const [day, setDay] = useState(initial?.day ?? today);
  const [time, setTime] = useState(() => initial?.time ?? new Date().toTimeString().slice(0, 5));
  const [typed, setTyped] = useState<Typed>(() => typedFrom(initial?.values ?? emptyValues()));
  const [problem, setProblem] = useState<{ kind: 'day' | 'time' | 'failed' } | { kind: 'figures'; names: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const own = initial ? `${initial.day} ${initial.time}` : null;
  const replaces = taken.includes(`${day} ${time}`) && `${day} ${time}` !== own;

  const input = (key: FigureKey) => {
    const unit = unitText(key, c.units);
    return (
      <label key={key} className={styles.field}>
        <span className={styles.label}>{unit ? `${c.figures[key]}, ${unit}` : c.figures[key]}</span>
        <input type="text" inputMode="decimal" className={styles.input} value={typed[key]} onChange={(event) => setTyped({ ...typed, [key]: event.target.value })} />
      </label>
    );
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!DAY.test(day)) {
      setProblem({ kind: 'day' });
      return;
    }
    if (!TIME.test(time)) {
      setProblem({ kind: 'time' });
      return;
    }
    const values = emptyValues();
    const bad: string[] = [];
    for (const key of Object.keys(typed) as FigureKey[]) {
      const parsed = parseFigure(typed[key], key);
      if (parsed === undefined) bad.push(c.figures[key]);
      else values[key] = parsed;
    }
    if (bad.length > 0) {
      setProblem({ kind: 'figures', names: bad.join(', ') });
      return;
    }
    setProblem(null);
    setSaving(true);
    try {
      await saveComposition(day, time, values, initial?.source ?? 'manual');
      // Moving a measurement to another day or minute saves the new one and removes the old one.
      if (initial && `${day} ${time}` !== own) await deleteComposition(initial.day, initial.time);
    } catch {
      setProblem({ kind: 'failed' });
      setSaving(false);
      return;
    }
    setSaving(false);
    await onSaved();
  };

  const fold = (title: string, open: boolean, children: React.ReactNode) => (
    <details className={styles.fold} open={open || undefined}>
      <summary className={styles.foldTitle}>{title}</summary>
      <div className={styles.foldBody}>{children}</div>
    </details>
  );

  return (
    <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate aria-label={initial ? c.formTitleEdit : c.formTitle}>
      <div className={styles.dayRow}>
        <label className={styles.field}>
          <span className={styles.label}>{c.day}</span>
          <input type="date" className={styles.input} value={day} onChange={(event) => setDay(event.target.value)} />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{c.time}</span>
          <input type="time" className={styles.input} value={time} onChange={(event) => setTime(event.target.value)} />
        </label>
      </div>
      {replaces && <p className={styles.meta}>{c.replaces}</p>}
      <p className={styles.meta}>{c.hint}</p>
      {fold(c.groups.main, true, <div className={styles.fields}>{GROUPS.main.map(input)}</div>)}
      {fold(c.groups.makeup, false, <div className={styles.fields}>{GROUPS.makeup.map(input)}</div>)}
      {fold(c.groups.other, false, <div className={styles.fields}>{GROUPS.other.map(input)}</div>)}
      {fold(
        c.groups.segments,
        false,
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col" />
                <th scope="col">{c.fat}</th>
                <th scope="col">{c.muscle}</th>
              </tr>
            </thead>
            <tbody>
              {SEGMENTS.map((segment) => (
                <tr key={segment}>
                  <th scope="row">{c.segmentName[segment]}</th>
                  {(['fat', 'muscle'] as const).map((part) => {
                    const key = SEGMENT_KEYS[segment][part];
                    return (
                      <td key={key}>
                        <input type="text" inputMode="decimal" className={styles.segField} aria-label={c.figures[key]} value={typed[key]} onChange={(event) => setTyped({ ...typed, [key]: event.target.value })} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )}
      {problem && (
        <p role="alert" className={styles.error}>
          {problem.kind === 'day' || problem.kind === 'time' ? c.badDay : problem.kind === 'figures' ? fill(c.badFigures, { names: problem.names }) : c.saveFailed}
        </p>
      )}
      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={saving}>
          {saving ? c.saving : c.save}
        </button>
        <button type="button" className={styles.secondary} onClick={onCancel}>
          {c.cancel}
        </button>
      </div>
    </form>
  );
};

export default CompositionForm;
