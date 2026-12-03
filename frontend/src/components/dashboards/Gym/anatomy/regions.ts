/*
 * The finer muscle zones of the 3D map and how they roll up to the Gym's muscles.
 *
 * The Gym records, attributes and reports work per `MuscleId` (17 muscles, left and right together: exercises, the API,
 * the summary and the 2D map all use them). The 3D map draws the body finer: every head or part of a muscle is its own
 * zone, on the left and on the right (`<zone>.l`, `<zone>.r`). A zone is never stored or sent anywhere: it only shows the
 * figure of the muscle it rolls up to (`muscle`), so all three heads of the triceps, on both sides, show "triceps".
 * Choosing a zone chooses its muscle. A zone with `muscle: null` (the neck, serratus, sartorius, shin) is drawn for the
 * anatomy and says it is not tracked; it never changes the selection. Adding a zone here never changes history.
 *
 * Rollups that are a judgement, kept in one place:
 *   infraspinatus and teres minor -> upper_back (with the traps and rhomboids, as in rows and face pulls)
 *   teres major                   -> lats
 *   brachialis                    -> biceps (elbow flexor, trained with curls)
 *   brachioradialis               -> forearms
 *   gluteus medius, TFL           -> glutes
 *   gracilis                      -> adductors
 */
import type { MuscleId } from '../../../../services/dashboards/gymApi';

export type Side = 'l' | 'r';

export interface ZoneDef {
  /** The zone's key without the side, e.g. `triceps_long`. */
  readonly key: string;
  readonly muscle: MuscleId | null;
  readonly en: string;
  readonly ru: string;
}

export interface Zone extends ZoneDef {
  /** `<key>.<side>`, e.g. `triceps_long.l`. */
  readonly id: string;
  readonly side: Side;
}

