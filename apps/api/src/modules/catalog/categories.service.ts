import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { EVERYWHERE, Group, groupsOf, PLACES, proposeCode } from '@ajay/shared';
import { deletePhoto, savePhoto } from '../../common/utils/images';
import { Category } from './category.schema';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/catalog.dto';
import { Product } from './product.schema';

const GROUP_WORDS: [RegExp, Group][] = [[/^(ladies|lady|women)$/, 'LADIES'], [/^(gents|gent|men)$/, 'GENTS'], [/^(bac?h?cha|bachha|baby|kids?|children)$/, 'BACHHA']];
/** LADIES for "Ladies Ring" or "ring - ladies" in the category Ring; nothing for "Fancy Ring" or "Ladies Fancy Ring". */
export function groupInName(name: string, category: string): Group | undefined {
  const words = (x: string) => x.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), all = words(name), found = all.map(w => GROUP_WORDS.find(([re]) => re.test(w))?.[1]).filter(Boolean);
  const rest = all.filter(w => !GROUP_WORDS.some(([re]) => re.test(w))).join(' '), one = (x: string) => x.replace(/s$/, '');
  return found.length === 1 && (!rest || one(rest) === one(words(category).join(' '))) ? found[0] : undefined;
}

/** The ERP's own hidden category (see hidden()) has this place in the list. */
const HIDDEN = 999;

@Injectable()
export class CategoriesService {
  constructor(@InjectModel(Category.name) private model: Model<Category>, @InjectModel(Product.name) private products: Model<Product>) {}

  async create(dto: CreateCategoryDto, parentId?: string) {
    if (parentId && !(await this.model.exists({ _id: parentId, parentId: null, active: true })))
      throw new BadRequestException('Unknown category');
    const parent = parentId ? new Types.ObjectId(parentId) : null, name = dto.name.trim(), places = dto.places ?? [];
    if (dto.code && !parent) await this.assertCode(dto.code);
    try {
      return await this.model.create({ name, order: dto.order ?? 0, parentId: parent, places, ...(!parent && { code: dto.code ?? (await this.freeCode(name)) }) });
    } catch (e: any) {
      if (e.code !== 11000) throw e;
      // hidden earlier: show it again. There already, for example for gold: offer it in the new places too.
      const same = await this.model.findOne({ parentId: parent, name, order: { $ne: HIDDEN } }).collation({ locale: 'en', strength: 2 });
      if (!same || (same.active && places.every(p => same.places?.includes(p)))) throw new ConflictException('Name already exists at this level');
      const add = parent && same.active && !same.places?.length ? [] : places;                                  // a subcategory without places is offered everywhere
      return this.model.findByIdAndUpdate(same._id, { $set: { active: true, ...(!same.active && dto.order !== undefined && { order: dto.order }), places: PLACES.filter(p => add.includes(p) || same.places?.includes(p)) } }, { new: true });
    } finally { if (parent && places.length) await this.offerIn(parent, places); }
  }

  /** What a subcategory is offered in, its category is offered in too. */
  private offerIn(id: Types.ObjectId, places: string[]) { return this.model.updateOne({ _id: id }, { $addToSet: { places: { $each: places } } }); }

  // ---------------- codes ----------------
  private async codes() { return (await this.model.find({ parentId: null, code: { $exists: true } }).select('code name').lean()) as unknown as { _id: Types.ObjectId; code: string; name: string }[]; }
  private async freeCode(name: string) { return proposeCode(name, (await this.codes()).map(c => c.code)); }
  private async assertCode(code: string, id?: string) {
    const other = (await this.codes()).find(c => c.code === code && String(c._id) !== id);
    if (other) throw new ConflictException(`${other.name} already has the code ${code}`);
  }
  /** The code of a main category; one from before December 2026 gets its code now. */
  async codeOf(id: string, session?: ClientSession): Promise<string> {
    const c = await this.model.findById(id).session(session ?? null);
    if (!c) throw new BadRequestException('Choose a category');
    if (c.code) return c.code;
    const code = await this.freeCode(c.name), saved = await this.model.findOneAndUpdate({ _id: c._id, code: { $exists: false } }, { $set: { code } }, { new: true, session });
    return saved?.code ?? code;
  }

  // ---------------- pictures ----------------
  /** Puts a picture on it for these places (none given: everywhere), instead of the one there was. */
  async setPhoto(id: string, file?: Express.Multer.File, places: string[] = []) {
    const c = await this.model.findById(id);
    if (!c) throw new NotFoundException('Not found');
    const before = { ...c.pictures }, url = await savePhoto(file), keys = places.length ? places : [EVERYWHERE];
    const saved = await this.model.findByIdAndUpdate(id, { $set: Object.fromEntries(keys.map(k => [`pictures.${k}`, url])) }, { new: true });
    // a picture for a place offers it there; a subcategory without places is there already
    if (places.length && (!c.parentId || c.places?.length)) await this.offerIn(c._id, places);
    if (places.length && c.parentId) await this.offerIn(c.parentId, places);
    await this.dropUnused(before, saved?.pictures);
    return this.model.findById(id);
  }

