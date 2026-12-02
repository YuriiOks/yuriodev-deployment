import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { TabId } from '../../../services/dashboards/types';
import { cx } from '../../../utils/cx';
import styles from './SourceTabs.module.css';

/** A page of its own beside the tabs: a link, not a tab. */
export interface TabLink {
  to: string;
  label: string;
  /** Put it right after this tab (in the tab row); left out, it goes after the last one. */
  after?: TabId;
  /** The link is the page being shown (marked `aria-current="page"`). */
  current?: boolean;
}

export interface SourceTabsProps {
  tabs: readonly TabId[];
  /** The selected tab; null when the page shown is one of the links (the first tab then holds the one tab stop). */
  current: TabId | null;
  /** The number on each tab; a tab with none (or 0) shows no number. */
  counts: Readonly<Partial<Record<TabId, number>>>;
  onSelect: (tab: TabId) => void;
  /** Makes the tab and panel ids unique on the page; the panel is `${idPrefix}-panel`. */
  idPrefix: string;
  /** A page of its own beside the tabs (the personal space's Money): a link, not a tab. */
  link?: TabLink;
  /** More pages of their own beside the tabs (the personal space's Gym), after `link`. */
  moreLinks?: readonly TabLink[];
}

/**
 * The row of sources as an ARIA tab list: one tab stop (the selected tab), the
 * arrow keys, Home and End move between the tabs and select the one reached,
 * and the selected tab controls the panel grid beside it.
 */
const SourceTabs: React.FC<SourceTabsProps> = ({ tabs, current, counts, onSelect, idPrefix, link, moreLinks }) => {
  const { t } = useDashboardLang();
  const refs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});
  const links: readonly TabLink[] = [...(link ? [link] : []), ...(moreLinks ?? [])];

  const move = (event: React.KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const target =
      event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : null;
    if (target === null) return;
    event.preventDefault();
    onSelect(tabs[target]);
    refs.current[tabs[target]]?.focus();
  };

  const anchor = (item: TabLink) => (
    <Link key={item.to} to={item.to} className={styles.link} aria-current={item.current ? 'page' : undefined}>
      {item.label}
      <span aria-hidden="true">→</span>
    </Link>
  );

  return (
    <nav aria-label={t.sourcesLabel} className={styles.tabs}>
      <div role="tablist" aria-label={t.sourcesLabel} className={styles.scroller}>
        {tabs.map((tab, index) => {
          const count = counts[tab] ?? 0;
          const selected = tab === current;
          const stop = selected || (current === null && index === 0);
          return (
            <React.Fragment key={tab}>
              <button
                ref={(el) => {
                  refs.current[tab] = el;
                }}
                type="button"
                role="tab"
                id={`${idPrefix}-tab-${tab}`}
                aria-selected={selected}
                aria-controls={`${idPrefix}-panel`}
                tabIndex={stop ? 0 : -1}
                className={cx(styles.tab, selected && styles.on)}
                onClick={() => onSelect(tab)}
                onKeyDown={(event) => move(event, index)}
              >
                <span>{t.tabs[tab]}</span>
                {count > 0 && <span className={styles.count}>{count}</span>}
              </button>
              {links.filter((item) => item.after === tab).map(anchor)}
            </React.Fragment>
          );
        })}
      </div>
      {links.filter((item) => !item.after).map(anchor)}
    </nav>
  );
};

export default SourceTabs;
