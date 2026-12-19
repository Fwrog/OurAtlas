/**
 * 口令强度检查与口令生成。
 *
 * 仓库可能是公开的：任何人都能下载密文离线猜口令，所以口令是整个方案里最薄弱的一环。
 * 这里的检查是保守的估计，不是精确的熵计算——宁可多拦一些，也不放过「woaini5201314」这类口令。
 */
import { normalizePassphrase } from './keyslot';
import { randomIndex } from './random';
import { WORDS } from './wordlist';

export interface PassphraseStrength {
  /** 0 = 一猜就中；1、2 = 还不够；3 = 可以用；4 = 很强。 */
  score: 0 | 1 | 2 | 3 | 4;
  /** 是否允许用作口令（等价于 score ≥ 3）。 */
  ok: boolean;
  /** 给用户看的一句话：哪里不够、怎么改。 */
  hint: string;
}

/** 至少这么多个字符…… */
const MIN_CHARS = 14;
/** ……或者至少这么多个不同的词。 */
const MIN_WORDS = 4;
/** 去掉常见组合、顺序字符、重复字符之后，至少还要剩下这么多「有效字符」。 */
const MIN_UNITS = 12;
/** 有效字符达到这个数算「很强」。 */
const STRONG_UNITS = 20;
/** 只分析开头这么多个字符，防止超长输入拖慢界面（周期检测是平方复杂度）。 */
const MAX_ANALYSED = 512;

/**
 * 常见弱口令与常见片段（小写、不含空白）。
 * 整个口令就是其中之一时直接判 0 分；出现在口令里时，整段只算 1 个有效字符。
 * 情侣口令里最常见的那些（woaini、520、1314……）都在这里。
 */
export const WEAK_FRAGMENTS: readonly string[] = [
  // 通用弱口令
  'password', 'passwd', 'passw0rd', 'p@ssword', 'p@ssw0rd', 'pass', 'admin', 'administrator', 'root', 'guest', 'user',
  'login', 'test', 'welcome', 'letmein', 'hello', 'secret', 'trustno1', 'whatever', 'freedom', 'master', 'shadow',
  'monkey', 'dragon', 'sunshine', 'princess', 'prince', 'superman', 'batman', 'football', 'baseball', 'soccer',
  'starwars', 'pokemon', 'naruto', 'michael', 'jordan', 'jennifer', 'jessica', 'ashley', 'daniel', 'computer',
  'internet', 'google', 'github', 'apple', 'iphone', 'android', 'samsung', 'huawei', 'wechat', 'taobao', 'alipay',
  'zhifubao', 'tencent', 'baidu', 'qq',
  // 键盘与字母的短序列（四个以上连着的由顺序检测负责）
  'abc', 'abc123', 'a1b2c3', 'qwe', 'asd', 'zxc', 'qaz', 'wsx', '1qaz', '2wsx', '123', '321',
  // 表白
  'iloveyou', 'iloveu', 'loveyou', 'love', 'lover', 'forever', 'baby', 'honey', 'darling', 'sweet', 'angel',
  'woaini', 'wobuaini', 'woxiangni', 'woxihuanni', 'nihao', 'mima', 'wodemima', 'baobei', 'baobao', 'laopo',
  'laogong', 'qinaide', 'aiqing', 'yongyuan', 'yibeizi', 'yishengyishi', 'zaiyiqi', 'shengrikuaile', 'women',
  // 数字谐音与常见数字
  '520', '521', '1314', '5201314', '1314520', '5211314', '52013', '201314', '131420', '3344', '334420', '7758',
  '7758258', '584520', '5845201314', '5920', '59420', '1414', '8023', '2333', '9527', '10086', '10010', '110', '119',
  '911', '314159', '147258', '258369', '147258369', '159357', '123123', '123321', '112233', '121212',
  // 这个应用自己的名字
  'ouratlas', 'atlas', 'shikongqingshu',
  // 中文
  '我爱你', '爱你', '密码', '一生一世', '永远', '在一起', '宝贝', '亲爱的', '老婆', '老公', '时空情书',
];

