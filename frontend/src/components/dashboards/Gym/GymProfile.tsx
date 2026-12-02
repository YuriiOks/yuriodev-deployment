import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { KINDS, saveProfile, type GymProfile as Profile, type WorkoutKind } from '../../../services/dashboards/gymApi';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import styles from './Gym.module.css';

export interface GymProfileProps {
  readonly profile: Kept<Profile>;
  /** The profile was saved: the page asks for it and for the summary (the plan) again. */
  readonly onSaved: () => Promise<void>;
}

const PLAN = /^\d{1,2}$/;
const HEIGHT = /^(\d{2,3})(?:[.,](\d))?$/;

interface FormProps {
  readonly profile: Profile;
  readonly onSaved: () => Promise<void>;
}

/** Height is typed in centimetres (one decimal at most) and sent as whole millimetres, by integer maths. */
function heightMm(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const match = HEIGHT.exec(trimmed);
  if (!match) return undefined;
  const mm = Number(match[1]) * 10 + Number(match[2] ?? '0');
  return mm >= 500 && mm <= 2500 ? mm : undefined;
}

const ProfileForm: React.FC<FormProps> = ({ profile, onSaved }) => {
  const { t } = useDashboardLang();
  const p = t.gym.profile;
  const [height, setHeight] = useState(profile.heightMm === null ? '' : String(profile.heightMm / 10));
  const [goal, setGoal] = useState(profile.goal ?? '');
  const [plan, setPlan] = useState<Record<WorkoutKind, string>>({ strength: String(profile.plan.strength), stretch: String(profile.plan.stretch), cardio: String(profile.plan.cardio) });
  const [limitations, setLimitations] = useState(profile.limitations ?? '');
  const [problem, setProblem] = useState<'height' | 'plan' | 'failed' | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const mm = heightMm(height);
    if (mm === undefined) {
      setProblem('height');
      return;
    }
    if (!KINDS.every((kind) => PLAN.test(plan[kind].trim()) && Number(plan[kind]) <= 14)) {
      setProblem('plan');
      return;
    }
    setProblem(null);
    setSaving(true);
    try {
      await saveProfile({
        height_mm: mm,
        goal: goal.trim() === '' ? null : goal.trim(),
        plan_strength: Number(plan.strength),
        plan_stretch: Number(plan.stretch),
        plan_cardio: Number(plan.cardio),
        limitations: limitations.trim() === '' ? null : limitations.trim(),
      });
    } catch {
      setProblem('failed');
      setSaving(false);
      return;
    }
    setSaving(false);
    setSaved(true);
    await onSaved();
  };

  return (
    <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
      <div className={styles.fields}>
        <label className={styles.field}>
          <span className={styles.label}>{p.height}</span>
          <input type="text" inputMode="decimal" className={styles.input} value={height} onChange={(event) => setHeight(event.target.value)} />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{p.goal}</span>
          <input type="text" className={styles.input} value={goal} maxLength={200} onChange={(event) => setGoal(event.target.value)} />
        </label>
      </div>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>{p.planLegend}</legend>
        {KINDS.map((kind) => (
          <label key={kind} className={styles.inlineField}>
            <span>{t.gym.kinds[kind]}</span>
            <input type="text" inputMode="numeric" className={styles.cell} value={plan[kind]} onChange={(event) => setPlan({ ...plan, [kind]: event.target.value })} />
          </label>
        ))}
      </fieldset>
      <div className={styles.field}>
        <label className={styles.field}>
          <span className={styles.label}>{p.limitations}</span>
          <textarea className={styles.textarea} rows={2} value={limitations} maxLength={1000} onChange={(event) => setLimitations(event.target.value)} />
        </label>
        <span className={styles.meta}>{p.limitationsHint}</span>
      </div>
      {problem && (
        <p role="alert" className={styles.error}>
          {problem === 'height' ? p.badHeight : problem === 'plan' ? p.badPlan : p.saveFailed}
        </p>
      )}
      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={saving}>
          {saving ? p.saving : p.save}
        </button>
        <span role="status" className={styles.ok}>
          {saved ? p.saved : ''}
        </span>
      </div>
    </form>
  );
};

/** The owner's profile: height, a short goal, the weekly plan (sessions of each kind) and limitations. The form is built from the profile once it is in. */
const GymProfile: React.FC<GymProfileProps> = ({ profile, onSaved }) => {
  const { t } = useDashboardLang();
  const p = t.gym.profile;
  return (
    <section aria-labelledby="gym-profile-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-profile-title" className={styles.title}>
          {p.title}
        </h2>
      </div>
      <div className={styles.body}>
        {profile.status === 'loading' && <LoadingBlock rows={3} />}
        {profile.status === 'error' && <InlineError message={p.loadFailed} onRetry={() => void profile.reload()} />}
        {profile.value && <ProfileForm profile={profile.value} onSaved={onSaved} />}
      </div>
    </section>
  );
};

export default GymProfile;
