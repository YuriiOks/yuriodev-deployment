import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDashboardLang } from '../context/useDashboardLang';
import { pagePath } from '../data/site';
import GymBody from '../components/dashboards/Gym/GymBody';
import type { HeadPhotoView } from '../components/dashboards/Gym/BodyMap';
import GymComposition from '../components/dashboards/Gym/GymComposition';
import GymMeasurements from '../components/dashboards/Gym/GymMeasurements';
import GymHeadPhoto from '../components/dashboards/Gym/GymHeadPhoto';
import GymHistory from '../components/dashboards/Gym/GymHistory';
import GymLast from '../components/dashboards/Gym/GymLast';
import GymLog from '../components/dashboards/Gym/GymLog';
import GymMuscleDetail from '../components/dashboards/Gym/GymMuscleDetail';
import GymProfile from '../components/dashboards/Gym/GymProfile';
import GymProgress from '../components/dashboards/Gym/GymProgress';
import GymWeek from '../components/dashboards/Gym/GymWeek';
import SourceTabs from '../components/dashboards/SourceTabs/SourceTabs';
import SpaceHero from '../components/dashboards/SpaceHero/SpaceHero';
import { useDashboardMode } from '../hooks/useDashboardMode';
import { useBodyWeights, useCompositions, useExercises, useGymSummary, useMeasurements, useMuscleDetail, usePhotos, useProfile, useWorkouts } from '../hooks/useGym';
import { usePageTitle } from '../hooks/usePageTitle';
import type { MuscleId, Workout } from '../services/dashboards/gymApi';
import { mostRecentMuscle } from '../services/dashboards/gymModel';
import { photoUrl } from '../services/dashboards/gymPhoto';
import { localDate } from '../services/dashboards/liveTime';
import { getSpace } from '../services/dashboards/source';
import type { TabId } from '../services/dashboards/types';
import styles from './dashboards-gym.module.css';

/** The personal space's tabs as the space page lists them on real data (Today first; its Payments tab is the Money page). */
const TABS: readonly TabId[] = ['today', ...getSpace('personal').tabs.filter((tab) => tab !== 'payments')];

/**
 * /dashboards/personal/gym: the workouts of the personal space. It wears the top of the space's other tabs (the strip and the tab row, the
 * Gym link marked as the page shown); below it a top row (the body map, the chosen muscle, the week), the last workout, the form that logs or
 * edits one, the progress of one exercise and the history. Real data only: on the sample data the page says so and asks for nothing.
 */
const DashboardsGym = () => {
  const { t } = useDashboardLang();
  const navigate = useNavigate();
  const { mode } = useDashboardMode();
  const live = mode === 'live';
  usePageTitle(t.titles.gym);
  const [today] = useState(() => localDate(new Date()));
  const [editing, setEditing] = useState<Workout | null>(null);
  const [picked, setPicked] = useState<MuscleId | null>(null);
  // A saved workout or body weight changes the figures: the chosen muscle is asked for again.
  const [version, setVersion] = useState(0);
  const exercises = useExercises(live);
  const summary = useGymSummary(live);
  const workouts = useWorkouts(live);
  const bodyWeights = useBodyWeights(live);
  const compositions = useCompositions(live);
  const measurements = useMeasurements(live);
  const profile = useProfile(live);
  const photos = usePhotos(live);
  // The side of the head is for the 3D view only; the 2D figure ignores it.
  const headPhotos: { front?: HeadPhotoView; back?: HeadPhotoView; side?: HeadPhotoView } = {};
  for (const photo of photos.value ?? []) {
    headPhotos[photo.slot] = { url: photoUrl(photo.slot, photo.version), placement: photo, cutout: photo.cutout, width: photo.width, height: photo.height };
  }
  // Until one is picked the panel shows the muscle trained last.
  const selected = picked ?? mostRecentMuscle(summary.value?.muscles ?? [])?.id ?? null;
  const detail = useMuscleDetail(selected, version, live);

  const personal = pagePath('dashboards-personal');
  const select = (tab: TabId) => navigate(tab === 'today' ? personal : `${personal}?tab=${tab}`);
  const changed = async () => {
    setVersion((n) => n + 1);
    await summary.reload();
  };
  // A measurement with a weight also sets that day's body weight, whose volumes the summary uses.
  const compositionChanged = async () => {
    setVersion((n) => n + 1);
    await Promise.all([compositions.reload(), bodyWeights.reload(), summary.reload()]);
  };
  const profileSaved = async () => {
    await Promise.all([profile.reload(), summary.reload()]);
  };
  const saved = async () => {
    setEditing(null);
    setVersion((n) => n + 1);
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
          <div className={styles.overview}>
            <div className={styles.areaMap}>
              <GymBody summary={summary} selected={selected} onSelect={setPicked} headPhotos={headPhotos} headPending={live && photos.value === null && photos.status === 'loading'} />
            </div>
            <div className={styles.areaDetail}>
              <GymMuscleDetail selected={selected} detail={detail} />
            </div>
            <div className={styles.areaWeek}>
              <GymWeek summary={summary} bodyWeights={bodyWeights} today={today} onWeightSaved={changed} />
            </div>
          </div>
          <GymComposition compositions={compositions} today={today} onChanged={compositionChanged} />
          <GymMeasurements measurements={measurements} today={today} onChanged={measurements.reload} />
          <GymLast workouts={workouts} exercises={exercises.value ?? []} onEdit={setEditing} />
          <GymLog exercises={exercises} workouts={workouts.workouts} limitations={profile.value?.limitations ?? null} editing={editing} today={today} onCancelEdit={() => setEditing(null)} onSaved={saved} onExerciseAdded={exercises.reload} />
          <GymProgress summary={summary} bodyWeights={bodyWeights} />
          <GymHistory workouts={workouts} onEdit={setEditing} onChanged={saved} />
          <GymHeadPhoto photos={photos} onChanged={photos.reload} />
          <GymProfile profile={profile} onSaved={profileSaved} />
        </>
      )}
    </div>
  );
};

export default DashboardsGym;
