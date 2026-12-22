import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsIn, IsMongoId, IsOptional } from 'class-validator';
import { Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { BulkStock } from '../bulk/bulk.schema';
import { BranchesService } from '../branches/branches.service';
import { Category } from '../catalog/category.schema';
import { RawStock } from '../exchange/raw.schema';
import { KarigarStock } from '../karigar/karigar.schema';
import { BranchStock } from '../inventory/stock.schema';
import { buildStockSummary } from './stock-summary';

export class StockSummaryQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsIn(['GOLD', 'SILVER', 'DIAMOND']) metal?: string;
  @IsOptional() @IsIn(['24', '22', '18']) karat?: string;
  @IsOptional() @IsMongoId() categoryId?: string;
}
const oid = (s: any) => new Types.ObjectId(String(s));

@Injectable()
export class StockDashboardService {
  constructor(
    @InjectModel(BranchStock.name) private stock: Model<BranchStock>,
    @InjectModel(BulkStock.name) private lots: Model<BulkStock>,
    @InjectModel(Category.name) private categories: Model<Category>,
    @InjectModel(RawStock.name) private raw: Model<RawStock>,
    @InjectModel(KarigarStock.name) private karigar: Model<KarigarStock>,
    private branches: BranchesService,
  ) {}

  /** Admin: every branch (or the one asked for). Owner: only their own branches — a branch outside their list is "not found". */
  async summary(q: StockSummaryQueryDto, user: AuthUser) {
    let list = (await this.branches.list(user)) as any[];                               // already limited to the user's branches
    if (q.branchId) {
      list = list.filter(b => String(b._id) === q.branchId);
      if (!list.length) throw new NotFoundException('Branch not found');
    }
    const branches = list.map(b => ({ id: String(b._id), name: b.name as string }));
    const ids = branches.map(b => oid(b.id));
    const metal = q.metal ?? (q.karat ? 'GOLD' : undefined);

    const pf: Record<string, any> = {};
    if (metal) pf['p.metal'] = metal;
    if (q.karat) pf['p.karat'] = Number(q.karat);
    if (q.categoryId) pf['p.categoryId'] = oid(q.categoryId);
    const pipe = (qty: any) => [
      { $match: { branchId: { $in: ids }, qty } },
      { $lookup: { from: 'products', localField: 'productId', foreignField: '_id', as: 'p' } }, { $unwind: '$p' },
      ...(Object.keys(pf).length ? [{ $match: pf }] : []),
    ];
    const lotFilter: Record<string, any> = { branchId: { $in: ids }, status: 'OPEN' };
    if (metal) lotFilter.metal = metal;
    if (q.karat) lotFilter.karat = Number(q.karat);
    if (q.categoryId) lotFilter.categoryId = oid(q.categoryId);

    const [itemised, over, lots, raw, cats, held] = await Promise.all([
      this.stock.aggregate([...pipe({ $gt: 0 }), { $group: { _id: { branchId: '$branchId', metal: '$p.metal', karat: '$p.karat', purityPct: '$p.purityPct', categoryId: '$p.categoryId', netMg: '$p.netMg', grossMg: '$p.grossMg' }, qty: { $sum: '$qty' } } }]),
      this.stock.aggregate([...pipe({ $lt: 0 }), { $group: { _id: '$branchId', pieces: { $sum: { $multiply: ['$qty', -1] } }, items: { $sum: 1 } } }]),
      this.lots.find(lotFilter).lean(),
      this.raw.find({ branchId: { $in: ids }, ...(metal === 'GOLD' || metal === 'SILVER' ? { metal } : {}) }).lean(),
      this.categories.find({}).select('name').lean(),
      this.karigar.find({ branchId: { $in: ids }, ...(metal === 'GOLD' || metal === 'SILVER' ? { metal } : {}) }).lean(),
    ]);
    return {
      filters: { branchId: q.branchId ?? null, metal: metal ?? null, karat: q.karat ? Number(q.karat) : null, categoryId: q.categoryId ?? null },
      ...buildStockSummary({
        branches,
        itemised: itemised.map(g => ({ branchId: String(g._id.branchId), metal: g._id.metal, karat: g._id.karat, purityPct: g._id.purityPct, categoryId: String(g._id.categoryId), netMg: g._id.netMg, grossMg: g._id.grossMg, qty: g.qty })),
        lots: lots.map(l => ({ branchId: String(l.branchId), metal: l.metal, karat: l.karat, purityPct: l.purityPct, categoryId: String(l.categoryId), remainingPieces: l.remainingPieces, remainingNetMg: l.remainingNetMg, remainingGrossMg: l.remainingGrossMg })),
        oversold: over.map(o => ({ branchId: String(o._id), pieces: o.pieces, items: o.items })),
        raw: raw.map(r => ({ branchId: String(r.branchId), metal: r.metal, netMg: r.netMg, fineMg: r.fineMg })),
        karigar: held.map(h => ({ branchId: String(h.branchId), metal: h.metal, netMg: h.netMg, fineMg: h.fineMg })),
        categoryNames: new Map(cats.map(c => [String(c._id), c.name])),
      }),
    };
  }
}