/** 顺序字符：字母表、数字、键盘的行与斜列。正着反着连续出现四个以上就算一段顺序。 */
const SEQUENCES: readonly string[] = [
  'abcdefghijklmnopqrstuvwxyz',
  '01234567890',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
  'qazwsxedcrfvtgbyhnujmikolp',
  '1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol0p',
  '1q2w3e4r5t6y7u8i9o0p',
  'q1w2e3r4t5y6u7i8o9p0',
  'a1b2c3d4e5f6g7h8i9j0',
  '!@#$%^&*()',
];
const SEQUENCES_BOTH: readonly string[] = SEQUENCES.flatMap((s) => [s, Array.from(s).reverse().join('')]);
const MIN_SEQUENCE = 4;
const MIN_REPEAT = 3;

// 从当前位置开始匹配（sticky）。
const DATE_8 = /(?:19|20)\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])/y; // 20210520
const DATE_6 = /\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])/y; // 210520
const PHONE = /1[3-9]\d{9}/y; // 大陆手机号
const YEAR = /(?:19|20)\d\d/y;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const WORD_SEPARATORS = /[\s\-_.,;:|/+、。·]+/u;

type FragmentIndex = Map<string, string[]>;

function indexFragments(fragments: Iterable<string>): FragmentIndex {
  const index: FragmentIndex = new Map();
  for (const fragment of fragments) {
    const first = Array.from(fragment)[0];
    if (first === undefined) continue;
    const bucket = index.get(first);
    if (bucket) bucket.push(fragment);
    else index.set(first, [fragment]);
  }
  // 长的优先：「5201314」应当整段匹配，而不是只匹配开头的「520」。
  for (const bucket of index.values()) bucket.sort((a, b) => b.length - a.length);
  return index;
}

const BUILTIN_FRAGMENTS = indexFragments(WEAK_FRAGMENTS);
const BUILTIN_SET: ReadonlySet<string> = new Set(WEAK_FRAGMENTS);

/** 汉字、假名、谚文等：字符集大得多，一个字按两个有效字符算。 */
function weightOf(ch: string): number {
  return (ch.codePointAt(0) ?? 0) >= 0x2e80 ? 2 : 1;
}

interface Scan {
  /** 估计的有效字符数 */
  units: number;
  /** 碰到的第一个常见片段 */
  common?: string;
  sequence: boolean;
  repeat: boolean;
  /** 日期、年份或手机号 */
  date: boolean;
  /** 没有落入任何模式的字符数 */
  plain: number;
}

/** 从 chars[i] 起，沿某条顺序串能连着走多远。 */
function sequenceRun(chars: readonly string[], i: number): number {
  const first = chars[i]!;
  let best = 1;
  for (const seq of SEQUENCES_BOTH) {
    for (let at = seq.indexOf(first); at !== -1; at = seq.indexOf(first, at + 1)) {
      let k = 1;
      while (i + k < chars.length && at + k < seq.length && chars[i + k] === seq[at + k]) k++;
      if (k > best) best = k;
    }
  }
  return best;
}

