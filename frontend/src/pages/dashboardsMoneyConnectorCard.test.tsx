import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '../context/ThemeContext';
import App from '../App';
import { resetBootstrap } from '../services/dashboards/bootstrapStore';
import { LANG_STORAGE_KEY } from '../services/dashboards/strings';
import { resetStorageFallback } from '../utils/safeStorage';
import { installFakeApi, type FakeApi, type FakeApiOptions, type FinanceData } from '../test/dashboardsApiMock';

// Everything here is invented: a made-up card issuer read through a connector, made-up amounts. The connector sends no credit
// limit, so the owner types it; the card is drawn like any credit card and never asks for an overdraft limit.

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  return render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

const main = () => screen.getByRole('main');
const ALL = '/dashboards/personal/money?view=all';
const RECENT = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString();

const card = (extra: Record<string, unknown> = {}) => ({
  id: 'lf-card',
  connection_id: 'c-1',
  provider: 'acme-bank',
  type: null,
  kind: 'credit_card',
  name: 'Acme Card',
  currency: 'GBP',
  balance: -23456,
  balance_basis: 'ledger',
  balance_derived: false,
  credit_limit: 0,
  own_balance_minor: -23456,
  available_minor: -23456,
  used_percent: null,
  overdraft_limit: null,
  overdraft_limit_source: null,
  mask_last4: null,
  balance_at: '2026-11-29T09:00:00Z',
  history_from: null,
  archived: false,
  ...extra,
});

const withLimit = card({ credit_limit: 200000, balance: 176544, own_balance_minor: -23456, available_minor: 176544, used_percent: 11 });

const link = { id: 'c-1', provider: 'acme-bank', status: 'ok', source: 'lunchflow', last_ok_at: RECENT(), stale: false };

