// The words of the 3D view, in both languages. Kept apart from gymStrings so the 2D map's strings and this file never edit the same lines.

export interface Strings3D {
  readonly viewLabel: string;
  readonly view2d: string;
  readonly view3d: string;
  readonly loading: string;
  readonly noWebgl: string;
  readonly failed: string;
  readonly retry: string;
  readonly turn: string;
  readonly views: string;
  readonly front: string;
  readonly back: string;
  readonly left: string;
  readonly right: string;
  readonly reset: string;
  readonly hint: string;
  readonly credit: string;
}

export const STRINGS_3D: Readonly<Record<'en' | 'ru', Strings3D>> = {
  en: {
    viewLabel: 'Map view',
    view2d: '2D',
    view3d: '3D',
    loading: 'Loading the 3D model…',
    noWebgl: 'The 3D view needs WebGL, which this browser does not offer. Use the 2D map or the list below.',
    failed: 'Could not load the 3D model.',
    retry: 'Try again',
    turn: 'Turn the figure',
    views: 'View from',
    front: 'Front',
    back: 'Back',
    left: 'Left',
    right: 'Right',
    reset: 'Reset',
    hint: 'Drag to turn, scroll or pinch to zoom. The list below works with the keyboard.',
    credit: 'Model: Z-Anatomy and BodyParts3D, CC BY-SA',
  },
  ru: {
    viewLabel: 'Вид карты',
    view2d: '2D',
    view3d: '3D',
    loading: 'Загружаю 3D-модель…',
    noWebgl: '3D-виду нужен WebGL, а этот браузер его не поддерживает. Используйте 2D-карту или список ниже.',
    failed: 'Не удалось загрузить 3D-модель.',
    retry: 'Повторить',
    turn: 'Поворот фигуры',
    views: 'Смотреть с',
    front: 'Спереди',
    back: 'Сзади',
    left: 'Слева',
    right: 'Справа',
    reset: 'Сброс',
    hint: 'Тяните, чтобы повернуть; колесо или щипок меняют масштаб. Список ниже доступен с клавиатуры.',
    credit: 'Модель: Z-Anatomy и BodyParts3D, CC BY-SA',
  },
};
