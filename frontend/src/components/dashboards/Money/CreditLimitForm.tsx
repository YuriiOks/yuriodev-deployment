import React, { useId, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { fill } from '../../../services/dashboards/calendarLabels';
import type { FinanceAccount } from '../../../services/dashboards/financeApi';
import { minorToInput, parseMinor } from '../../../services/dashboards/money';
import { setCreditLimit } from '../../../services/dashboards/recurringApi';
import styles from './Recurring.module.css';

/** The credit limit of a card read through a connector (which sends none): one field and Save. Empty clears it; 0 is not an answer. */
const CreditLimitForm: React.FC<{ account: FinanceAccount; onDone: (saved: boolean) => void }> = ({ account, onDone }) => {
  const { t } = useDashboardLang();
  const r = t.money.rec;
  const c = t.money.basis.card;
  const errorId = useId();
  const [value, setValue] = useState(account.creditLimit > 0 ? minorToInput(account.creditLimit, account.currency) : '');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const empty = value.trim() === '';
    const minor = empty ? null : parseMinor(value, account.currency, { signed: true });
    if (!empty && (minor === null || minor <= 0)) return setProblem(c.limitInvalid);
    setBusy(true);
    setProblem(null);
    try {
      await setCreditLimit(account.id, minor);
      onDone(true);
    } catch {
      setProblem(r.actionFailed);
      setBusy(false);
    }
  };
  return (
    <form className={styles.limitForm} onSubmit={submit} aria-label={`${c.setLimit}: ${account.name}`}>
      <label className={styles.limitLabel}>
        <span>{fill(c.limitField, { currency: account.currency })}</span>
        <input className={styles.limitInput} inputMode="decimal" aria-invalid={problem ? true : undefined} aria-describedby={problem ? errorId : undefined} value={value} onChange={(event) => setValue(event.target.value)} />
      </label>
      <button type="submit" className={styles.small} disabled={busy}>
        {r.saveLimit}
      </button>
      <button type="button" className={styles.small} disabled={busy} onClick={() => onDone(false)}>
        {r.cancel}
      </button>
      {problem && (
        <p id={errorId} role="alert" className={styles.arowError}>
          {problem}
        </p>
      )}
    </form>
  );
};

export default CreditLimitForm;
