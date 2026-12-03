/** The words for the owner's category rules per payee (RU and EN). */
export interface CategoryRuleStrings {
  /** The checkbox beside the category choice of a line. */
  readonly applyToPayee: string;
  /** The mark on a line whose category comes from a rule. */
  readonly byRule: string;
  /** The marks on a line whose category is the AI review's verdict, or that the review was unsure about. */
  readonly byAi: string;
  readonly needsReview: string;
  readonly open: string;
  readonly close: string;
  readonly title: string;
  readonly none: string;
  /** "{payments} payments" of a rule. */
  readonly payments: string;
  readonly remove: string;
  readonly loadFailed: string;
  readonly removeFailed: string;
}

export const RULES_RU: CategoryRuleStrings = {
  applyToPayee: 'Для всех платежей этому получателю',
  byRule: 'по вашему правилу',
  byAi: 'категорию подобрал ИИ',
  needsReview: 'ИИ не уверен: выберите категорию',
  open: 'Правила категорий',
  close: 'Скрыть правила категорий',
  title: 'Правила по получателям',
  none: 'Правил пока нет. Выберите категорию у операции и отметьте «для всех платежей этому получателю».',
  payments: 'платежей: {n}',
  remove: 'Удалить правило: {payee}',
  loadFailed: 'Не удалось загрузить правила.',
  removeFailed: 'Не удалось удалить правило.',
};

export const RULES_EN: CategoryRuleStrings = {
  applyToPayee: 'Apply to all payments to this payee',
  byRule: 'by your rule',
  byAi: 'category chosen by AI',
  needsReview: 'AI was not sure: choose a category',
  open: 'Category rules',
  close: 'Hide category rules',
  title: 'Rules by payee',
  none: 'No rules yet. Choose a category on a payment and tick "apply to all payments to this payee".',
  payments: '{n} payments',
  remove: 'Delete rule: {payee}',
  loadFailed: 'Could not load the rules.',
  removeFailed: 'Could not delete the rule.',
};
