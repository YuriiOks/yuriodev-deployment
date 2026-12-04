import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '../context/ThemeContext';
import App from '../App';
import { resetBootstrap } from '../services/dashboards/bootstrapStore';
import { LANG_STORAGE_KEY } from '../services/dashboards/strings';
import { resetStorageFallback } from '../utils/safeStorage';
import { installFakeApi, type FakeApi, type FakeApiOptions, type FinanceData } from '../test/dashboardsApiMock';

// Everything here is invented: a made-up bank read through a connector, made-up amounts. The connector reports only "available funds"
// (overdraft included) until the owner sets the overdraft limit.

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  return render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

const main = () => screen.getByRole('main');
const PATH = '/dashboards/personal/money';
const ALL = `${PATH}?view=all`;
const RECENT = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString();

const acct = (id: string, name: string, balance: number, extra: Record<string, unknown> = {}) => ({
  id,
  connection_id: 'c-1',
  provider: 'acme-bank',
  type: 'current',
  kind: 'current',
  name,
  currency: 'GBP',
  balance,
  credit_limit: 0,
  own_balance_minor: balance,
  available_minor: balance,
  mask_last4: null,
  balance_at: '2026-11-29T09:00:00Z',
  history_from: null,
  archived: false,
  ...extra,
});

/** An account of a connector bank that gave only available funds and has no overdraft limit set. */
const unknown = (id: string, name: string, available: number, extra: Record<string, unknown> = {}) =>
  acct(id, name, available, { balance_basis: 'available', balance_derived: false, overdraft_limit: null, overdraft_limit_source: null, display_balance_minor: null, display_own_balance_minor: null, display_available_minor: null, ...extra });

const derived = (id: string, name: string, balance: number, limit: number) =>
  acct(id, name, balance, { balance_basis: 'derived', balance_derived: true, overdraft_limit: limit, overdraft_limit_source: 'owner', available_minor: balance + limit, available_amount: balance + limit });

const link = (extra: Record<string, unknown> = {}) => ({ id: 'c-1', provider: 'acme-bank', status: 'ok', source: 'lunchflow', last_ok_at: RECENT(), stale: false, ...extra });

const attentionItem = (extra: Record<string, unknown> = {}) => ({
  key: 'overdrawn:lf-main',
  kind: 'overdrawn',
  severity: 'info',
  title: "The server's own English title",
  subject_type: 'account',
  subject_id: 'lf-main',
  subject_name: 'Everyday',
  provider: 'acme-bank',
  due_date: null,
  amount: null,
  currency: null,
  display_amount: null,
  converted: false,
  facts: { available: 43700, balance_basis: 'available' },
  state: 'active',
  snoozed_until: null,
  ...extra,
});

function finance(overrides: Partial<FinanceData> = {}): FinanceData {
  return {
    accounts: [unknown('lf-main', 'Everyday', 43700)],
    connections: [link()],
    transactions: [],
    summary: { month: '2026-11', as_of: RECENT(), as_of_newest: RECENT(), currencies: [{ currency: 'GBP', accounts: 1, balance: 0, own_balance: 0, spent: 0, received: 0, balance_complete: false }] },
    ...overrides,
  };
}

function setup(options: FakeApiOptions & { lang?: 'ru' | 'en' } = {}): FakeApi {
  sessionStorage.setItem('appLoaded', 'true');
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, options.lang ?? 'en');
  resetStorageFallback();
  resetBootstrap();
  return installFakeApi({ ...options, finance: finance(options.finance) });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wallet = () => within(within(main()).getByRole('region', { name: 'Wallet' }));
const bankButton = (name: string) => wallet().getByRole('button', { name: new RegExp(`^${name}`) });
const opened = () => within(wallet().getByRole('article'));
const banksReady = async () => {
  await within(main()).findByRole('region', { name: 'Wallet' });
  return wallet().findByRole('group', { name: 'Banks' });
};
const accountRow = (name: string) => opened().getByText(name).closest('li') as HTMLElement;