function scan(chars: readonly string[], fragments: readonly FragmentIndex[]): Scan {
  const text = chars.join('');
  // offsets[i] = 第 i 个字符在 text 里的 UTF-16 下标（有代理对时两者不同）。
  const offsets: number[] = [];
  let offset = 0;
  for (const ch of chars) {
    offsets.push(offset);
    offset += ch.length;
  }

  const result: Scan = { units: 0, sequence: false, repeat: false, date: false, plain: 0 };
  const seenSymbols = new Set<string>();
  const matchAt = (re: RegExp, i: number): number => {
    re.lastIndex = offsets[i]!;
    const m = re.exec(text);
    return m ? m[0].length : 0;
  };

  let i = 0;
  while (i < chars.length) {
    const ch = chars[i]!;

    // 1. 常见片段：整段只算 1。
    let fragment: string | undefined;
    for (const index of fragments) {
      const hit = index.get(ch)?.find((f) => text.startsWith(f, offsets[i]!));
      if (hit && (!fragment || hit.length > fragment.length)) fragment = hit;
    }
    // 顺序与重复：与片段比谁盖得更长。
    const seq = sequenceRun(chars, i);
    let rep = 1;
    while (i + rep < chars.length && chars[i + rep] === ch) rep++;
    const fragmentLen = fragment ? Array.from(fragment).length : 0;

    if (seq >= MIN_SEQUENCE && seq >= fragmentLen && seq >= rep) {
      // 2. 顺序字符：知道开头和方向就知道全部，算 2。
      result.units += 2;
      result.sequence = true;
      i += seq;
      continue;
    }
    if (rep >= MIN_REPEAT && rep >= fragmentLen) {
      // 3. 同一个字符连着出现：算 1。
      result.units += 1;
      result.repeat = true;
      i += rep;
      continue;
    }
    if (fragment) {
      result.units += 1;
      result.common ??= fragment;
      i += fragmentLen;
      continue;
    }

    // 4. 日期与手机号：数字位数多，但可能的取值很少。
    const phone = matchAt(PHONE, i);
    if (phone) {
      result.units += 3;
      result.date = true;
      i += phone;
      continue;
    }
    const date = matchAt(DATE_8, i) || matchAt(DATE_6, i);
    if (date) {
      result.units += 2;
      result.date = true;
      i += date;
      continue;
    }
    const year = matchAt(YEAR, i);
    if (year) {
      result.units += 1;
      result.date = true;
      i += year;
      continue;
    }

    // 5. 普通字符。同一个符号（比如词之间的 -）只有第一次算数。
    if (LETTER_OR_DIGIT.test(ch)) {
      const w = weightOf(ch);
      result.units += w;
      result.plain += w;
    } else if (!seenSymbols.has(ch)) {
      seenSymbols.add(ch);
      result.units += 1;
      result.plain += 1;
    }
    i += 1;
  }
  return result;
}

/** 最短的重复周期（「abcabcabc」是 3）；不是整段重复时返回 0。 */
function periodOf(chars: readonly string[]): number {
  const n = chars.length;
  for (let p = 1; p * 2 <= n; p++) {
    let periodic = true;
    for (let i = 0; i + p < n; i++) {
      if (chars[i] !== chars[i + p]) {
        periodic = false;
        break;
      }
    }
    if (periodic) return p;
  }
  return 0;
}

function result(score: PassphraseStrength['score'], hint: string): PassphraseStrength {
  return { score, ok: score >= 3, hint };
}

const HINT_LENGTH = `再长一点：至少 ${MIN_CHARS} 个字符，或 ${MIN_WORDS} 个以上的词`;
const HINT_WORDS = '换成几个不相关的词';

/**
 * 评估一个口令。
 *
 * 通过（ok）的条件：
 *  1. 至少 14 个字符，或至少 4 个不同的词（用空格、-、_ 等隔开，每个词至少 2 个字符）；
 *  2. 不是常见弱口令，也不是由常见片段、顺序字符、重复字符、日期和手机号拼出来的；
 *  3. 不是纯数字。
 *
 * `extraWeak` 可以传入这两个人自己的名字、昵称等，它们会被当作常见片段对待。
 */
