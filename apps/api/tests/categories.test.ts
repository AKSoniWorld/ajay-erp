import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { pictureFor, proposeCode } from '@ajay/shared';
import { existsSync, mkdtempSync, readdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Fake } from './helpers/fake-collection';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20, 1)]), picture = { buffer: PNG };

describe('categories: places, codes, pictures, groups', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cat-'));
  let CategoriesService: any, ProductsService: any, groupInName: any, cats: any, products: any, svc: any;
  beforeAll(async () => {
    Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret', UPLOAD_DIR: dir });
    ({ CategoriesService, groupInName } = await import('../src/modules/catalog/categories.service'));
    ({ ProductsService } = await import('../src/modules/catalog/products.service'));
    (await import('../src/config')).env.UPLOAD_DIR = dir;                      // another test file may have read the settings first
  });
  beforeEach(() => {
    cats = new Fake(); products = new Fake();
    const add = cats.create.bind(cats), one = cats.findOne.bind(cats), low = (x: any) => String(x).toLowerCase();
    cats.create = async (d: any) => {                                         // the unique name per level
      if (cats.docs.some((x: any) => String(x.parentId) === String(d.parentId) && low(x.name) === low(d.name))) throw Object.assign(new Error('E11000'), { code: 11000 });
      return add({ active: true, ...d });
    };
    cats.findOne = ({ name, ...f }: any) => one({ ...f, ...(name && { name: new RegExp(`^${name}$`, 'i') }) });
    cats.findByIdAndUpdate = async (id: any, u: any, o: any = {}) => { const d = cats.docs.find((x: any) => String(x._id) === String(id)), before = d && { ...d }; if (d) await cats.updateOne({ _id: id }, u); return o.new ? d ?? null : before ?? null; };
    svc = new CategoriesService(cats, products);
  });
  const file = (url: string) => join(dir, url.split('/').pop()!), get = (c: any) => cats.docs.find((x: any) => String(x._id) === String(c._id));

  it('proposes codes: the consonants of the name, and another one when it is taken', async () => {
    expect(['Ring', 'Chain', 'Locket', 'Bangles', 'Kara', 'Pen'].map(n => proposeCode(n, []))).toEqual(['RNG', 'CHN', 'LCK', 'BNG', 'KAR', 'PEN']);
    const a = await svc.create({ name: 'Payal', code: 'PAY' }), b = await svc.create({ name: 'Chain' }), c = await svc.create({ name: 'Chhani' });
    expect([a.code, b.code]).toEqual(['PAY', 'CHN']); expect(c.code).toMatch(/^C[A-Z]{2}$/); expect(c.code).not.toBe('CHN');
    await expect(svc.create({ name: 'Paijeb', code: 'PAY' })).rejects.toThrow(/Payal already has the code PAY/);
  });

  it('lets a code be changed until a product has it on its tag', async () => {
    const c = await svc.create({ name: 'Payal' });
    await svc.update(String(c._id), { code: 'PAY' }); expect(get(c).code).toBe('PAY');
    await products.create({ sku: 'SIL-LAD-PAY-0001', categoryId: c._id, active: true });
    await expect(svc.update(String(c._id), { code: 'PYL' })).rejects.toThrow(/on their tags/);
    await svc.update(String(c._id), { code: 'PAY', name: 'Payal / Anklet' }); expect(get(c).name).toBe('Payal / Anklet');
  });

  it('is one category in several places: the same name again only adds the place', async () => {
    const a = await svc.create({ name: 'Ring', places: ['GOLD-LADIES'] }), b = await svc.create({ name: 'RING', places: ['SILVER-LADIES'] });
    expect(String(b._id)).toBe(String(a._id)); expect(b.places).toEqual(['GOLD-LADIES', 'SILVER-LADIES']); expect(cats.docs).toHaveLength(1);
    await expect(svc.create({ name: 'ring', places: ['SILVER-LADIES'] })).rejects.toThrow(/already exists/);
    await svc.create({ name: 'Baby Ring', places: ['SILVER-BACHHA'] }, String(a._id));
    expect(get(a).places).toEqual(['GOLD-LADIES', 'SILVER-LADIES', 'SILVER-BACHHA']);           // where a subcategory is offered, its category is too
  });

  it('keeps one picture for each place; a file goes with the last place that shows it', async () => {
    const c = await svc.create({ name: 'Ring', places: ['SILVER-LADIES'] });
    const both = (await svc.setPhoto(c._id, picture, ['SILVER-LADIES', 'SILVER-GENTS'])).pictures['SILVER-GENTS'];
    expect(get(c).places).toEqual(['SILVER-LADIES', 'SILVER-GENTS']); expect(both).toMatch(/^\/api\/v1\/uploads\/[a-f0-9]{32}\.png$/);
    const ladies = (await svc.setPhoto(c._id, picture, ['SILVER-LADIES'])).pictures['SILVER-LADIES'];
    expect(ladies).not.toBe(both); expect(existsSync(file(both))).toBe(true);                    // gents still show it
    await svc.removePhoto(c._id, ['SILVER-GENTS']); expect(existsSync(file(both))).toBe(false); expect(get(c).pictures).toEqual({ 'SILVER-LADIES': ladies });
    const all = (await svc.setPhoto(c._id, picture)).pictures.ALL; expect(existsSync(file(all))).toBe(true);
    expect([pictureFor(get(c).pictures, 'SILVER-LADIES'), pictureFor(get(c).pictures, 'GOLD-GENTS')]).toEqual([ladies, all]);
    expect([pictureFor({ 'SILVER-LADIES': 'x' }, 'SILVER-GENTS'), pictureFor({ 'SILVER-LADIES': 'x' }, 'GOLD-GENTS'), pictureFor({}, 'GOLD-GENTS')]).toEqual(['x', 'x', undefined]);
  });

  it('refuses something that is not a picture and an unknown category, and then keeps no file', async () => {
    const c = await svc.create({ name: 'Payal' }), n = readdirSync(dir).length;
    await expect(svc.setPhoto(c._id, { buffer: Buffer.from('<script>alert(1)</script>') })).rejects.toThrow(/JPEG, PNG or WebP/);
    await expect(svc.setPhoto(c._id, undefined)).rejects.toThrow(/file is required/);
    await expect(svc.setPhoto('0'.repeat(24), picture)).rejects.toThrow(/Not found/);
    expect(readdirSync(dir)).toHaveLength(n);
  });

  it('is hidden only while no product is in it, and comes back with the same name', async () => {
    const c = await svc.create({ name: 'Payal' }), p = await products.create({ categoryId: c._id, active: true });
    await expect(svc.update(String(c._id), { active: false })).rejects.toThrow(/1 product is in it/);
    p.active = false; await svc.update(String(c._id), { active: false }); expect(get(c).active).toBe(false);
    const back = await svc.create({ name: 'Payal', places: ['SILVER-LADIES'] });
    expect(String(back._id)).toBe(String(c._id)); expect(back).toMatchObject({ active: true, places: ['SILVER-LADIES'] });
    await expect(svc.create({ name: 'payal' })).rejects.toThrow(/already exists/);
  });

  it("does not bring the ERP's own hidden category to light", async () => {
    await svc.hidden('Sold directly on a bill');
    await expect(svc.create({ name: 'Sold directly on a bill' })).rejects.toThrow(/already exists/);
  });

  it('turns "Ladies Ring" and "GENTS CHAIN" into groups; their products keep code and category', async () => {
    expect([['Ladies Ring', 'Ring'], ['GENTS CHAIN', 'CHAIN'], ['Baccha Payal', 'Payal'], ['Ring - Ladies', 'Rings'], ['Gents', 'Kara'], ['Fancy Ring', 'Ring'], ['Ladies Fancy Ring', 'Ring'], ['Ladies Gents Ring', 'Ring']].map(([a, b]) => groupInName(a, b)))
      .toEqual(['LADIES', 'GENTS', 'BACHHA', 'LADIES', 'GENTS', undefined, undefined, undefined]);
    const ring = await svc.create({ name: 'Ring' }), l = await svc.create({ name: 'Ladies Ring' }, String(ring._id)), f = await svc.create({ name: 'Fancy Ring' }, String(ring._id));
    const p = await products.create({ sku: 'G-000002', metal: 'GOLD', categoryId: ring._id, subcategoryId: l._id, active: true }), other = await products.create({ sku: 'G-000009', metal: 'GOLD', categoryId: ring._id, subcategoryId: f._id, active: true });
    expect(await svc.groupSubcategories()).toEqual([{ _id: String(l._id), name: 'Ladies Ring', categoryId: String(ring._id), category: 'Ring', group: 'LADIES', products: 1 }]);
    for (let n = 0; n < 2; n++) await svc.turnIntoGroups();
    expect(p).toMatchObject({ sku: 'G-000002', group: 'LADIES' }); expect(p.subcategoryId).toBeUndefined(); expect(String(p.categoryId)).toBe(String(ring._id));
    expect(other.group).toBeUndefined(); expect(get(l).active).toBe(false); expect(get(f).active).toBe(true); expect(get(ring).places).toEqual(['GOLD-LADIES']);
  });

  it('gives products a readable code, counted per metal, group and category', async () => {
    const counters: any = new Fake(), shop = new ProductsService(products, counters, svc, {} as any, {} as any, {} as any, { exists: async () => true } as any);
    const ring = await svc.create({ name: 'Ring', places: ['GOLD-LADIES', 'GOLD-GENTS', 'SILVER-LADIES'] }), old = await svc.create({ name: 'Bera', places: [] }); delete old.code;
    const add = async (x: any) => (await shop.create({ name: 'Item', shortName: 'Item', categoryId: String(ring._id), metal: 'GOLD', karat: 22, grossMg: 1000, ...x }, '0'.repeat(24)));
    expect((await add({ group: 'LADIES' })).sku).toBe('GLD-LAD-RNG-0001'); expect((await add({ group: 'LADIES' })).sku).toBe('GLD-LAD-RNG-0002'); expect((await add({ group: 'GENTS' })).sku).toBe('GLD-GEN-RNG-0001');
    expect(await add({ metal: 'SILVER', purityPct: 92.5 })).toMatchObject({ sku: 'SIL-LAD-RNG-0001', group: 'LADIES', qrPayload: 'AJ:SIL-LAD-RNG-0001' });     // silver rings are for ladies only here
    expect((await add({})).sku).toBe('G-000001');                                                                                                        // nobody said for whom (an older app)
    expect((await add({ categoryId: String(old._id), group: 'BACHHA', metal: 'SILVER', purityPct: 92.5 })).sku).toMatch(/^SIL-BAB-B[A-Z]{2}-0001$/); expect(get(old).code).toMatch(/^B[A-Z]{2}$/);
  });
});
