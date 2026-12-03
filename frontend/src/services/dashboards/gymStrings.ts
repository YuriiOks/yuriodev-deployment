import type { FigureKey, Segment, Source } from './gymComposition';
import type { TapeKey } from './gymMeasurements';
import type { Equipment, MuscleGroup, MuscleId, WorkoutKind } from './gymApi';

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
  /** How a weight is meant: a dumbbell's is per hand, any other per-side weight (a plate-loaded machine or bar) per side. */
  readonly sides: { readonly hand: string; readonly side: string };
  /** The kinds of workout. */
  readonly kinds: Readonly<Record<WorkoutKind, string>>;
  /** '{n}' minutes. */
  readonly minutes: string;
  readonly profile: {
    readonly title: string;
    readonly loadFailed: string;
    /** Height in centimetres. */
    readonly height: string;
    readonly goal: string;
    readonly planLegend: string;
    readonly limitations: string;
    readonly limitationsHint: string;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
    readonly saveFailed: string;
    readonly badHeight: string;
    readonly badPlan: string;
  };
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
    /** The exercise form when an existing exercise is edited: its name, its save button and the button that opens it. */
    readonly editExercise: string;
    readonly editSave: string;
    readonly editOpen: string;
    readonly archiveIt: string;
    readonly kind: string;
    readonly duration: string;
    /** '{text}' the owner's limitations, shown as a quiet reminder. */
    readonly limitationsLine: string;
    readonly findExercise: string;
    readonly searchPlaceholder: string;
    readonly noMatch: string;
    readonly archivedTag: string;
    readonly pickerRecent: string;
    /** '{name}' is what was typed. */
    readonly pickerAddNew: string;
    readonly repeatLast: string;
    readonly repeatNone: string;
    readonly newBar: string;
    readonly newBarBad: string;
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
    readonly perHandHint: string;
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
      readonly badDuration: string;
    };
  };
  readonly headPhoto: {
    readonly title: string;
    readonly intro: string;
    readonly none: string;
    readonly choose: string;
    readonly replace: string;
    readonly remove: string;
    readonly save: string;
    readonly saving: string;
    readonly cancel: string;
    readonly zoom: string;
    readonly preview: string;
    readonly place: string;
    readonly placeHint: string;
    readonly slots: string;
    readonly front: string;
    readonly back: string;
    readonly side: string;
    /** Said when the side of the head is chosen: it is only for the 3D view. */
    readonly sideNote: string;
    readonly cutoutHint: string;
    readonly badType: string;
    readonly unreadable: string;
    readonly tooLarge: string;
    readonly saveFailed: string;
    readonly removeFailed: string;
    readonly loadFailed: string;
    readonly saved: string;
    readonly removed: string;
  };
  readonly map: {
    readonly title: string;
    readonly modeLabel: string;
    readonly load: string;
    readonly recovery: string;
    readonly front: string;
    readonly both: string;
    readonly viewLabel: string;
    readonly zoomIn: string;
    readonly zoomOut: string;
    readonly zoomReset: string;
    readonly zoomLabel: string;
    readonly labelsOn: string;
    readonly groupsLabel: string;
    readonly allGroups: string;
    readonly back: string;
    readonly hintLoad: string;
    readonly hintRecovery: string;
    readonly failed: string;
    readonly scale: string;
    readonly none: string;
    readonly neverTrained: string;
    /** The five load steps, lowest first, in sets a week. */
    readonly loadSteps: readonly [string, string, string, string, string];
    /** The five recovery steps, stalest first. */
    readonly recoverySteps: readonly [string, string, string, string, string];
    readonly list: string;
    /** '{n}' sets this week. */
    readonly sets: string;
    readonly today: string;
    readonly oneDay: string;
    /** '{n}' days. */
    readonly days: string;
    readonly never: string;
  };
  readonly detail: {
    readonly title: string;
    readonly empty: string;
    readonly failed: string;
    /** '{when}' is "3 days ago" and the like; '{day}' the date. */
    readonly trainedAgo: string;
    readonly notTrained: string;
    /** '{n}' weeks. */
    readonly weeks: string;
    /** '{day}' is the Monday of the week. */
    readonly weekOf: string;
    readonly thisWeek: string;
    readonly primary: string;
    readonly secondary: string;
    readonly notDone: string;
    /** '{day}'. */
    readonly lastTime: string;
    readonly noExercises: string;
  };
  readonly week: {
    readonly title: string;
    readonly workouts: string;
    readonly workSets: string;
    readonly musclesHit: string;
    /** '{n}' of the muscles. */
    readonly ofMuscles: string;
    readonly neglected: string;
    readonly neglectedList: string;
    readonly allFresh: string;
    /** The plan tile: the week's sessions per kind. */
    readonly planTitle: string;
    /** '{done}' of '{plan}'. */
    readonly doneOf: string;
    readonly failed: string;
  };
  readonly bodyWeight: {
    readonly title: string;
    readonly none: string;
    /** '{day}' of the latest entry. */
    readonly on: string;
    /** '{delta}' signed kilograms, '{day}' of the entry compared with. */
    readonly change: string;
    readonly input: string;
    readonly save: string;
    readonly saving: string;
    readonly bad: string;
    readonly saveFailed: string;
    readonly failed: string;
    readonly chart: string;
    /** '{what}', '{n}' entries, '{from}', '{to}', '{first}', '{last}'. */
    readonly chartLabel: string;
    readonly note: string;
  };
  readonly composition: {
    readonly title: string;
    readonly none: string;
    readonly failed: string;
    readonly add: string;
    readonly addFirst: string;
    /** '{day}' and '{time}' of the latest measurement. */
    readonly measuredOn: string;
    readonly measuredAt: string;
    /** '{delta}' signed, '{day}' of the measurement compared with. */
    readonly since: string;
    readonly units: { readonly kg: string; readonly pct: string; readonly kcal: string; readonly years: string; readonly points: string };
    readonly figures: Readonly<Record<FigureKey, string>>;
    readonly segmentsTitle: string;
    readonly segmentName: Readonly<Record<Segment, string>>;
    readonly fat: string;
    readonly muscle: string;
    readonly trendTitle: string;
    readonly chartLabel: string;
    readonly allTitle: string;
    readonly edit: string;
    readonly delete: string;
    readonly confirmDelete: string;
    readonly formTitle: string;
    readonly formTitleEdit: string;
    readonly day: string;
    readonly time: string;
    readonly replaces: string;
    readonly groups: { readonly main: string; readonly makeup: string; readonly other: string; readonly segments: string };
    readonly hint: string;
    readonly save: string;
    readonly saving: string;
    readonly cancel: string;
    readonly saved: string;
    readonly saveFailed: string;
    readonly deleteFailed: string;
    readonly badDay: string;
    /** '{names}' of the figures that are not numbers or out of range. */
    readonly badFigures: string;
    readonly sourceHeader: string;
    readonly sources: Readonly<Record<Source, string>>;
    readonly timeHeader: string;
    /** '{n}' other measurements the same day, kept below. */
    readonly sameDay: string;
  };
  readonly measurements: {
    readonly title: string;
    readonly none: string;
    readonly failed: string;
    readonly add: string;
    readonly addFirst: string;
    /** '{day}' of the latest measurement. */
    readonly measuredOn: string;
    /** '{delta}' signed in cm, '{day}' of the measurement compared with. */
    readonly since: string;
    readonly unit: string;
    readonly names: Readonly<Record<TapeKey, string>>;
    readonly trendTitle: string;
    readonly pick: string;
    /** '{what}', '{n}' measurements, '{from}', '{to}', '{first}', '{last}'. */
    readonly chartLabel: string;
    readonly oneOnly: string;
    readonly allTitle: string;
    readonly edit: string;
    readonly delete: string;
    readonly confirmDelete: string;
    readonly formTitle: string;
    readonly formTitleEdit: string;
    readonly day: string;
    readonly replaces: string;
    readonly hint: string;
    readonly save: string;
    readonly saving: string;
    readonly cancel: string;
    readonly saveFailed: string;
    readonly deleteFailed: string;
    readonly badDay: string;
    /** '{names}' of the sizes that are not numbers or out of range. */
    readonly badSizes: string;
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
    readonly workouts: string;
    /** '{value}' and '{day}' of the only workout. */
    readonly oneWorkout: string;
    readonly topLevel: string;
    /** '{kg}' kilograms of the bar. */
    readonly withBar: string;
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
  upper_back: 'Mid back',
  lower_back: 'Lower back',
  abs: 'Abs',
  obliques: 'Obliques',
  glutes: 'Glutes',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  calves: 'Calves',
  adductors: 'Adductors',
  upper_chest: 'Upper chest',
  rotator_cuff: 'Rotator cuff',
  neck: 'Neck',
  traps: 'Traps',
  serratus: 'Serratus',
  hip_flexors: 'Hip flexors',
  abductors: 'Abductors',
  shins: 'Shins',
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
  upper_back: 'Середина спины',
  lower_back: 'Поясница',
  abs: 'Пресс',
  obliques: 'Косые мышцы',
  glutes: 'Ягодицы',
  quads: 'Квадрицепсы',
  hamstrings: 'Бицепс бедра',
  calves: 'Икры',
  adductors: 'Приводящие',
  upper_chest: 'Верх груди',
  rotator_cuff: 'Ротаторная манжета',
  neck: 'Шея',
  traps: 'Трапеции',
  serratus: 'Зубчатые',
  hip_flexors: 'Сгибатели бедра',
  abductors: 'Отводящие',
  shins: 'Голени',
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
  sides: { hand: 'per hand', side: 'per side' },
  kinds: { strength: 'Strength', stretch: 'Stretching', cardio: 'Cardio' },
  minutes: '{n} min',
  profile: {
    title: 'About you',
    loadFailed: 'Could not load the profile.',
    height: 'Height, cm',
    goal: 'Goal (short)',
    planLegend: 'Sessions a week',
    limitations: 'Limitations',
    limitationsHint: 'Injuries or things to avoid. Shown near the logger; nothing is changed because of it.',
    save: 'Save the profile',
    saving: 'Saving ...',
    saved: 'Profile saved.',
    saveFailed: 'Could not save the profile. Try again.',
    badHeight: 'Height in centimetres, 50 to 250.',
    badPlan: 'Sessions a week: a whole number from 0 to 14.',
  },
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
    editExercise: 'Edit the exercise',
    editSave: 'Save the exercise',
    editOpen: 'Edit exercise',
    archiveIt: 'Archived: kept in the history, listed last',
    kind: 'Type of session',
    duration: 'Minutes (optional)',
    limitationsLine: 'Keep in mind: {text}',
    findExercise: 'Add an exercise',
    searchPlaceholder: 'Type to search, or pick a recent one',
    noMatch: 'Nothing found.',
    archivedTag: 'archived',
    pickerRecent: 'Recent',
    pickerAddNew: 'Add "{name}" as a new exercise',
    repeatLast: 'Repeat last time',
    repeatNone: 'No earlier sets of this exercise in the recent workouts.',
    newBar: 'Bar or lever weight, kg (optional)',
    newBarBad: 'The bar weight is kilograms up to 100, for example 20.',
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
    perHandHint: 'Weight is per hand',
    perSideHint: 'Weight is per side',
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
      badDuration: 'Minutes are a whole number from 1 to 1440.',
    },
  },
  headPhoto: {
    title: 'Head picture',
    intro: 'A picture for the head of the figure, a photo or a drawing. It is resized in your browser (its location data is dropped) and kept in your own database.',
    none: 'No picture yet: the figure shows a plain head.',
    choose: 'Choose a picture',
    replace: 'Replace the picture',
    remove: 'Remove the picture',
    save: 'Save the picture',
    saving: 'Saving ...',
    cancel: 'Cancel',
    zoom: 'Zoom',
    preview: 'Head picture preview',
    place: 'Place the picture in the head',
    placeHint: 'Drag the picture, or use the arrow keys, and zoom with the slider.',
    slots: 'Which head',
    front: 'Front of the head',
    back: 'Back of the head',
    side: 'Side of the head',
    sideNote: 'The side picture is a profile of the head facing right, drawn like the front and the back. Only the 3D view uses it; the 2D figure ignores it.',
    cutoutHint: 'A picture with transparency replaces the drawn head instead of being cut to its oval. The oval and the neck line show how it fits.',
    badType: 'Choose a JPEG, PNG or WebP picture.',
    unreadable: 'That file could not be read as a picture.',
    tooLarge: 'The picture is too large even after resizing.',
    saveFailed: 'Could not save the picture. Try again.',
    removeFailed: 'Could not remove the picture. Try again.',
    loadFailed: 'Could not load the picture.',
    saved: 'Picture saved.',
    removed: 'Picture removed.',
  },
  map: {
    title: 'Body map',
    modeLabel: 'Colour by',
    load: 'Load',
    recovery: 'Recovery',
    front: 'Front',
    both: 'Both',
    viewLabel: 'View',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    zoomReset: 'Reset',
    zoomLabel: 'Zoom',
    labelsOn: 'Names',
    groupsLabel: 'Muscle group',
    allGroups: 'All',
    back: 'Back',
    hintLoad: 'Work sets this week; a secondary muscle counts half.',
    hintRecovery: 'Days since each muscle was last trained.',
    failed: 'Could not load the muscles.',
    scale: 'Scale',
    none: 'none',
    neverTrained: 'never trained',
    loadSteps: ['1-2 sets', '3-5', '6-9', '10-14', '15+'],
    recoverySteps: ['14+ days', '7-13', '4-6', '2-3', 'today, yesterday'],
    list: 'Muscles',
    sets: '{n} sets',
    today: 'today',
    oneDay: '1 day ago',
    days: '{n} days ago',
    never: 'never',
  },
  detail: {
    title: 'Muscle',
    empty: 'Pick a muscle on the map or in the list.',
    failed: 'Could not load this muscle.',
    trainedAgo: 'Trained {when} ({day})',
    notTrained: 'Not trained yet',
    weeks: 'Sets per week, last {n}',
    weekOf: 'week of {day}',
    thisWeek: 'this week',
    primary: 'Primary',
    secondary: 'Secondary',
    notDone: 'not done yet',
    lastTime: 'last time {day}',
    noExercises: 'No exercise trains this muscle yet.',
  },
  week: {
    title: 'This week',
    workouts: 'workouts',
    workSets: 'work sets',
    musclesHit: 'muscles hit',
    ofMuscles: 'of {n}',
    neglected: 'neglected 7+ days',
    neglectedList: 'Not trained for a week or more',
    allFresh: 'Every muscle was trained in the last week.',
    planTitle: 'Sessions against the plan',
    doneOf: '{done} of {plan}',
    failed: 'Could not load the week.',
  },
  bodyWeight: {
    title: 'Body weight',
    none: 'Not logged yet.',
    on: 'on {day}',
    change: '{delta} kg since {day}',
    input: 'Weight today, kg',
    save: 'Log',
    saving: 'Saving ...',
    bad: 'Weight in kilograms, 20 to 500, up to three decimals.',
    saveFailed: 'Could not save the weight. Try again.',
    failed: 'Could not load the body weight.',
    chart: 'Body weight per entry, kg',
    chartLabel: '{what}: {n} entries, from {from} to {to}, first {first}, last {last}',
    note: 'Bodyweight exercises count it as their load.',
  },
  composition: {
    title: 'Body composition',
    none: 'No measurements yet. Add one from a smart-scale report.',
    failed: 'Could not load the measurements.',
    add: 'Add a measurement',
    addFirst: 'Add the first measurement',
    measuredOn: 'Measured on {day}',
    measuredAt: 'Measured on {day} at {time}',
    since: '{delta} since {day}',
    units: { kg: 'kg', pct: '%', kcal: 'kcal', years: 'years', points: 'points' },
    figures: {
      weightG: 'Weight',
      fatMassG: 'Body fat mass',
      fatPm: 'Body fat',
      skeletalMuscleG: 'Skeletal muscle mass',
      muscleG: 'Muscle mass',
      fatFreeG: 'Fat-free mass',
      waterG: 'Body water',
      proteinG: 'Protein mass',
      boneG: 'Bone mass',
      visceralFat: 'Visceral fat',
      bmrKcal: 'BMR',
      subcutaneousFatPm: 'Subcutaneous fat',
      smiX100: 'SMI',
      metabolicAge: 'Metabolic age',
      whrX100: 'Waist-to-hip ratio',
      score: 'Device body score',
      leftArmFatG: 'Left arm fat',
      leftArmMuscleG: 'Left arm muscle',
      rightArmFatG: 'Right arm fat',
      rightArmMuscleG: 'Right arm muscle',
      trunkFatG: 'Trunk fat',
      trunkMuscleG: 'Trunk muscle',
      leftLegFatG: 'Left leg fat',
      leftLegMuscleG: 'Left leg muscle',
      rightLegFatG: 'Right leg fat',
      rightLegMuscleG: 'Right leg muscle',
    },
    segmentsTitle: 'By segment',
    segmentName: { leftArm: 'Left arm', rightArm: 'Right arm', trunk: 'Trunk', leftLeg: 'Left leg', rightLeg: 'Right leg' },
    fat: 'Fat, kg',
    muscle: 'Muscle, kg',
    trendTitle: 'Over time',
    chartLabel: '{what}: {n} measurements, from {from} to {to}, first {first}, last {last}',
    allTitle: 'All measurements',
    edit: 'Edit',
    delete: 'Delete',
    confirmDelete: 'Delete for sure',
    formTitle: 'New measurement',
    formTitleEdit: 'Edit the measurement',
    day: 'Day',
    time: 'Time',
    replaces: 'A measurement at this day and time exists: saving replaces it whole.',
    groups: { main: 'Main figures', makeup: 'Body make-up', other: 'Other figures', segments: 'Segments' },
    hint: 'Every figure is optional. A weight also sets that day\'s body weight.',
    save: 'Save the measurement',
    saving: 'Saving ...',
    cancel: 'Cancel',
    saved: 'Saved.',
    saveFailed: 'Could not save the measurement. Try again.',
    deleteFailed: 'Could not delete the measurement. Try again.',
    badDay: 'Pick the day.',
    badFigures: 'Check these figures: {names}.',
    sourceHeader: 'Source',
    sources: { manual: 'By hand', upload: 'Report', import: 'Import' },
    timeHeader: 'Time',
    sameDay: '{n} more the same day, in the list below',
  },
  measurements: {
    title: 'Body measurements',
    none: 'No tape measurements yet. Add the first one.',
    failed: 'Could not load the measurements.',
    add: 'Add sizes',
    addFirst: 'Add the first sizes',
    measuredOn: 'Measured on {day}',
    since: '{delta} since {day}',
    unit: 'cm',
    names: {
      neckMm: 'Neck',
      shouldersMm: 'Shoulders',
      chestMm: 'Chest',
      waistMm: 'Waist',
      hipsMm: 'Hips',
      leftArmMm: 'Left upper arm',
      rightArmMm: 'Right upper arm',
      leftForearmMm: 'Left forearm',
      rightForearmMm: 'Right forearm',
      leftThighMm: 'Left thigh',
      rightThighMm: 'Right thigh',
      leftCalfMm: 'Left calf',
      rightCalfMm: 'Right calf',
    },
    trendTitle: 'Over time',
    pick: 'Measure',
    chartLabel: '{what}: {n} measurements, from {from} to {to}, first {first}, last {last}',
    oneOnly: 'One measurement of this size so far. The line starts with the second.',
    allTitle: 'All measurements',
    edit: 'Edit',
    delete: 'Delete',
    confirmDelete: 'Delete for sure',
    formTitle: 'New sizes',
    formTitleEdit: 'Edit the sizes',
    day: 'Day',
    replaces: 'Sizes of this day exist: saving replaces them whole.',
    hint: 'Every size is optional, in centimetres.',
    save: 'Save the sizes',
    saving: 'Saving ...',
    cancel: 'Cancel',
    saveFailed: 'Could not save the sizes. Try again.',
    deleteFailed: 'Could not delete the sizes. Try again.',
    badDay: 'Pick the day.',
    badSizes: 'Check these sizes: {names}.',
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
    workouts: 'Workouts',
    oneWorkout: 'One workout so far ({value}, {day}). The line starts with the second one.',
    topLevel: 'Top level per workout',
    withBar: 'with the {kg} kg bar',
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
  sides: { hand: 'на руку', side: 'на сторону' },
  kinds: { strength: 'Силовая', stretch: 'Растяжка', cardio: 'Кардио' },
  minutes: '{n} мин',
  profile: {
    title: 'О вас',
    loadFailed: 'Не удалось загрузить профиль.',
    height: 'Рост, см',
    goal: 'Цель (коротко)',
    planLegend: 'Тренировок в неделю',
    limitations: 'Ограничения',
    limitationsHint: 'Травмы или то, чего стоит избегать. Показывается у формы записи; ничего не меняется само.',
    save: 'Сохранить профиль',
    saving: 'Сохраняем ...',
    saved: 'Профиль сохранён.',
    saveFailed: 'Не удалось сохранить профиль. Повторите.',
    badHeight: 'Рост в сантиметрах, от 50 до 250.',
    badPlan: 'Тренировок в неделю: целое число от 0 до 14.',
  },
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
    editExercise: 'Изменить упражнение',
    editSave: 'Сохранить упражнение',
    editOpen: 'Изменить упражнение',
    archiveIt: 'В архиве: остаётся в истории, в списке последним',
    kind: 'Тип тренировки',
    duration: 'Минуты (необязательно)',
    limitationsLine: 'Помните: {text}',
    findExercise: 'Добавить упражнение',
    searchPlaceholder: 'Начните вводить или выберите недавнее',
    noMatch: 'Ничего не найдено.',
    archivedTag: 'в архиве',
    pickerRecent: 'Недавние',
    pickerAddNew: 'Добавить «{name}» как новое упражнение',
    repeatLast: 'Повторить прошлый раз',
    repeatNone: 'В недавних тренировках нет подходов этого упражнения.',
    newBar: 'Вес грифа или рычага, кг (необязательно)',
    newBarBad: 'Вес грифа в килограммах, до 100, например 20.',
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
    perHandHint: 'Вес указан на одну руку',
    perSideHint: 'Вес указан на одну сторону',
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
      badDuration: 'Минуты: целое число от 1 до 1440.',
    },
  },
  headPhoto: {
    title: 'Картинка головы',
    intro: 'Картинка для головы фигуры: фото или рисунок. Размер меняется в браузере (данные о месте съёмки удаляются), картинка хранится в вашей базе.',
    none: 'Картинки пока нет: у фигуры обычная голова.',
    choose: 'Выбрать картинку',
    replace: 'Заменить картинку',
    remove: 'Убрать картинку',
    save: 'Сохранить картинку',
    saving: 'Сохраняем ...',
    cancel: 'Отмена',
    zoom: 'Масштаб',
    preview: 'Предпросмотр картинки головы',
    place: 'Расположите картинку в голове',
    placeHint: 'Перетащите картинку или двигайте стрелками, масштаб меняйте ползунком.',
    slots: 'Какая голова',
    front: 'Голова спереди',
    back: 'Голова сзади',
    side: 'Голова сбоку',
    sideNote: 'Боковая картинка: профиль головы, повёрнутой вправо, в том же стиле, что и спереди и сзади. Её использует только 3D-вид; плоская фигура её не показывает.',
    cutoutHint: 'Картинка с прозрачностью заменяет нарисованную голову, а не обрезается по овалу. Овал и линия шеи показывают, как она сидит.',
    badType: 'Выберите картинку JPEG, PNG или WebP.',
    unreadable: 'Этот файл не удалось прочитать как картинку.',
    tooLarge: 'Картинка слишком большая даже после уменьшения.',
    saveFailed: 'Не удалось сохранить картинку. Повторите.',
    removeFailed: 'Не удалось убрать картинку. Повторите.',
    loadFailed: 'Не удалось загрузить картинку.',
    saved: 'Картинка сохранена.',
    removed: 'Картинка убрана.',
  },
  map: {
    title: 'Карта тела',
    modeLabel: 'Раскраска',
    load: 'Нагрузка',
    recovery: 'Восстановление',
    front: 'Спереди',
    both: 'Обе',
    viewLabel: 'Вид',
    zoomIn: 'Приблизить',
    zoomOut: 'Отдалить',
    zoomReset: 'Сбросить',
    zoomLabel: 'Масштаб',
    labelsOn: 'Названия',
    groupsLabel: 'Группа мышц',
    allGroups: 'Все',
    back: 'Сзади',
    hintLoad: 'Рабочие подходы за эту неделю; дополнительная мышца считается вполовину.',
    hintRecovery: 'Сколько дней назад мышцу тренировали в последний раз.',
    failed: 'Не удалось загрузить мышцы.',
    scale: 'Шкала',
    none: 'нет',
    neverTrained: 'не тренировали',
    loadSteps: ['1–2 подх.', '3–5', '6–9', '10–14', '15 и более'],
    recoverySteps: ['14 дн. и больше', '7–13', '4–6', '2–3', 'сегодня, вчера'],
    list: 'Мышцы',
    sets: '{n} подх.',
    today: 'сегодня',
    oneDay: '1 день назад',
    days: '{n} дн. назад',
    never: 'никогда',
  },
  detail: {
    title: 'Мышца',
    empty: 'Выберите мышцу на карте или в списке.',
    failed: 'Не удалось загрузить эту мышцу.',
    trainedAgo: 'Тренировали {when} ({day})',
    notTrained: 'Ещё не тренировали',
    weeks: 'Подходов за неделю, последние {n}',
    weekOf: 'неделя с {day}',
    thisWeek: 'эта неделя',
    primary: 'Основные',
    secondary: 'Дополнительные',
    notDone: 'ещё не делали',
    lastTime: 'в последний раз {day}',
    noExercises: 'Пока нет упражнений на эту мышцу.',
  },
  week: {
    title: 'Эта неделя',
    workouts: 'тренировок',
    workSets: 'рабочих подходов',
    musclesHit: 'мышц задействовано',
    ofMuscles: 'из {n}',
    neglected: 'без нагрузки 7+ дней',
    neglectedList: 'Не тренировались неделю и дольше',
    allFresh: 'Каждую мышцу тренировали за последнюю неделю.',
    planTitle: 'Тренировки по плану',
    doneOf: '{done} из {plan}',
    failed: 'Не удалось загрузить неделю.',
  },
  bodyWeight: {
    title: 'Вес тела',
    none: 'Пока не записан.',
    on: '{day}',
    change: '{delta} кг с {day}',
    input: 'Вес сегодня, кг',
    save: 'Записать',
    saving: 'Сохраняем ...',
    bad: 'Вес в килограммах, от 20 до 500, до трёх знаков после запятой.',
    saveFailed: 'Не удалось сохранить вес. Повторите.',
    failed: 'Не удалось загрузить вес тела.',
    chart: 'Вес тела по записям, кг',
    chartLabel: '{what}: записей {n}, с {from} по {to}, сначала {first}, в конце {last}',
    note: 'Упражнения со своим весом берут его как нагрузку.',
  },
  composition: {
    title: 'Состав тела',
    none: 'Замеров пока нет. Добавьте первый из отчёта умных весов.',
    failed: 'Не удалось загрузить замеры.',
    add: 'Добавить замер',
    addFirst: 'Добавить первый замер',
    measuredOn: 'Замер {day}',
    measuredAt: 'Замер {day} в {time}',
    since: '{delta} с {day}',
    units: { kg: 'кг', pct: '%', kcal: 'ккал', years: 'лет', points: 'баллов' },
    figures: {
      weightG: 'Вес',
      fatMassG: 'Масса жира',
      fatPm: 'Жир',
      skeletalMuscleG: 'Масса скелетных мышц',
      muscleG: 'Мышечная масса',
      fatFreeG: 'Безжировая масса',
      waterG: 'Вода в теле',
      proteinG: 'Масса белка',
      boneG: 'Масса костей',
      visceralFat: 'Висцеральный жир',
      bmrKcal: 'Базовый обмен',
      subcutaneousFatPm: 'Подкожный жир',
      smiX100: 'Индекс скелетных мышц',
      metabolicAge: 'Метаболический возраст',
      whrX100: 'Талия к бёдрам',
      score: 'Оценка весов',
      leftArmFatG: 'Жир левой руки',
      leftArmMuscleG: 'Мышцы левой руки',
      rightArmFatG: 'Жир правой руки',
      rightArmMuscleG: 'Мышцы правой руки',
      trunkFatG: 'Жир туловища',
      trunkMuscleG: 'Мышцы туловища',
      leftLegFatG: 'Жир левой ноги',
      leftLegMuscleG: 'Мышцы левой ноги',
      rightLegFatG: 'Жир правой ноги',
      rightLegMuscleG: 'Мышцы правой ноги',
    },
    segmentsTitle: 'По сегментам',
    segmentName: { leftArm: 'Левая рука', rightArm: 'Правая рука', trunk: 'Туловище', leftLeg: 'Левая нога', rightLeg: 'Правая нога' },
    fat: 'Жир, кг',
    muscle: 'Мышцы, кг',
    trendTitle: 'Динамика',
    chartLabel: '{what}: замеров {n}, с {from} по {to}, сначала {first}, в конце {last}',
    allTitle: 'Все замеры',
    edit: 'Изменить',
    delete: 'Удалить',
    confirmDelete: 'Точно удалить',
    formTitle: 'Новый замер',
    formTitleEdit: 'Изменить замер',
    day: 'День',
    time: 'Время',
    replaces: 'Замер на этот день и время уже есть: сохранение заменит его целиком.',
    groups: { main: 'Главные показатели', makeup: 'Состав тела', other: 'Другие показатели', segments: 'Сегменты' },
    hint: 'Любой показатель можно не заполнять. Вес также записывается как вес тела этого дня.',
    save: 'Сохранить замер',
    saving: 'Сохраняем ...',
    cancel: 'Отмена',
    saved: 'Сохранено.',
    saveFailed: 'Не удалось сохранить замер. Повторите.',
    deleteFailed: 'Не удалось удалить замер. Повторите.',
    badDay: 'Выберите день.',
    badFigures: 'Проверьте показатели: {names}.',
    sourceHeader: 'Источник',
    sources: { manual: 'Вручную', upload: 'Отчёт', import: 'Импорт' },
    timeHeader: 'Время',
    sameDay: 'Ещё замеров в этот день: {n}, они в списке ниже',
  },
  measurements: {
    title: 'Размеры тела',
    none: 'Замеров рулеткой пока нет. Добавьте первый.',
    failed: 'Не удалось загрузить замеры.',
    add: 'Добавить размеры',
    addFirst: 'Добавить первые размеры',
    measuredOn: 'Замер {day}',
    since: '{delta} с {day}',
    unit: 'см',
    names: {
      neckMm: 'Шея',
      shouldersMm: 'Плечи',
      chestMm: 'Грудь',
      waistMm: 'Талия',
      hipsMm: 'Бёдра (обхват)',
      leftArmMm: 'Левый бицепс',
      rightArmMm: 'Правый бицепс',
      leftForearmMm: 'Левое предплечье',
      rightForearmMm: 'Правое предплечье',
      leftThighMm: 'Левое бедро',
      rightThighMm: 'Правое бедро',
      leftCalfMm: 'Левая голень',
      rightCalfMm: 'Правая голень',
    },
    trendTitle: 'Динамика',
    pick: 'Размер',
    chartLabel: '{what}: замеров {n}, с {from} по {to}, сначала {first}, в конце {last}',
    oneOnly: 'Пока один замер этого размера. Линия появится после второго.',
    allTitle: 'Все замеры',
    edit: 'Изменить',
    delete: 'Удалить',
    confirmDelete: 'Точно удалить',
    formTitle: 'Новые размеры',
    formTitleEdit: 'Изменить размеры',
    day: 'День',
    replaces: 'Размеры этого дня уже есть: сохранение заменит их целиком.',
    hint: 'Любой размер можно не заполнять. В сантиметрах.',
    save: 'Сохранить размеры',
    saving: 'Сохраняем ...',
    cancel: 'Отмена',
    saveFailed: 'Не удалось сохранить размеры. Повторите.',
    deleteFailed: 'Не удалось удалить размеры. Повторите.',
    badDay: 'Выберите день.',
    badSizes: 'Проверьте размеры: {names}.',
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
    workouts: 'Тренировок',
    oneWorkout: 'Пока одна тренировка ({value}, {day}). Линия появится после второй.',
    topLevel: 'Лучший уровень за тренировку',
    withBar: 'с грифом {kg} кг',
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
