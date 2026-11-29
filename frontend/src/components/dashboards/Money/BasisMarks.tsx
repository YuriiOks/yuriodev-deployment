import React, { useId } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { pluralOf } from '../../../services/dashboards/basisStrings';
import styles from './Money.module.css';

/** "≈" on a balance that was worked out from the available funds and the owner's overdraft limit: its meaning is its accessible name and its tooltip. */
export const DerivedMark: React.FC = () => {
  const { t } = useDashboardLang();
  const words = t.money.basis.derived;
  return (
    <span className={styles.derivedMark} role="img" aria-label={words} title={words}>
      {'≈'}
    </span>
  );
};

/**
 * "incomplete" beside a total that leaves an account out: the reason is the tooltip on hover and on keyboard focus, and the description a screen
 * reader reads ("1 account reports only available funds"; without a count, the plain sentence).
 */
export const IncompleteTag: React.FC<{ count: number }> = ({ count }) => {
  const { t, lang } = useDashboardLang();
  const b = t.money.basis;
  const id = useId();
  const reason = count > 0 ? pluralOf(b.incompleteReason, count, lang) : b.incompleteReasonAny;
  return (
    <span className={styles.incomplete} tabIndex={0} aria-describedby={id} title={reason}>
      {b.incomplete}
      <span id={id} role="tooltip" className={styles.incompleteTip}>
        {reason}
      </span>
    </span>
  );
};
