import { currency as currencyOf, int, isObject, text } from '../../../services/dashboards/financeApi';
import { request } from '../../../services/dashboards/liveApi';

/** Where the owner allows read-only access to the mailbox: a plain link, the server redirects to the consent page. */
export const GMAIL_CONNECT = '/api/dashboards/v1/finance/gmail/connect';

export interface ReceiptsStatus {
  readonly configured: boolean;
  readonly connected: boolean;
  readonly needsReconsent: boolean;
}

export interface Receipt {
  readonly id: string;
  readonly merchant: string;
  readonly paidOn: string;
  readonly amount: number | null;
  readonly currency: string | null;
  readonly items: readonly string[];
  readonly matched: boolean;
}

export interface KlarnaPlan {
  readonly id: string;
  readonly name: string;
  readonly amount: number;
  readonly currency: string;
  readonly next: string | null;
  readonly remaining: number | null;
}

export interface ReceiptsData {
  readonly status: ReceiptsStatus;
  readonly receipts: readonly Receipt[];
  readonly plans: readonly KlarnaPlan[];
}

export function parseStatus(raw: unknown): ReceiptsStatus | null {
  if (!isObject(raw) || typeof raw.configured !== 'boolean' || typeof raw.connected !== 'boolean') return null;
  return { configured: raw.configured, connected: raw.connected, needsReconsent: raw.needs_reconsent === true };
}

export function parseReceipts(raw: unknown): Receipt[] {
  if (!isObject(raw) || !Array.isArray(raw.receipts)) return [];
  return raw.receipts.flatMap((row: unknown): Receipt[] => {
    if (!isObject(row)) return [];
    const id = text(row.id);
    const paidOn = text(row.paid_on);
    if (!id || !paidOn) return [];
    const items = Array.isArray(row.items) ? row.items.filter((item: unknown): item is string => typeof item === 'string') : [];
    return [
      {
        id,
        merchant: text(row.merchant) ?? text(row.source) ?? '',
        paidOn,
        amount: int(row.amount),
        currency: currencyOf(row.currency),
        items,
        matched: text(row.transaction_id) !== null,
      },
    ];
  });
}

export function parsePlans(raw: unknown): KlarnaPlan[] {
  if (!isObject(raw) || !Array.isArray(raw.plans)) return [];
  return raw.plans.flatMap((row: unknown): KlarnaPlan[] => {
    if (!isObject(row)) return [];
    const id = text(row.id);
    const name = text(row.name);
    const amount = int(row.amount);
    const code = currencyOf(row.currency);
    if (!id || !name || amount === null || !code) return [];
    return [{ id, name, amount, currency: code, next: text(row.next_payment_date), remaining: int(row.remaining_balance) }];
  });
}

/** Null when the server has no receipt reading set up (the page then shows nothing about it). */
export async function loadReceipts(signal: AbortSignal): Promise<ReceiptsData | null> {
  const status = parseStatus(await request('/finance/receipts/status', { signal }));
  if (!status || !status.configured) return null;
  if (!status.connected) return { status, receipts: [], plans: [] };
  const [receipts, plans] = await Promise.all([request('/finance/receipts?limit=12', { signal }), request('/finance/receipts/plans', { signal })]);
  return { status, receipts: parseReceipts(receipts), plans: parsePlans(plans) };
}
