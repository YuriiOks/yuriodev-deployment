import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { fill } from '../../../services/dashboards/calendarLabels';
import { emptySizes, formatSize, parseSize, saveMeasurement, TAPES, type Measurement, type Sizes, type TapeKey } from '../../../services/dashboards/gymMeasurements';
import styles from './Composition.module.css';

export interface MeasurementFormProps {
  /** The row being edited, or null for a new one. */
  readonly initial: Measurement | null;
  /** The day a new row starts on. */
  readonly today: string;
  /** The days that already have a row: choosing one of them replaces it. */
  readonly days: readonly string[];
  readonly onSaved: () => Promise<void>;
  readonly onCancel: () => void;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Typed = Record<TapeKey, string>;

const typedFrom = (sizes: Sizes): Typed => {
  const typed = {} as Typed;
  for (const key of Object.keys(sizes) as TapeKey[]) {
    const value = sizes[key];
    typed[key] = value === null ? '' : formatSize(value);
  }
  return typed;
};

/** The compact add and edit form: a day and the thirteen sizes in centimetres, all optional, read by integer maths. */
const MeasurementForm: React.FC<MeasurementFormProps> = ({ initial, today, days, onSaved, onCancel }) => {
  const { t } = useDashboardLang();
  const c = t.measurements;
  const [day, setDay] = useState(initial?.day ?? today);
  const [typed, setTyped] = useState<Typed>(() => typedFrom(initial?.sizes ?? emptySizes()));
  const [problem, setProblem] = useState<{ kind: 'day' | 'failed' } | { kind: 'sizes'; names: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const replaces = days.includes(day) && initial?.day !== day;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!DAY.test(day)) {
      setProblem({ kind: 'day' });
      return;
    }
    const sizes = emptySizes();
    const bad: string[] = [];
    for (const key of Object.keys(typed) as TapeKey[]) {
      const parsed = parseSize(typed[key]);
      if (parsed === undefined) bad.push(c.names[key]);
      else sizes[key] = parsed;
    }
    if (bad.length > 0) {
      setProblem({ kind: 'sizes', names: bad.join(', ') });
      return;
    }
    setProblem(null);
    setSaving(true);
    try {
      await saveMeasurement(day, sizes);
    } catch {
      setProblem({ kind: 'failed' });
      setSaving(false);
      return;
    }
    setSaving(false);
    await onSaved();
  };

  return (
    <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate aria-label={initial ? c.formTitleEdit : c.formTitle}>
      <div className={styles.dayRow}>
        <label className={styles.field}>
          <span className={styles.label}>{c.day}</span>
          <input type="date" className={styles.input} value={day} onChange={(event) => setDay(event.target.value)} />
        </label>
      </div>
      {replaces && <p className={styles.meta}>{c.replaces}</p>}
      <p className={styles.meta}>{c.hint}</p>
      <div className={styles.fields}>
        {TAPES.map((tape) => (
          <label key={tape.key} className={styles.field}>
            <span className={styles.label}>{`${c.names[tape.key]}, ${c.unit}`}</span>
            <input type="text" inputMode="decimal" className={styles.input} value={typed[tape.key]} onChange={(event) => setTyped({ ...typed, [tape.key]: event.target.value })} />
          </label>
        ))}
      </div>
      {problem && (
        <p role="alert" className={styles.error}>
          {problem.kind === 'day' ? c.badDay : problem.kind === 'sizes' ? fill(c.badSizes, { names: problem.names }) : c.saveFailed}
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

export default MeasurementForm;