export const ZONE_DEFS: readonly ZoneDef[] = [
  { key: 'traps_upper', muscle: 'upper_back', en: 'Upper trapezius', ru: 'Верхняя часть трапеции' },
  { key: 'traps_mid', muscle: 'upper_back', en: 'Middle trapezius', ru: 'Средняя часть трапеции' },
  { key: 'traps_lower', muscle: 'upper_back', en: 'Lower trapezius', ru: 'Нижняя часть трапеции' },
  { key: 'rhomboids', muscle: 'upper_back', en: 'Rhomboids', ru: 'Ромбовидные мышцы' },
  { key: 'infraspinatus', muscle: 'upper_back', en: 'Infraspinatus and teres minor', ru: 'Подостная и малая круглая' },
  { key: 'teres_major', muscle: 'lats', en: 'Teres major', ru: 'Большая круглая мышца' },
  { key: 'lats', muscle: 'lats', en: 'Latissimus dorsi', ru: 'Широчайшая мышца спины' },
  { key: 'erectors_lumbar', muscle: 'lower_back', en: 'Spinal erectors, lumbar', ru: 'Разгибатели спины, поясница' },
  { key: 'erectors_thoracic', muscle: 'lower_back', en: 'Spinal erectors, thoracic', ru: 'Разгибатели спины, грудной отдел' },
  { key: 'delt_front', muscle: 'front_delts', en: 'Front deltoid', ru: 'Передняя дельта' },
  { key: 'delt_side', muscle: 'side_delts', en: 'Side deltoid', ru: 'Средняя дельта' },
  { key: 'delt_rear', muscle: 'rear_delts', en: 'Rear deltoid', ru: 'Задняя дельта' },
  { key: 'pec_clavicular', muscle: 'chest', en: 'Upper chest (clavicular head)', ru: 'Верх груди (ключичная часть)' },
  { key: 'pec_sternal', muscle: 'chest', en: 'Mid chest (sternal head)', ru: 'Середина груди (грудинная часть)' },
  { key: 'pec_abdominal', muscle: 'chest', en: 'Lower chest (abdominal part)', ru: 'Низ груди (брюшная часть)' },
  { key: 'biceps_long', muscle: 'biceps', en: 'Biceps, long head', ru: 'Бицепс, длинная головка' },
  { key: 'biceps_short', muscle: 'biceps', en: 'Biceps, short head', ru: 'Бицепс, короткая головка' },
  { key: 'brachialis', muscle: 'biceps', en: 'Brachialis', ru: 'Плечевая мышца' },
  { key: 'triceps_long', muscle: 'triceps', en: 'Triceps, long head', ru: 'Трицепс, длинная головка' },
  { key: 'triceps_lateral', muscle: 'triceps', en: 'Triceps, lateral head', ru: 'Трицепс, латеральная головка' },
  { key: 'triceps_medial', muscle: 'triceps', en: 'Triceps, medial head', ru: 'Трицепс, медиальная головка' },
  { key: 'brachioradialis', muscle: 'forearms', en: 'Brachioradialis', ru: 'Плечелучевая мышца' },
  { key: 'forearm_flexors', muscle: 'forearms', en: 'Forearm flexors', ru: 'Сгибатели предплечья' },
  { key: 'forearm_extensors', muscle: 'forearms', en: 'Forearm extensors', ru: 'Разгибатели предплечья' },
  { key: 'abs_1', muscle: 'abs', en: 'Abs, upper block', ru: 'Пресс, верхний кубик' },
  { key: 'abs_2', muscle: 'abs', en: 'Abs, second block', ru: 'Пресс, второй кубик' },
  { key: 'abs_3', muscle: 'abs', en: 'Abs, third block', ru: 'Пресс, третий кубик' },
  { key: 'abs_4', muscle: 'abs', en: 'Abs, lower part', ru: 'Пресс, нижняя часть' },
  { key: 'obliques', muscle: 'obliques', en: 'External oblique', ru: 'Наружная косая мышца' },
  { key: 'glute_max', muscle: 'glutes', en: 'Gluteus maximus', ru: 'Большая ягодичная' },
  { key: 'glute_med', muscle: 'glutes', en: 'Gluteus medius', ru: 'Средняя ягодичная' },
  { key: 'tfl', muscle: 'glutes', en: 'Tensor fasciae latae', ru: 'Напрягатель широкой фасции' },
  { key: 'rectus_femoris', muscle: 'quads', en: 'Rectus femoris', ru: 'Прямая мышца бедра' },
  { key: 'vastus_lateralis', muscle: 'quads', en: 'Vastus lateralis', ru: 'Латеральная широкая' },
  { key: 'vastus_medialis', muscle: 'quads', en: 'Vastus medialis', ru: 'Медиальная широкая' },
  { key: 'adductor_longus', muscle: 'adductors', en: 'Adductor longus', ru: 'Длинная приводящая' },
  { key: 'adductor_magnus', muscle: 'adductors', en: 'Adductor magnus', ru: 'Большая приводящая' },
  { key: 'gracilis', muscle: 'adductors', en: 'Gracilis', ru: 'Тонкая мышца' },
  { key: 'biceps_femoris', muscle: 'hamstrings', en: 'Biceps femoris', ru: 'Двуглавая мышца бедра' },
  { key: 'semitendinosus', muscle: 'hamstrings', en: 'Semitendinosus', ru: 'Полусухожильная' },
  { key: 'semimembranosus', muscle: 'hamstrings', en: 'Semimembranosus', ru: 'Полуперепончатая' },
  { key: 'gastroc_medial', muscle: 'calves', en: 'Calf, inner head', ru: 'Икроножная, внутренняя головка' },
  { key: 'gastroc_lateral', muscle: 'calves', en: 'Calf, outer head', ru: 'Икроножная, наружная головка' },
  { key: 'soleus', muscle: 'calves', en: 'Soleus', ru: 'Камбаловидная' },
  { key: 'sternocleidomastoid', muscle: null, en: 'Sternocleidomastoid', ru: 'Грудино-ключично-сосцевидная' },
  { key: 'serratus', muscle: null, en: 'Serratus anterior', ru: 'Передняя зубчатая' },
  { key: 'sartorius', muscle: null, en: 'Sartorius', ru: 'Портняжная' },
  { key: 'tibialis_anterior', muscle: null, en: 'Tibialis anterior', ru: 'Передняя большеберцовая' },
  { key: 'peroneus', muscle: null, en: 'Peroneus longus', ru: 'Длинная малоберцовая' },
];

export const ZONES: readonly Zone[] = ZONE_DEFS.flatMap((def) =>
  (['l', 'r'] as const).map((side) => ({ ...def, id: `${def.key}.${side}`, side })),
);

/** The zones of one muscle, both sides. */
export const zonesOf = (muscle: MuscleId): readonly Zone[] => ZONES.filter((zone) => zone.muscle === muscle);