describe('the Money page: balances that are only available funds', () => {
  it('shows "available £X" with a quiet note and no balance, debt or money colour', async () => {
    setup();
    renderAt(ALL);
    await banksReady();
    const row = accountRow('Everyday');
    expect(row).toHaveTextContent('available £437.00');
    expect(row).toHaveTextContent('includes your overdraft · set the limit to see the real balance');
    expect(row).toHaveAttribute('data-kind', 'available');
    expect(within(row).getByRole('button', { name: 'Set overdraft limit' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(row).queryByRole('img')).toBeNull();
  });

  it('puts "available £X" on the bank card in place of the big figure', async () => {
    setup();
    renderAt(ALL);
    await banksReady();
    const card = bankButton('Acme bank');
    expect(card).toHaveTextContent('available £437.00');
    expect(card.querySelector('[data-hero]')).toBeNull();
    expect(card).not.toHaveTextContent('not counted');
  });

  it('sums only the known accounts of a mixed bank and says how many are not counted', async () => {
    setup({ finance: { accounts: [unknown('lf-main', 'Everyday', 43700), acct('lf-save', 'Saver', 10000, { kind: 'savings' })] } });
    renderAt(ALL);
    await banksReady();
    const card = bankButton('Acme bank');
    expect((card.querySelector('[data-hero]') as HTMLElement).textContent).toBe('£100.00');
    expect(card).toHaveTextContent('+ 1 account not counted');
    expect(card).not.toHaveTextContent('£537.00');
    expect(opened().getByText(/own money/)).toBeInTheDocument();
    expect(opened().getByText('+ 1 account not counted')).toBeInTheDocument();
  });

  it('saves the overdraft limit inline and re-renders the account from the server\'s answer, with the derived mark', async () => {
    const api = setup();
    const user = userEvent.setup();
    renderAt(ALL);
    await banksReady();
    await user.click(within(accountRow('Everyday')).getByRole('button', { name: 'Set overdraft limit' }));
    await user.type(within(accountRow('Everyday')).getByLabelText(/Overdraft limit/), '150');
    await user.click(within(accountRow('Everyday')).getByRole('button', { name: 'Save limit' }));
    await waitFor(() => expect(api.callsTo('PATCH', '/finance/accounts/lf-main')[0]?.body).toEqual({ overdraft_limit: 15000 }));
    // 437.00 available less the 150.00 limit: the balance is worked out, and says so.
    await waitFor(() => expect(accountRow('Everyday')).toHaveTextContent('£287.00'));
    expect(accountRow('Everyday')).not.toHaveTextContent('available');
    const mark = within(accountRow('Everyday')).getByRole('img', { name: 'from available funds and your overdraft limit' });
    expect(mark).toHaveAttribute('title', 'from available funds and your overdraft limit');
    expect(mark).toHaveTextContent('≈');
    expect(within(accountRow('Everyday')).getByRole('button', { name: 'Change overdraft limit' })).toBeInTheDocument();
  });

  it('takes 0 as an answer (no overdraft): the balance is then the available figure', async () => {
    const api = setup();
    const user = userEvent.setup();
    renderAt(ALL);
    await banksReady();
    await user.click(within(accountRow('Everyday')).getByRole('button', { name: 'Set overdraft limit' }));
    await user.type(within(accountRow('Everyday')).getByLabelText(/Overdraft limit/), '0');
    await user.click(within(accountRow('Everyday')).getByRole('button', { name: 'Save limit' }));
    await waitFor(() => expect(api.callsTo('PATCH', '/finance/accounts/lf-main')[0]?.body).toEqual({ overdraft_limit: 0 }));
    await waitFor(() => expect(accountRow('Everyday')).toHaveTextContent('£437.00'));
    expect(within(accountRow('Everyday')).getByRole('img', { name: 'from available funds and your overdraft limit' })).toBeInTheDocument();
  });

  it('keeps the form open with an error when the save fails', async () => {
    setup({ fail: ['accountPatch'] });
    const user = userEvent.setup();
    renderAt(ALL);
    await banksReady();
    await user.click(within(accountRow('Everyday')).getByRole('button', { name: 'Set overdraft limit' }));
    await user.type(within(accountRow('Everyday')).getByLabelText(/Overdraft limit/), '100');
    await user.click(within(accountRow('Everyday')).getByRole('button', { name: 'Save limit' }));
    expect(await within(accountRow('Everyday')).findByRole('alert')).toBeInTheDocument();
    expect(accountRow('Everyday')).toHaveTextContent('available £437.00');
  });

  it('marks a derived balance as such and lets the limit be changed from its current value', async () => {
    setup({ finance: { accounts: [derived('lf-main', 'Everyday', 28700, 15000)] } });
    const user = userEvent.setup();
    renderAt(ALL);
    await banksReady();
    expect(accountRow('Everyday')).toHaveTextContent('£287.00');
    expect(within(accountRow('Everyday')).getByRole('img', { name: 'from available funds and your overdraft limit' })).toBeInTheDocument();
    expect(bankButton('Acme bank').querySelector('[data-hero]')?.textContent).toBe('£287.00');
    await user.click(within(accountRow('Everyday')).getByRole('button', { name: 'Change overdraft limit' }));
    expect(within(accountRow('Everyday')).getByLabelText(/Overdraft limit/)).toHaveValue('150.00');
  });

  it('treats an account without a basis as a plain ledger balance', async () => {
    setup({ finance: { accounts: [acct('lf-main', 'Everyday', 43700)], connections: [link({ source: null })] } });
    renderAt(ALL);
    await banksReady();
    expect(accountRow('Everyday')).toHaveTextContent('£437.00');
    expect(accountRow('Everyday')).not.toHaveTextContent('available');
    expect(within(accountRow('Everyday')).queryByRole('img')).toBeNull();
    expect(within(accountRow('Everyday')).queryByRole('button', { name: /overdraft limit/ })).toBeNull();
  });
});

describe('the Money page: totals with an account that is not counted', () => {
  const strip = async () => {
    await banksReady();
    return (await screen.findByRole('region', { name: 'Own money and debt' })) as HTMLElement;
  };

  it('never adds the unknown balance and says "incomplete", with the reason on hover and focus', async () => {
    setup({ finance: { accounts: [unknown('lf-main', 'Everyday', 43700), acct('lf-save', 'Saver', 10000, { kind: 'savings' })] } });
    const user = userEvent.setup();
    renderAt(ALL);
    const block = within(await strip()).getByRole('group', { name: 'GBP' });
    expect(block).toHaveTextContent('£100.00');
    expect(block).not.toHaveTextContent('£537.00');
    const tag = within(block).getByText('incomplete', { selector: '[tabindex]' });
    expect(tag).toHaveAttribute('title', '1 account reports only available funds');
    await user.tab();
    tag.focus();
    expect(tag).toHaveFocus();
    expect(tag).toHaveAccessibleDescription('1 account reports only available funds');
  });

  it('says "incomplete" on the grand total in pounds mode too, and leaves a complete one alone', async () => {
    const accounts = [unknown('lf-main', 'Everyday', 43700), acct('lf-save', 'Saver', 10000, { kind: 'savings', display_own_balance_minor: 10000, display_balance_minor: 10000 })];
    setup({
      finance: {
        accounts,
        display: { currency: 'GBP', rates: {}, missing: [] },
        summary: { month: '2026-11', as_of: RECENT(), as_of_newest: RECENT(), currencies: [{ currency: 'GBP', accounts: 2, balance: 10000, own_balance: 10000, spent: 0, received: 0, balance_complete: false }], display: { currency: 'GBP', rates: {}, missing: [], complete: false, balance: 10000, own_balance: 10000, spent: 0, received: 0 } },
      },
    });
    renderAt(ALL);
    await banksReady();
    const grand = (await screen.findByText('in all')).closest('div') as HTMLElement;
    expect(within(grand).getByText('incomplete')).toHaveAttribute('title', '1 account reports only available funds');
    expect(grand).toHaveTextContent('£100.00');
  });

  it('shows no "incomplete" when every balance is known', async () => {
    setup({ finance: { accounts: [acct('lf-main', 'Everyday', 43700, { balance_basis: 'ledger' })], summary: { month: '2026-11', as_of: RECENT(), currencies: [{ currency: 'GBP', accounts: 1, balance: 43700, own_balance: 43700, spent: 0, received: 0, balance_complete: true }] } } });
    renderAt(ALL);
    const block = within(await strip()).getByRole('group', { name: 'GBP' });
    expect(block).toHaveTextContent('£437.00');
    expect(screen.queryByText('incomplete')).toBeNull();
  });

  it('trusts the server\'s own incomplete flag when the accounts alone do not show it', async () => {
    setup({ finance: { accounts: [acct('lf-main', 'Everyday', 43700)], summary: { month: '2026-11', as_of: RECENT(), currencies: [{ currency: 'GBP', accounts: 1, balance: 43700, own_balance: 43700, spent: 0, received: 0, balance_complete: false }] } } });
    renderAt(ALL);
    await strip();
    expect(screen.getByText('incomplete')).toHaveAttribute('title', 'An account reports only available funds');
  });
});

describe('the Money page: banks read through a connector', () => {
  it('says "via connector · updated <time>" and gives the daily cadence as its hint', async () => {
    setup({ finance: { accounts: [acct('lf-main', 'Everyday', 43700, { balance_basis: 'ledger' })] } });
    renderAt(ALL);
    await banksReady();
    const state = opened().getByText(/^via connector · updated/);
    expect(state).toHaveAttribute('title', 'this bank is read through a connector and refreshed about once a day');
    expect(opened().queryByText(/^connected/)).toBeNull();
  });

  it('says since when a connector bank has sent nothing new, when the server says so', async () => {
    const accounts = [acct('lf-main', 'Everyday', 43700, { balance_basis: 'ledger' })];
    setup({ finance: { accounts, connections: [link({ quiet_since: '2026-11-30T12:00:00Z' })] } });
    renderAt(ALL);
    await banksReady();
    expect(opened().getByText(/^via connector · updated .* · no new transactions since 30 Nov 2026$/)).toBeInTheDocument();
  });

  it('gives no stale warning for a day-old connector read, until the server says stale', async () => {
    const old = new Date(Date.now() - 20 * 3600 * 1000).toISOString();
    const summary = { month: '2026-11', as_of: old, as_of_newest: old, as_of_oldest: old, currencies: [{ currency: 'GBP', accounts: 1, balance: 43700, own_balance: 43700, spent: 0, received: 0 }] };
    const accounts = [acct('lf-main', 'Everyday', 43700, { balance_basis: 'ledger' })];
    setup({ finance: { accounts, connections: [link({ last_ok_at: old })], summary } });
    renderAt(ALL);
    await banksReady();
    expect(screen.queryByText(/has not been read since/)).toBeNull();
  });

  it('warns when the server says the connector bank is stale', async () => {
    const old = new Date(Date.now() - 40 * 3600 * 1000).toISOString();
    const accounts = [acct('lf-main', 'Everyday', 43700, { balance_basis: 'ledger' })];
    setup({ finance: { accounts, connections: [link({ last_ok_at: old, stale: true, stale_since: old })] } });
    renderAt(ALL);
    await banksReady();
    expect(await screen.findByText(/A bank has not been read since/)).toBeInTheDocument();
  });

  it('keeps a bank read by its own API on the usual wording', async () => {
    setup({ finance: { accounts: [acct('lf-main', 'Everyday', 43700)], connections: [link({ source: null })] } });
    renderAt(ALL);
    await banksReady();
    expect(opened().getByText(/^connected/)).toBeInTheDocument();
  });
});

describe('the Money page: attention for available funds', () => {
  it('words the overdrawn item from its facts (no amount to show) and offers the limit form', async () => {
    setup({ finance: { attention: [attentionItem()] } });
    const user = userEvent.setup();
    renderAt('/dashboards/personal/money?view=attention');
    expect(await screen.findByText(/available funds only · set the overdraft limit/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Set limit' }));
    expect(screen.getByLabelText(/Overdraft limit/)).toBeInTheDocument();
  });
});

describe('the Money page: Today with a connector bank', () => {
  const today = (facts: Record<string, unknown>) => ({
    money: {
      scope: 'money',
      date: '2026-11-29',
      generated_at: '2026-11-29T08:00:00Z',
      summary: { code: 'money', facts: { currency: 'GBP', total: 0, complete: false, queue_total: 0 } },
      queue: [],
      queue_total: 0,
      soon: [],
      stats: [],
      breakdown: { code: 'spent_by_category', rows: [], insight: null },
      today: [{ kind: 'connection', starts_at: null, ends_at: null, subject: { type: 'connection', id: 'c-1', name: 'Acme Bank' }, facts: { provider: 'acme-bank', manual: false, status: 'ok', last_ok_at: new Date(Date.now() - 5 * 60000).toISOString(), stale: false, balances: [], ...facts } }],
      streak: null,
      assistant: { enabled: false },
    },
  });

  it('says "via connector" and shows what is available instead of a balance', async () => {
    setup({ today: today({ source: 'lunchflow', available: [{ currency: 'GBP', amount: 43700 }], unknown_accounts: 1 }) });
    renderAt(PATH);
    const banks = within(await within(main()).findByRole('region', { name: 'Banks today' }));
    expect(await banks.findByText(/via connector · updated 5 minutes ago/)).toBeInTheDocument();
    expect(banks.getByText(/Acme Bank · available £437\.00/)).toBeInTheDocument();
  });

  it('adds "not counted" to a bank that has both', async () => {
    setup({ today: today({ source: 'lunchflow', balances: [{ currency: 'GBP', amount: 10000 }], available: [{ currency: 'GBP', amount: 43700 }], unknown_accounts: 2 }) });
    renderAt(PATH);
    const banks = within(await within(main()).findByRole('region', { name: 'Banks today' }));
    expect(await banks.findByText(/Acme Bank · £100\.00 · \+ 2 accounts not counted/)).toBeInTheDocument();
  });
});

describe('the Money page: Russian', () => {
  it('words the available funds, the note and the action in Russian', async () => {
    setup({ lang: 'ru' });
    renderAt(ALL);
    await within(main()).findByRole('region', { name: /Кошел/ });
    const row = (await screen.findByText('Everyday')).closest('li') as HTMLElement;
    expect(row).toHaveTextContent(/доступно/);
    expect(row).toHaveTextContent('включает овердрафт · задайте лимит, чтобы увидеть реальный баланс');
    expect(within(row).getByRole('button', { name: 'Задать лимит овердрафта' })).toBeInTheDocument();
  });
});
