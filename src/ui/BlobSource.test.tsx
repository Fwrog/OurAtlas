// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlobSourceProvider, useBlobUrl } from './BlobSource';
import type { BlobLike, BlobSource } from './BlobSource';
import { cleanup, click, render, settle } from './testRender';

afterEach(cleanup);

function Probe({ blob }: { blob?: BlobLike | null }) {
  const { url, error, retry } = useBlobUrl(blob);
  return (
    <div>
      <output data-url={url ?? ''} data-error={error ?? ''} />
      <button type="button" onClick={retry}>
        retry
      </button>
    </div>
  );
}

const state = (root: ParentNode) => {
  const out = root.querySelector('output')!;
  return { url: out.dataset.url, error: out.dataset.error };
};

describe('useBlobUrl', () => {
  it('通过 Provider 换解密来源（分享页）', async () => {
    const getUrl = vi.fn<BlobSource['getUrl']>(async (ref) => `blob:share/${ref.id}`);
    const { container } = render(
      <BlobSourceProvider value={{ getUrl }}>
        <Probe blob={{ id: 'p1', mime: 'image/webp' }} />
      </BlobSourceProvider>,
    );
    await settle();
    expect(getUrl).toHaveBeenCalledWith({ id: 'p1', mime: 'image/webp' });
    expect(state(container)).toEqual({ url: 'blob:share/p1', error: '' });
  });

  it('没有文件时什么也不做', async () => {
    const getUrl = vi.fn<BlobSource['getUrl']>(async () => 'blob:x');
    const { container } = render(
      <BlobSourceProvider value={{ getUrl }}>
        <Probe />
      </BlobSourceProvider>,
    );
    await settle();
    expect(getUrl).not.toHaveBeenCalled();
    expect(state(container).url).toBe('');
  });

  it('解不开时给出提供方的说明', async () => {
    const getUrl = vi.fn<BlobSource['getUrl']>(async () => {
      throw new Error('这张照片在分享包里找不到。');
    });
    const { container } = render(
      <BlobSourceProvider value={{ getUrl }}>
        <Probe blob={{ id: 'gone', mime: 'image/webp' }} />
      </BlobSourceProvider>,
    );
    await settle();
    expect(state(container)).toEqual({ url: '', error: '这张照片在分享包里找不到。' });
  });

  it('图片加载失败时重取一次，同一个地址不反复重取', async () => {
    let n = 0;
    const getUrl = vi.fn<BlobSource['getUrl']>(async (ref) => `blob:share/${ref.id}/${++n}`);
    const { container } = render(
      <BlobSourceProvider value={{ getUrl }}>
        <Probe blob={{ id: 'p1', mime: 'image/webp' }} />
      </BlobSourceProvider>,
    );
    await settle();
    expect(state(container).url).toBe('blob:share/p1/1');

    click(container.querySelector('button'));
    await settle();
    expect(getUrl).toHaveBeenCalledTimes(2);
    expect(state(container).url).toBe('blob:share/p1/2');

    click(container.querySelector('button'));
    await settle();
    expect(getUrl).toHaveBeenCalledTimes(3);

    // 第三个地址再失败：同一个地址只重取一次
    click(container.querySelector('button'));
    click(container.querySelector('button'));
    await settle();
    expect(getUrl).toHaveBeenCalledTimes(4);
  });

  it('换了文件后不再显示上一张的地址', async () => {
    const resolvers = new Map<string, (url: string) => void>();
    const getUrl = vi.fn<BlobSource['getUrl']>((ref) => new Promise((resolve) => resolvers.set(ref.id, resolve)));
    function Switcher() {
      const [id, setId] = useState('p1');
      return (
        <BlobSourceProvider value={{ getUrl }}>
          <Probe blob={{ id, mime: 'image/webp' }} />
          <button type="button" onClick={() => setId('p2')}>
            next
          </button>
        </BlobSourceProvider>
      );
    }
    const { container } = render(<Switcher />);
    resolvers.get('p1')?.('blob:share/p1');
    await settle();
    expect(state(container).url).toBe('blob:share/p1');

    click(container.querySelectorAll('button')[1]);
    expect(state(container).url).toBe('');
    resolvers.get('p2')?.('blob:share/p2');
    await settle();
    expect(state(container).url).toBe('blob:share/p2');
  });
});
