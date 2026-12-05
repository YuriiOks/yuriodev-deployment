/** A phrase with one form per plural category of the language (Intl.PluralRules: English one/other, Russian one/few/many/other). */
export interface Plural {
  readonly one: string;
  readonly few?: string;
  readonly many?: string;
  readonly other: string;
}

/** The form of a phrase for a count, filled with `{n}`. */
export function pluralOf(forms: Plural, n: number, lang: string): string {
  const category = new Intl.PluralRules(lang === 'ru' ? 'ru' : 'en').select(n) as keyof Plural;
  return (forms[category] ?? forms.other).replace(/\{n\}/g, String(n));
}

/** The words for money the bank reports only as "available" (overdraft included), and for balances worked out from it. */
export interface BasisStrings {
  /** "available £437.00": the one figure a connector gave; never called a balance. */
  readonly available: string;
  readonly includesOverdraft: string;
  readonly setLimit: string;
  readonly changeLimit: string;
  /** A card read through a connector: the connector sends no credit limit, so the owner types it (empty clears, 0 is no answer). */
  readonly card: {
    readonly limitNotSet: string;
    readonly setLimit: string;
    readonly changeLimit: string;
    readonly limitField: string;
    readonly limitInvalid: string;
    readonly isCard: string;
    readonly isCurrent: string;
  };
  /** The owner's switch on a connector current account, with one plain sentence. */
  readonly figure: { readonly label: string; readonly hint: string };
  /** The totals line "used from overdrafts and credit". */
  readonly borrowed: {
    readonly label: string;
    readonly split: string;
    readonly ofCredit: string;
    readonly note: string;
  };
  /** The compact totals: own money and debt side by side over one bar (own, debt, unused credit). */
  readonly scale: {
    readonly label: string;
    readonly own: string;
    readonly debt: string;
    readonly pots: string;
    readonly split: string;
    readonly freeLabel: string;
    readonly freeNote: string;
    readonly share: string;
    readonly month: string;
    /** Under the debt's own bar: the share of the limits, the limits and what is left of them. */
    readonly limit: string;
    /** Under the month's net result. */
    readonly flow: string;
    readonly byCurrency: string;
  };
  /** The name and tooltip of the "≈" on a balance worked out from the available funds and the limit. */
  readonly derived: string;
  readonly notCounted: Plural;
  readonly incomplete: string;
  readonly incompleteReason: Plural;
  readonly incompleteReasonAny: string;
  /** "via connector · updated {when}" and the hint on it. */
  readonly viaConnector: string;
  readonly viaConnectorHint: string;
  readonly quietSince: string;
  /** The attention item for an account that reports only available funds. */
  readonly attention: { readonly sentence: string; readonly fact: string; readonly card: string };
}

