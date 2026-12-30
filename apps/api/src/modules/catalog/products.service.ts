import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import * as QRCode from 'qrcode';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { codePrefix, GOLD_PURITY, Group, Metal, NewItem, productOfNewItem } from '@ajay/shared';
import { escapeRegex } from '../../common/dto/page-query.dto';
import { deletePhoto, detectImage, savePhoto } from '../../common/utils/images';
import { saveOnce } from '../../common/utils/once';
import { HuidService } from '../huid/huid.service';
import { InventoryService } from '../inventory/inventory.service';
import { Supplier } from '../suppliers/supplier.schema';
import { CategoriesService } from './categories.service';
import { Counter } from './counter.schema';
import { CreateProductDto, NewProductDto, ProductQueryDto, UpdateProductDto } from './dto/catalog.dto';
import { Product } from './product.schema';

const PREFIX = { GOLD: 'G', SILVER: 'S', DIAMOND: 'D' } as const;
const MAX_IMAGES = 8;
export const QR_PREFIX = 'AJ:';

export { detectImage };

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name) private model: Model<Product>,
    @InjectModel(Counter.name) private counters: Model<any>,
    private categories: CategoriesService,
    @InjectConnection() private conn: Connection,
    private inventory: InventoryService, private huid: HuidService,
    @InjectModel(Supplier.name) private suppliers: Model<Supplier>,
  ) {}

  /** SIL-LAD-PAY-0001 when it is known who the item is for, else the short form G-000001. A code is never changed later: it is on the tag. */
  private async nextCode(metal: Metal, group: Group | undefined, categoryId: string, session?: ClientSession) {
    if (!group) return this.nextSku(metal, session);
    const p = codePrefix(metal, group, await this.categories.codeOf(categoryId, session));
    const c = await this.counters.findOneAndUpdate({ _id: `sku:${p}` }, { $inc: { seq: 1 } }, { new: true, upsert: true, session });
    return `${p}-${String(c.seq).padStart(4, '0')}`;
  }

  private async nextSku(metal: keyof typeof PREFIX, session?: ClientSession) {
    const p = PREFIX[metal];
    const c = await this.counters.findOneAndUpdate({ _id: `sku:${p}` }, { $inc: { seq: 1 } }, { new: true, upsert: true, session });
    return `${p}-${String(c.seq).padStart(6, '0')}`;
  }

  /**
   * From the product form, all or nothing: the product, its pieces at the branch and their HUIDs. With a branch and no number of pieces,
   * one piece is added. The same request sent again does not add a second product.
   */
  async add(dto: NewProductDto, actorId: string) {
    const { requestId: _, branchId, openingQty = 1, huids = [], ...product } = dto;
    if (huids.length && !branchId) throw new BadRequestException('Choose the branch that holds the pieces with these HUIDs');
    if (huids.length > openingQty) throw new BadRequestException(`${huids.length} HUIDs for ${openingQty} piece(s): enter one HUID per piece`);
    return saveOnce(this.conn, 'product', dto, async session => {
      const p = await this.create(product, actorId, session);
      if (branchId && openingQty > 0) await this.inventory.move({ productId: String(p._id), branchId, type: 'OPENING', qty: openingQty, refType: 'MANUAL', actorId }, session);
      if (branchId && huids.length) await this.huid.registerIn({ productId: String(p._id), branchId, huids }, actorId, session);
      return p;
    });
  }

  /** The hidden category of items that were sold without being in the system. When such an item comes back, the owner gives it its real category. */
  async directSaleCategory(): Promise<string> { return this.categories.hidden('Sold directly on a bill'); }

  /** Has the owner given it a category already? An item that was typed on a bill starts in the hidden one. */
  async hasRealCategory(p: { categoryId: any }) { return String(p.categoryId) !== (await this.directSaleCategory()); }

  /** Inside the transaction that finishes a bill: an item that is not in the system becomes a product, hidden from the lists, with the pieces that are sold now. */
  async addFromBill(i: { id: string; item: NewItem; makingType?: any; makingValue?: number; qty: number; huids?: string[]; branchId: string; categoryId: string; invoiceId: string; invoiceNumber: string; photo?: string }, actorId: string, session: ClientSession) {
    const { _id, sku: _new, active: _a, ...p } = productOfNewItem(i.id, i.item, i), sku = await this.nextSku(p.metal, session);
    const [created] = await this.model.create([{ ...p, _id: new Types.ObjectId(_id), sku, shortName: p.name.slice(0, 16), categoryId: new Types.ObjectId(i.categoryId), qrPayload: QR_PREFIX + sku, images: i.photo ? [i.photo] : [],
      active: false, soldDirectly: true, createdBy: new Types.ObjectId(actorId) } as any], { session });
    await this.inventory.move({ productId: _id, branchId: i.branchId, type: 'OPENING', qty: i.qty, refType: 'INVOICE', refId: i.invoiceId, note: `Not in the system before, sold on bill ${i.invoiceNumber}`, actorId }, session);
    if (i.huids?.length) await this.huid.registerIn({ productId: _id, branchId: i.branchId, huids: i.huids }, actorId, session);
    return created;
  }

  /** The piece of a custom order, right after it came into the books with its bill: where it came from is known. */
  async madeToOrder(id: string, o: { orderId: any; orderNo: string; karigar?: string }, actorId: string, session: ClientSession) {
    await this.model.updateOne({ _id: id }, { $set: { origin: { kind: 'ORDER', ...o, by: actorId, at: new Date() } } }, { session });
  }

  /** The vendor of a product is optional; when there is one he must be on the list of suppliers. */
  private async assertVendor(id?: string | null) {
    if (id && !(await this.suppliers.exists({ _id: id }))) throw new BadRequestException('Unknown vendor');
  }

  /** Name and mobile of the vendors of these products. Only for people who may see suppliers. */
  async vendorsOf(products: { supplierId?: any }[]) {
    const ids = [...new Set(products.map(p => p.supplierId).filter(Boolean).map(String))];
    const rows = ids.length ? await this.suppliers.find({ _id: { $in: ids } }).select('name mobile').lean() : [];
    return new Map(rows.map(s => [String(s._id), { _id: s._id, name: s.name, mobile: s.mobile }]));
  }

  async create(dto: CreateProductDto, actorId: string, session?: ClientSession) {
    await this.categories.assertPair(dto.categoryId, dto.subcategoryId);
    await this.assertVendor(dto.supplierId);
    const netMg = dto.netMg ?? dto.grossMg;
    if (netMg > dto.grossMg) throw new BadRequestException('netMg cannot exceed grossMg');
    const karat = dto.metal === 'GOLD' ? dto.karat : undefined;
    let purityPct = dto.purityPct;
    if (dto.metal === 'GOLD') {
      if (!karat) throw new BadRequestException('karat (24, 22 or 18) is required for gold');
      purityPct ??= GOLD_PURITY[karat];
    } else if (purityPct === undefined) throw new BadRequestException('purityPct is required for silver and diamond');
    const group = dto.group ?? (await this.categories.onlyGroup(dto.categoryId, dto.metal));
    const sku = (dto.sku ?? (await this.nextCode(dto.metal, group, dto.categoryId, session))).toUpperCase();
    try {
      const [created] = await this.model.create([{
        ...dto, ...(group && { group }), purityPct, karat, sku, netMg, shortName: dto.shortName ?? dto.name.slice(0, 16),
        categoryId: new Types.ObjectId(dto.categoryId), subcategoryId: dto.subcategoryId ? new Types.ObjectId(dto.subcategoryId) : undefined,
        supplierId: dto.supplierId ? new Types.ObjectId(dto.supplierId) : undefined,
        qrPayload: QR_PREFIX + sku, createdBy: new Types.ObjectId(actorId),
      }], { session });
      return created;
    } catch (e: any) {
      if (e.code === 11000) throw new ConflictException('SKU already exists');
      throw e;
    }
  }

  async list(q: ProductQueryDto) {
    // everything a vendor supplied counts for his quality, also what is sold or switched off
    const f: Record<string, unknown> = q.soldDirectly === 'true' ? { soldDirectly: true } : q.supplierId && !q.active ? {} : { active: q.active !== 'false' };
    if (q.metal) f.metal = q.metal;
    if (q.group) f.group = q.group;
    if (q.categoryId) f.categoryId = new Types.ObjectId(q.categoryId);
    if (q.subcategoryId) f.subcategoryId = new Types.ObjectId(q.subcategoryId);
    if (q.supplierId) f.supplierId = new Types.ObjectId(q.supplierId);
    if (q.soldDirectly === 'true' && q.noSource === 'true') f.origin = null;             // null finds a missing one too
    if (q.q) { const rx = new RegExp(escapeRegex(q.q), 'i'); f.$or = [{ name: rx }, { sku: rx }]; }
    const [items, total] = await Promise.all([
      this.model.find(f).sort({ name: 1 }).skip((q.page - 1) * q.limit).limit(q.limit),
      this.model.countDocuments(f),
    ]);
    return { items, total, page: q.page, limit: q.limit };
  }

  async findOne(id: string) {
    const p = await this.model.findById(id);
    if (!p) throw new NotFoundException('Product not found');
    return p;
  }

  /** Scan lookup: accepts the QR text ("AJ:<SKU>") or the plain SKU typed by hand. */
  async findByCode(code: string) {
    const sku = (code.startsWith(QR_PREFIX) ? code.slice(QR_PREFIX.length) : code).toUpperCase();
    const p = await this.model.findOne({ sku, active: true });
    if (!p) throw new NotFoundException('No product for this code');
    return p;
  }

  async update(id: string, dto: UpdateProductDto) {
    const cur = await this.findOne(id);
    const { sku: _ignored, ...rest } = dto, metal = rest.metal ?? cur.metal, karat = rest.karat ?? cur.karat; // SKU and QR are immutable
    const gross = rest.grossMg ?? cur.grossMg, net = rest.netMg ?? cur.netMg;
    if (net > gross) throw new BadRequestException('netMg cannot exceed grossMg');
    if (metal === 'GOLD') {
      if (!karat) throw new BadRequestException('karat (24, 22 or 18) is required for gold');
      // The purity goes with the karat: the fine weight in stock and for vendors is worked out from it. Until December 2026 a corrected karat
      // left the old purity behind, so the purity of another karat is put right as well.
      if (rest.purityPct === undefined && (cur.metal !== 'GOLD' || karat !== cur.karat || Object.values(GOLD_PURITY).includes(cur.purityPct))) rest.purityPct = GOLD_PURITY[karat];
    } else {
      if (cur.metal === 'GOLD' && rest.purityPct === undefined) throw new BadRequestException('purityPct is required for silver and diamond');
      delete rest.karat;                                       // only gold has one: bills would print it for silver too
    }
    if (rest.shortName !== undefined && !rest.shortName?.trim()) rest.shortName = (rest.name ?? cur.name).slice(0, 16);      // left empty: the start of the name, as for a new product
    if (rest.categoryId || rest.subcategoryId) {
      const sub = rest.subcategoryId !== undefined ? rest.subcategoryId : cur.subcategoryId ? String(cur.subcategoryId) : undefined;
      await this.categories.assertPair(rest.categoryId ?? String(cur.categoryId), sub ?? undefined);
    }
    await this.assertVendor(rest.supplierId);
    return this.model.findByIdAndUpdate(id, { $set: rest, ...(metal !== 'GOLD' && cur.karat && { $unset: { karat: 1 } }) }, { new: true });
  }

  // ---------------- items without a making charge ----------------
  private readonly noMaking: Record<string, unknown> = { active: true, customMaking: { $ne: false }, makingValue: 0, metal: { $in: ['GOLD', 'SILVER'] } };
  /** Gold and silver items with neither a making charge of their own nor the standard one. */
  async withoutMaking() { return { products: await this.model.countDocuments(this.noMaking) }; }
  async useStandardMaking() {
    const { products } = await this.withoutMaking();
    await this.model.updateMany(this.noMaking, { $set: { customMaking: false } });
    return { products };
  }

  qrPng(p: Product) { return QRCode.toBuffer(p.qrPayload, { margin: 1, width: 300 }); }

  async addImage(id: string, file?: Express.Multer.File) {
    const p = await this.findOne(id);
    if (p.images.length >= MAX_IMAGES) throw new BadRequestException(`Maximum ${MAX_IMAGES} images per product`);
    p.images.push(await savePhoto(file));
    return p.save();
  }

  /** Deletes the file of a photo that was taken off a product, unless a bill shows it: a bill can be printed again years later. */
  private async dropFile(url: string) {
    const onABill = await Promise.resolve().then(() => this.conn.collection('invoices').findOne({ 'lines.photo': url }, { projection: { _id: 1 } })).catch(() => true);
    if (!onABill) await deletePhoto(url);
  }

  /**
   * Puts photos first, in this order (the first one is the main photo), and deletes those in `remove`. A photo that is in neither list stays, after the
   * others: it may have been added on another device a moment ago. Sending the same request again changes nothing.
   */
  async setImages(id: string, order: string[], remove: string[] = []) {
    const p = await this.findOne(id), gone = p.images.filter(i => remove.includes(i)), kept = p.images.filter(i => !gone.includes(i));
    const first = [...new Set(order)].filter(i => kept.includes(i));
    p.images = [...first, ...kept.filter(i => !first.includes(i))];
    await p.save();
    for (const url of gone) await this.dropFile(url);
    return p;
  }

  async removeImage(id: string, file: string) {
    const p = await this.findOne(id);
    const url = `/api/v1/uploads/${file}`;
    if (!p.images.includes(url)) throw new NotFoundException('Image not found on product');
    p.images = p.images.filter(i => i !== url);
    await p.save();
    await this.dropFile(url);
    return p;
  }
}
