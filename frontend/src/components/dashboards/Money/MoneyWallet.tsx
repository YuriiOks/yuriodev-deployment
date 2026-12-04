import React, { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useNarrow } from '../../../hooks/useNarrow';
import { useDashboardLang } from '../../../context/useDashboardLang';
import { fill } from '../../../services/dashboards/calendarLabels';
import type { FinanceAccount, FinanceAccounts, ProviderLogo } from '../../../services/dashboards/financeApi';
import { APPROX, formatMinor } from '../../../services/dashboards/money';
import { shownTotals, sortBanks } from '../../../services/dashboards/display';
import type { MoneyDisplay } from '../../../services/dashboards/preferences';
import { setConnectorKind, setFigureIncludesOverdraft } from '../../../services/dashboards/recurringApi';
import { pluralOf } from '../../../services/dashboards/basisStrings';
import { availableByCurrency, creditUse, groupBanks, isEmpty, isUnknown, potParts, sharedNames, splitBank, unknownOf, type Bank } from '../../../services/dashboards/wallet';
import { cx } from '../../../utils/cx';
import DashIcon from '../DashIcon/DashIcon';
import Amount, { ShownAmount } from './Amount';
import Last4 from './Last4';
import { brandStyle } from './brandStyle';
import BankName from './BankName';
import { DerivedMark } from './BasisMarks';
import HeroAmount from './HeroAmount';
import CreditLimitForm from './CreditLimitForm';
import LimitForm from './LimitForm';
import { dayLabel, freshLabel } from './labels';
import { AddAccountForm, AddBankForm } from './ManualCreate';
import ManualTools, { EditBankForm } from './ManualTools';
import { bankLabel, reconnectPath } from './providers';
import styles from './Money.module.css';

/** The link's state in words, with when it last worked (for a bank entered by hand: the date its balance is as of). */
function useLinkLine(bank: Bank): string {
  const { t, lang } = useDashboardLang();
  const m = t.money;
  // A bank entered by hand has no link to describe: its data is as of a date.
  if (bank.connection?.manual) return bank.connection.lastOkAt ? fill(m.manual.balanceAsOf, { date: dayLabel(bank.connection.lastOkAt, lang) }) : m.linkNone;
  const status = bank.connection?.status;
  // A bank read through a connector says so, and that it is refreshed about daily (never "stale" before the server says it is).
  if (bank.connection?.source && status === 'ok') {
    const read = bank.connection.lastOkAt ? freshLabel(bank.connection.lastOkAt, lang) : '';
    const line = read ? fill(m.basis.viaConnector, { when: read }) : m.linkOk;
    // Read without error, yet nothing new for days: the connector's own feed from the bank has likely stopped, so say since when.
    const quiet = bank.connection.quietSince ? fill(m.basis.quietSince, { date: dayLabel(bank.connection.quietSince, lang) }) : '';
    return quiet ? `${line} · ${quiet}` : line;
  }
  const label = status === 'ok' ? m.linkOk : status === 'needs_reconsent' ? m.linkNeedsReconsent : status === 'paused' ? m.linkPaused : m.linkNone;
  const when = bank.connection?.lastOkAt ? freshLabel(bank.connection.lastOkAt, lang) : '';
  return when ? `${label} · ${fill(m.lastOk, { when })}` : label;
}

/** The quiet facts of a bank's main account: its overdraft or credit limit, and its last four digits. */
function useBankFacts(bank: Bank): { limit: string; last4: string | null } {
  const { t, lang } = useDashboardLang();
  // The facts are the bank's main account's: an open one that is not a pot, in a fixed priority (current, business, savings, card), never an archived account.
  const priority: Record<string, number> = { current: 0, business: 1, savings: 2, credit_card: 3 };
  const main = [...bank.accounts].filter((account) => !account.archived && account.kind !== 'pot').sort((a, b) => (priority[a.kind] ?? 9) - (priority[b.kind] ?? 9))[0];
  if (!main) return { limit: '', last4: null };
  const m = t.money;
  const overdraft = main.overdraftLimit ?? 0;
  const limit = overdraft > 0 ? fill(m.overdraftLimit, { amount: formatMinor(overdraft, main.currency, lang) }) : main.creditLimit > 0 ? fill(m.creditLimit, { amount: formatMinor(main.creditLimit, main.currency, lang) }) : '';
  return { limit, last4: main.maskLast4 || null };
}

