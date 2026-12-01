import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDashboardLang } from '../context/useDashboardLang';
import { pagePath } from '../data/site';
import GymHistory from '../components/dashboards/Gym/GymHistory';
import GymLast from '../components/dashboards/Gym/GymLast';
import GymLog from '../components/dashboards/Gym/GymLog';
import GymMuscles from '../components/dashboards/Gym/GymMuscles';
import GymProgress from '../components/dashboards/Gym/GymProgress';
import SourceTabs from '../components/dashboards/SourceTabs/SourceTabs';
import SpaceHero from '../components/dashboards/SpaceHero/SpaceHero';
import { useDashboardMode } from '../hooks/useDashboardMode';
import { useExercises, useGymSummary, useWorkouts } from '../hooks/useGym';
import { usePageTitle } from '../hooks/usePageTitle';
import type { Workout } from '../services/dashboards/gymApi';
import { localDate } from '../services/dashboards/liveTime';
import { getSpace } from '../services/dashboards/source';
import type { TabId } from '../services/dashboards/types';
import styles from './dashboards-gym.module.css';

/** The personal space's tabs as the space page lists them on real data (Today first; its Payments tab is the Money page). */
const TABS: readonly TabId[] = ['today', ...getSpace('personal').tabs.filter((tab) => tab !== 'payments')];

/**
 * /dashboards/personal/gym: the workouts of the personal space. It wears the top of the space's other tabs (the strip and the tab row, the
 * Gym link marked as the page shown); below it the last workout, the form that logs or edits one, the muscles of the week, the progress of
 * one exercise and the history. Real data only: on the sample data the page says so and asks for nothing.
 */
const DashboardsGym = () => {
  const { t } = useDashboardLang();
  const navigate = useNavigate();
  const { mode } = useDashboardMode();
  const live = mode === 'live';
  usePageTitle(t.titles.gym);
  const [today] = useState(() => localDate(new Date()));
  const [editing, setEditing] = useState<Workout | null>(null);
  const exercises = useExercises(live);
  const summary = useGymSummary(live);
  const workouts = useWorkouts(live);

  const personal = pagePath('dashboards-personal');
  const select = (tab: TabId) => navigate(tab === 'today' ? personal : `${personal}?tab=${tab}`);
  const saved = async () => {
    setEditing(null);
    await Promise.all([workouts.reload(), summary.reload()]);
  };

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <SpaceHero space="personal" hero={null} />
        <SourceTabs
          tabs={TABS}
          current={null}
          counts={{}}
          onSelect={select}
          idPrefix="personal"
          link={{ to: pagePath('dashboards-money'), label: t.money.navLink, after: 'areas' }}
          moreLinks={[{ to: pagePath('dashboards-gym'), label: t.gym.navLink, after: 'areas', current: true }]}
        />
      </div>
      {!live ? (
        <p className={styles.none}>{t.gym.needsData}</p>
      ) : (
        <>
          <GymLast workouts={workouts} onEdit={setEditing} />
          <GymLog exercises={exercises} editing={editing} today={today} onCancelEdit={() => setEditing(null)} onSaved={saved} onExerciseAdded={exercises.reload} />
          <GymMuscles summary={summary} />
          <GymProgress summary={summary} />
          <GymHistory workouts={workouts} onEdit={setEditing} onChanged={saved} />
        </>
      )}
    </div>
  );
};

export default DashboardsGym;
