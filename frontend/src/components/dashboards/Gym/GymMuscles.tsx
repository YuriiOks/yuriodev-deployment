import React from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { MUSCLE_GROUPS, type GymSummary, type MuscleSummary } from '../../../services/dashboards/gymApi';
import { barPercent, setsLabel, thisWeekHalfSets } from '../../../services/dashboards/gymModel';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import styles from './Gym.module.css';

export interface GymMusclesProps {
  readonly summary: Kept<GymSummary>;
}

/** Every muscle under its group: when it was last trained and this week's work sets, as a number and a bar beside it. */
const GymMuscles: React.FC<GymMusclesProps> = ({ summary }) => {
  const { t } = useDashboardLang();
  const g = t.gym;
  const m = g.musclesPanel;
  const daysText = (muscle: MuscleSummary): string => {
    if (muscle.daysSince === null) return m.never;
    if (muscle.daysSince === 0) return m.today;
    if (muscle.daysSince === 1) return m.oneDay;
    return fill(m.days, { n: muscle.daysSince });
  };
  return (
    <section aria-labelledby="gym-muscles-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-muscles-title" className={styles.title}>
          {m.title}
        </h2>
      </div>
      <div className={styles.body}>
        <p className={styles.meta}>{m.hint}</p>
        {summary.status === 'loading' && <LoadingBlock rows={5} />}
        {summary.status === 'error' && <InlineError message={m.failed} onRetry={() => void summary.reload()} />}
        {summary.value && (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{m.muscle}</th>
                  <th scope="col">{m.lastTrained}</th>
                  <th scope="col">{m.setsThisWeek}</th>
                </tr>
              </thead>
              {MUSCLE_GROUPS.map((group) => {
                const rows = summary.value?.muscles.filter((muscle) => muscle.group === group) ?? [];
                return rows.length === 0 ? null : (
                  <tbody key={group}>
                    <tr className={styles.groupRow}>
                      <th scope="rowgroup" colSpan={3}>
                        {g.groups[group]}
                      </th>
                    </tr>
                    {rows.map((muscle) => {
                      const half = thisWeekHalfSets(muscle);
                      return (
                        <tr key={muscle.id}>
                          <th scope="row">{g.muscles[muscle.id]}</th>
                          <td className={styles.num}>{daysText(muscle)}</td>
                          <td className={styles.barCell}>
                            <div className={styles.barLine}>
                              <span aria-hidden="true" className={styles.track}>
                                <span className={styles.fill} style={{ width: `${barPercent(half)}%` }} />
                              </span>
                              <span className={styles.num}>{setsLabel(half)}</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                );
              })}
            </table>
          </div>
        )}
      </div>
    </section>
  );
};

export default GymMuscles;
