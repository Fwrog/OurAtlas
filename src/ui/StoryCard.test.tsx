// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { StoryCard } from './StoryCard';
import { cleanup, render } from './testRender';

afterEach(cleanup);

const card = { id: 'e1', title: '第一次看海', places: [{ id: 'p1', name: '北戴河' }], voices: [], variant: 'text' as const };

describe('StoryCard', () => {
  it('标题默认是 h3，可以按所在位置改层级', () => {
    const { container } = render(<StoryCard {...card} />);
    expect(container.querySelector('h3')?.textContent).toContain('第一次看海');
    cleanup();
    const nested = render(<StoryCard {...card} headingLevel={4} />);
    expect(nested.container.querySelector('h3')).toBeNull();
    expect(nested.container.querySelector('h4')?.textContent).toContain('第一次看海');
  });
});