/**
 * One bank in the stack: a big solid card in the bank's colour, overlapping the one above. The wordmark is the only label at the left, the
 * balance the hero at the right. The selected card is the last of the stack and taller: a quiet line of facts, the link's state, and its
 * actions as pills. A card that needs attention carries a small warning mark.
 */
const BankCard: React.FC<{ bank: Bank; logo: ProviderLogo | undefined; selected: boolean; first: boolean; narrow: boolean; mode: MoneyDisplay; onSelect: () => void }> = ({ bank, logo, selected, first, narrow, mode, onSelect }) => {
  const { t, lang } = useDashboardLang();
  const m = t.money;
  const line = useLinkLine(bank);
  const facts = useBankFacts(bank);
  const totals = shownTotals(bank.accounts, mode);
  const [lead, ...rest] = totals;
  const b = m.basis;
  const open = bank.accounts.filter((account) => !account.archived);
  const unknown = unknownOf(bank.accounts);
  // A bank whose every open account reports only available funds has no balance to show: it shows what is available, in place of the big figure.
  const allUnknown = unknown.length > 0 && unknown.length === open.length;
  const available = allUnknown ? availableByCurrency(bank.accounts) : [];
  const warn = bank.connection?.status === 'needs_reconsent';
  const reconnect = warn ? reconnectPath(logo) : null;
  return (
    <div className={cx(styles.bank, first && styles.bankFirst, selected && styles.bankSelected)} style={brandStyle(bank.provider, logo)} data-empty={totals.length === 0 || open.every(isEmpty) ? 'true' : undefined}>
      <button type="button" className={styles.bankHead} aria-pressed={selected} onClick={onSelect}>
        <span className={styles.bankName}>
          <BankName provider={bank.provider} logo={logo} />
          {warn && (
            <span className={styles.warnMark} title={m.linkNeedsReconsent}>
              <DashIcon name="alert" size={14} />
              <span className="sr-only">{m.linkNeedsReconsent}</span>
            </span>
          )}
        </span>
        <span className={styles.bankSums}>
          {allUnknown &&
            available.map((entry, index) => (
              <span key={entry.currency} className={index === 0 ? styles.bankAvailable : styles.bankSub}>
                {fill(b.available, { amount: formatMinor(entry.amount, entry.currency, lang) })}
              </span>
            ))}
          {!allUnknown && lead && (
            <>
              <HeroAmount amount={lead.amount} currency={lead.currency} approx={lead.approx} />
              {lead.approx && lead.originals.length > 0 && (
                <span className={styles.bankSub}>{lead.originals.map((original) => formatMinor(original.amount, original.currency, lang)).join(' \u00b7 ')}</span>
              )}
            </>
          )}
          {!allUnknown &&
            rest.map((total) => (
              <span key={total.currency} className={styles.bankSub}>
                <ShownAmount shown={total} />
              </span>
            ))}
          {!allUnknown && unknown.length > 0 && <span className={styles.bankSub}>{pluralOf(b.notCounted, unknown.length, lang)}</span>}
        </span>
      </button>
      {selected && (
        <div className={styles.bankFoot}>
          <div className={styles.bankFacts}>
            <span>
              {facts.last4 && <Last4 mask={facts.last4} />}
              {facts.last4 && facts.limit ? ' \u00b7 ' : ''}
              {facts.limit}
            </span>
            {/* The opened bank's panel beside the stack says the link's state; on a phone it is under the card, where this line stays. */}
            {narrow && <span>{line}</span>}
          </div>
          <div className={styles.bankActions}>
            <Link className={styles.pill} to={`?view=transactions&bank=${encodeURIComponent(bank.provider)}&txbank=${encodeURIComponent(bank.provider)}`}>
              {m.actionTransactions}
            </Link>
            {reconnect && (
              <a className={styles.pill} href={reconnect}>
                {m.reconnect}
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const AccountCard: React.FC<{ account: FinanceAccount; distinguish: boolean; mode: MoneyDisplay; manual?: boolean; connector?: boolean; onChanged?: () => void }> = ({ account, distinguish, mode, manual = false, connector = false, onChanged }) => {
  const { t, lang } = useDashboardLang();
  const m = t.money;
  const b = m.basis;
  const use = creditUse(account);
  const unknown = isUnknown(account);
  // The overdraft limit of an account read through a connector: set once the balance is unknown, changed once it is worked out from it.
  const [limitOpen, setLimitOpen] = useState(false);
  // A connector card has a credit limit, never an overdraft: it gets its own form and no overdraft question.
  const card = account.kind === 'credit_card';
  const connectorCard = connector && card;
  const [creditOpen, setCreditOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const overdraftable = account.kind === 'current' || account.kind === 'business';
  const limitAction = ((unknown || account.derived) && !card) || (connector && overdraftable);
  const hintId = useId();
  const switchable = connector && (card || account.kind === 'current');
  const notes = [
    account.label ?? '',
    account.maskLast4 ? <Last4 key="last4" mask={account.maskLast4} /> : '',
    distinguish && account.historyFrom ? fill(m.historyFrom, { date: dayLabel(account.historyFrom, lang) }) : '',
    account.creditLimit > 0 && use.kind === 'none' ? fill(m.creditLimit, { amount: formatMinor(account.creditLimit, account.currency, lang) }) : '',
  ].filter(Boolean);
  return (
    <li className={styles.account} data-kind={unknown ? 'available' : use.kind}>
      <div className={styles.accountRow}>
        <div className={styles.accountText}>
          <strong className={styles.accountName}>{account.name}</strong>
          {notes.length > 0 && (
            <span className={styles.accountNote}>
              {notes.map((note, index) => (
                <React.Fragment key={index}>
                  {index > 0 ? ' \u00b7 ' : ''}
                  {note}
                </React.Fragment>
              ))}
            </span>
          )}
        </div>
        <strong className={unknown ? styles.availableAmount : styles.accountAmount}>
          {unknown && fill(b.available, { amount: formatMinor(account.availableMinor, account.currency, lang) })}
          {!unknown && use.kind === 'debt' && (
            <>
              {m.debt} <Amount amount={use.used} currency={account.currency} display={account.display ? { amount: -account.display.amount, currency: account.display.currency } : null} mode={mode} />
            </>
          )}
          {!unknown && use.kind === 'overdrawn' && (
            <>
              <span className={styles.word}>{m.overdrawn}</span> <Amount amount={account.ownBalance} currency={account.currency} display={account.display} mode={mode} />
            </>
          )}
          {!unknown && use.kind === 'none' && <Amount amount={account.ownBalance} currency={account.currency} display={account.display} mode={mode} />}
          {account.derived && <DerivedMark />}
        </strong>
      </div>
      {unknown && !card && <span className={styles.accountNote}>{b.includesOverdraft}</span>}
      {!unknown && use.kind === 'debt' && use.limit === 0 && <span className={styles.accountNote}>{connectorCard ? b.card.limitNotSet : m.limitUnknown}</span>}
      {!unknown && connectorCard && use.kind !== 'debt' && account.creditLimit === 0 && <span className={styles.accountNote}>{b.card.limitNotSet}</span>}
      {!unknown && ((use.kind === 'debt' && use.limit > 0) || (use.kind === 'overdrawn' && use.limit > 0)) && (
        <>
          <div aria-hidden="true" className={styles.bar}>
            <div className={styles.barFill} style={{ width: `${use.percent}%` }} />
          </div>
          <span className={styles.accountNote} data-over={use.over > 0 ? 'true' : undefined}>
            {account.overdraftSource === 'owner' && use.kind === 'overdrawn' && `${m.ownLimit} · `}
            {use.over > 0 ? (
              <>
                <DashIcon name="alert" size={14} /> {fill(m.overLimit, { limit: formatMinor(use.limit, account.currency, lang), over: formatMinor(use.over, account.currency, lang) })}
              </>
            ) : (
              fill(use.kind === 'debt' ? m.usedOfLimit : m.usedOfOverdraft, {
                percent: use.percent,
                limit: formatMinor(use.limit, account.currency, lang),
                free: formatMinor(use.free, account.currency, lang),
              })
            )}
          </span>
        </>
      )}
      {connector && overdraftable && onChanged && (
        <label className={styles.accountNote}>
          <input
            type="checkbox"
            checked={account.figureIncludesOverdraft === true}
            aria-describedby={hintId}
            onChange={async (event) => {
              try {
                await setFigureIncludesOverdraft(account.id, event.target.checked);
                onChanged();
              } catch {
                // the switch keeps its last saved state
              }
            }}
          />{' '}
          {b.figure.label}
        </label>
      )}
      {connector && overdraftable && onChanged && (
        <span id={hintId} className={styles.accountNote}>
          {b.figure.hint}
        </span>
      )}
      {limitAction && onChanged && (
        <>
          <button type="button" className={styles.addButton} aria-expanded={limitOpen} onClick={() => setLimitOpen((open) => !open)}>
            {unknown || account.overdraftLimit === null ? b.setLimit : b.changeLimit}
          </button>
          {limitOpen && (
            <LimitForm
              account={account}
              initial={unknown ? null : account.overdraftLimit}
              onDone={(saved) => {
                setLimitOpen(false);
                if (saved) onChanged();
              }}
            />
          )}
        </>
      )}
      {connectorCard && onChanged && (
        <>
          <button type="button" className={styles.addButton} aria-expanded={creditOpen} onClick={() => setCreditOpen((open) => !open)}>
            {account.creditLimit > 0 ? b.card.changeLimit : b.card.setLimit}
          </button>
          {creditOpen && (
            <CreditLimitForm
              account={account}
              onDone={(saved) => {
                setCreditOpen(false);
                if (saved) onChanged();
              }}
            />
          )}
        </>
      )}
      {switchable && onChanged && (
        <button
          type="button"
          className={styles.addButton}
          disabled={switching}
          onClick={async () => {
            setSwitching(true);
            try {
              await setConnectorKind(account.id, card ? 'current' : 'credit_card');
              onChanged();
            } catch {
              // the card keeps what it showed; the owner can press again
            } finally {
              setSwitching(false);
            }
          }}
        >
          {card ? b.card.isCurrent : b.card.isCard}
        </button>
      )}
      {manual && onChanged && <ManualTools account={account} onChanged={onChanged} />}
    </li>
  );
};

const PotTile: React.FC<{ account: FinanceAccount; mode: MoneyDisplay }> = ({ account, mode }) => {
  const { t, lang } = useDashboardLang();
  const { emoji, label } = potParts(account.name);
  const goal = account.goalAmount !== null && account.goalAmount > 0 ? account.goalAmount : null;
  // Floored, so a pot a little short of its goal never reads 100%; money in a pot shows at least 1%; the goal reached says so in words.
  const reached = goal !== null && account.ownBalance >= goal;
  const percent = goal ? (reached ? 100 : Math.max(account.ownBalance > 0 ? 1 : 0, Math.min(99, Math.floor((account.ownBalance / goal) * 100)))) : 0;
  return (
    <li className={styles.pot}>
      <span aria-hidden="true" className={styles.potPicture}>
        {emoji ?? Array.from(label)[0]?.toLocaleUpperCase()}
      </span>
      <span className={styles.potName} title={label}>
        {label}
      </span>
      <strong className={styles.potAmount}>
        <Amount amount={account.ownBalance} currency={account.currency} display={account.display} mode={mode} />
      </strong>
      {goal && (
        <>
          <div aria-hidden="true" className={styles.goalBar}>
            <div className={styles.goalFill} style={{ width: `${percent}%` }} />
          </div>
          <span className={styles.accountNote}>{fill(reached ? t.money.goalReached : t.money.goalOf, { percent, goal: formatMinor(goal, account.currency, lang) })}</span>
        </>
      )}
    </li>
  );
};

/** The opened bank: its header in the brand colours, the main accounts as cards, the pots as tiles, the empty ones folded. */
const BankDetail: React.FC<{ bank: Bank; logo: ProviderLogo | undefined; mode: MoneyDisplay; compact?: boolean; onChanged: () => void }> = ({ bank, logo, mode, compact = false, onChanged }) => {
  const { t, lang } = useDashboardLang();
  const m = t.money;
  const [showEmpty, setShowEmpty] = useState(false);
  const [showBusiness, setShowBusiness] = useState(false);
  const line = useLinkLine(bank);
  const split = splitBank(bank);
  const totals = shownTotals(bank.accounts, mode);
  const b = m.basis;
  const unknown = unknownOf(bank.accounts);
  const allUnknown = unknown.length > 0 && unknown.length === bank.accounts.filter((account) => !account.archived).length;
  const available = allUnknown ? availableByCurrency(bank.accounts) : [];
  const shared = sharedNames(bank.accounts);
  const emptyCount = split.emptyAccounts.length + split.emptyPots.length;
  const accounts = showEmpty ? [...split.accounts, ...split.emptyAccounts] : split.accounts;
  const pots = showEmpty ? [...split.pots, ...split.emptyPots] : split.pots;
  const potsSum = pots.length > 0 ? totals.filter((total) => total.pots !== 0) : [];
  const reconnect = bank.connection?.status === 'needs_reconsent' ? reconnectPath(logo) : null;
  const manual = bank.connection?.manual === true;
  const connector = !manual && !!bank.connection?.source;
  const connectionId = bank.connection?.id ?? null;
  const [addingAccount, setAddingAccount] = useState(false);
  const [editingBank, setEditingBank] = useState(false);
  const id = `money-bank-${bank.provider}`;

  return (
    <article aria-labelledby={`${id}-name`} className={styles.detail} style={brandStyle(bank.provider, logo)}>
      <header className={compact ? 'sr-only' : styles.detailHead} style={brandStyle(bank.provider, logo)}>
        <div className={styles.detailTitle}>
          <div className={styles.detailTitleText}>
            <h3 id={`${id}-name`} className={styles.detailName} tabIndex={-1}>
              <BankName provider={bank.provider} logo={logo} />
            </h3>
            <span className={styles.detailState} title={bank.connection?.source ? b.viaConnectorHint : undefined}>
              {bank.connection?.status === 'needs_reconsent' && <DashIcon name="alert" size={14} />}
              {line}
            </span>
          </div>
        </div>
        <div className={styles.detailSums}>
          {totals.length > 0 && !allUnknown && <span className={styles.detailState}>{m.ownMoney}</span>}
          {totals.length === 0 && <span className={styles.detailState}>{m.noOpenAccounts}</span>}
          {allUnknown &&
            available.map((entry) => (
              <strong key={entry.currency} className={styles.detailSum}>
                {fill(b.available, { amount: formatMinor(entry.amount, entry.currency, lang) })}
              </strong>
            ))}
          {!allUnknown && unknown.length > 0 && <span className={styles.detailState}>{pluralOf(b.notCounted, unknown.length, lang)}</span>}
          {(allUnknown ? [] : totals).map((total) => (
            <React.Fragment key={total.currency}>
              <strong className={styles.detailSum}>
                <ShownAmount shown={total} />
              </strong>
              {total.approx && total.originals.length > 0 && <span className={styles.detailState}>{total.originals.map((original) => formatMinor(original.amount, original.currency, lang)).join(' \u00b7 ')}</span>}
            </React.Fragment>
          ))}
        </div>
      </header>
      <div className={styles.detailBody}>
        {manual && connectionId && (
          <div className={styles.addAccount}>
            <button type="button" className={styles.addButton} aria-expanded={addingAccount} onClick={() => setAddingAccount((open) => !open)}>
              {m.manual.addAccount}
            </button>
            <button type="button" className={styles.addButton} aria-expanded={editingBank} onClick={() => setEditingBank((open) => !open)}>
              {m.manual.editBank}
            </button>
            {editingBank && (
              <EditBankForm
                connectionId={connectionId}
                name={bankLabel(bank.provider, logo)}
                background={logo?.colors?.background ?? null}
                foreground={logo?.colors?.foreground ?? null}
                onDone={(saved) => {
                  setEditingBank(false);
                  if (saved) onChanged();
                }}
              />
            )}
            {addingAccount && (
              <AddAccountForm
                connectionId={connectionId}
                onDone={(saved) => {
                  setAddingAccount(false);
                  if (saved) onChanged();
                }}
              />
            )}
          </div>
        )}
        {bank.connection?.status === 'needs_reconsent' && (
          <div role="alert" className={styles.reconsent}>
            <span>{m.reconnectHint}</span>
            {reconnect && (
              <a className={styles.reconnect} href={reconnect}>
                {m.reconnect}
              </a>
            )}
          </div>
        )}
        {bank.accounts.length === 0 && <p className={styles.none}>{m.noAccounts}</p>}
        {accounts.length > 0 && (
          <section aria-label={m.accountsTitle}>
            <ul className={styles.accountList}>
              {accounts.map((account) => (
                <AccountCard key={account.id} account={account} distinguish={shared.has(account.name.trim().toLowerCase())} mode={mode} manual={manual} connector={connector} onChanged={onChanged} />
              ))}
            </ul>
          </section>
        )}
        {pots.length > 0 && (
          <section aria-label={m.pots}>
            <div className={styles.sectionHead}>
              <h4 className={styles.sectionTitle}>{m.pots}</h4>
              <span className={styles.sectionNote}>
                {fill(m.potsTotal, { n: pots.length, amount: potsSum.map((total) => `${total.potsApprox ? APPROX : ''}${formatMinor(total.pots, total.currency, lang)}`).join(' · ') })}
              </span>
            </div>
            <ul className={styles.potGrid}>
              {pots.map((account) => (
                <PotTile key={account.id} account={account} mode={mode} />
              ))}
            </ul>
          </section>
        )}
        {emptyCount > 0 && (
          <button type="button" className={styles.fold} aria-expanded={showEmpty} onClick={() => setShowEmpty((open) => !open)}>
            {showEmpty ? m.hideEmpty : fill(m.foldEmpty, { n: emptyCount })}
          </button>
        )}
        {split.business.length > 0 && (
          <section aria-label={m.businessFold.replace(': {n}', '')}>
            <button type="button" className={styles.fold} aria-expanded={showBusiness} onClick={() => setShowBusiness((open) => !open)}>
              {showBusiness ? m.hideBusiness : fill(m.businessFold, { n: split.business.length })}
            </button>
            {showBusiness && (
              <ul className={styles.accountList}>
                {split.business.map((account) => (
                  <AccountCard key={account.id} account={account} distinguish={shared.has(account.name.trim().toLowerCase())} mode={mode} manual={manual} connector={connector} onChanged={onChanged} />
                ))}
              </ul>
            )}
          </section>
        )}
        {split.archived.length > 0 && (
          <section aria-label={m.archivedTitle}>
            <h4 className={styles.sectionTitle}>{m.archivedTitle}</h4>
            <ul className={styles.accountList}>
              {split.archived.map((account) => (
                <li key={account.id} className={styles.account} data-archived="true">
                  <div className={styles.accountRow}>
                    <span className={styles.accountName}>
                      {account.name} <span className={styles.accountNote}>· {m.archivedMark}</span>
                    </span>
                    <span className={styles.accountAmount}>{formatMinor(account.ownBalance, account.currency, lang)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </article>
  );
};

export interface MoneyWalletProps {
  data: FinanceAccounts;
  /** The bank the page has open (the transactions' bank chip follows it when it is chosen there). */
  selected: string | null;
  mode: MoneyDisplay;
  /** The banks' wordmarks by provider id (empty until the server sends them: the text names show). */
  logos: Readonly<Record<string, ProviderLogo>>;
  onSelect: (provider: string) => void;
  /** The balance of a bank entered by hand was set, or a statement imported: the page asks for the accounts again. */
  onChanged: () => void;
}

/** The wallet: every bank as a coloured card in a stack, and the selected bank opened beside it (below it on a phone). */
const MoneyWallet: React.FC<MoneyWalletProps> = ({ data, selected, mode, logos, onSelect, onChanged }) => {
  const { t } = useDashboardLang();
  const narrow = useNarrow();
  const [adding, setAdding] = useState(false);
  const banks = sortBanks(groupBanks(data.accounts, data.connections));
  // The banks the server lists as ones to enter by hand and that are not in the wallet yet, then "another bank".
  const taken = new Set([...banks.map((bank) => bank.provider), ...Object.keys(logos)]);
  const candidates = Object.entries(logos)
    .filter(([provider, info]) => info.entry === 'manual' && !banks.some((bank) => bank.provider === provider))
    .map(([provider, info]) => ({ id: provider, name: bankLabel(provider, info) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // Adding a bank entered by hand: a quiet dashed card at the end of the stack, its form under it.
  const tools = (
    <>
      <button type="button" className={styles.addBank} aria-expanded={adding} onClick={() => setAdding((open) => !open)}>
        <span aria-hidden="true">+</span>
        {t.money.manual.addBank}
      </button>
      {adding && (
        <div className={styles.addBankForm}>
          <AddBankForm
            candidates={candidates}
            taken={taken}
            onBankMade={(provider) => {
              onSelect(provider);
              onChanged();
            }}
            onDone={(provider) => {
              setAdding(false);
              if (provider) {
                onSelect(provider);
                onChanged();
              }
            }}
          />
        </div>
      )}
    </>
  );
  // After the owner chooses a bank on a phone, its panel (under its card) is scrolled into view and its name takes focus; never on the first paint.
  const chosen = useRef(false);
  // With none chosen, the biggest bank that works opens (a bank that needs approving again is first in the stack with its warning, but is not the page's default).
  const fallback = banks.find((bank) => bank.connection?.status !== 'needs_reconsent') ?? banks[0];
  const currentProvider = (banks.find((bank) => bank.provider === selected) ?? fallback)?.provider ?? null;
  useEffect(() => {
    if (!chosen.current) {
      chosen.current = true;
      return;
    }
    if (!narrow || !currentProvider) return;
    const heading = document.getElementById(`money-bank-${currentProvider}-name`);
    heading?.scrollIntoView?.({ block: 'start' });
    heading?.focus({ preventScroll: true });
  }, [currentProvider, narrow]);
  if (banks.length === 0) {
    return (
      <div className={styles.walletTools}>
        <p className={styles.none}>{t.money.noAccounts}</p>
        {tools}
      </div>
    );
  }
  const current = banks.find((bank) => bank.provider === selected) ?? fallback;
  // The banks keep their order whichever is open (the open card grows in place), so choosing one never moves the cards or the focus.
  const stacked = banks;
  return (
    <>
      <div className={styles.wallet}>
        <div role="group" aria-label={t.money.walletLabel} className={styles.stack}>
          {stacked.map((bank, index) => (
            <React.Fragment key={bank.provider}>
              <BankCard bank={bank} logo={logos[bank.provider]} first={index === 0} narrow={narrow} selected={bank.provider === current.provider} mode={mode} onSelect={() => onSelect(bank.provider)} />
              {narrow && bank.provider === current.provider && <BankDetail key={current.provider} bank={current} logo={logos[current.provider]} mode={mode} compact onChanged={onChanged} />}
            </React.Fragment>
          ))}
          {tools}
        </div>
        {!narrow && <BankDetail key={current.provider} bank={current} logo={logos[current.provider]} mode={mode} onChanged={onChanged} />}
      </div>
    </>
  );
};

export default MoneyWallet;
