/**
 * OurAtlas 核心数据模型（唯一的事实来源）。
 *
 * 这份文件是所有模块共享的契约：加密库（vault）里的 index 就是一个 AtlasIndex。
 * 修改这里的类型前请先读 docs/ARCHITECTURE.md。
 *
 * 三条贯穿全局的原则：
 *  1. 时间和地点都允许「不知道」和「只知道大概」，并且永远保留原有精度，不补全、不虚构。
 *  2. 父指针是权威：Media.visitId、Visit.experienceId 说了算；
 *     Experience.visitIds / Visit.mediaIds 只表达顺序，可由 repairIndex 修复。
 *  3. 每条记录独立合并（按 updatedAt 后写为准），所以两个人各写各的不会互相覆盖。
 */

export type ID = string;
/** 完整的 ISO-8601 UTC 时间戳，仅用于「记录是什么时候写下/修改的」，不用于「事情发生在什么时候」。 */
export type ISODateTime = string;

export type PersonId = 'a' | 'b';

/* ───────────────────────────── 时间：允许模糊 ───────────────────────────── */

export type DatePrecision = 'year' | 'month' | 'day' | 'minute';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/**
 * 一个「事情发生的时间点」，精度由 value 的长度决定：
 *   "2021" | "2021-05" | "2021-05-20" | "2021-05-20T18:30"
 * 是事发当地的墙上时间，不带时区。
 */
export interface FuzzyDate {
  value: string;
  /** 「大约」：连 value 本身也不确定（例如来自文件信息、尚未确认）。 */
  approx?: boolean;
  /** 仅当精度为 year 时有效：只记得是那年的某个季节。 */
  season?: Season;
  /** 两个人自己的说法，例如「期末考完那周」。原样展示，不参与排序。 */
  note?: string;
}

/** 一段时间。start/end 都可缺省；两者都没有 = 「时间待补」。 */
export interface FuzzyTime {
  start?: FuzzyDate;
  end?: FuzzyDate;
}

/* ───────────────────────────── 地点：允许没有坐标 ───────────────────────────── */

/** WGS-84 坐标。库内一律 WGS-84；底图若是 GCJ-02 只在渲染层换算。 */
export interface GeoPoint {
  lat: number;
  lng: number;
}

/** 这个坐标有多准。不是 exact 时，地图上画成一片范围而不是一个针尖。 */
export type GeoPrecision = 'exact' | 'street' | 'district' | 'city' | 'region' | 'country';

export interface PlaceGeo {
  point: GeoPoint;
  precision: GeoPrecision;
  source: 'photo' | 'map' | 'search' | 'device' | 'manual';
}

/** 行政区文字标签，由两个人填写或确认；分享时按披露级别截断。 */
export interface AreaLabel {
  country?: string;
  region?: string;
  city?: string;
  district?: string;
}

/** 地点的粒度：一座城市、一条街、一张长椅都可以是「地方」。 */
export type PlaceKind = 'spot' | 'street' | 'district' | 'city' | 'region' | 'country' | 'other';

/** 对外分享时，位置最多披露到哪一级。 */
export type LocationDisclosure = 'hidden' | 'country' | 'region' | 'city' | 'district' | 'exact';
/** 对外分享时，时间最多披露到哪一级。full = 保留原有精度。 */
export type DateDisclosure = 'hidden' | 'year' | 'month' | 'day' | 'full';

interface Rec {
  id: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  createdBy?: PersonId;
  updatedBy?: PersonId;
}

export interface Place extends Rec {
  /** 两个人的称呼，例如「第一次一起躲雨的屋檐」。 */
  name: string;
  /** 店名 / 正式地名（可选）。分享时只有 exact 级别才会带出。 */
  officialName?: string;
  aliases?: string[];
  kind: PlaceKind;
  /** 更大的地方，例如 长椅 → 公园 → 城市。 */
  parentId?: ID;
  /** 缺省 = 还没有坐标。没有坐标的地方照样能关联多段回忆。 */
  geo?: PlaceGeo;
  area?: AreaLabel;
  note?: string;
  /**
   * 这个地方对外披露的上限，任何分享都不会超过它。
   * 缺省按 'city' 处理；家、公司这类地方应设为 'hidden'。
   */
  shareCap?: LocationDisclosure;
}

/* ───────────────────────────── 经历 / 到访 / 照片 ───────────────────────────── */

/**
 * 一段经历（一个故事）。可以只有一次到访（一个普通的周末），
 * 也可以包含多次到访（一次经过好几个地方的出行）。
 */
