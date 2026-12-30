import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { saveOnce } from '../../common/utils/once';
import { BranchesService } from '../branches/branches.service';
import { BulkService } from '../bulk/bulk.service';
import { ProductsService } from '../catalog/products.service';
import { ItemOrigin, Product } from '../catalog/product.schema';
import { InventoryService } from '../inventory/inventory.service';
import { PurchasesService } from '../suppliers/purchases.service';
import { SuppliersService } from '../suppliers/suppliers.service';
import { TransfersService } from '../transfers/transfers.service';
import { ItemSourceDto } from './item-source.dto';

const oid = (s: any) => new Types.ObjectId(String(s));
/** What an answer changes on the product: its origin, and its vendor and category when they are known through it. */
interface Found { origin: ItemOrigin; vendor?: any; category?: any }

/**
 * An item that was not in the system is sold with the details typed on the bill: its pieces are counted in and out in one go, from nowhere.
 * Afterwards the owner says where they came from, and the books are corrected accordingly:
 *   VENDOR  the vendor is on the item; when the cost is given, the purchase is on his account (no stock: the pieces are sold already)
 *   BRANCH  the other branch is asked, and its stock goes down when its owner confirms (Transfers)
 *   BULK    pieces and weight leave the combined stock lot
 * A later answer first takes back what the earlier one did. Everything happens in one transaction or not at all.
 */
@Injectable()
export class ItemSourceService {
  constructor(
    @InjectModel(Product.name) private products: Model<Product>,
    @InjectConnection() private conn: Connection,
    private catalog: ProductsService, private inventory: InventoryService, private branches: BranchesService, private bulk: BulkService,
    private purchases: PurchasesService, private suppliers: SuppliersService, private transfers: TransfersService,
  ) {}

  /** The item and the bill it was typed on. Only for owners of the branch that sold it. */
  private async load(id: string, user: AuthUser, session?: ClientSession) {
    const p = await this.products.findById(id).session(session ?? null);
    if (!p) throw new NotFoundException('Product not found');
    const sale = p.soldDirectly ? await this.inventory.typedOnBill(id, session) : null;
    if (!sale) throw new BadRequestException('This is only for an item that was typed on a bill');
    if (user.role !== 'ADMIN' && !user.branchIds.includes(String(sale.branchId))) throw new NotFoundException('This item was sold at another branch');
    const bill = sale.refId ? await this.conn.collection('invoices').findOne({ _id: sale.refId }, { projection: { number: 1 } }) : null;
    return { p, sale: { branchId: String(sale.branchId), qty: sale.qty, at: (sale as any).at as Date, invoiceId: sale.refId, invoiceNumber: bill?.number as string | undefined } };
  }

  async get(id: string, user: AuthUser) {
    const { p, sale } = await this.load(id, user);
    return { sale, origin: p.origin ?? null, vendor: (await this.catalog.vendorsOf([p])).get(String(p.supplierId)) ?? null };
  }

  set(id: string, dto: ItemSourceDto, user: AuthUser) {
    return saveOnce(this.conn, `item-source:${id}`, dto, async session => {
      const { p, sale } = await this.load(id, user, session), before = p.origin;
      if (before?.kind === 'ORDER') throw new BadRequestException(`This piece was made by ${before.karigar ?? 'a karigar'} for order ${before.orderNo}. Its metal is settled in his account.`);
      await this.takeBack(before, user, session);
      const f = dto.kind === 'NONE' ? null : await this.find(p, sale, dto, user, session);
      const vendor = f?.vendor ?? (before?.kind === 'VENDOR' || before?.vendorToo ? null : p.supplierId ?? null);       // one that came with the earlier answer goes with it
      const now = await this.products.findOneAndUpdate({ _id: p._id }, {
        $set: { supplierId: vendor ? oid(vendor) : null, ...(f && { origin: { ...f.origin, ...(f.origin.kind !== 'VENDOR' && f.vendor && { vendorToo: true }), by: user.id, at: new Date() } }), ...(f?.category && { categoryId: f.category, subcategoryId: null }) },
        ...(!f && { $unset: { origin: 1 } }) }, { new: true, session });
      return { sale, origin: now?.origin ?? null, vendor: (await this.catalog.vendorsOf([{ supplierId: vendor }])).get(String(vendor)) ?? null };
    });
  }

