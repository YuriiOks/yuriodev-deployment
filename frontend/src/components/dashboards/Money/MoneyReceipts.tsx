import React, { useEffect, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { formatMinor } from '../../../services/dashboards/money';
import { GMAIL_CONNECT, loadReceipts, type ReceiptsData } from './receiptsModel';
import styles from './Recurring.module.css';

const TEXT = {
  en: {
    title: 'Receipts from e-mail',
    hint: 'Uber, Amazon and Klarna only, read-only',
    connect: 'Connect Gmail',
    reconnect: 'Connect Gmail again',
    plans: 'Klarna plans',
    next: 'next',
    left: 'left',
    recent: 'Latest receipts',
    unmatched: 'no bank line yet',
    empty: 'Nothing read yet: the first read takes a few minutes.',
  },
  ru: {
    title: 'Чеки из почты',
    hint: 'только Uber, Amazon и Klarna, только чтение',
    connect: 'Подключить Gmail',
    reconnect: 'Подключить Gmail заново',
    plans: 'Рассрочки Klarna',
    next: 'следующий',
    left: 'осталось',
    recent: 'Последние чеки',
    unmatched: 'строка в банке пока не найдена',
    empty: 'Пока ничего не прочитано: первое чтение занимает несколько минут.',
  },
} as const;

const joined = (parts: readonly string[]): string => parts.filter(Boolean).join(' · ');

/** Receipts read from the owner's mailbox (read-only, three senders). Shows nothing at all until the server says the feature is set up. */
const MoneyReceipts: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const { lang } = useDashboardLang();
  const [data, setData] = useState<ReceiptsData | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    const control = new AbortController();
    loadReceipts(control.signal)
      .then(setData)
      .catch(() => setData(null));
    return () => control.abort();
  }, [enabled]);
  if (!enabled || !data) return null;
  const words = TEXT[lang];
  const { status, receipts, plans } = data;
  return (
    <div className={styles.ended} data-testid="money-receipts">
      <div className={styles.endedHead}>
        <span className={styles.note}>
          <strong>{words.title}</strong> · {words.hint}
        </span>
        {!status.connected && (
          <a className={styles.more} href={GMAIL_CONNECT}>
            {status.needsReconsent ? words.reconnect : words.connect}
          </a>
        )}
      </div>
      {status.connected && receipts.length === 0 && plans.length === 0 && <p className={styles.note}>{words.empty}</p>}
      {plans.length > 0 && (
        <ul className={styles.endedList} aria-label={words.plans}>
          {plans.map((plan) => (
            <li key={plan.id} className={styles.endedRow}>
              <span className={styles.dueMain}>
                <strong className={styles.dueName}>{plan.name}</strong>
                <span className={styles.note}>
                  {joined([
                    formatMinor(plan.amount, plan.currency, lang),
                    plan.next ? `${words.next} ${plan.next}` : '',
                    plan.remaining !== null ? `${words.left} ${formatMinor(plan.remaining, plan.currency, lang)}` : '',
                  ])}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {receipts.length > 0 && (
        <ul className={styles.endedList} aria-label={words.recent}>
          {receipts.map((row) => (
            <li key={row.id} className={styles.endedRow}>
              <span className={styles.dueMain}>
                <strong className={styles.dueName}>{row.merchant}</strong>
                <span className={styles.note}>
                  {joined([
                    row.amount !== null && row.currency ? formatMinor(row.amount, row.currency, lang) : '',
                    row.paidOn,
                    ...row.items,
                    row.matched ? '' : words.unmatched,
                  ])}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default MoneyReceipts;