export interface Experience extends Rec {
  title: string;
  /** 整段经历的时间；可以只到年或月，也可以完全没有。 */
  time: FuzzyTime;
  /** 到访的记录顺序。注意：这是「记录顺序」，不等于真实路线。 */
  visitIds: ID[];
  /** true = 两个人确认过 visitIds 就是实际的先后顺序。否则界面不得把它画成路线。 */
  orderConfirmed?: boolean;
  coverMediaId?: ID;
  tags?: string[];
  /**
   * 重要时刻（例如「在一起」「第一次旅行」）。存在即表示两个人把它标成了重要时刻；
   * label 是印在纪念戳上的名称，最多 8 个字，可省略。只存在于加密库内，分享包不带出。
   */
  moment?: { label?: string };
}

/** 一次到访：某段经历里，在某个地方的一个片段。可以没有照片，也可以暂时没有地点。 */
export interface Visit extends Rec {
  experienceId: ID;
  /** 缺省 = 「地点待补」。 */
  placeId?: ID;
  /** 缺省 = 沿用所属经历的时间。 */
  time?: FuzzyTime;
  title?: string;
  note?: string;
  /** 展示顺序。 */
  mediaIds: ID[];
}

export interface BlobRef {
  /** 32 位十六进制随机数；密文位于 vault/blobs/<id 前两位>/<id>.enc */
  id: string;
  /** 明文字节数 */
  size: number;
  mime: string;
}

export type TakenAtSource = 'exif' | 'file' | 'manual' | 'unknown';

export interface Media extends Rec {
  kind: 'image' | 'video';
  visitId: ID;
  /** 拍摄时间（事发时间）。与 createdAt（上传时间）无关。 */
  takenAt?: FuzzyDate;
  takenAtSource: TakenAtSource;
  /**
   * 导入时从文件里读到的拍摄时间（相机/容器记录的原值），之后永不改动。
   * 两个人改过 takenAt 后，界面可以据此显示「相机记录」并提供「恢复相机时间」。
   */
  takenAtFile?: FuzzyDate;
  /** 文件里读到的原始定位。只存在于加密库内，任何分享包都不得包含。 */
  originalGeo?: GeoPoint;
  caption?: string;
  width: number;
  height: number;
  durationS?: number;
  fileName?: string;
  variants: {
    /** 长边约 480px 的 JPEG/WebP */
    thumb: BlobRef;
    /** 图片：长边约 2560px 的重编码图；视频：可播放的文件 */
    view: BlobRef;
    /** 原始文件字节（可选，取回用） */
    orig?: BlobRef;
    /** 视频封面帧 */
    poster?: BlobRef;
  };
}

/** 一个人写下的一段文字。独立成表，这样两个人同时各写各的不会冲突。 */
export interface Voice extends Rec {
  target: { kind: 'experience' | 'visit' | 'place' | 'wish' | 'review'; id: ID };
  author: PersonId;
  text: string;
}

/* ───────────────────────────── 心愿 / 相册 / 年度回顾 ───────────────────────────── */

/** 想一起去的地方。实现之后，把当初的期待和后来的经历放在一起。 */
export interface Wish extends Rec {
  title: string;
  placeId?: ID;
  note?: string;
  /** 后来实现它的经历。 */
  fulfilledBy?: ID[];
}

export interface Album extends Rec {
  title: string;
  note?: string;
  mediaIds: ID[];
}

/** 年度回顾：由两个人亲手挑选最难忘的地方/经历，而不是统计数字。 */
export interface YearReview extends Rec {
  /** id 即年份字符串，例如 "2026" */
  year: number;
  picks: { kind: 'place' | 'experience'; id: ID; note?: string }[];
}

/* ───────────────────────────── 分享 ───────────────────────────── */

export interface ShareOptions {
  location: LocationDisclosure;
  date: DateDisclosure;
  /** 是否带出两个人给地点起的称呼。 */
  showPlaceNames: boolean;
  /** 是否带出两个人写的文字（Voice、到访备注）。 */
  includeText: boolean;
  includeCaptions: boolean;
}

export interface Share extends Rec {
  /** 22 位 base64url 随机数，同时是 shares/<id>/ 目录名。 */
  id: ID;
  /** base64url 的 32 字节密钥。只存在于加密库与分享链接的 # 片段中。 */
  key: string;
  title?: string;
  message?: string;
  items: { experienceIds: ID[]; albumIds: ID[]; mediaIds: ID[] };
  options: ShareOptions;
  /** link = 拿到链接的人可见；home = 同时陈列在公开首页。 */
  audience: 'link' | 'home';
  expiresAt?: ISODateTime;
  revokedAt?: ISODateTime;
  /** 分享包最近一次生成的时间；缺省表示还没生成或已撤销。 */
  builtAt?: ISODateTime;
}

/* ───────────────────────────── 整个库 ───────────────────────────── */

export interface Person {
  id: PersonId;
  name: string;
  avatar?: BlobRef;
  /** 代表色（十六进制），用于区分两个人写的文字。 */
  color?: string;
}

