import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { kvGet } from '@/offline/db';

export type RateKind = 'SALE' | 'EXCHANGE' | 'MARKET';
/** source: where the rate comes from — head office (GLOBAL) or this branch's own override (BRANCH). global = what head office has, when a branch overrides it. */
export interface RateCell { id: string; ratePerGramPaise: number; at: string; source?: 'GLOBAL' | 'BRANCH'; global?: { ratePerGramPaise: number; at: string } }
export type RatesNow = Record<string, Partial<Record<RateKind, RateCell | null>>>;

export interface Grade { key: string; label: string; metal: 'GOLD' | 'SILVER'; karat?: 24 | 22 | 18; kinds: RateKind[] }
/** Which rates each grade actually uses (SALE for bills, EXCHANGE for old metal, MARKET for supplier settlements). */
export const GRADES: Grade[] = [
  { key: 'GOLD_24K', label: 'Gold 24K', metal: 'GOLD', karat: 24, kinds: ['SALE', 'MARKET'] },
  { key: 'GOLD_22K', label: 'Gold 22K', metal: 'GOLD', karat: 22, kinds: ['SALE', 'EXCHANGE'] },
  { key: 'GOLD_18K', label: 'Gold 18K', metal: 'GOLD', karat: 18, kinds: ['SALE'] },
  { key: 'SILVER', label: 'Silver', metal: 'SILVER', kinds: ['SALE', 'EXCHANGE', 'MARKET'] },
];
export const KIND_LABEL: Record<RateKind, string> = { SALE: 'Selling rate', EXCHANGE: 'Old metal buying rate', MARKET: 'Supplier settlement rate' };

/**
 * The rates a branch really uses (its own override, else head office). No argument = the branch this device works for;
 * `null` = head-office rates only (the admin's global rates).
 */
export const useRates = (branchId?: string | null) => {
  const active = useAuth(s => s.activeBranchId), id = branchId === undefined ? active : branchId;
  return useQuery({
    queryKey: ['rates', id ?? 'HO'],
    queryFn: async () => { try { return await api<RatesNow>('/rates/current', { query: { branchId: id } }); } catch (e) { if (id === active) { const c = await kvGet<RatesNow>('rates'); if (c) return c; } throw e; } },   // offline: the copy saved on this device
    staleTime: 60_000, refetchInterval: 5 * 60_000,
  });
};
