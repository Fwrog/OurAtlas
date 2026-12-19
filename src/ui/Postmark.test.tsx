// @vitest-environment happy-dom
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { formatFuzzyDate } from '@/model/fuzzyDate';
import { Postmark, postmarkPlacementTilt } from './Postmark';
import styles from './Postmark.module.css';
import { cleanup, render } from './testRender';

afterEach(cleanup);

const svgOf = (node: ReactNode) => render(node).container.querySelector('svg') as SVGSVGElement;

describe('Postmark commemorative', () => {
  const date = { value: '2019-05-20' };

  it('纪念戳：外圈一道波纹带，上弧印名称，下弧印年份', () => {
    const svg = svgOf(<Postmark variant="commemorative" date={date} label="在一起" size={96} />);
    expect(svg.getAttribute('data-variant')).toBe('commemorative');
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe(`重要时刻：在一起，${formatFuzzyDate(date)}`);
    expect(svg.getAttribute('viewBox')).not.toBe('0 0 100 100');
    expect(svg.querySelector('[data-part="wave"]')).not.toBeNull();
    expect(svg.querySelector('[data-part="label"]')?.textContent).toBe('在一起');
    expect(svg.querySelector('[data-part="year"] textPath')?.textContent).toBe('2019');
    expect(svg.getAttribute('data-precision')).toBe('day');
  });

  it('名称最多印 8 个字：7–8 个字缩小字号印全，更长的截短', () => {
    const full = svgOf(<Postmark variant="commemorative" date={date} label="第一次一起去旅行" size={96} />);
    const fullLabel = full.querySelector('[data-part="label"]');
    expect(fullLabel?.textContent).toBe('第一次一起去旅行');
    expect(Number(fullLabel?.getAttribute('font-size'))).toBeLessThan(12);

    const svg = svgOf(<Postmark variant="commemorative" date={date} label="我们第一次一起去旅行" size={96} />);
    const text = svg.querySelector('[data-part="label"]')?.textContent ?? '';
    expect(Array.from(text)).toHaveLength(8);
    expect(text.endsWith('…')).toBe(true);
    // 读屏仍然念全名
    expect(svg.getAttribute('aria-label')).toContain('我们第一次一起去旅行');
  });

  it('地图上的小尺寸：保留波纹，不印弧上的名称', () => {
    const svg = svgOf(<Postmark variant="commemorative" date={date} label="在一起" size={38} />);
    expect(svg.querySelector('[data-part="wave"]')).not.toBeNull();
    expect(svg.querySelector('[data-part="label"]')).toBeNull();
  });

  it('纪念戳不叠戳', () => {
    const svg = svgOf(<Postmark variant="commemorative" date={date} label="在一起" count={4} size={96} />);
    expect(svg.hasAttribute('data-count')).toBe(false);
  });

  it('大约：波纹和戳印都换成浅墨', () => {
    const svg = svgOf(<Postmark variant="commemorative" date={{ value: '2019', approx: true }} label="在一起" size={96} />);
    expect(svg.getAttribute('data-approx')).toBe('true');
    expect(svg.getAttribute('data-precision')).toBe('year');
    // 年份精度：年份印在中间，下弧不再重复
    expect(svg.querySelector('[data-part="year"] textPath')).toBeNull();
    expect(svg.querySelector('[data-part="year"]')?.textContent).toBe('2019');
  });

  it('时间待补也能盖纪念戳', () => {
    const svg = svgOf(<Postmark variant="commemorative" label="在一起" size={96} />);
    expect(svg.getAttribute('aria-label')).toBe(`重要时刻：在一起，${formatFuzzyDate(undefined)}`);
  });

  it('decorative：读屏跳过', () => {
    const svg = svgOf(<Postmark variant="commemorative" date={date} label="在一起" decorative />);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.hasAttribute('role')).toBe(false);
    expect(svg.hasAttribute('aria-label')).toBe(false);
  });

  it('普通到访邮戳没有波纹', () => {
    const svg = svgOf(<Postmark date={date} label="外滩" size={96} />);
    expect(svg.getAttribute('data-variant')).toBe('visit');
    expect(svg.querySelector('[data-part="wave"]')).toBeNull();
  });
});

describe('Postmark 草稿戳', () => {
  it('正在放置：虚线转动，读屏念「正在放置」', () => {
    const svg = svgOf(<Postmark variant="draft" label="外滩" size={96} />);
    expect(svg.getAttribute('aria-label')).toBe('正在放置：外滩');
    expect(svg.querySelector('[data-ring="outer"]')?.classList.contains(styles.draftRing)).toBe(true);
  });

  it('讲到但没去过：同样的虚线草稿，但不转，也不和正在放置混在一起', () => {
    const svg = svgOf(<Postmark variant="mentioned" label="外滩" size={96} />);
    expect(svg.getAttribute('data-variant')).toBe('mentioned');
    expect(svg.getAttribute('aria-label')).toBe('讲到的地方：外滩');
    const ring = svg.querySelector('[data-ring="outer"]');
    expect(ring?.getAttribute('stroke-dasharray')).toBeTruthy();
    expect(ring?.classList.contains(styles.draftRing)).toBe(false);
    expect(svg.querySelector('[data-part="label"]')).toBeNull();
    expect(svg.hasAttribute('data-precision')).toBe(false);
  });
});

describe('postmarkPlacementTilt', () => {
  it('同一个种子永远同一个角度，限制在 ±12°', () => {
    for (const seed of ['a', 'visit-1', '2019-05-20', '在一起']) {
      const t = postmarkPlacementTilt(seed);
      expect(t).toBe(postmarkPlacementTilt(seed));
      expect(Math.abs(t)).toBeLessThanOrEqual(12);
    }
  });
});
