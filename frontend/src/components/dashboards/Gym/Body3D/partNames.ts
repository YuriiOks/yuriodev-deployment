/*
 * The name of every muscle part of the 3D model, for the hover tip: "Biceps, long head · Biceps · Tue 1 Dec · …".
 * The key is a node's part without its side (`biceps__long_head_of_biceps_brachii_l` -> `long_head_of_biceps_brachii`,
 * `partOfNode` in bodyNodes.ts). The model's parts come from Z-Anatomy's names; the test checks every muscle part of the
 * committed GLB has a name here. A part with no name (a rebuilt model with a new one) shows the muscle's tip alone.
 */
import type { Lang } from '../../../../services/dashboards/types';

export interface PartName {
  readonly en: string;
  readonly ru: string;
}

export const PART_NAMES: Readonly<Record<string, PartName>> = {
  // Chest and shoulders
  clavicular_head_of_pectoralis_major: { en: 'Pectoralis major, clavicular head', ru: 'Большая грудная, ключичная часть' },
  sternocostal_head_of_pectoralis_major: { en: 'Pectoralis major, sternocostal head', ru: 'Большая грудная, грудино-рёберная часть' },
  abdominal_part_of_pectoralis_major: { en: 'Pectoralis major, abdominal part', ru: 'Большая грудная, брюшная часть' },
  clavicular_part_of_deltoid: { en: 'Deltoid, front (clavicular) part', ru: 'Дельтовидная, передняя (ключичная) часть' },
  acromial_part_of_deltoid: { en: 'Deltoid, middle (acromial) part', ru: 'Дельтовидная, средняя (акромиальная) часть' },
  scapular_spinal_part_of_deltoid: { en: 'Deltoid, rear (spinal) part', ru: 'Дельтовидная, задняя (лопаточная) часть' },
  supraspinatus: { en: 'Supraspinatus', ru: 'Надостная мышца' },
  infraspinatus: { en: 'Infraspinatus', ru: 'Подостная мышца' },
  teres_minor: { en: 'Teres minor', ru: 'Малая круглая мышца' },
  subscapularis: { en: 'Subscapularis', ru: 'Подлопаточная мышца' },
  serratus_anterior: { en: 'Serratus anterior', ru: 'Передняя зубчатая мышца' },
  // Arms
  long_head_of_biceps_brachii: { en: 'Biceps, long head', ru: 'Бицепс, длинная головка' },
  short_head_of_biceps_brachii: { en: 'Biceps, short head', ru: 'Бицепс, короткая головка' },
  brachialis: { en: 'Brachialis', ru: 'Плечевая мышца' },
  long_head_of_triceps_brachii: { en: 'Triceps, long head', ru: 'Трицепс, длинная головка' },
  lateral_head_of_triceps_brachii: { en: 'Triceps, lateral head', ru: 'Трицепс, латеральная головка' },
  medial_head_of_triceps_brachii: { en: 'Triceps, medial head', ru: 'Трицепс, медиальная головка' },
  anconeus: { en: 'Anconeus', ru: 'Локтевая мышца' },
  // Forearms
  brachioradialis: { en: 'Brachioradialis', ru: 'Плечелучевая мышца' },
  superficial_head_of_pronator_teres: { en: 'Pronator teres, superficial head', ru: 'Круглый пронатор, поверхностная головка' },
  deep_head_of_pronator_teres: { en: 'Pronator teres, deep head', ru: 'Круглый пронатор, глубокая головка' },
  pronator_quadratus: { en: 'Pronator quadratus', ru: 'Квадратный пронатор' },
  supinator: { en: 'Supinator', ru: 'Супинатор' },
  flexor_carpi_radialis: { en: 'Flexor carpi radialis', ru: 'Лучевой сгибатель запястья' },
  palmaris_longus: { en: 'Palmaris longus', ru: 'Длинная ладонная мышца' },
  humeral_head_of_flexor_carpi_ulnaris: { en: 'Flexor carpi ulnaris, humeral head', ru: 'Локтевой сгибатель запястья, плечевая головка' },
  ulnar_head_of_flexor_carpi_ulnaris: { en: 'Flexor carpi ulnaris, ulnar head', ru: 'Локтевой сгибатель запястья, локтевая головка' },
  humero_ulnar_head_of_flexor_digitorum_superficialis: { en: 'Flexor digitorum superficialis, humero-ulnar head', ru: 'Поверхностный сгибатель пальцев, плечелоктевая головка' },
  radial_head_of_flexor_digitorum_superficialis: { en: 'Flexor digitorum superficialis, radial head', ru: 'Поверхностный сгибатель пальцев, лучевая головка' },
  flexor_digitorum_profundus: { en: 'Flexor digitorum profundus', ru: 'Глубокий сгибатель пальцев' },
  flexor_pollicis_longus: { en: 'Flexor pollicis longus', ru: 'Длинный сгибатель большого пальца' },
  extensor_carpi_radialis_longus: { en: 'Extensor carpi radialis longus', ru: 'Длинный лучевой разгибатель запястья' },
  extensor_carpi_radialis_brevis: { en: 'Extensor carpi radialis brevis', ru: 'Короткий лучевой разгибатель запястья' },
  humeral_head_of_extensor_carpi_ulnaris: { en: 'Extensor carpi ulnaris, humeral head', ru: 'Локтевой разгибатель запястья, плечевая головка' },
  ulnar_head_of_extensor_carpi_ulnaris: { en: 'Extensor carpi ulnaris, ulnar head', ru: 'Локтевой разгибатель запястья, локтевая головка' },
  extensor_digitorum: { en: 'Extensor digitorum', ru: 'Разгибатель пальцев' },
  extensor_digiti_minimi: { en: 'Extensor digiti minimi', ru: 'Разгибатель мизинца' },
  extensor_indicis: { en: 'Extensor indicis', ru: 'Разгибатель указательного пальца' },
  abductor_pollicis_longus: { en: 'Abductor pollicis longus', ru: 'Длинная мышца, отводящая большой палец' },
  extensor_pollicis_brevis: { en: 'Extensor pollicis brevis', ru: 'Короткий разгибатель большого пальца' },
  extensor_pollicis_longus: { en: 'Extensor pollicis longus', ru: 'Длинный разгибатель большого пальца' },
  // Neck and back
  sternocleidomastoid: { en: 'Sternocleidomastoid', ru: 'Грудино-ключично-сосцевидная мышца' },
  scalenus_anterior: { en: 'Anterior scalene', ru: 'Передняя лестничная мышца' },
  scalenus_medius: { en: 'Middle scalene', ru: 'Средняя лестничная мышца' },
  scalenus_posterior: { en: 'Posterior scalene', ru: 'Задняя лестничная мышца' },
  splenius_capitis: { en: 'Splenius capitis', ru: 'Ременная мышца головы' },
  splenius_colli: { en: 'Splenius cervicis', ru: 'Ременная мышца шеи' },
  levator_scapulae: { en: 'Levator scapulae', ru: 'Мышца, поднимающая лопатку' },
  omohyoid: { en: 'Omohyoid', ru: 'Лопаточно-подъязычная мышца' },
  sternohyoid: { en: 'Sternohyoid', ru: 'Грудино-подъязычная мышца' },
  descending_part_of_trapezius: { en: 'Trapezius, upper (descending) part', ru: 'Трапеция, верхняя (нисходящая) часть' },
  transverse_part_of_trapezius: { en: 'Trapezius, middle (transverse) part', ru: 'Трапеция, средняя (поперечная) часть' },
  ascending_part_of_trapezius: { en: 'Trapezius, lower (ascending) part', ru: 'Трапеция, нижняя (восходящая) часть' },
  rhomboid_major: { en: 'Rhomboid major', ru: 'Большая ромбовидная мышца' },
  rhomboid_minor: { en: 'Rhomboid minor', ru: 'Малая ромбовидная мышца' },
  latissimus_dorsi: { en: 'Latissimus dorsi', ru: 'Широчайшая мышца спины' },
  teres_major: { en: 'Teres major', ru: 'Большая круглая мышца' },
  iliocostalis_lumborum: { en: 'Iliocostalis, lumbar part', ru: 'Подвздошно-рёберная мышца, поясничная часть' },
  iliocostalis_thoracis: { en: 'Iliocostalis, thoracic part', ru: 'Подвздошно-рёберная мышца, грудная часть' },
  longissimus_thoracis: { en: 'Longissimus thoracis', ru: 'Длиннейшая мышца груди' },
  spinalis_thoracis: { en: 'Spinalis thoracis', ru: 'Остистая мышца груди' },
  multifidus_lumborum: { en: 'Multifidus, lumbar part', ru: 'Многораздельная мышца, поясничная часть' },
  multifidus_thoracis: { en: 'Multifidus, thoracic part', ru: 'Многораздельная мышца, грудная часть' },
  quadratus_lumborum: { en: 'Quadratus lumborum', ru: 'Квадратная мышца поясницы' },
  // Core
  rectus_1: { en: 'Rectus abdominis, upper block', ru: 'Прямая мышца живота, верхний кубик' },
  rectus_2: { en: 'Rectus abdominis, second block', ru: 'Прямая мышца живота, второй кубик' },
  rectus_3: { en: 'Rectus abdominis, third block', ru: 'Прямая мышца живота, третий кубик' },
  rectus_4: { en: 'Rectus abdominis, fourth block', ru: 'Прямая мышца живота, четвёртый кубик' },
  rectus_5: { en: 'Rectus abdominis, lower part', ru: 'Прямая мышца живота, нижняя часть' },
  pyramidalis: { en: 'Pyramidalis', ru: 'Пирамидальная мышца' },
  external_abdominal_oblique: { en: 'External oblique', ru: 'Наружная косая мышца живота' },
  // Hips
  gluteus_maximus: { en: 'Gluteus maximus', ru: 'Большая ягодичная мышца' },
  gluteus_medius: { en: 'Gluteus medius', ru: 'Средняя ягодичная мышца' },
  gluteus_minimus: { en: 'Gluteus minimus', ru: 'Малая ягодичная мышца' },
  tensor_fasciae_latae: { en: 'Tensor fasciae latae', ru: 'Напрягатель широкой фасции' },
  iliacus: { en: 'Iliacus', ru: 'Подвздошная мышца' },
  psoas_major: { en: 'Psoas major', ru: 'Большая поясничная мышца' },
  sartorius: { en: 'Sartorius', ru: 'Портняжная мышца' },
  // Thighs
  rectus_femoris: { en: 'Rectus femoris', ru: 'Прямая мышца бедра' },
  vastus_lateralis: { en: 'Vastus lateralis', ru: 'Латеральная широкая мышца бедра' },
  vastus_medialis: { en: 'Vastus medialis', ru: 'Медиальная широкая мышца бедра' },
  vastus_intermedius: { en: 'Vastus intermedius', ru: 'Промежуточная широкая мышца бедра' },
  adductor_longus: { en: 'Adductor longus', ru: 'Длинная приводящая мышца' },
  adductor_brevis: { en: 'Adductor brevis', ru: 'Короткая приводящая мышца' },
  adductor_magnus: { en: 'Adductor magnus', ru: 'Большая приводящая мышца' },
  gracilis: { en: 'Gracilis', ru: 'Тонкая мышца' },
  pectineus: { en: 'Pectineus', ru: 'Гребенчатая мышца' },
  long_head_of_biceps_femoris: { en: 'Biceps femoris, long head', ru: 'Двуглавая мышца бедра, длинная головка' },
  short_head_of_biceps_femoris: { en: 'Biceps femoris, short head', ru: 'Двуглавая мышца бедра, короткая головка' },
  semitendinosus: { en: 'Semitendinosus', ru: 'Полусухожильная мышца' },
  semimembranosus: { en: 'Semimembranosus', ru: 'Полуперепончатая мышца' },
  // Lower legs
  medial_head_of_gastrocnemius: { en: 'Gastrocnemius, inner (medial) head', ru: 'Икроножная, внутренняя (медиальная) головка' },
  lateral_head_of_gastrocnemius: { en: 'Gastrocnemius, outer (lateral) head', ru: 'Икроножная, наружная (латеральная) головка' },
  soleus: { en: 'Soleus', ru: 'Камбаловидная мышца' },
  calcaneal_tendon: { en: 'Achilles tendon', ru: 'Ахиллово сухожилие' },
  fibularis_longus: { en: 'Fibularis longus', ru: 'Длинная малоберцовая мышца' },
  fibularis_brevis: { en: 'Fibularis brevis', ru: 'Короткая малоберцовая мышца' },
  fibularis_tertius: { en: 'Fibularis tertius', ru: 'Третья малоберцовая мышца' },
  tibialis_anterior: { en: 'Tibialis anterior', ru: 'Передняя большеберцовая мышца' },
  extensor_digitorum_longus: { en: 'Extensor digitorum longus', ru: 'Длинный разгибатель пальцев стопы' },
  extensor_hallucis_longus: { en: 'Extensor hallucis longus', ru: 'Длинный разгибатель большого пальца стопы' },
};

/** The name of a part in a language, or null when the part has none. */
export function partName(part: string | null, lang: Lang): string | null {
  if (part === null || !Object.prototype.hasOwnProperty.call(PART_NAMES, part)) return null;
  return PART_NAMES[part][lang];
}