export function passphraseStrength(p: string, extraWeak: readonly string[] = []): PassphraseStrength {
  const normalized = normalizePassphrase(p);
  if (normalized.length === 0) {
    return result(0, `写一个只有你们知道的口令：至少 ${MIN_CHARS} 个字符，或 ${MIN_WORDS} 个以上的词`);
  }

  const length = Array.from(normalized).length;
  const lower = normalized.toLowerCase();
  const words = new Set(lower.split(WORD_SEPARATORS).filter((w) => Array.from(w).length >= 2));
  const lengthOk = length >= MIN_CHARS || words.size >= MIN_WORDS;

  // 去掉空白再分析，这样「wo ai ni」和「woaini」是一回事。
  const compact = lower.replace(/\s+/gu, '');
  const chars = Array.from(compact).slice(0, MAX_ANALYSED);

  const extra = extraWeak
    .map((w) => normalizePassphrase(w).toLowerCase().replace(/\s+/gu, ''))
    .filter((w) => Array.from(w).length >= 2);
  const fragments = extra.length > 0 ? [BUILTIN_FRAGMENTS, indexFragments(extra)] : [BUILTIN_FRAGMENTS];

  const scanned = scan(chars, fragments);
  let units = scanned.units;
  let repeat = scanned.repeat;

  // 整段是同一小段的重复：只有那一小段算数。
  const period = periodOf(chars);
  if (period > 0) {
    const once = scan(chars.slice(0, period), fragments).units + 1;
    if (once < units) {
      units = once;
      repeat = true;
    }
  }
  // 翻来覆去只有几个字符：有效字符不超过「不同字符数」的三倍。
  let distinct = 0;
  for (const ch of new Set(chars)) distinct += weightOf(ch);
  const fewDistinct = distinct * 3 < units;
  if (fewDistinct) units = distinct * 3;

  const allDigits = /^\p{N}+$/u.test(compact.replace(/[\p{P}\p{S}]/gu, ''));
  const exactWeak = BUILTIN_SET.has(compact) || extra.includes(compact) || scanned.plain === 0;

  if (lengthOk && units >= MIN_UNITS && !allDigits && !exactWeak) {
    if (units >= STRONG_UNITS || (words.size >= 5 && units >= 16)) return result(4, '这个口令够强了');
    return result(3, '可以用了。再加一个词会更难猜');
  }

  let score: 0 | 1 | 2 = exactWeak || units <= 4 ? 0 : units <= 8 ? 1 : 2;
  if (allDigits && score > 1) score = 1;

  if (allDigits) {
    return result(score, `别只用数字。生日、纪念日和手机号最容易被猜到，${HINT_WORDS}`);
  }
  if (exactWeak && !scanned.sequence && !scanned.repeat && !scanned.date) {
    return result(score, '这个口令太常见，很容易被猜到。换一个只有你们知道的');
  }
  if (units < MIN_UNITS) {
    if (scanned.common !== undefined) {
      return result(score, `「${scanned.common}」这样的组合太常见，很容易被猜到。${HINT_WORDS}`);
    }
    if (scanned.sequence) {
      return result(score, `键盘上或顺序相连的字符（比如 qwerty、123456）很容易被猜到。${HINT_WORDS}`);
    }
    if (repeat || fewDistinct) {
      return result(score, `重复的字符不算数。${HINT_WORDS}`);
    }
    if (scanned.date) {
      return result(score, '日期和手机号很容易被猜到。再加几个不相关的词');
    }
    if (lengthOk) {
      return result(score, '这个口令还是太容易猜。换成更长的词，或者再加几个词');
    }
  }
  return result(score, HINT_LENGTH);
}

/** generatePassphrase 接受的词数范围。少于 4 个词的口令过不了强度检查。 */
const MIN_GENERATED_WORDS = 4;
const MAX_GENERATED_WORDS = 12;

/**
 * 随机生成一个口令：从内置的汉语拼音词表里独立、均匀地取词，用 - 连接，
 * 例如 `yueliang-haibian-chuntian-xiaomao-huoche`。
 *
 * 取词用拒绝采样（见 randomIndex），每个词被取到的概率严格相等。
 * 熵的大小见 wordlist.ts 顶部的说明：默认 5 个词约 55.7 位。
 */
export function generatePassphrase(words = 5): string {
  if (!Number.isInteger(words) || words < MIN_GENERATED_WORDS || words > MAX_GENERATED_WORDS) {
    throw new RangeError(`词数必须是 ${MIN_GENERATED_WORDS} 到 ${MAX_GENERATED_WORDS} 之间的整数`);
  }
  const picked: string[] = [];
  for (let i = 0; i < words; i++) picked.push(WORDS[randomIndex(WORDS.length)]!);
  return picked.join('-');
}
