import type { Equipment, MuscleGroup, MuscleId } from './gymApi';

/** The words of the Gym page (both languages). Every text differs between the two (strings.test.ts holds it). */
export interface GymStrings {
  /** The label of the link in the personal space's tabs. */
  readonly navLink: string;
  readonly title: string;
  readonly needsData: string;
  readonly retry: string;
  readonly muscles: Readonly<Record<MuscleId, string>>;
  readonly groups: Readonly<Record<MuscleGroup, string>>;
  readonly equipment: Readonly<Record<Equipment, string>>;
  readonly kg: string;
  readonly last: {
    readonly title: string;
    readonly failed: string;
    readonly empty: string;
    readonly edit: string;
    /** '{n}' of 5. */
    readonly feel: string;
    readonly warmup: string;
    readonly level: string;
    readonly setup: string;
  };
  readonly form: {
    readonly title: string;
    readonly titleEdit: string;
    readonly day: string;
    readonly workoutTitle: string;
    readonly workoutNote: string;
    readonly feel: string;
    /** '{n}' of 5. */
    readonly feelOption: string;
    readonly findExercise: string;
    readonly searchPlaceholder: string;
    readonly noMatch: string;
    readonly archivedTag: string;
    readonly newExercise: string;
    readonly newName: string;
    readonly newEquipment: string;
    readonly newPerSide: string;
    readonly newPrimary: string;
    readonly newSecondary: string;
    readonly newSave: string;
    readonly newCancel: string;
    readonly newFailed: string;
    readonly newExists: string;
    readonly newNameNeeded: string;
    readonly exercisesFailed: string;
    readonly setup: string;
    readonly setupPlaceholder: string;
    /** '{n}' is the set's number. */
    readonly setN: string;
    readonly weight: string;
    readonly reps: string;
    readonly level: string;
    readonly warmup: string;
    readonly addSet: string;
    readonly copySet: string;
    readonly removeSet: string;
    readonly removeExercise: string;
    readonly perSideHint: string;
    readonly save: string;
    readonly saveEdit: string;
    readonly saving: string;
    readonly cancelEdit: string;
    readonly saved: string;
    readonly saveFailed: string;
    readonly entries: string;
    readonly problems: {
      readonly noEntries: string;
      readonly emptySet: string;
      readonly badWeight: string;
      readonly badReps: string;
      readonly badLevel: string;
      readonly badDay: string;
    };
  };
  readonly musclesPanel: {
    readonly title: string;
    readonly hint: string;
    readonly failed: string;
    readonly muscle: string;
    readonly lastTrained: string;
    readonly setsThisWeek: string;
    readonly today: string;
    readonly oneDay: string;
    /** '{n}' days. */
    readonly days: string;
    readonly never: string;
  };
  readonly progress: {
    readonly title: string;
    readonly pick: string;
    readonly empty: string;
    readonly failed: string;
    readonly topWeight: string;
    readonly volume: string;
    readonly bestSet: string;
    readonly est1rm: string;
    readonly perHand: string;
    readonly workouts: string;
    readonly lastDay: string;
    readonly noFigure: string;
    /** '{what}', '{n}' points, '{from}', '{to}', '{first}', '{last}'. */
    readonly chartLabel: string;
    readonly noPoints: string;
    readonly day: string;
    readonly value: string;
    readonly tableCaption: string;
  };
  readonly history: {
    readonly title: string;
    readonly failed: string;
    readonly empty: string;
    readonly date: string;
    readonly workoutTitle: string;
    readonly feel: string;
    readonly exercises: string;
    readonly sets: string;
    readonly actions: string;
    /** '{day}' is the workout's date. */
    readonly expand: string;
    readonly collapse: string;
    readonly edit: string;
    readonly remove: string;
    readonly confirmRemove: string;
    readonly removeFailed: string;
    readonly loadMore: string;
    readonly loadingMore: string;
    readonly moreFailed: string;
    readonly untitled: string;
  };
}

const MUSCLES_EN: GymStrings['muscles'] = {
  chest: 'Chest',
  front_delts: 'Front delts',
  side_delts: 'Side delts',
  rear_delts: 'Rear delts',
  triceps: 'Triceps',
  biceps: 'Biceps',
  forearms: 'Forearms',
  lats: 'Lats',
  upper_back: 'Upper back',
  lower_back: 'Lower back',
  abs: 'Abs',
  obliques: 'Obliques',
  glutes: 'Glutes',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  calves: 'Calves',
  adductors: 'Adductors',
};

const MUSCLES_RU: GymStrings['muscles'] = {
  chest: 'Грудь',
  front_delts: 'Передние дельты',
  side_delts: 'Средние дельты',
  rear_delts: 'Задние дельты',
  triceps: 'Трицепс',
  biceps: 'Бицепс',
  forearms: 'Предплечья',
  lats: 'Широчайшие',
  upper_back: 'Верх спины',
  lower_back: 'Поясница',
  abs: 'Пресс',
  obliques: 'Косые мышцы',
  glutes: 'Ягодицы',
  quads: 'Квадрицепсы',
  hamstrings: 'Бицепс бедра',
  calves: 'Икры',
  adductors: 'Приводящие',
};

