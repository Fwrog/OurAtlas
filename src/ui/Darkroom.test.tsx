// @vitest-environment happy-dom
import { useState } from 'react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlobSourceProvider } from './BlobSource';
import type { BlobSource } from './BlobSource';
import { Darkroom } from './Darkroom';
import type { DarkroomItem } from './Darkroom';
import { cleanup, click, press, render, settle } from './testRender';

afterEach(cleanup);

const photo = (id: string): DarkroomItem => ({
  id,
  kind: 'photo',
  view: { id: `${id}-view`, mime: 'image/webp' },
  thumb: { id: `${id}-thumb`, mime: 'image/webp' },
  width: 4000,
  height: 3000,
});
const items = [photo('a'), photo('b'), photo('c')];

function setup(start = 1, extra: Partial<ComponentProps<typeof Darkroom>> = {}, list: DarkroomItem[] = items) {
  const onIndexChange = vi.fn();
  const onClose = vi.fn();
  const getUrl = vi.fn<BlobSource['getUrl']>(async (ref) => `blob:test/${ref.id}`);
  const source: BlobSource = { getUrl };
  function Harness() {
    const [index, setIndex] = useState(start);
    return (
      <BlobSourceProvider value={source}>
        <Darkroom
          items={list}
          index={index}
          onIndexChange={(next) => {
            onIndexChange(next);
            setIndex(next);
          }}
          onClose={onClose}
          {...extra}
        />
      </BlobSourceProvider>
    );
  }
  render(<Harness />);
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  return { dialog, onIndexChange, onClose, getUrl };
}

describe('Darkroom', () => {
  it('打开时是模态对话框，焦点在里面，写着第几张', () => {
    const { dialog } = setup();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe('看照片');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(dialog.textContent).toContain('2 / 3');
    // 界面默认隐藏
    expect(dialog.dataset.chromeVisible).toBe('false');
  });

  it('Esc 关闭', () => {
    const { dialog, onClose } = setup();
    press(dialog, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('←/→ 切换上一张、下一张，到头了不再动', () => {
    const { dialog, onIndexChange } = setup(1);
    press(dialog, 'ArrowRight');
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
    expect(dialog.textContent).toContain('3 / 3');

    press(dialog, 'ArrowRight');
    expect(onIndexChange).toHaveBeenCalledTimes(1);

    press(dialog, 'ArrowLeft');
    press(dialog, 'ArrowLeft');
    expect(onIndexChange).toHaveBeenLastCalledWith(0);
    press(dialog, 'ArrowLeft');
    expect(onIndexChange).toHaveBeenCalledTimes(3);
  });

  it('两侧有可见的上一张、下一张按钮', () => {
    const { dialog, onIndexChange } = setup(0);
    expect(dialog.querySelector('[aria-label="上一张"]')).toBeNull();
    click(dialog.querySelector('[aria-label="下一张"]'));
    expect(onIndexChange).toHaveBeenLastCalledWith(1);
    click(dialog.querySelector('[aria-label="上一张"]'));
    expect(onIndexChange).toHaveBeenLastCalledWith(0);
  });

  it('× 关闭', () => {
    const { dialog, onClose } = setup();
    click(dialog.querySelector('[aria-label="关闭"]'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('在输入框里按方向键不换照片', () => {
    const { dialog, onIndexChange } = setup(1, { menu: <input aria-label="说明" /> });
    const input = dialog.querySelector('input')!;
    input.focus();
    press(input, 'ArrowRight');
    expect(onIndexChange).not.toHaveBeenCalled();
  });

  it('i 打开信息层；信息层开着时 Esc 先收起它', () => {
    const { dialog, onClose } = setup(1, { info: (item) => <p>同一次到访：{item.id}</p> });
    press(dialog, 'i');
    const panel = dialog.querySelector('[aria-label="这张照片的更多信息"]');
    expect(panel?.textContent).toContain('同一次到访：b');
    press(dialog, 'Escape');
    expect(dialog.querySelector('[aria-label="这张照片的更多信息"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    press(dialog, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('右上角有「照片信息」按钮，点了打开、再点收起；没有 info 时不出现', () => {
    const { dialog } = setup(1, { info: (item) => <p>同一次到访：{item.id}</p> });
    const button = dialog.querySelector<HTMLElement>('button[aria-label="照片信息"]')!;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    click(button);
    expect(dialog.querySelector('[aria-label="这张照片的更多信息"]')?.textContent).toContain('同一次到访：b');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    click(button);
    expect(dialog.querySelector('[aria-label="这张照片的更多信息"]')).toBeNull();
    cleanup();
    const plain = setup(1);
    expect(plain.dialog.querySelector('button[aria-label="照片信息"]')).toBeNull();
  });

  it('照片很多时胶片条只摆当前这张前后各 40 张，序号仍按全组算', () => {
    const many = Array.from({ length: 500 }, (_, i) => photo(`p${i}`));
    const { dialog } = setup(250, { filmstrip: true }, many);
    const thumbs = [...dialog.querySelectorAll<HTMLElement>('[role="group"] button')];
    expect(thumbs).toHaveLength(81);
    expect(thumbs[0]!.getAttribute('aria-label')).toBe('第 211 张');
    expect(thumbs.at(-1)!.getAttribute('aria-label')).toBe('第 291 张');
    expect(dialog.querySelector('[role="group"] [aria-current="true"]')?.getAttribute('aria-label')).toBe('第 251 张');
  });

  it('说明层按当前这张生成', () => {
    const { dialog } = setup(0, { caption: (item, i) => <span>说明 {item.id} {i}</span> });
    expect(dialog.textContent).toContain('说明 a 0');
    press(dialog, 'ArrowRight');
    expect(dialog.textContent).toContain('说明 b 1');
  });

  it('当前照片带上共享元素过渡名', async () => {
    const { dialog } = setup(1);
    await settle();
    const current = dialog.querySelector('[data-current] img') as HTMLImageElement | null;
    expect(current?.getAttribute('src')).toBe('blob:test/b-view');
    expect(current?.style.viewTransitionName).toBe('m-b');
  });

  it('视频先显示封面，点了才解密和播放，不循环', async () => {
    const video: DarkroomItem = {
      id: 'v',
      kind: 'video',
      view: { id: 'v-play', mime: 'video/mp4' },
      poster: { id: 'v-poster', mime: 'image/webp' },
      width: 1920,
      height: 1080,
    };
    const { dialog, getUrl } = setup(0, {}, [video]);
    await settle();
    expect(getUrl.mock.calls.map(([ref]) => ref.id)).toEqual(['v-poster']);
    expect(dialog.querySelector('video')).toBeNull();

    click(dialog.querySelector('[aria-label="播放这段视频"]'));
    await settle();
    expect(getUrl.mock.calls.map(([ref]) => ref.id)).toContain('v-play');
    const el = dialog.querySelector('video');
    expect(el?.getAttribute('src')).toBe('blob:test/v-play');
    expect(el?.hasAttribute('controls')).toBe(true);
    expect(el?.hasAttribute('loop')).toBe(false);
  });

  it('没有照片时也能关掉', () => {
    const { dialog, onClose } = setup(0, {}, []);
    expect(dialog.textContent).toContain('这里没有可以看的照片');
    click(dialog.querySelector('[aria-label="关闭"]'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
