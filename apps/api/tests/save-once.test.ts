import { describe, expect, it } from '@jest/globals';
import { randomUUID } from 'crypto';
import { ENTRIES, makeShop } from './helpers/shop';

/** Regression: an entry sent again after a lost answer was recorded a second time. The real services run; only the database is stubbed. */
describe.each(Object.keys(ENTRIES))('%s', name => {
  const e = ENTRIES[name];
  const once = async () => { const s = await makeShop(), start = s.books(); const answer = await e.save(s, { ...e.body(s.ids), requestId: 'first-id' }); return { s, start, answer, after: s.books() }; };

  it('sent again with the same id: the books do not move, and the answer is the first one', async () => {
    const { s, start, answer, after } = await once(); expect(after).not.toEqual(start);
    const again = await e.save(s, { ...e.body(s.ids), requestId: 'first-id' });
    expect(s.books()).toEqual(after);
    if (Array.isArray(answer)) expect(again.map((x: any) => x.stoneNo)).toEqual(answer.map((x: any) => x.stoneNo));
    else { expect(answer.savedEarlierAt).toBeUndefined(); const { savedEarlierAt, ...rest } = again; expect(savedEarlierAt).toBeInstanceOf(Date); expect(JSON.parse(JSON.stringify(rest))).toEqual(JSON.parse(JSON.stringify(answer))); }
  });
  it('both arrive at the same moment: once', async () => {
    const { after } = await once(), s = await makeShop(), send = () => e.save(s, { ...e.body(s.ids), requestId: 'first-id' });
    await Promise.all([send(), send()]); expect(s.books()).toEqual(after);
  });
  it('the same id with other details is refused and changes nothing', async () => {
    const { s, after } = await once();
    await expect(e.save(s, { ...e.body(s.ids), ...e.other, requestId: 'first-id' })).rejects.toMatchObject({ response: { code: 'ALREADY_SAVED' } }); expect(s.books()).toEqual(after);
  });
  it('a second real entry, and one from an app that sends no id, are recorded', async () => {
    if (name === 'purchase') return;                                       // the same supplier bill cannot be entered twice anyway
    const { s, after } = await once(); await e.save(s, { ...e.body(s.ids), requestId: randomUUID() }); const two = s.books(); expect(two).not.toEqual(after);
    await e.save(s, e.body(s.ids)); expect(s.books()).not.toEqual(two); expect(s.conn.entries.docs).toHaveLength(2);
  });
  it('a failure in the middle leaves no trace of the id, so it can be sent again', async () => {
    const { after } = await once(), s = await makeShop(), start = s.books(), update = (s.conn.entries as any).updateOne;
    (s.conn.entries as any).updateOne = async () => { throw new Error('database went away'); };
    await expect(e.save(s, { ...e.body(s.ids), requestId: 'first-id' })).rejects.toThrow('went away'); expect(s.conn.entries.docs).toHaveLength(0);
    (s.conn.entries as any).updateOne = update; if (!/karigar/.test(name)) expect(s.books()).toEqual(start);        // the stub does not undo nested totals
    if (!/karigar/.test(name)) { await e.save(s, { ...e.body(s.ids), requestId: 'first-id' }); expect(s.books()).toEqual(after); }
  });
});

it('an id belongs to one entry: it cannot answer for another customer, supplier or kind of entry', async () => {
  const s = await makeShop(), b = { branchId: s.ids.A, amountPaise: 100_000, mode: 'CASH' }; const p = await s.services.suppliers.pay(s.ids.SUP, { ...b, requestId: 'x' }, s.user);
  await expect(s.services.karigar.pay(s.ids.KAR, { ...b, requestId: 'x' }, s.user)).rejects.toThrow(`Already saved as ${p.voucherNo}`);
  const other = String((await s.db.suppliers.create({ name: 'Another' }))._id); await expect(s.services.suppliers.pay(other, { ...b, requestId: 'x' }, s.user)).rejects.toThrow('Already saved');
});
it('a refused entry can be corrected and sent again with the same id', async () => {
  const s = await makeShop(), pay = (principalPaise: number) => s.services.loans.pay(s.ids.LOAN, { interestPaise: 0, principalPaise, mode: 'CASH', requestId: 'x' }, s.user);
  await expect(pay(9_000_000)).rejects.toThrow('Principal outstanding'); expect((await pay(5_000_000)).outstandingPaise).toBe(0); expect((await pay(5_000_000)).savedEarlierAt).toBeInstanceOf(Date);
});