export const BASIS_RU: BasisStrings = {
  available: 'доступно {amount}',
  includesOverdraft: 'включает овердрафт · задайте лимит, чтобы увидеть реальный баланс',
  setLimit: 'Задать лимит овердрафта',
  changeLimit: 'Изменить лимит овердрафта',
  card: {
    limitNotSet: 'лимит не задан',
    setLimit: 'Задать кредитный лимит',
    changeLimit: 'Изменить кредитный лимит',
    limitField: 'Кредитный лимит ({currency}), пусто — убрать',
    limitInvalid: 'Введите сумму больше нуля, например 2000, или оставьте пустым',
    isCard: 'Это кредитная карта',
    isCurrent: 'Это текущий счёт',
  },
  figure: {
    label: 'Цифра банка уже включает мой овердрафт',
    hint: 'Выключено: цифра банка — ваш баланс. Включено: баланс — это цифра банка минус ваш лимит овердрафта.',
  },
  borrowed: {
    label: 'Занято из овердрафтов и кредита',
    split: 'овердрафты {overdrafts} · карты {cards}',
    ofCredit: 'из доступных {limits} ({percent}%)',
    note: 'Кредиты и регулярные долги сюда не входят.',
  },
  scale: {
    label: 'Свои деньги и долг',
    own: 'Свои деньги',
    debt: 'Долг',
    pots: 'в копилках {amount}',
    split: 'овердрафты {overdrafts}, карты {cards}',
    freeLabel: 'Свободный лимит',
    freeNote: 'это граница, а не деньги',
    share: '{percent}% лимитов',
    month: 'в этом месяце: потрачено {spent} · получено {received}',
    limit: '{percent}% лимита {limits} · свободно {free}',
    flow: 'ушло {spent} · пришло {received}',
    byCurrency: 'по валютам',
  },
  derived: 'по доступным средствам и вашему лимиту овердрафта',
  notCounted: { one: '+ {n} счёт не учтён', few: '+ {n} счёта не учтены', many: '+ {n} счетов не учтено', other: '+ {n} счёта не учтено' },
  incomplete: 'неполная',
  incompleteReason: { one: '{n} счёт показывает только доступные средства', few: '{n} счёта показывают только доступные средства', many: '{n} счетов показывают только доступные средства', other: '{n} счёта показывают только доступные средства' },
  incompleteReasonAny: 'Счёт показывает только доступные средства',
  viaConnector: 'через коннектор · обновлено {when}',
  viaConnectorHint: 'банк читается через коннектор и обновляется примерно раз в день',
  quietSince: 'новых операций нет с {date}',
  attention: {
    sentence: '{name}: банк сообщает только доступные средства. Задайте лимит овердрафта, чтобы увидеть реальный баланс, или 0, если овердрафта нет.',
    fact: 'только доступные средства · задайте лимит овердрафта',
    card: 'банк сообщает только доступные средства',
  },
};

export const BASIS_EN: BasisStrings = {
  available: 'available {amount}',
  includesOverdraft: 'includes your overdraft · set the limit to see the real balance',
  setLimit: 'Set overdraft limit',
  changeLimit: 'Change overdraft limit',
  card: {
    limitNotSet: 'limit not set',
    setLimit: 'Set credit limit',
    changeLimit: 'Change credit limit',
    limitField: 'Credit limit ({currency}), empty clears it',
    limitInvalid: 'Enter an amount above 0, like 2000, or leave it empty',
    isCard: 'This is a credit card',
    isCurrent: 'This is a current account',
  },
  figure: {
    label: 'The figure from the bank already includes my overdraft',
    hint: 'Off: the figure from the bank is your balance. On: your balance is that figure less your overdraft limit.',
  },
  borrowed: {
    label: 'Used from overdrafts and credit',
    split: 'overdrafts {overdrafts} · cards {cards}',
    ofCredit: 'of {limits} available credit ({percent}%)',
    note: 'Loans and recurring debts are not included.',
  },
  scale: {
    label: 'Own money and debt',
    own: 'Own money',
    debt: 'Debt',
    pots: 'in pots {amount}',
    split: 'overdrafts {overdrafts}, cards {cards}',
    freeLabel: 'Unused credit',
    freeNote: 'a limit, not money',
    share: '{percent}% of limits',
    month: 'this month: spent {spent} · received {received}',
    limit: '{percent}% of the limit {limits} · {free} free',
    flow: 'out {spent} · in {received}',
    byCurrency: 'by currency',
  },
  derived: 'from available funds and your overdraft limit',
  notCounted: { one: '+ {n} account not counted', few: '+ {n} accounts not counted', many: '+ {n} accounts not counted', other: '+ {n} accounts not counted' },
  incomplete: 'incomplete',
  incompleteReason: { one: '{n} account reports only available funds', few: '{n} accounts report only available funds', many: '{n} accounts report only available funds', other: '{n} accounts report only available funds' },
  incompleteReasonAny: 'An account reports only available funds',
  viaConnector: 'via connector · updated {when}',
  viaConnectorHint: 'this bank is read through a connector and refreshed about once a day',
  quietSince: 'no new transactions since {date}',
  attention: {
    sentence: '{name}: this bank reports available funds only. Set the overdraft limit to see the real balance, or 0 if there is none.',
    fact: 'available funds only · set the overdraft limit',
    card: 'bank reports available funds only',
  },
};
