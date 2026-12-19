/**
 * 把随手记的草稿写进库：一段经历（Experience），照片按组各成一次到访（Visit）。
 * 只写人选过的东西：没点过的地点建议、文件名里的日期都不会出现在记录里。
 * 纯函数（作用在 mutate 的 draft 上），方便测试。
 */
import {
  addMedia,
  addVisit,
  createExperience,
  createPlace,
  fulfilWish,
  upsertVoice,
} from '@/model/ops';
import type { AtlasIndex, GeoPoint, ID, PersonId, PlaceGeo } from '@/model/types';
import { chosenPlace, chosenTime, draftGroups, timeChoiceOf, type NewDraft, type PlaceChoice } from './draft';
import { geoFromPoints } from './place';

/** 同一次保存里，几组照片起了同一个新名字的，只建一个地方。 */
export class PlaceResolver {
  private made = new Map<string, ID>();
  constructor(
    private d: AtlasIndex,
    private me: PersonId,
    /** 每个新名字用到的全部照片定位，建地方时一起算中位点和精度。 */
    private pointsByName: Map<string, (GeoPoint | undefined)[]> = new Map(),
  ) {}

  /** 先登记：这个新名字的照片定位有这些。 */
  note(choice: PlaceChoice | undefined, points: readonly (GeoPoint | undefined)[]): void {
    if (choice?.kind !== 'new') return;
    const name = choice.name.trim();
    if (!name) return;
    this.pointsByName.set(name, [...(this.pointsByName.get(name) ?? []), ...points]);
  }

  /** 选择 → 地方 id；选的地方已经被删了就当没选。 */
  resolve(choice: PlaceChoice | undefined): ID | undefined {
    if (!choice || choice.kind === 'none') return undefined;
    if (choice.kind === 'place') return this.d.places[choice.placeId] ? choice.placeId : undefined;
    const name = choice.name.trim();
    if (!name) return undefined;
    const made = this.made.get(name);
    if (made) return made;
    const geo: PlaceGeo | undefined = choice.geo ?? geoFromPoints(this.pointsByName.get(name) ?? []);
    const id = createPlace(this.d, geo ? { name, geo } : { name }, this.me).id;
    this.made.set(name, id);
    return id;
  }
}

/**
 * 新建一段回忆，返回经历的 id。
 * - 只写了字：只有经历和写在经历上的话，不建空到访；
 * - 没有照片但选了地方：一次只有地点的到访；
 * - 有照片：每组一次到访。只有一组时，人选的时间写在经历上；几组时各写在各自的到访上。
 *   没选时间就不写，经历的时间由照片推出。
 */
export function saveNewDraft(d: AtlasIndex, draft: NewDraft, me: PersonId, opts: { wishId?: ID } = {}): ID {
  const { groups } = draftGroups(draft);
  const single = groups.length <= 1;
  const expTime = single ? chosenTime(timeChoiceOf(draft, groups[0])) : undefined;
  const moment = draft.moment ? { label: draft.moment.label } : undefined;
  const exp = createExperience(d, { title: draft.title, ...(expTime ? { time: expTime } : {}), ...(moment ? { moment } : {}) }, me);
  if (draft.text.trim()) upsertVoice(d, { kind: 'experience', id: exp.id }, me, draft.text);

  const places = new PlaceResolver(d, me);
  if (!groups.length) {
    const placeId = places.resolve(chosenPlace(draft, []));
    if (placeId) addVisit(d, exp.id, { placeId }, me);
  } else {
    for (const g of groups) places.note(chosenPlace(draft, g.keys), g.photos.map((p) => p.media.originalGeo));
    for (const g of groups) {
      const placeId = places.resolve(chosenPlace(draft, g.keys));
      const time = single ? undefined : chosenTime(timeChoiceOf(draft, g));
      const visit = addVisit(d, exp.id, { ...(placeId ? { placeId } : {}), ...(time ? { time } : {}) }, me);
      for (const p of g.photos) addMedia(d, { ...p.media, visitId: visit.id }, me);
    }
  }
  if (opts.wishId && d.wishes[opts.wishId]) fulfilWish(d, opts.wishId, exp.id, me);
  return exp.id;
}