  private async find(p: any, sale: { branchId: string; qty: number; invoiceId?: any; invoiceNumber?: string }, dto: ItemSourceDto, user: AuthUser, session: ClientSession): Promise<Found> {
    const id = String(p._id), onBill = sale.invoiceNumber ? `sold on bill ${sale.invoiceNumber}` : 'sold on a bill';
    if (dto.kind === 'VENDOR') {
      await this.suppliers.findActive(dto.supplierId!);
      if (!dto.purchase) return { origin: { kind: 'VENDOR' }, vendor: dto.supplierId };
      const { billNo, billDate, ...line } = dto.purchase;
      const b = await this.purchases.createIn({ supplierId: dto.supplierId!, branchId: sale.branchId, billNo, billDate, items: [{ productId: id, qty: sale.qty, ...line, alreadySold: true }], remarks: `${p.sku}, ${onBill} before it was entered` }, user, session);
      return { origin: { kind: 'VENDOR', purchaseId: b._id, purchaseNo: b.number }, vendor: dto.supplierId };
    }
    if (dto.kind === 'BULK') {
      const opId = new Types.ObjectId().toHexString(), lot = await this.bulk.takeSold(dto.lotId!, p, sale.qty, opId, `Typed on the bill, ${onBill}`, user, session, sale.branchId);
      return { origin: { kind: 'BULK', lotId: lot._id, lotNo: lot.lotNo, opId }, vendor: lot.source?.supplierId, category: await this.catalog.hasRealCategory(p) ? undefined : lot.categoryId };
    }
    const branchId = dto.fromBranchId!;
    if (branchId === sale.branchId) throw new BadRequestException('That is the branch that sold it. Choose the branch the piece came from.');
    await this.branches.assertAllExist([branchId]);
    if (!dto.productId) return { origin: { kind: 'BRANCH', branchId: oid(branchId), state: 'NOTED' } };
    const theirs = await this.products.findById(dto.productId).session(session).lean();
    if (!theirs || String(theirs._id) === id) throw new BadRequestException('Choose the item as the other branch has it');
    if (theirs.metal !== p.metal || (p.metal === 'GOLD' && theirs.karat !== p.karat)) throw new BadRequestException(`${theirs.sku} is not the same metal and karat as ${p.sku}`);
    const t = await this.transfers.askForSold({ fromBranchId: branchId, toBranchId: sale.branchId, productId: dto.productId, qty: sale.qty,
      forItem: { productId: p._id, sku: p.sku, name: p.name, ...(sale.invoiceId && { invoiceId: sale.invoiceId }), ...(sale.invoiceNumber && { invoiceNumber: sale.invoiceNumber }) } }, user, session);
    return { origin: { kind: 'BRANCH', branchId: oid(branchId), productId: theirs._id, sku: theirs.sku, transferId: t._id, transferNo: t.number, state: 'WAITING' }, vendor: theirs.supplierId, category: await this.catalog.hasRealCategory(p) ? undefined : theirs.categoryId };
  }

  private async takeBack(o: ItemOrigin | undefined, user: AuthUser, session: ClientSession) {
    if (o?.kind === 'BULK' && o.opId) await this.bulk.putSoldBack(o.lotId, o.opId, user, session);
    if (o?.kind === 'BRANCH' && o.transferId) await this.transfers.withdrawSold(String(o.transferId), user, session);
    if (o?.kind === 'VENDOR' && o.purchaseId && (await this.purchases.isActive(String(o.purchaseId), session)))
      throw new BadRequestException(`Purchase ${o.purchaseNo} is recorded for this item. The admin has to cancel it first (Suppliers & purchases).`);
  }
}
