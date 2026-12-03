import React from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { fill } from '../../../services/dashboards/calendarLabels';
import { grandTotal, shownTotals, uncountedCount, unconvertedCurrencies } from '../../../services/dashboards/display';
import type { FinanceAccount, FinanceSummary } from '../../../services/dashboards/financeApi';
import { formatMinor } from '../../../services/dashboards/money';
import type { MoneyDisplay } from '../../../services/dashboards/preferences';
import { IncompleteTag } from './BasisMarks';
import HeroAmount from './HeroAmount';
import { freshLabel } from './labels';
import styles from './Money.module.css';

export interface MoneyTotalsProps {
  accounts: readonly FinanceAccount[];
  /** This month's movement per currency, when the summary has loaded (the strip is complete without it). */
  summary: FinanceSummary | null;
  mode: MoneyDisplay;
}

/**
 * The totals strip. In pounds mode, when the server converted anything: one grand total in the display currency (marked "≈", the
 * rate's date once beside it, any currency with no rate named), and the per-currency parts under it. Otherwise one block per
 * currency (never a sum across currencies) with the owner's own money, the part in pots and this month's movement.
 */
const MoneyTotals: React.FC<MoneyTotalsProps> = ({ accounts, summary, mode }) => {
  const { t, lang } = useDashboardLang();
  const m = t.money;
  const natives = shownTotals(accounts, 'native');
  if (natives.length === 0) return null;
  const grand = mode === 'base' ? grandTotal(accounts, summary) : null;
  const rate = summary?.rateAsOf ? freshLabel(summary.rateAsOf, lang) : '';
  // A rate more than a day old is said louder: the figures built on it may have moved.
  const rateOld = summary?.rateAsOf ? Date.now() - Date.parse(summary.rateAsOf) > 24 * 60 * 60 * 1000 : false;
  const missing = grand ? (summary?.display?.missing ?? unconvertedCurrencies(accounts)) : [];
  // An account that reports only available funds is never added: the totals say they are incomplete (the server's own flags, or the accounts themselves).
  const skipped = uncountedCount(accounts);
  const grandIncomplete = skipped > 0 || (summary?.complete === false && missing.length === 0);
  const counts = new Map<string, number>();
  for (const account of accounts) if (!account.archived) counts.set(account.currency, (counts.get(account.currency) ?? 0) + 1);

  // Used from overdrafts and credit: one line in the display currency when the server converted, else one per currency. Zero is shown as zero.
  const bw = m.basis.borrowed;
  const lines =
    mode === 'base' && summary?.borrowed
      ? [{ key: 'all', currency: summary.borrowed.currency, ...summary.borrowed }]
      : (summary?.currencies ?? []).flatMap((item) => (item.borrowed ? [{ key: item.currency, currency: item.currency, ...item.borrowed }] : []));

  return (
    <div className={styles.totalsBox}>
      {grand && (
        <div className={styles.grand}>
          <span className={styles.totalLabel}>{m.grandTotal}</span>
          <span className={styles.totalSum}>
            <HeroAmount amount={grand.amount} currency={grand.currency} approx={grand.approx} />
            {grandIncomplete && <IncompleteTag count={skipped} />}
          </span>
          {rate && <span className={styles.totalNote} data-old={rateOld ? 'true' : undefined}>{fill(m.rateAsOf, { when: rate })}</span>}
          {missing.length > 0 && <span className={styles.totalNote}>{fill(m.notConverted, { list: missing.join(', ') })}</span>}
        </div>
      )}
      <ul className={styles.totals}>
        {natives.map((total) => {
          const month = summary?.currencies.find((item) => item.currency === total.currency);
          const incomplete = total.uncounted > 0 || month?.balanceComplete === false;
          return (
            <li key={total.currency} className={styles.total}>
              <span className={styles.totalLabel}>{fill(m.totalOf, { currency: total.currency, n: counts.get(total.currency) ?? 0 })}</span>
              <span className={styles.totalSum}>{formatMinor(total.amount, total.currency, lang)}
                {incomplete && <IncompleteTag count={total.uncounted} />}
              </span>
              {total.pots !== 0 && <span className={styles.totalNote}>{fill(m.inPots, { amount: formatMinor(total.pots, total.currency, lang) })}</span>}
              {month && (month.spent > 0 || month.received > 0) && (
                <span className={styles.totalNote}>
                  {m.thisMonth}: {m.spent} {formatMinor(month.spent, total.currency, lang)} · {m.received} {formatMinor(month.received, total.currency, lang)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {lines.length > 0 && (
        <ul className={styles.totals} aria-label={bw.label} title={bw.note}>
          {lines.map((line) => (
            <li key={line.key} className={styles.total}>
              <span className={styles.totalLabel}>{bw.label}</span>
              <span className={styles.totalSum}>{formatMinor(line.total, line.currency, lang)}</span>
              <span className={styles.totalNote}>{fill(bw.split, { overdrafts: formatMinor(line.overdrafts, line.currency, lang), cards: formatMinor(line.cards, line.currency, lang) })}</span>
              {line.percent !== null && line.creditLimits > 0 && (
                <span className={styles.totalNote}>{fill(bw.ofCredit, { limits: formatMinor(line.creditLimits, line.currency, lang), percent: line.percent })}</span>
              )}
              <span className={styles.totalNote}>{bw.note}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default MoneyTotals;
