import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { gstinProblem } from '@ajay/shared';
import { escapeRegex } from '../../common/dto/page-query.dto';
import { Customer } from './customer.schema';
import { CreateCustomerDto, UpdateCustomerDto } from './dto/customer.dto';

@Injectable()
export class CustomersService {
  constructor(@InjectModel(Customer.name) private model: Model<Customer>) {}

  private checkGstin(gstin?: string | null, pan?: string | null) { const why = gstin && gstinProblem(gstin, pan); if (why) throw new BadRequestException(why); }

  async create(dto: CreateCustomerDto, actorId: string) {
    this.checkGstin(dto.gstin, dto.pan);
    try { return await this.model.create({ ...dto, createdBy: new Types.ObjectId(actorId) }); }
    catch (e: any) { throw await this.taken(e, dto.mobile); }
  }
  /** The number belongs to one customer: says whose it is. Any other error stays as it is. */
  private async taken(e: any, mobile?: string) {
    if (e?.code !== 11000) return e;
    const who = await this.model.findOne({ mobile }).lean();
    return new ConflictException(`This mobile number is already saved for ${who?.name ?? 'another customer'}`);
  }
  /** Existing customer with this mobile wins (never overwritten, only a missing PAN or GSTIN is filled in); otherwise create. */
  async upsertByMobile(dto: CreateCustomerDto, actorId: string) {
    const existing = await this.model.findOne({ mobile: dto.mobile });
    if (existing) {
      const add = { ...(dto.pan && !existing.pan && { pan: dto.pan }), ...(dto.gstin && !existing.gstin && !gstinProblem(dto.gstin, existing.pan ?? dto.pan) && { gstin: dto.gstin }) };
      if (Object.keys(add).length) await this.model.updateOne({ _id: existing._id }, { $set: add });
      return { customer: existing, created: false };
    }
    try { return { customer: await this.model.create({ ...dto, createdBy: new Types.ObjectId(actorId) }), created: true }; }
    catch (e: any) {
      if (e.code === 11000) return { customer: (await this.model.findOne({ mobile: dto.mobile }))!, created: false };
      throw e;
    }
  }
  /** id → {name, mobile} for a set of customers (used to label lists). */
  async names(ids: any[]) {
    const u = [...new Set(ids.filter(Boolean).map(String))];
    if (!u.length) return new Map<string, { name: string; mobile: string }>();
    const rows = await this.model.find({ _id: { $in: u.map(i => new Types.ObjectId(i)) } }).select('name mobile').lean();
    return new Map(rows.map(r => [String(r._id), { name: r.name, mobile: r.mobile }]));
  }
  /** Customers whose name or mobile contains the text (at least 3 characters), to find their bills. */
  async idsMatching(q: string) {
    if (q.length < 3) return [];
    return (await this.model.find({ $or: [{ name: new RegExp(escapeRegex(q), 'i') }, { mobile: new RegExp(escapeRegex(q)) }] }).select('_id').limit(500).lean()).map(c => c._id);
  }
  async list(page: number, limit: number, q?: string) {
    const f = q ? { $or: [{ name: new RegExp(escapeRegex(q), 'i') }, { mobile: new RegExp(escapeRegex(q)) }] } : {};
    const [items, total] = await Promise.all([
      this.model.find(f).sort({ name: 1 }).skip((page - 1) * limit).limit(limit), this.model.countDocuments(f)]);
    return { items, total, page, limit };
  }
  async findOne(id: string) {
    const c = await this.model.findById(id);
    if (!c) throw new NotFoundException('Customer not found');
    return c;
  }
  async update(id: string, dto: UpdateCustomerDto) {
    if (dto.mobile === null) throw new BadRequestException('Enter the mobile number');      // every customer is known by it
    if (dto.gstin || (dto.pan && dto.gstin === undefined)) { const c = await this.findOne(id); this.checkGstin(dto.gstin ?? c.gstin, dto.pan === undefined ? c.pan : dto.pan); }
    try {
      const c = await this.model.findByIdAndUpdate(id, { $set: dto }, { new: true });
      if (!c) throw new NotFoundException('Customer not found');
      return c;
    } catch (e: any) { throw await this.taken(e, dto.mobile); }
  }
}
