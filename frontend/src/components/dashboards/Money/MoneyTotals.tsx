import React, { useId, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { fill } from '../../../services/dashboards/calendarLabels';
import { grandTotal, shownTotals, uncountedCount, unconvertedCurrencies } from '../../../services/dashboards/display';
import type { Borrowed, FinanceAccount, FinanceSummary } from '../../../services/dashboards/financeApi';
import { APPROX, formatMinor } from '../../../services/dashboards/money';
import type { MoneyDisplay } from '../../../services/dashboards/preferences';
import { IncompleteTag } from './BasisMarks';
import { freshLabel } from './labels';
import styles from './Money.module.css';

export interface MoneyTotalsProps {
  accounts: readonly FinanceAccount[];
  /** This month's movement per currency, when the summary has loaded (the strip is complete without it). */
  summary: FinanceSummary | null;
  mode: MoneyDisplay;
}

/** One row of the zone: own money and debt in one currency, never added together. */
interface Line {
  readonly key: string;
  readonly currency: string;
  /** Own money: the net figure with what is used from overdrafts and cards put back; the net figure itself when the server sends no debt block. */
  readonly own: number;
  readonly approx: boolean;
  readonly pots: number;
  readonly debt: Borrowed | null;
  readonly spent: number | null;
  readonly received: number | null;
  readonly uncounted: number;
  readonly incomplete: boolean;
}

/**
 * The totals zone above the wallet, compact: per line (one in the display currency when the server converted, else one per currency)
 * own money and debt side by side, one bar under them (own, debt, and the unused credit as a dashed part that is a limit, not money),
 * and this month's movement. The per-currency figures, the rate and the notes fold under "by currency".
 */
const MoneyTotals: React.FC<MoneyTotalsProps> = ({ accounts, summary, mode }) => {
  const { t, lang } = useDashboardLang();
  const m = t.money;
  const sc = m.basis.scale;
  const bw = m.basis.borrowed;
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const natives = shownTotals(accounts, 'native');
  if (natives.length === 0) return null;
  const grand = mode === 'base' ? grandTotal(accounts, summary) : null;
  const rate = summary?.rateAsOf ? freshLabel(summary.rateAsOf, lang) : '';
  // A rate more than a day old is said louder: the figures built on it may have moved.
  const rateOld = summary?.rateAsOf ? Date.now() - Date.parse(summary.rateAsOf) > 24 * 60 * 60 * 1000 : false;
  const missing = grand ? (summary?.display?.missing ?? unconvertedCurrencies(accounts)) : [];
  // An account that reports only available funds is never added: the totals say they are incomplete (the server's own flags, or the accounts themselves).
  const skipped = uncountedCount(accounts);
  const counts = new Map<string, number>();
  for (const account of accounts) if (!account.archived) counts.set(account.currency, (counts.get(account.currency) ?? 0) + 1);

  const lines: Line[] = [];
  if (grand) {
    const debt = summary?.borrowed && summary.borrowed.currency === grand.currency ? summary.borrowed : null;
    const pots = shownTotals(accounts, 'base').find((shown) => shown.currency === grand.currency)?.pots ?? 0;
    lines.push({
      key: 'all',
      currency: grand.currency,
      own: grand.amount + (debt?.total ?? 0),
      approx: grand.approx,
      pots,
      debt,
      spent: summary?.monthSpent ?? null,
      received: summary?.monthReceived ?? null,
      uncounted: skipped,
      incomplete: skipped > 0 || (summary?.complete === false && missing.length === 0),
    });
  } else {
    for (const total of natives) {
      const month = summary?.currencies.find((item) => item.currency === total.currency);
      const debt = month?.borrowed ?? null;
      lines.push({
        key: total.currency,
        currency: total.currency,
        own: total.amount + (debt?.total ?? 0),
        approx: false,
        pots: total.pots,
        debt,
        spent: month ? month.spent : null,
        received: month ? month.received : null,
        uncounted: total.uncounted,
        incomplete: total.uncounted > 0 || month?.balanceComplete === false,
      });
    }
  }

  const money = (minor: number, code: string, approx = false) => (approx ? APPROX : '') + formatMinor(minor, code, lang);
  // A big figure: the "≈" of a converted one is a quiet mark beside it, not part of the number's weight.
  const figure = (minor: number, code: string, approx: boolean) => (
    <>
      {approx && <span className={styles.scaleApprox}>{APPROX}</span>}
      {formatMinor(minor, code, lang)}
    </>
  );

  return (
    <div role="region" className={styles.totalsBox} aria-label={sc.label}>
      {lines.map((line, index) => {
        const debt = line.debt;
        const free = debt && debt.creditLimits > 0 ? Math.max(0, debt.creditLimits - debt.total) : 0;
        const ownPart = Math.max(0, line.own);
        const hasBar = ownPart + (debt?.total ?? 0) + free > 0;
        const moved = line.spent !== null && line.received !== null && (line.spent > 0 || line.received > 0);
        // Each block stands over its own part of the bar: the columns share the bar's proportions (with a floor so a small part still has room for its text).
        const parts = [ownPart, ...(debt ? [debt.total] : []), ...(debt && debt.creditLimits > 0 ? [free] : [])];
        const sum = parts.reduce((a, b) => a + b, 0);
        const columns = parts.map((part) => `minmax(10rem, ${sum > 0 ? Math.max(1, Math.round((part / sum) * 100)) : 1}fr)`).join(' ');
        const segment = (className: string, part: number) => (hasBar ? <span className={`${styles.scaleSeg} ${className}`} data-empty={part > 0 ? undefined : 'true'} aria-hidden="true" /> : null);
        return (
          <div key={line.key} role="group" aria-label={line.currency} className={styles.scaleLine}>
            <div className={styles.scaleBlocks} style={{ '--scale-columns': columns } as React.CSSProperties}>
              <div className={styles.scaleBlock}>
                <span className={styles.scaleKey}>
                  {debt && <span className={`${styles.scaleDot} ${styles.scaleOwn}`} aria-hidden="true" />}
                  {debt ? sc.own : m.grandTotal}
                  {line.incomplete && <IncompleteTag count={line.uncounted} />}
                </span>
                <span className={styles.scaleValue}>{figure(line.own, line.currency, line.approx)}</span>
                <span className={styles.scaleSub}>{line.pots !== 0 ? fill(sc.pots, { amount: money(line.pots, line.currency, line.approx) }) : ''}</span>
                {debt && segment(styles.scaleOwn, ownPart)}
              </div>
              {debt && (
                <div className={styles.scaleBlock} title={bw.note}>
                  <span className={styles.scaleKey}>
                    <span className={`${styles.scaleDot} ${styles.scaleOwed}`} aria-hidden="true" />
                    {sc.debt}
                  </span>
                  <span className={`${styles.scaleValue} ${styles.scaleDebt}`}>{figure(debt.total, line.currency, line.approx)}</span>
                  <span className={styles.scaleSub}>
                    {[
                      debt.total > 0 ? fill(sc.split, { overdrafts: money(debt.overdrafts, line.currency, line.approx), cards: money(debt.cards, line.currency, line.approx) }) : '',
                      debt.percent !== null && debt.creditLimits > 0 ? fill(sc.share, { percent: debt.percent }) : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {segment(styles.scaleOwed, debt.total)}
                </div>
              )}
              {debt && debt.creditLimits > 0 && (
                <div className={styles.scaleBlock}>
                  <span className={styles.scaleKey}>
                    <span className={`${styles.scaleDot} ${styles.scaleFree}`} aria-hidden="true" />
                    {sc.freeLabel}
                  </span>
                  <span className={`${styles.scaleValue} ${styles.scaleQuiet}`}>{figure(free, line.currency, line.approx)}</span>
                  <span className={styles.scaleSub}>{sc.freeNote}</span>
                  {segment(styles.scaleFree, free)}
                </div>
              )}
            </div>
            {debt && hasBar && (
              <div className={styles.scaleBar} aria-hidden="true">
                {ownPart > 0 && <span className={styles.scaleOwn} style={{ flexGrow: ownPart }} />}
                {debt.total > 0 && <span className={styles.scaleOwed} style={{ flexGrow: debt.total }} />}
                {free > 0 && <span className={styles.scaleFree} style={{ flexGrow: free }} />}
              </div>
            )}
            {(moved || index === 0) && (
              <div className={styles.scaleFoot}>
                {moved && line.spent !== null && line.received !== null ? (
                  <span className={styles.totalNote}>
                    {fill(sc.month, { spent: money(line.spent, line.currency, line.approx), received: money(line.received, line.currency, line.approx) })}
                  </span>
                ) : (
                  <span />
                )}
                {index === 0 && (
                  <button type="button" className={styles.scaleToggle} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)}>
                    {sc.byCurrency}
                    <span aria-hidden="true">{open ? ' ▴' : ' ▾'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {/* A rate more than a day old stays in view: the figures built on it may have moved. */}
      {rate && rateOld && <span className={styles.totalNote} data-old="true">{fill(m.rateAsOf, { when: rate })}</span>}
      <div id={panelId} hidden={!open} className={styles.scaleMore}>
        <ul className={styles.scaleCurrencies}>
          {natives.map((total) => (
            <li key={total.currency}>
              <span className={styles.totalLabel}>{fill(m.totalOf, { currency: total.currency, n: counts.get(total.currency) ?? 0 })}</span>{' '}
              <span className={styles.scaleAmount}>{formatMinor(total.amount, total.currency, lang)}</span>
            </li>
          ))}
        </ul>
        {rate && !rateOld && <span className={styles.totalNote}>{fill(m.rateAsOf, { when: rate })}</span>}
        {missing.length > 0 && <span className={styles.totalNote}>{fill(m.notConverted, { list: missing.join(', ') })}</span>}
        {lines.some((line) => line.debt) && <span className={styles.totalNote}>{bw.note}</span>}
      </div>
    </div>
  );
};

export default MoneyTotals;