  /** Takes off the pictures of these places, or all of them. */
  async removePhoto(id: string, places: string[] = []) {
    const c = await this.model.findById(id);
    if (!c) throw new NotFoundException('Not found');
    const before = { ...c.pictures }, keys = places.length ? places : Object.keys(before);
    if (!keys.length) return c;
    const saved = await this.model.findByIdAndUpdate(id, { $unset: Object.fromEntries(keys.map(k => [`pictures.${k}`, 1])) }, { new: true });
    await this.dropUnused(before, saved?.pictures);
    return saved;
  }
  /** One picture can serve several places: its file goes with the last of them. */
  private async dropUnused(before: Record<string, string>, now: Record<string, string> = {}) {
    for (const url of new Set(Object.values(before))) if (!Object.values(now).includes(url)) await deletePhoto(url);
  }

  async tree() {
    const all = await this.model.find({ active: true }).sort({ order: 1, name: 1 }).lean();
    return all.filter(c => !c.parentId).map(r => ({
      ...r, children: all.filter(c => String(c.parentId) === String(r._id)),
    }));
  }

  async update(id: string, dto: UpdateCategoryDto) {
    if (dto.active === false) {
      const n = await this.products.countDocuments({ active: true, $or: [{ categoryId: new Types.ObjectId(id) }, { subcategoryId: new Types.ObjectId(id) }] });
      if (n) throw new ConflictException(n === 1 ? '1 product is in it. Move it to another category first.' : `${n} products are in it. Move them to another category first.`);
    }
    const cur = await this.model.findById(id);
    if (!cur) throw new NotFoundException('Not found');
    const { code, ...rest } = dto;
    if (code && !cur.parentId && code !== cur.code) {
      await this.assertCode(code, id);
      if (cur.code && (await this.products.exists({ sku: new RegExp(`^[A-Z]{3}-[A-Z]{3}-${cur.code}-`) })))
        throw new ConflictException(`Products already have the code ${cur.code} on their tags, so it stays`);
    }
    try {
      const c = await this.model.findByIdAndUpdate(id, { $set: { ...rest, ...(code && !cur.parentId && { code }) } }, { new: true });
      if (cur.parentId && rest.places?.length) await this.offerIn(cur.parentId, rest.places);
      return c;
    } catch (e: any) {
      if (e.code === 11000) throw new ConflictException('Name already exists at this level');
      throw e;
    }
  }

  // ---------------- "Ladies Ring" → Ring, group Ladies ----------------
  /** Subcategories that only say who the category is for (Ladies Ring, GENTS CHAIN). The group of a product says that now. */
  async groupSubcategories() {
    const all = await this.model.find({ active: true }).lean(), rows: { _id: string; name: string; categoryId: string; category: string; group: Group; products: number }[] = [];
    for (const s of all.filter(c => c.parentId)) {
      const main = all.find(c => String(c._id) === String(s.parentId)), group = main && groupInName(s.name, main.name);
      if (group) rows.push({ _id: String(s._id), name: s.name, categoryId: String(main!._id), category: main!.name, group, products: await this.products.countDocuments({ subcategoryId: s._id }) });
    }
    return rows;
  }
  /** Their products get the group and leave the subcategory, which is then hidden. Codes and tags stay. Doing it again changes nothing. */
  async turnIntoGroups() {
    const rows = await this.groupSubcategories();
    for (const r of rows) {
      const sub = new Types.ObjectId(r._id), metals = new Set((await this.products.find({ subcategoryId: sub }).select('metal').lean()).map(p => p.metal));
      await this.products.updateMany({ subcategoryId: sub }, { $set: { group: r.group }, $unset: { subcategoryId: 1 } });
      if (metals.size) await this.offerIn(new Types.ObjectId(r.categoryId), [...metals].map(m => `${m}-${r.group}`));
      await this.model.updateOne({ _id: sub }, { $set: { active: false } });
    }
    return { done: rows };
  }

  /** A category that is not offered anywhere; made when it is first needed. */
  async hidden(name: string): Promise<string> {
    const find = () => this.model.findOne({ name, parentId: null });
    const c = (await find()) ?? (await this.model.create({ name, order: HIDDEN, parentId: null, active: false }).catch(async e => { const other = await find(); if (other) return other; throw e; }));
    return String(c._id);
  }

  /** The group of a category that is offered for one group only in this metal: Payal in silver, for example, if only ladies are ticked. */
  async onlyGroup(id: string, metal: string): Promise<Group | undefined> {
    const groups = groupsOf((await this.model.findById(id).lean())?.places, metal);
    return groups.length === 1 ? groups[0] : undefined;
  }

  /** The subcategory is optional; when there is one it must belong to the category. */
  async assertPair(categoryId: string, subcategoryId?: string | null) {
    if (!subcategoryId) {
      if (!(await this.model.exists({ _id: categoryId, parentId: null, active: true }))) throw new BadRequestException('Choose a category');
      return;
    }
    const ok = await this.model.exists({ _id: subcategoryId, parentId: new Types.ObjectId(categoryId), active: true });
    if (!ok) throw new BadRequestException('Subcategory does not belong to the given category');
  }
}