export const GYM_EN: GymStrings = {
  navLink: 'Gym',
  title: 'Gym',
  needsData: 'The gym needs the live data.',
  retry: 'Try again',
  muscles: MUSCLES_EN,
  groups: { chest: 'Chest', shoulders: 'Shoulders', arms: 'Arms', back: 'Back', core: 'Core', legs: 'Legs' },
  equipment: { machine: 'Machine', dumbbell: 'Dumbbell', barbell: 'Barbell', cable: 'Cable', bodyweight: 'Bodyweight', other: 'Other' },
  kg: 'kg',
  last: {
    title: 'Last workout',
    failed: 'Could not load the last workout.',
    empty: 'No workouts yet. Log the first one below.',
    edit: 'Edit this workout',
    feel: 'Feel {n} of 5',
    warmup: 'warm-up',
    level: 'lvl',
    setup: 'Setup',
  },
  form: {
    title: 'Log a workout',
    titleEdit: 'Edit the workout',
    day: 'Date',
    workoutTitle: 'Title (optional)',
    workoutNote: 'Note (optional)',
    feel: 'How it felt',
    feelOption: '{n} of 5',
    findExercise: 'Add an exercise',
    searchPlaceholder: 'Search the catalogue',
    noMatch: 'Nothing found. Add it as a new exercise.',
    archivedTag: 'archived',
    newExercise: 'New exercise',
    newName: 'Name',
    newEquipment: 'Equipment',
    newPerSide: 'Weight is per hand or side',
    newPrimary: 'Primary muscles',
    newSecondary: 'Secondary muscles',
    newSave: 'Add the exercise',
    newCancel: 'Close',
    newFailed: 'Could not add the exercise. Try again.',
    newExists: 'An exercise with this name already exists.',
    newNameNeeded: 'Give the exercise a name.',
    exercisesFailed: 'Could not load the exercises.',
    setup: 'Setup',
    setupPlaceholder: 'Seat height, bench angle, no support ...',
    setN: 'Set {n}',
    weight: 'Weight, kg',
    reps: 'Reps',
    level: 'Level (optional)',
    warmup: 'Warm-up',
    addSet: 'Add a set',
    copySet: 'Copy the last set',
    removeSet: 'Remove the set',
    removeExercise: 'Remove the exercise',
    perSideHint: 'Weight is per hand',
    save: 'Save the workout',
    saveEdit: 'Save the changes',
    saving: 'Saving ...',
    cancelEdit: 'Cancel editing',
    saved: 'Workout saved.',
    saveFailed: 'Could not save the workout. Try again.',
    entries: 'Exercises of the workout',
    problems: {
      noEntries: 'Add at least one exercise.',
      emptySet: 'Every set needs a weight, a level or reps.',
      badWeight: 'A weight is kilograms with up to three decimals, for example 17.5.',
      badReps: 'Reps are a whole number up to 1000.',
      badLevel: 'A level is a whole number up to 999.',
      badDay: 'Pick the date.',
    },
  },
  musclesPanel: {
    title: 'Muscles',
    hint: 'Work sets this week; a secondary muscle counts half.',
    failed: 'Could not load the muscles.',
    muscle: 'Muscle',
    lastTrained: 'Last trained',
    setsThisWeek: 'Sets this week',
    today: 'today',
    oneDay: '1 day ago',
    days: '{n} days ago',
    never: 'never',
  },
  progress: {
    title: 'Progress',
    pick: 'Exercise',
    empty: 'Log a workout and its progress shows here.',
    failed: 'Could not load the progress.',
    topWeight: 'Top weight per workout, kg',
    volume: 'Volume per workout, kg',
    bestSet: 'Best set',
    est1rm: 'Estimated 1RM',
    perHand: 'per hand',
    workouts: 'Workouts',
    lastDay: 'Last time',
    noFigure: 'no figure',
    chartLabel: '{what}: {n} workouts, from {from} to {to}, first {first}, last {last}',
    noPoints: '{what}: no data yet',
    day: 'Day',
    value: 'Value',
    tableCaption: 'The data of the charts',
  },
  history: {
    title: 'History',
    failed: 'Could not load the history.',
    empty: 'Nothing here yet.',
    date: 'Date',
    workoutTitle: 'Title',
    feel: 'Feel',
    exercises: 'Exercises',
    sets: 'Sets',
    actions: 'Actions',
    expand: 'Show the sets of {day}',
    collapse: 'Hide the sets of {day}',
    edit: 'Edit',
    remove: 'Delete',
    confirmRemove: 'Confirm delete',
    removeFailed: 'Could not delete the workout.',
    loadMore: 'Load more',
    loadingMore: 'Loading ...',
    moreFailed: 'Could not load more.',
    untitled: 'Workout',
  },
};

