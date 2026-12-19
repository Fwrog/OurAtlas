// @vitest-environment happy-dom
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Chip } from './Chips';
import { cleanup, click, render } from './testRender';

afterEach(cleanup);

function chip(props: { selected: boolean; icon?: ReactNode; onChange?: (next: boolean) => void }) {
  const { container } = render(<Chip {...props}>夏天</Chip>);
  return container.querySelector('button')!;
}

describe('Chip', () => {
  it('选中时前面带一个勾，不只靠颜色', () => {
    const on = chip({ selected: true });
    expect(on.getAttribute('aria-pressed')).toBe('true');
    expect(on.querySelector('[aria-hidden="true"] svg')).not.toBeNull();

    const off = chip({ selected: false });
    expect(off.getAttribute('aria-pressed')).toBe('false');
    expect(off.querySelector('svg')).toBeNull();
  });

  it('自带图标的签：没选中时显示原图标，选中时换成勾', () => {
    const icon = <i data-testid="pin" />;
    const off = chip({ selected: false, icon });
    expect(off.querySelector('[data-testid="pin"]')).not.toBeNull();

    const on = chip({ selected: true, icon });
    expect(on.querySelector('[data-testid="pin"]')).toBeNull();
    expect(on.querySelector('svg')).not.toBeNull();
  });

  it('点一下传出切换后的状态', () => {
    const onChange = vi.fn();
    click(chip({ selected: false, onChange }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
