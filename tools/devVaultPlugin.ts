import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { normalizePath, type Plugin } from 'vite';
import { commitLocal, listLocal, readLocal } from '../src/storage/localFiles.ts';
import { isStorePath } from '../src/storage/paths.ts';
import { ConflictError, type Area, type ExpectedVault, type FileChange } from '../src/storage/types.ts';

/**
 * 仅用于本机开发。每个区域一次 PUT，使用 multipart 以免大视频再转一遍 base64。
 * dataRoot：vault/ 与 shares/ 所在目录，缺省为项目根目录；演示模式用 .demo/，不碰真实的库。
 */
export function devVaultPlugin({ dataRoot }: { dataRoot?: string } = {}): Plugin {
  return {
    name: 'ouratlas-dev-vault',
    apply: 'serve',
    config(config) {
      // 根目录 media/ 是用户原件，src/media/ 是程序。仅禁止前者，保留 Vite 默认拒绝项。
      const root = normalizePath(resolve(config.root ?? process.cwd()));
      const media = root + '/media/**';
      const hidden = [media, '**/.secrets/**', '**/.claude/**', '**/.ouratlas.lock/**', '*.local'];
      const data = normalizePath(resolve(root, dataRoot ?? '.'));
      return {
        server: {
          fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', ...hidden] },
          watch: { ignored: [...hidden, data + '/vault/**', data + '/shares/**', root + '/.demo/**'] },
        },
      };
    },
    configureServer(server) {
      const root = resolve(server.config.root, dataRoot ?? '.');
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        const match = /^\/(__dev\/fs\/)?(vault|shares)(?:\/(.*))?$/.exec(url);
        if (!match) return next();
        const [, admin, areaName, path] = match;
        const area = areaName as Area;
        const directory = join(root, area);
        const fail = (code: number) => { res.statusCode = code; res.end(); };
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        try {
          if (!admin) {
            if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405);
            if (!path || !isStorePath(area, path)) return fail(404);
            const data = await readLocal(directory, area, path);
            if (data === null) return fail(404);
            res.setHeader('Content-Type', path.endsWith('.json') ? 'application/json' : 'application/octet-stream');
            res.end(data);
            return;
          }
          const host = req.headers.host ?? '';
          if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)
            || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) return fail(403);
          if (path) return fail(404);
          if (req.method === 'GET') {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(await listLocal(directory, area)));
            return;
          }
          if (req.method !== 'PUT') return fail(405);
          const origin = req.headers.origin;
          if (origin !== 'http://' + host && origin !== 'https://' + host) return fail(403);
          const type = req.headers['content-type'] ?? '';
          if (!type.startsWith('multipart/form-data;')) return fail(415);
          const body = new Response(Readable.toWeb(req) as ReadableStream, { headers: { 'Content-Type': type } });
          const changes: FileChange[] = [];
          const expected: ExpectedVault = {};
          for (const [name, value] of await body.formData()) {
            const compare = name.startsWith('?');
            const path = compare ? name.slice(1) : name;
            if (!isStorePath(area, path) || (typeof value === 'string' && value !== 'absent')) return fail(400);
            const data = typeof value === 'string' ? null : new Uint8Array(await value.arrayBuffer());
            if (compare) expected[path] = data;
            else changes.push({ area, path, data });
          }
          if (area === 'vault' && changes.some(file => !file.data ||
            (['vault.json', 'index.enc'].includes(file.path) && !(file.path in expected)))) return fail(400);
          await commitLocal(directory, area, changes, expected);
          res.statusCode = 204;
          res.end();
        } catch (error) {
          fail(error instanceof ConflictError ? 409 : 500);
        }
      });
    },
  };
}
