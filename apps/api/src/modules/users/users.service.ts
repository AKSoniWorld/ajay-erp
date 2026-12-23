import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as argon2 from 'argon2';
import { Model, Types } from 'mongoose';
import { Role } from '@ajay/shared';
import { env } from '../../config';
import { escapeRegex } from '../../common/dto/page-query.dto';
import { BranchesService } from '../branches/branches.service';
import { CreateUserDto, UpdateUserDto } from './dto/user.dto';
import { User } from './user.schema';

/** One signed-in device. `prev` is the code it used last, `old` the ones before that and the ones that never arrived. */
export type RefreshToken = { hash: string; expiresAt: Date; prev?: string; old?: { hash: string; at: Date }[] };

@Injectable()
export class UsersService implements OnApplicationBootstrap {
  private readonly log = new Logger(UsersService.name);
  constructor(@InjectModel(User.name) private model: Model<User>, private branches: BranchesService) {}

  /** Seeds the first ADMIN from env when the users collection is empty. */
  async onApplicationBootstrap() {
    if ((await this.model.countDocuments()) > 0) return;
    if (!env.ADMIN_MOBILE || !env.ADMIN_PASSWORD) {
      this.log.warn('Nobody can sign in yet: there are no users. Fill in ADMIN_MOBILE and ADMIN_PASSWORD in the .env file and start the ERP again.');
      return;
    }
    await this.model.create({
      name: env.ADMIN_NAME, mobile: env.ADMIN_MOBILE, role: 'ADMIN', branchIds: [],
      passwordHash: await argon2.hash(env.ADMIN_PASSWORD),
    });
    this.log.log('Seeded initial admin user');
  }

  private async branchIdsFor(role: Role, ids?: string[]) {
    if (role === 'ADMIN') return [];
    if (!ids?.length) throw new BadRequestException('branchIds required for OWNER and STAFF');
    await this.branches.assertAllExist(ids);
    return ids.map(i => new Types.ObjectId(i));
  }

  async create(dto: CreateUserDto, actorId: string) {
    const { password, branchIds, ...rest } = dto;
    try {
      return await this.model.create({
        ...rest, branchIds: await this.branchIdsFor(dto.role, branchIds),
        passwordHash: await argon2.hash(password), createdBy: new Types.ObjectId(actorId),
      });
    } catch (e: any) {
      if (e.code === 11000) throw new ConflictException('Mobile already registered');
      throw e;
    }
  }

  async list(page: number, limit: number, q?: string) {
    const filter = q ? { $or: [{ name: new RegExp(escapeRegex(q), 'i') }, { mobile: new RegExp(escapeRegex(q)) }] } : {};
    const [items, total] = await Promise.all([
      this.model.find(filter).sort({ name: 1 }).skip((page - 1) * limit).limit(limit),
      this.model.countDocuments(filter),
    ]);
    return { items, total, page, limit };
  }

  async findOne(id: string) {
    const u = await this.model.findById(id);
    if (!u) throw new NotFoundException('User not found');
    return u;
  }

  async update(id: string, dto: UpdateUserDto) {
    const user = await this.findOne(id);
    const { password, branchIds, ...rest } = dto;
    const set: Record<string, unknown> = { ...rest };
    const role = dto.role ?? user.role;
    if (dto.role || dto.branchIds)
      set.branchIds = await this.branchIdsFor(role, dto.branchIds ?? user.branchIds.map(String));
    if (password) set.passwordHash = await argon2.hash(password);
    // Password change or deactivation revokes every session.
    if (password || dto.active === false) set.refreshTokens = [];
    return this.model.findByIdAndUpdate(id, { $set: set }, { new: true });
  }

  // ---- used by auth ----
  findActiveById(id: string) { return this.model.findOne({ _id: id, active: true }).lean(); }
  findByMobileWithSecrets(mobile: string) { return this.model.findOne({ mobile }).select('+passwordHash +refreshTokens'); }
  findByIdWithSecrets(id: string) { return this.model.findById(id).select('+refreshTokens'); }
  /** Adds a session; when there are more than `max`, the ones used longest ago go. Each change touches one session only, so two devices never undo each other. */
  async addSession(id: string, session: RefreshToken, max: number) {
    await this.model.updateOne({ _id: id }, { $pull: { refreshTokens: { expiresAt: { $lte: new Date() } } } } as any);
    await this.model.updateOne({ _id: id }, { $push: { refreshTokens: { $each: [session], $sort: { expiresAt: 1 }, $slice: -max } }, $set: { lastLoginAt: new Date() } } as any);
  }
  /** Replaces the session that still has this code. False when it changed in the meantime. */
  async replaceSession(id: string, hash: string, next: RefreshToken): Promise<boolean> {
    const r = await this.model.updateOne({ _id: id, 'refreshTokens.hash': hash }, { $set: { 'refreshTokens.$': next } } as any);
    return r.matchedCount > 0;
  }
  async endSession(id: string, hash: string) {
    await this.model.updateOne({ _id: id }, { $pull: { refreshTokens: { hash } } } as any);
    await this.model.updateOne({ _id: id }, { $pull: { refreshTokens: { prev: hash } } } as any);      // the device never got its newer code
  }
}
