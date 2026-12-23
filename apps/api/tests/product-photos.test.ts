import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';

const url = (n: string) => `/api/v1/uploads/${n}.jpg`;

describe('photos of an item', () => {
  let ProductsService: any, item: any, svc: any;
  beforeAll(async () => {
    Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret', UPLOAD_DIR: '/tmp/ajay-no-such-folder' });
    ({ ProductsService } = await import('../src/modules/catalog/products.service'));
  });
  beforeEach(() => {
    item = { images: ['a', 'b', 'c'].map(url), save: async () => item };
    svc = new ProductsService({ findById: () => item } as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    svc.findOne = async () => item;
  });

  it('puts one photo first and leaves the others in their order', async () => {
    await svc.setImages('1', [url('c')]);
    expect(item.images).toEqual(['c', 'a', 'b'].map(url));
  });

  it('takes a whole new order and deletes a photo, and does the same when the request comes twice', async () => {
    for (let n = 0; n < 2; n++) {
      await svc.setImages('1', [url('c'), url('a')], [url('b')]);
      expect(item.images).toEqual(['c', 'a'].map(url));
    }
  });

  it('keeps a photo that another device added meanwhile, and ignores one that is gone', async () => {
    item.images.push(url('new'));
    await svc.setImages('1', [url('b'), url('gone'), url('b'), url('a'), url('c')]);
    expect(item.images).toEqual(['b', 'a', 'c', 'new'].map(url));
  });
});
