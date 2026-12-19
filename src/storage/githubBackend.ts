import { b64encode } from '../crypto/encoding';
import { assertCipherHeader } from '../crypto/cipher';
import type { GitHubConnection } from '../state/types';
import { checkBase, storePath } from './paths';
import { StaticBackend } from './staticBackend';
import { ConflictError, type Area, type ExpectedVault, type FileChange, type ReadOptions } from './types';

interface Ref { object: { sha: string } }
interface TreeEntry { path: string; size: number; type: string }

/** vault 位于主分支的 vault/；分享位于独立 shares 分支的根目录。 */
export class GitHubBackend extends StaticBackend {
  readonly kind = 'github';
  readonly writable = true;
  private readonly root: string;

  constructor(private readonly connection: GitHubConnection) {
    super();
    const { owner, repo, branch, token } = connection;
    if (!/^[\w-]+$/.test(owner) || !/^[\w.-]+$/.test(repo) || /^\.+$/.test(repo)
      || !branch || branch === 'shares' || branch.split('/').some(s => !/^[\w.-]+$/.test(s) || /^\.+$/.test(s))
      || !token.trim()) throw new Error('请检查 GitHub 用户名、仓库、主分支和访问令牌');
    this.root = 'https://api.github.com/repos/' + owner + '/' + repo;
  }

  private branch(area: Area) {
    return area === 'vault' ? this.connection.branch : 'shares';
  }

  private async request(path: string, method = 'GET', body?: unknown, raw = false) {
    const response = await fetch(this.root + path, {
      method, cache: 'no-store', redirect: 'error',
      headers: {
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        Authorization: 'Bearer ' + this.connection.token,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if ((response.status === 422 || response.status === 409) && method === 'PATCH') throw new ConflictError();
    if (!response.ok && !(response.status === 404 && method === 'GET')) {
      throw new Error(`GitHub 返回 ${response.status}，请检查仓库写入权限、令牌和文件大小`);
    }
    return response;
  }

  private async head(area: Area) {
    const response = await this.request('/git/ref/heads/' + this.branch(area));
    if (response.status === 404) {
      if (area === 'shares') return null;
      throw new Error('找不到主分支，请检查仓库、分支名和令牌权限');
    }
    return ((await response.json()) as Ref).object.sha;
  }

  private async readAt(area: Area, path: string, ref: string) {
    const full = storePath(area, path);
    const name = area === 'vault' ? full : path;
    const result = await this.request('/contents/' + name + '?ref=' + encodeURIComponent(ref), 'GET', undefined, true);
    return result.status === 404 ? null : new Uint8Array(await result.arrayBuffer());
  }

  override read(area: Area, path: string, opts?: ReadOptions) {
    return opts?.fresh ? this.readAt(area, path, this.branch(area)) : super.read(area, path, opts);
  }

  private async post(path: string, body: unknown): Promise<string> {
    return (await (await this.request('/git/' + path, 'POST', body)).json()).sha;
  }

  override async commit(changes: FileChange[], _message: string, expected?: ExpectedVault) {
    for (const file of changes) {
      if (file.data && file.path.endsWith('.enc')) assertCipherHeader(file.data);
    }
    for (const area of ['vault', 'shares'] as const) {
      const files = changes.filter(file => file.area === area);
      if (!files.length) continue;
      const head = await this.head(area);
      // 读索引与创建提交之间主分支可能已前进；保证校验的是这次提交实际使用的基线。
      if (area === 'vault' && expected && head) {
        await checkBase(expected, path => this.readAt('vault', path, head));
      }
      let base_tree: string | undefined;
      if (head) {
        const commit = await this.request('/git/commits/' + head);
        base_tree = (await commit.json()).tree.sha;
      }
      const tree = [];
      for (const file of files) {
        const full = storePath(area, file.path);
        const sha = file.data ? await this.post('blobs', { content: b64encode(file.data), encoding: 'base64' }) : null;
        tree.push({ path: area === 'vault' ? full : file.path, mode: '100644', type: 'blob', sha });
      }
      const treeSha = await this.post('trees', { base_tree, tree });
      const sha = await this.post('commits', {
        message: '更新', tree: treeSha, parents: area === 'vault' && head ? [head] : [],
      });
      if (!head) {
        await this.request('/git/refs', 'POST', { ref: 'refs/heads/shares', sha });
      } else {
        if (area === 'shares' && await this.head(area) !== head) throw new ConflictError();
        await this.request('/git/refs/heads/' + this.branch(area), 'PATCH', { sha, force: area === 'shares' });
      }
    }
  }

  async list(area: Area, prefix = '') {
    const head = await this.head(area);
    if (!head) return [];
    const response = await this.request('/git/trees/' + head + '?recursive=1');
    const result: { truncated: boolean; tree: TreeEntry[] } = await response.json();
    if (result.truncated) throw new Error('GitHub 返回的文件清单不完整');
    const dir = area === 'vault' ? 'vault/' : '';
    return result.tree
      .filter(item => item.type === 'blob' && item.path.startsWith(dir + prefix))
      .map(item => ({ path: item.path.slice(dir.length), size: item.size }));
  }
}