export type CollectionName =
  | 'places'
  | 'experiences'
  | 'visits'
  | 'media'
  | 'voices'
  | 'wishes'
  | 'albums'
  | 'reviews'
  | 'shares';

export interface AtlasIndex {
  schema: 1;
  /** 每次成功同步 +1。 */
  rev: number;
  updatedAt: ISODateTime;
  couple: {
    people: Record<PersonId, Person>;
    /** 在一起的日子。 */
    since?: FuzzyDate;
    updatedAt: ISODateTime;
  };
  places: Record<ID, Place>;
  experiences: Record<ID, Experience>;
  visits: Record<ID, Visit>;
  media: Record<ID, Media>;
  voices: Record<ID, Voice>;
  wishes: Record<ID, Wish>;
  albums: Record<ID, Album>;
  reviews: Record<ID, YearReview>;
  shares: Record<ID, Share>;
  /** 删除墓碑："<collection>:<id>" → 删除时间。合并时用来区分「删了」和「还没见过」。 */
  deleted: Record<string, ISODateTime>;
}

/* ───────────────────────────── 明文文件（任何访客可见） ───────────────────────────── */

/** vault/public.json —— 公开首页的全部内容。这里的每个字段都是两个人主动选择公开的。 */
export interface PublicConfig {
  schema: 1;
  /** 公开展示的称呼，可以是昵称或首字母；缺省则首页不显示名字。 */
  names?: [string, string];
  /** 公开展示的「在一起的日子」(YYYY-MM-DD)；缺省则首页不显示计时。 */
  since?: string;
  tagline?: string;
  /** 陈列在首页的分享（audience = 'home'）。把 key 写在这里即等于公开。 */
  featured: { id: string; key: string; title?: string }[];
  /** 仓库信息，供网页端保存时使用。 */
  repo?: { owner: string; name: string; branch: string };
}

/** vault/vault.json —— 密钥槽。不含任何内容，只含解锁所需的参数。 */
export interface VaultHeader {
  schema: 1;
  keyslots: Keyslot[];
}

export interface Keyslot {
  id: string;
  /** 用这个口令解锁的人是谁。 */
  person: PersonId;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  /** 用口令派生密钥包裹的主密钥（AES-256-GCM）。 */
  wrap: { iv: string; ct: string };
}

/* ───────────────────────────── 分享包（访客解密后看到的全部） ───────────────────────────── */

export interface SharedPlace {
  /** 两个人的称呼（仅当 showPlaceNames）。 */
  name?: string;
  /** 截断到披露级别的行政区标签。 */
  area?: AreaLabel;
  /** 吸附到网格中心后的坐标（披露级别为 exact 时才是原始坐标）。 */
  point?: GeoPoint;
  /** 实际生效的披露级别 = min(分享设置, 地点上限)。 */
  level: LocationDisclosure;
}

export interface SharedMedia {
  /** 分享包内重新生成的随机 id，与库内 id 无关。 */
  id: string;
  kind: 'image' | 'video';
  width: number;
  height: number;
  durationS?: number;
  caption?: string;
  takenAt?: FuzzyDate;
  /** shares/<shareId>/<blobId>.enc */
  thumb: string;
  view: string;
  poster?: string;
  mime: string;
}

export interface SharedVisit {
  place?: SharedPlace;
  time?: FuzzyTime;
  title?: string;
  note?: string;
  media: SharedMedia[];
}

export interface SharedExperience {
  title: string;
  time?: FuzzyTime;
  voices: { author: string; text: string }[];
  visits: SharedVisit[];
  orderConfirmed?: boolean;
}

export interface ShareManifest {
  schema: 1;
  title?: string;
  message?: string;
  /** 例如「小 A 和小 B」；仅当两个人选择署名。 */
  from?: string;
  createdAt: ISODateTime;
  expiresAt?: ISODateTime;
  experiences: SharedExperience[];
  /** 不随经历一起分享的零散照片（来自相册或单张分享）。 */
  loose: { place?: SharedPlace; media: SharedMedia }[];
}

/** shares/<id>/meta.json —— 明文，仅供过期清理脚本与访客页判断是否过期。 */
export interface ShareMeta {
  schema: 1;
  expiresAt?: ISODateTime;
}

/* ───────────────────────────── 工具 ───────────────────────────── */

export function emptyIndex(now: ISODateTime, names: [string, string] = ['小 A', '小 B']): AtlasIndex {
  return {
    schema: 1,
    rev: 0,
    updatedAt: now,
    couple: {
      people: {
        a: { id: 'a', name: names[0] },
        b: { id: 'b', name: names[1] },
      },
      updatedAt: now,
    },
    places: {},
    experiences: {},
    visits: {},
    media: {},
    voices: {},
    wishes: {},
    albums: {},
    reviews: {},
    shares: {},
    deleted: {},
  };
}