function finance(overrides: Partial<FinanceData> = {}): FinanceData {
  return {
    accounts: [card()],
    connections: [link],
    transactions: [],
    summary: { month: '2026-11', as_of: RECENT(), as_of_newest: RECENT(), currencies: [{ currency: 'GBP', accounts: 1, balance: -23456, own_balance: -23456, spent: 0, received: 0, balance_complete: true }] },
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
const opened = () => within(wallet().getByRole('article'));
const banksReady = async () => {
  await within(main()).findByRole('region', { name: 'Wallet' });
  return wallet().findByRole('group', { name: 'Banks' });
};
const row = (name: string) => opened().getByText(name).closest('li') as HTMLElement;

describe('the Money page: a credit card read through a connector', () => {
  it('is drawn as what is owed, says the limit is not set, and never asks for an overdraft limit', async () => {
    setup();
    renderAt(ALL);
    await banksReady();
    expect(row('Acme Card')).toHaveTextContent('£234.56');
    expect(row('Acme Card')).toHaveTextContent('limit not set');
    expect(within(row('Acme Card')).queryByRole('button', { name: /overdraft limit/i })).toBeNull();
    expect(within(row('Acme Card')).getByRole('button', { name: 'Set credit limit' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows used X of the limit once the limit is set', async () => {
    setup({ finance: { accounts: [withLimit] } });
    renderAt(ALL);
    await banksReady();
    expect(row('Acme Card')).toHaveTextContent('11%');
    expect(row('Acme Card')).not.toHaveTextContent('limit not set');
    expect(within(row('Acme Card')).getByRole('button', { name: 'Change credit limit' })).toBeInTheDocument();
  });

  it('saves the credit limit inline', async () => {
    const api = setup();
    const user = userEvent.setup();
    renderAt(ALL);
    await banksReady();
    await user.click(within(row('Acme Card')).getByRole('button', { name: 'Set credit limit' }));
    await user.type(within(row('Acme Card')).getByLabelText(/Credit limit/), '2000');
    await user.click(within(row('Acme Card')).getByRole('button', { name: 'Save limit' }));
    await waitFor(() => expect(api.callsTo('PATCH', '/finance/accounts/lf-card')[0]?.body).toEqual({ credit_limit: 200000 }));
  });

  it('refuses 0 and sends null for an empty field', async () => {
    const api = setup({ finance: { accounts: [withLimit] } });
    const user = userEvent.setup();
    renderAt(ALL);
    await banksReady();
    await user.click(within(row('Acme Card')).getByRole('button', { name: 'Change credit limit' }));
    const field = within(row('Acme Card')).getByLabelText(/Credit limit/);
    expect(field).toHaveValue('2000.00');
    await user.clear(field);
    await user.type(field, '0');
    await user.click(within(row('Acme Card')).getByRole('button', { name: 'Save limit' }));
    expect(await within(row('Acme Card')).findByRole('alert')).toHaveTextContent('above 0');
    expect(api.callsTo('PATCH', '/finance/accounts/lf-card')).toHaveLength(0);
    await user.clear(field);
    await user.click(within(row('Acme Card')).getByRole('button', { name: 'Save limit' }));
    await waitFor(() => expect(api.callsTo('PATCH', '/finance/accounts/lf-card')[0]?.body).toEqual({ credit_limit: null }));
  });

  it('lets the owner say a connector account is a credit card, and a card is a current account', async () => {
    const api = setup({ finance: { accounts: [card({ kind: 'current', id: 'lf-cur', name: 'Everyday' }), withLimit] } });
    const user = userEvent.setup();
    renderAt(ALL);
    await banksReady();
    await user.click(within(row('Everyday')).getByRole('button', { name: 'This is a credit card' }));
    await waitFor(() => expect(api.callsTo('PATCH', '/finance/accounts/lf-cur')[0]?.body).toEqual({ kind: 'credit_card' }));
    await user.click(within(row('Acme Card')).getByRole('button', { name: 'This is a current account' }));
    await waitFor(() => expect(api.callsTo('PATCH', '/finance/accounts/lf-card')[0]?.body).toEqual({ kind: 'current' }));
  });

  it('offers none of it for an account that is not read through a connector', async () => {
    setup({ finance: { connections: [{ ...link, source: null }] } });
    renderAt(ALL);
    await banksReady();
    expect(within(row('Acme Card')).queryByRole('button', { name: 'Set credit limit' })).toBeNull();
    expect(within(row('Acme Card')).queryByRole('button', { name: 'This is a current account' })).toBeNull();
  });

  it('a connector current account has the overdraft limit form and the "figure includes my overdraft" switch, off by default', async () => {
    const api = setup({ finance: { accounts: [card({ kind: 'current', id: 'lf-cur', name: 'Everyday', balance: 43703, own_balance_minor: 43703, available_minor: 43703 })] } });
    const user = userEvent.setup();
    renderAt(ALL);
    await banksReady();
    expect(within(row('Everyday')).getByRole('button', { name: 'Set overdraft limit' })).toBeInTheDocument();
    const box = within(row('Everyday')).getByRole('checkbox', { name: 'The figure from the bank already includes my overdraft' });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(/your balance is that figure less your overdraft limit/);
    await user.click(box);
    await waitFor(() => expect(api.callsTo('PATCH', '/finance/accounts/lf-cur')[0]?.body).toEqual({ figure_includes_overdraft: true }));
  });

  it('shows the debt beside own money, with the split, the share of the limits, the unused credit as not money, and says loans are not in it', async () => {
    const borrowed = { overdrafts: 30000, cards: 20000, total: 50000, credit_limits: 500000, used_of_limits: 50000, used_percent: 10 };
    setup({ finance: { summary: { month: '2026-11', as_of: RECENT(), as_of_newest: RECENT(), currencies: [{ currency: 'GBP', accounts: 1, balance: -23456, own_balance: -23456, spent: 0, received: 0, balance_complete: true, borrowed }] } } });
    renderAt(ALL);
    await banksReady();
    const zone = within(main()).getByRole('region', { name: 'Own money and debt' });
    const line = within(zone).getByRole('group', { name: 'GBP' });
    expect(line).toHaveTextContent(/Own.*Debt£500\.0010% of limits/);
    expect(within(line).getByText('£500.00').closest('[title]')).toHaveAttribute('title', 'Loans and recurring debts are not included.');
    expect(line).toHaveTextContent('overdrafts £300.00, cards £200.00');
    expect(line).toHaveTextContent('unused credit £4,500.00: a limit, not money');
    expect(zone).toHaveTextContent('Loans and recurring debts are not included.');
  });

  it('shows a zero debt as zero, with no share and no unused credit without a known limit', async () => {
    const borrowed = { overdrafts: 0, cards: 0, total: 0, credit_limits: 0, used_of_limits: 0, used_percent: null };
    setup({ finance: { summary: { month: '2026-11', as_of: RECENT(), as_of_newest: RECENT(), currencies: [{ currency: 'GBP', accounts: 1, balance: 0, own_balance: 0, spent: 0, received: 0, balance_complete: true, borrowed }] } } });
    renderAt(ALL);
    await banksReady();
    const line = within(within(main()).getByRole('region', { name: 'Own money and debt' })).getByRole('group', { name: 'GBP' });
    expect(line).toHaveTextContent('Debt£0.00');
    expect(line).not.toHaveTextContent('%');
    expect(line).not.toHaveTextContent('unused credit');
  });
});