export const GYM_RU: GymStrings = {
  navLink: 'Спортзал',
  title: 'Спортзал',
  needsData: 'Спортзал доступен только на реальных данных.',
  retry: 'Повторить',
  muscles: MUSCLES_RU,
  groups: { chest: 'Грудь', shoulders: 'Плечи', arms: 'Руки', back: 'Спина', core: 'Корпус', legs: 'Ноги' },
  equipment: { machine: 'Тренажёр', dumbbell: 'Гантели', barbell: 'Штанга', cable: 'Блок', bodyweight: 'Свой вес', other: 'Другое' },
  kg: 'кг',
  last: {
    title: 'Последняя тренировка',
    failed: 'Не удалось загрузить последнюю тренировку.',
    empty: 'Тренировок пока нет. Запишите первую ниже.',
    edit: 'Изменить тренировку',
    feel: 'Самочувствие {n} из 5',
    warmup: 'разминка',
    level: 'ур.',
    setup: 'Настройка',
  },
  form: {
    title: 'Записать тренировку',
    titleEdit: 'Изменить тренировку',
    day: 'Дата',
    workoutTitle: 'Название (необязательно)',
    workoutNote: 'Заметка (необязательно)',
    feel: 'Как прошло',
    feelOption: '{n} из 5',
    findExercise: 'Добавить упражнение',
    searchPlaceholder: 'Поиск по каталогу',
    noMatch: 'Ничего не найдено. Добавьте как новое упражнение.',
    archivedTag: 'в архиве',
    newExercise: 'Новое упражнение',
    newName: 'Название',
    newEquipment: 'Оборудование',
    newPerSide: 'Вес указан на одну руку или сторону',
    newPrimary: 'Основные мышцы',
    newSecondary: 'Дополнительные мышцы',
    newSave: 'Добавить упражнение',
    newCancel: 'Закрыть',
    newFailed: 'Не удалось добавить упражнение. Повторите.',
    newExists: 'Упражнение с таким названием уже есть.',
    newNameNeeded: 'Укажите название упражнения.',
    exercisesFailed: 'Не удалось загрузить упражнения.',
    setup: 'Настройка',
    setupPlaceholder: 'Высота сиденья, угол скамьи, без опоры ...',
    setN: 'Подход {n}',
    weight: 'Вес, кг',
    reps: 'Повторы',
    level: 'Уровень (необязательно)',
    warmup: 'Разминка',
    addSet: 'Добавить подход',
    copySet: 'Скопировать последний подход',
    removeSet: 'Убрать подход',
    removeExercise: 'Убрать упражнение',
    perSideHint: 'Вес указан на одну руку',
    save: 'Сохранить тренировку',
    saveEdit: 'Сохранить изменения',
    saving: 'Сохраняем ...',
    cancelEdit: 'Отменить изменение',
    saved: 'Тренировка сохранена.',
    saveFailed: 'Не удалось сохранить тренировку. Повторите.',
    entries: 'Упражнения тренировки',
    problems: {
      noEntries: 'Добавьте хотя бы одно упражнение.',
      emptySet: 'В каждом подходе нужен вес, уровень или повторы.',
      badWeight: 'Вес в килограммах, до трёх знаков после запятой, например 17,5.',
      badReps: 'Повторы: целое число до 1000.',
      badLevel: 'Уровень: целое число до 999.',
      badDay: 'Выберите дату.',
    },
  },
  musclesPanel: {
    title: 'Мышцы',
    hint: 'Рабочие подходы за эту неделю; дополнительная мышца считается вполовину.',
    failed: 'Не удалось загрузить мышцы.',
    muscle: 'Мышца',
    lastTrained: 'Последняя тренировка',
    setsThisWeek: 'Подходов за неделю',
    today: 'сегодня',
    oneDay: '1 день назад',
    days: '{n} дн. назад',
    never: 'никогда',
  },
  progress: {
    title: 'Прогресс',
    pick: 'Упражнение',
    empty: 'Запишите тренировку, и прогресс появится здесь.',
    failed: 'Не удалось загрузить прогресс.',
    topWeight: 'Лучший вес за тренировку, кг',
    volume: 'Объём за тренировку, кг',
    bestSet: 'Лучший подход',
    est1rm: 'Расчётный максимум на 1 повтор',
    perHand: 'на руку',
    workouts: 'Тренировок',
    lastDay: 'В последний раз',
    noFigure: 'нет данных',
    chartLabel: '{what}: тренировок {n}, с {from} по {to}, сначала {first}, в конце {last}',
    noPoints: '{what}: данных пока нет',
    day: 'День',
    value: 'Значение',
    tableCaption: 'Данные графиков',
  },
  history: {
    title: 'История',
    failed: 'Не удалось загрузить историю.',
    empty: 'Пока ничего нет.',
    date: 'Дата',
    workoutTitle: 'Название',
    feel: 'Самочувствие',
    exercises: 'Упражнений',
    sets: 'Подходов',
    actions: 'Действия',
    expand: 'Показать подходы за {day}',
    collapse: 'Скрыть подходы за {day}',
    edit: 'Изменить',
    remove: 'Удалить',
    confirmRemove: 'Подтвердить удаление',
    removeFailed: 'Не удалось удалить тренировку.',
    loadMore: 'Загрузить ещё',
    loadingMore: 'Загружаем ...',
    moreFailed: 'Не удалось загрузить ещё.',
    untitled: 'Тренировка',
  },
};
