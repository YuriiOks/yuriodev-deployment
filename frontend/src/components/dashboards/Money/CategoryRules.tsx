import React, { useCallback, useEffect, useId, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { fill } from '../../../services/dashboards/calendarLabels';
import { deleteCategoryRule, fetchCategoryRules, type CategoryRule } from '../../../services/dashboards/financeApi';
import CategoryMark from './CategoryMark';
import styles from './Money.module.css';

/**
 * The owner's category rules per payee: a quiet toggle under the list, and, once open, each rule (the payee as it is matched, its
 * category and how many payments it covers) with a button that deletes it. The rules are only asked for when the list is opened.
 */
const CategoryRules: React.FC<{ enabled: boolean; /** Raised when a payment's category changed (a rule may have been made). */ tick: number; onChanged: () => void }> = ({ enabled, tick, onChanged }) => {
  const { t } = useDashboardLang();
  const m = t.money;
  const r = m.rules;
  const id = useId();
  const [open, setOpen] = useState(false);
  const [rules, setRules] = useState<CategoryRule[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    fetchCategoryRules()
      .then((found) => {
        setRules(found);
        setProblem(null);
      })
      .catch(() => setProblem(r.loadFailed));
  }, [r.loadFailed]);
  useEffect(() => {
    if (open && enabled) load();
  }, [open, enabled, tick, load]);
  const remove = async (rule: CategoryRule) => {
    try {
      await deleteCategoryRule(rule.id);
      onChanged();
      load();
    } catch {
      setProblem(r.removeFailed);
    }
  };
  if (!enabled) return null;
  return (
    <div className={styles.more}>
      <button type="button" className={styles.moreButton} aria-expanded={open} aria-controls={id} onClick={() => setOpen((on) => !on)}>
        {open ? r.close : r.open}
      </button>
      {open && (
        <div id={id}>
          <h3 className={styles.dayTitle}>{r.title}</h3>
          {problem && <span role="alert">{problem}</span>}
          {rules !== null && rules.length === 0 && <p className={styles.none}>{r.none}</p>}
          {rules !== null && rules.length > 0 && (
            <ul>
              {rules.map((rule) => (
                <li key={rule.id}>
                  <span className={styles.tag} data-category={rule.category}>
                    <CategoryMark category={rule.category} />
                    {m.categories[rule.category]}
                  </span>
                  <span>
                    {rule.payee} · {fill(r.payments, { n: rule.payments })}
                  </span>
                  <button type="button" className={styles.moreButton} aria-label={fill(r.remove, { payee: rule.payee })} onClick={() => void remove(rule)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export default CategoryRules;
