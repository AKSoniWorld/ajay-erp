import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { Fake } from './helpers/fake-collection';

/** What goes along when a product is corrected: the purity with the karat, the short name with the name. */
describe('changing a product', () => {
  let ProductsService: any, products: any, shop: any;
  beforeAll(async () => {
    Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
    ({ ProductsService } = await import('../src/modules/catalog/products.service'));
  });
  beforeEach(() => { products = new Fake(); shop = new ProductsService(products, new Fake() as any, { assertPair: async () => undefined } as any, {} as any, {} as any, {} as any, { exists: async () => true } as any); });
  const ring = (x: any = {}) => products.create({ name: 'Ladies Ring', shortName: 'Ladies Ring', sku: 'GLD-LAD-RNG-0001', metal: 'GOLD', karat: 22, purityPct: 91.6, grossMg: 5000, netMg: 5000, active: true, ...x });
  const change = async (p: any, dto: any) => shop.update(String(p._id), dto);

  it('a corrected karat takes the purity along: fine weights are worked out from it', async () => {
    const p = await ring(); expect(await change(p, { karat: 18 })).toMatchObject({ karat: 18, purityPct: 75 }); expect(await change(p, { karat: 24 })).toMatchObject({ karat: 24, purityPct: 100 });
    expect(await change(p, { karat: 22, purityPct: 92 })).toMatchObject({ karat: 22, purityPct: 92 });          // said by somebody
    expect(await change(p, { name: 'Ring' })).toMatchObject({ purityPct: 92 });                                  // and kept
  });
  it('one that was left with the purity of another karat is put right the next time it is saved', async () => {
    expect(await change(await ring({ karat: 18 }), { karat: 18, name: 'Gents Ring' })).toMatchObject({ purityPct: 75 });
  });
  it('gold ↔ silver: the karat goes, or comes with its purity', async () => {
    const p = await ring(); await expect(change(p, { metal: 'SILVER' })).rejects.toThrow('purityPct is required');
    const s = await change(p, { metal: 'SILVER', purityPct: 92.5, karat: 22 }); expect(s).toMatchObject({ metal: 'SILVER', purityPct: 92.5 }); expect(s.karat).toBeUndefined();
    await expect(change(p, { metal: 'GOLD' })).rejects.toThrow('karat'); expect(await change(p, { metal: 'GOLD', karat: 22 })).toMatchObject({ karat: 22, purityPct: 91.6 });
  });
  it('an emptied short name is the start of the name again, never nothing: tags print it', async () => {
    const p = await ring({ shortName: 'LR 22' }); expect(await change(p, { shortName: null })).toMatchObject({ shortName: 'Ladies Ring' });
    expect(await change(p, { shortName: null, name: 'Gents Ring with a very long name' })).toMatchObject({ shortName: 'Gents Ring with ' });
    expect(await change(p, { grossMg: 6000 })).toMatchObject({ shortName: 'Gents Ring with ', grossMg: 6000 });
  });
});
