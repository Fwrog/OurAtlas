// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { FuzzyDateText } from './FuzzyDateText';
import { FuzzyTimeText } from './FuzzyTimeText';
import { cleanup, render } from './testRender';

afterEach(cleanup);

// happy-dom 换掉了全局 URL，这里直接拿字符串路径。
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'FuzzyDateText.module.css'), 'utf8');

describe('FuzzyDateText / FuzzyTimeText', () => {
  it('没有时间就写「时间待补」，不拿今天补上', () => {
    expect(render(<FuzzyDateText />).container.textContent).toBe('时间待补');
    expect(render(<FuzzyTimeText time={{}} />).container.textContent).toBe('时间待补');
    expect(render(<FuzzyTimeText emptyText="还没写时间" />).container.textContent).toBe('还没写时间');
  });

  it('「时间待补」用次要墨：它会落在邮册、海和酒红浅底上，淡墨在那里不达标', () => {
    const rule = /\.unknown\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const color = /color:\s*var\((--[\w-]+)\)/.exec(rule)?.[1];
    expect(color).toBeDefined();
    expect(['--ink-faint', '--text-tertiary']).not.toContain(color);
  });
});
