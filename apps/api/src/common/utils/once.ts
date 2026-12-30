import { ConflictException } from '@nestjs/common';
import { createHash } from 'crypto';
import { ClientSession, Connection } from 'mongoose';
import { canonicalJson } from './canonical-json';

/**
 * Runs `work` at most once per request id, so an entry sent again after a lost answer is not recorded twice.
 * `find` gives the answer for an entry that is already saved. It is asked again when `work` fails, because the first request may have
 * finished in the meantime: the retry then fails on the unique id, or on a balance that the first one has already used.
 */
export async function once<T>(requestId: string | undefined, find: (requestId: string) => Promise<T | null>, work: () => Promise<T>): Promise<T> {
  if (!requestId) return work();
  const seen = await find(requestId);
  if (seen) return seen;
  try { return await work(); }
  catch (e) { const done = await find(requestId); if (done) return done; throw e; }
}

/** One row per request id: what was asked for, and the answer that was given. */
export const ONCE_COLLECTION = 'once_entries';
type Saved<T> = T & { savedEarlierAt?: Date };
const NUMBERS = ['voucherNo', 'loanNo', 'number', 'orderNo', 'jobNo', 'transferNo', 'schemeNo', 'sku'];
const numberOf = (a: any): string | undefined => { const from = { ...a?.entry, ...a }; return from[NUMBERS.find(k => from[k]) ?? '']; };

/**
 * `conn.transaction(work)`, but at most once per `dto.requestId`. The id is written in the same transaction as the entry, so there is
 * never one without the other, and `_id` is unique without any index to build. A repeat gets the first answer plus `savedEarlierAt`.
 * `what` names the action and whom it is for: the same id for something else, or with other details, is refused.
 */
export function saveOnce<T>(conn: Connection, what: string, dto: { requestId?: string }, work: (session: ClientSession) => Promise<T>): Promise<Saved<T>> {
  const { requestId, ...details } = dto;
  if (!requestId) return conn.transaction(work) as Promise<Saved<T>>;
  const rows: any = conn.collection(ONCE_COLLECTION), print = createHash('sha256').update(canonicalJson(details)).digest('hex');
  const find = async (id: string): Promise<Saved<T> | null> => {
    const e = await rows.findOne({ _id: id });
    if (!e) return null;
    if (e.what !== what || e.print !== print) {
      const no = numberOf(e.answer);
      throw new ConflictException({ code: 'ALREADY_SAVED', message: `Already saved${no ? ` as ${no}` : ''}, with other details than now. Nothing was recorded now. Close this and start again for another entry.` });
    }
    const mark = (a: any) => ({ ...a, savedEarlierAt: e.at });
    return Array.isArray(e.answer) ? e.answer.map(mark) as any : mark(e.answer);
  };
  return once<Saved<T>>(requestId, find, () => conn.transaction(async session => {
    await rows.insertOne({ _id: requestId, what, print, at: new Date() }, { session });       // first, so a second request at the same moment stops here
    const answer = await work(session);
    await rows.updateOne({ _id: requestId }, { $set: { answer: JSON.parse(JSON.stringify(answer ?? null)) } }, { session });
    return answer as Saved<T>;
  }) as Promise<Saved<T>>);
}
