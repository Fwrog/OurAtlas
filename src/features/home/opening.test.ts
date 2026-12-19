import { describe, expect, it } from 'vitest';
import { FADE_MS, OPENING, isUnlockedNow, markOpened, openingMode, registerUnlockedCheck } from './opening';

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

describe('拆信动画只播一次', () => {
  it('同一会话第一次完整播放，之后只淡出', () => {
    const store = memory();
    expect(openingMode(store, { reducedMotion: false, unlocked: false })).toBe('full');
    markOpened(store);
    expect(openingMode(store, { reducedMotion: false, unlocked: false })).toBe('fade');
  });

  it('换一个会话（新的 sessionStorage）又能完整播放一次', () => {
    const first = memory();
    markOpened(first);
    expect(openingMode(memory(), { reducedMotion: false, unlocked: false })).toBe('full');
  });

  it('减少动态效果时不播', () => {
    expect(openingMode(memory(), { reducedMotion: true, unlocked: false })).toBe('fade');
  });

  it('已经解锁的人直接淡入地图', () => {
    expect(openingMode(memory(), { reducedMotion: false, unlocked: true })).toBe('fade');
  });

  it('存储不可用时照常播放，也不报错', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(openingMode(broken, { reducedMotion: false, unlocked: false })).toBe('full');
    expect(() => markOpened(broken)).not.toThrow();
    expect(openingMode(null, { reducedMotion: false, unlocked: false })).toBe('full');
  });

  it('时间线按顺序推进，淡出比完整拆信短得多', () => {
    expect(OPENING.turn).toBeLessThan(OPENING.flap);
    expect(OPENING.flap).toBeLessThan(OPENING.letter);
    expect(OPENING.letter).toBeLessThan(OPENING.exit);
    expect(OPENING.exit).toBeLessThan(OPENING.done);
    expect(FADE_MS).toBeLessThan(OPENING.done / 4);
  });
});

describe('isUnlockedNow', () => {
  it('没人登记过（Gate 还没载入）时当作没解开；登记以后每次都问一遍此刻的状态', () => {
    expect(isUnlockedNow()).toBe(false);
    let phase = 'locked';
    registerUnlockedCheck(() => phase === 'unlocked');
    expect(isUnlockedNow()).toBe(false);
    phase = 'unlocked';
    expect(isUnlockedNow()).toBe(true);
  });
});
