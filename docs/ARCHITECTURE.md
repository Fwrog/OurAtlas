# OurAtlas 架构说明

这份文档解释 OurAtlas 是怎么搭起来的、为什么这样搭，以及各模块之间的约定。需求见仓库根目录的《OurAtlas-需求说明.md》。

## 1. 一句话方案

**一个纯静态的单页应用，部署在 GitHub Pages；所有私密内容在浏览器里加密后才写入仓库。**

- 站点没有服务器，也没有数据库。仓库里的 `vault/` 目录就是数据库，里面除了两份明文小文件，全部是密文。
- 两个人各自用口令在浏览器里解锁。解锁后看到的地图、照片、文字都是在本机解密出来的。
- 新增和修改通过 GitHub API 直接提交到仓库（网页端填一次访问令牌），几分钟后站点自动重新发布。
- 公开首页只读取一份明文的 `vault/public.json`，其中每个字段都是两个人主动选择公开的。

### 为什么不沿用 SharedMoments

SharedMoments 是 Flask + 数据库的服务端应用，需要一台一直开着的服务器；GitHub Pages 只能托管静态文件，两者无法兼容。保留下来的是它的思路：日常记录应当很容易积累，不必每次更新都重新制作页面。地点承载多次到访的模型参考了 AdventureLog，地点上的故事参考了 MappedLove。

### 这个方案的边界（请如实告诉使用者）

1. **仓库若是公开的，密文也是公开的。** 任何人都能下载密文并离线猜口令，所以口令必须足够强（应用会强制检查），口令派生使用 PBKDF2-SHA256、60 万次迭代。
2. **旁观者能看到元数据**：密文文件的数量与大小、提交的时间和 GitHub 账号。看不到内容、文件名、时间、地点。
3. **分享的撤销**：分享包放在独立的 `shares` 分支，每次更新都是无父提交加强制推送，撤销后旧文件从分支历史中消失、站点上返回 404。但已经打开过链接的人可能保存过内容，这一点任何系统都无法收回。
4. **换口令不等于换密钥**：换口令只是重新包裹主密钥。如果怀疑旧口令泄露且仓库公开，应使用命令行的 `rekey`（全部重新加密）并清理仓库历史。
5. **在线底图会向地图服务请求瓦片**，对方能看到 IP 和大致浏览区域。应用自带一张不联网的「纸面」底图，公开页与分享页只用它。

## 2. 目录结构

```
index.html
vault/                      加密库（提交到 main 分支，是数据的唯一来源）
  vault.json                明文：密钥槽（解锁参数）
  public.json               明文：公开首页的内容
  index.enc                 密文：整个 AtlasIndex
  blobs/ab/ab12….enc        密文：照片、视频及其缩略图
shares/                     分享包（位于 shares 分支；本地开发时是被 git 忽略的目录）
  <shareId>/meta.json       明文：仅含过期时间
  <shareId>/manifest.enc    密文：脱敏后的迷你索引
  <shareId>/<blobId>.enc    密文：重新编码、不含元数据的图片/视频
src/
  model/      types.ts（契约）、模糊时间、地理工具、增删改、查询、合并、搜索
  crypto/     密钥槽、加解密、编码
  storage/    types.ts（契约）、四种后端、本机缓存
  vault/      会话：解锁、读取、暂存、同步、冲突合并
  state/      types.ts（契约）、zustand store、设备设置
  media/      types.ts（契约）、EXIF、图片重编码、视频封面、MP4 清理
  map/        types.ts（契约）、MapCanvas、底图、聚合、地名搜索
  share/      脱敏、打包、访客端读取
  ui/         设计系统：基础组件、邮戳、照片格、模糊日期输入
  styles/     tokens.css、global.css
  app/        外壳（Shell、顶栏与底栏、背后的大地图、明信片）、布局规则、页面与外壳的约定（chrome.tsx）
  features/   home（公开首页）access（解锁、建册）share（分享页、分享管理）memories（时间线、故事、照片、搜索）
              editor（随手记、修改）tidy（待整理）places wishes albums review settings
  main.tsx    路由表（按路由分包）
scripts/      vault.ts（命令行：初始化、导入、换口令、导出、清理过期分享）
tools/        devVaultPlugin.ts（开发服务器读写本地 vault/ 与 shares/）
.github/workflows/deploy.yml
```

带「契约」字样的 `types.ts` 是模块之间的接口，改动它们需要同步更新所有使用方。

## 3. 数据模型

完整定义在 `src/model/types.ts`，这里只讲设计意图。

```
Place ──┐
        │ placeId（可缺省：地点待补）
Experience ─< Visit ─< Media
     ▲           ▲
     └── Voice ──┘     （每个人写的文字独立成条）
Wish ──fulfilledBy──> Experience
```

- **Experience（一段经历）** 是故事的单位。只有一次到访时，界面上就是「一段回忆」；有多次到访时，就是一次经过多个地方的出行。
- **Visit（一次到访）** 把「这段经历」和「这个地方」连起来。同一个 Place 被多段经历的 Visit 引用，就是「一个地方讲得出这些年的变化」。Visit 可以没有照片（去过但没拍），也可以没有地点（想不起来）。
- **Media** 属于且只属于一个 Visit，因此从任意一张照片都能找到同一次到访、同一段经历的其他记录，以及这个地方的其他到访。
- **Place** 可以没有坐标。需求里「躲雨的小店」的例子靠的是两个 Visit 指向同一个 Place，与坐标无关。发现两条记录其实是同一个地方时可以合并（`mergePlaces`）。
- **FuzzyDate / FuzzyTime**：`"2021"`、`"2021-05"`、`"2021-05-20"`、`"2021-05-20T18:30"` 四种精度，外加 `approx`（大约）、`season`、`note`。任何地方都不得把模糊时间补全成具体日期；排序用区间的起点，展示用原精度。
- **PlaceGeo.precision**：不是 `exact` 的坐标在地图上画成一片范围。
- **时间的两种含义严格分开**：`takenAt` / `time` 是事情发生的时间；`createdAt` / `updatedAt` 是记录被写下的时间。补传的老照片按前者归档。
- **记录顺序 ≠ 路线**：`Experience.orderConfirmed` 为真之前，界面不得用实线把到访连成路线；即使连，也只表示先后，不表示走过的路。
- **合并**：每条记录按 `updatedAt` 后写为准，删除用墓碑 `deleted["<collection>:<id>"]`。父指针（`Media.visitId`、`Visit.experienceId`）是权威，顺序数组由 `repairIndex` 修复。

## 4. 加密

所有算法都来自 WebCrypto，浏览器与 Node 24 通用，不引入第三方加密库。

```
口令 ──PBKDF2-SHA256(600k, 每槽独立 salt)──> KEK ──AES-GCM 解包──> 主密钥 MK (32 字节随机)
MK ──HKDF-SHA256(info)──> indexKey  "ouratlas/index/v1"
                       ├─> blobKey   "ouratlas/blob/v1"
                       └─> deviceKey "ouratlas/device/v1"   （加密本机保存的 GitHub 令牌）
```

- `vault.json` 里每个人一个密钥槽（也可以共用一个）。哪个槽解开了，就知道解锁的是谁（`Keyslot.person`）。
- 密文文件格式：`"OA1"`(3 字节) + 版本 `0x01` + 12 字节随机 IV + AES-256-GCM 密文与标签。
- 每个文件加密时绑定附加数据（AAD），防止密文被调包：`"index"`、`"blob:<blobId>"`、`"share:<shareId>:manifest"`、`"share:<shareId>:<blobId>"`、`"device:<名字>"`。
- 索引先 gzip（`CompressionStream`）再加密。
- 派生出的 `CryptoKey` 一律不可导出。「在这台设备上记住」把这些不可导出的密钥存进 IndexedDB；主密钥的原始字节从不落盘。
- 分享包使用独立的随机密钥，与主密钥无关；密钥只出现在链接的 `#` 片段（不会发给服务器）和加密库内的 Share 记录里。

### `src/crypto/index.ts` 必须导出

```ts
class WrongPassphraseError extends Error
interface VaultKeys { index: CryptoKey; blob: CryptoKey; device: CryptoKey }
generateMasterKey(): Uint8Array
createKeyslot(master: Uint8Array, passphrase: string, person: PersonId, iterations?: number): Promise<Keyslot>
openKeyslots(header: VaultHeader, passphrase: string): Promise<{ master: Uint8Array; person: PersonId; slotId: string }>
deriveVaultKeys(master: Uint8Array): Promise<VaultKeys>
encryptBytes(key: CryptoKey, plain: Uint8Array, aad: string): Promise<Uint8Array>
decryptBytes(key: CryptoKey, data: Uint8Array, aad: string): Promise<Uint8Array>
encryptJson(key: CryptoKey, value: unknown, aad: string): Promise<Uint8Array>     // gzip + 加密
decryptJson<T>(key: CryptoKey, data: Uint8Array, aad: string): Promise<T>
generateShareKey(): string                    // base64url(32 字节)
importShareKey(b64url: string): Promise<CryptoKey>
randomHex(bytes?: number): string             // 默认 16 字节 → 32 位十六进制（blob id）
randomId(): string                            // 记录 id：22 位 base64url
passphraseStrength(p: string): { score: 0|1|2|3|4; ok: boolean; hint: string }   // ok 需 ≥ 14 个字符或 ≥ 4 个词，且不在常见弱口令内
generatePassphrase(words?: number): string    // 默认 5 个词，随机取自内置词表（汉语拼音词），用 - 连接
b64encode / b64decode / b64urlEncode / b64urlDecode / utf8 / fromUtf8
```

## 5. 存储与同步

接口见 `src/storage/types.ts`。四种后端：

| 后端 | 读 | 写 | 用在哪里 |
|---|---|---|---|
| `StaticBackend` | `fetch(<base>vault/…)` | 不可写 | 只看不改；访客页 |
| `GitHubBackend` | GitHub API（`fresh`）或静态地址 | Git Data API | 部署后的站点 |
| `DevBackend` | 同静态 | `PUT /__dev/fs/…` | `npm run dev` |
| `MemoryBackend` | 内存 | 内存 | 测试 |

**GitHubBackend 写入 `vault` 区域**：`GET ref` → 逐个 `POST blobs`（base64）→ `POST trees`（`base_tree` = 当前树；删除用 `sha: null`）→ `POST commits` → `PATCH ref`（不强制）。若 `PATCH` 因非快进失败，抛 `ConflictError`。

**写入 `shares` 区域**：以 `shares` 分支当前树为基础生成新树，创建**无父提交**，`PATCH ref` 带 `force: true`（分支不存在则 `POST refs` 创建）。这样分支永远只有一个提交，被删除的分享不留在历史里。

**提交说明**一律用不含内容的通用文字，例如 `更新`。

**会话（`src/vault/`）的同步流程**

1. 每次 `mutate` 立即更新内存中的索引，并把加密后的索引写入 IndexedDB（检查点）。刷新页面或断网都不会丢。
2. 有可写后端时，改动停下来约 8 秒后自动同步；也可以手动点「立即保存」。同步失败后自动隔一阵再试（15 秒起，每次翻倍，最长 5 分钟），编辑或重新联网时提前再试。
3. 同步 = 读取远端最新索引（`fresh`）→ 若远端 `rev` 比本机基线新，则 `mergeIndex` → `rev + 1` → 一次提交带上索引和**这一版索引引用到的**暂存文件 → 遇到 `ConflictError` 就回到第一步重试（最多 3 次）。
4. 读文件的顺序：内存 → IndexedDB（暂存区与缓存）→ 静态地址 → GitHub API。刚上传、站点还没重新发布的文件靠前两级读到。
5. 解锁时先用静态地址的索引尽快显示，再在后台用 `fresh` 读一次，有更新就合并。
6. 没有可写后端时状态为 `readonly`：改动仍保存在本机暂存区，连接仓库后再同步。

**暂存区与草稿**（「先放照片再写」的流程靠它们）

- `putBlob` 只把密文放进本机暂存区。被索引引用（`addMedia`、头像）之后才会在同步时上传；只被草稿引用的留在本机；既不被索引也不被任何草稿引用的，14 天后清理（`discardBlobs` 可以提前删）。暂存清单只含随机文件编号和放进来的时间。
- 设备草稿（`saveDraft` / `loadDraft` / `clearDraft` / `listDrafts`）用库的索引密钥加密后放进 IndexedDB，附加数据是 `device:draft:<key>`。按库、按人隔离（存储键 `draft:<vault>:<person>:<key>`），锁定不清，「忘记这台设备」会清。草稿里凡是 BlobRef 形状的对象都算作对暂存文件的引用。
- 解密后的对象 URL 由 LRU 缓存管理：小文件（< 600 KB）最多 400 个，大图和视频最多 12 个，被挤出的约 30 秒后才 revoke；调用方不要 revoke。

**设备上保存的东西**：设备设置（localStorage，明文，不敏感）、GitHub 令牌（localStorage，用 `deviceKey` 加密）、可选的不可导出密钥（IndexedDB）、暂存区、加密的草稿与解密前的密文缓存（IndexedDB）。解密后的内容只在内存里。

## 6. 媒体

- 导入时在浏览器里生成三个版本：`thumb`（长边约 480）、`view`（长边约 2560，重新编码）、`orig`（原始字节，可在设置里关闭）。三者都加密存放。照片的解码与缩放在 Worker 里做（`src/media/ingest.worker.ts`）；浏览器解不开的 iPhone 照片和视频截帧在主线程。多次调用排队一张一张处理，可以中止。
- **拍摄时间**按顺序取第一个读得到的，一律是事发当地的墙上时间，不换算时区：
  1. `DateTimeOriginal`，再看 XMP 里的同名字段；
  2. XMP `photoshop:DateCreated`、IPTC `DateCreated`（内容本身的日期，扫描的老照片常只写到年或月，保留这个精度）；
  3. `CreateDate` / `DateTimeDigitized`、XMP `xmp:CreateDate`（扫描件上这是扫描那天，所以排在 2 之后）；
  4. 卫星日期 + 时刻（世界时）：按经度粗估当地日期，只到日、标 `approx`。
  
  都读不到时看文件名（`parseFileNameDate`）：相机、截屏命名的写进 `takenAt`（来源 `file`、`approx`）；微信图片_…、mmexport… 这类是保存时间，只放进 `IngestedMedia.fileNameHint` 当弱建议，绝不写进 `takenAt`。再读不到就留空，**不使用文件修改时间或当前时间**。导入时读到的值另存一份到 `Media.takenAtFile`，之后永不改动，用来「恢复相机时间」（`restoreTakenAtFile`）。
- 视频读 MP4 容器的创建时间（世界时），只取日期，标记为 `file` 来源且 `approx`；带定位时按经度推出当地日期。
- 读到的定位只写入 `Media.originalGeo`，并在编辑界面里提示是否用它创建或匹配地点；不会自动公开，也不会自动变成地点。
- HEIC：浏览器无法解码时按需加载 `heic-to` 转换。
- 视频：浏览器内无法转码。若编码不是 H.264，给出提示「这段视频的格式在部分手机浏览器里可能放不出来……」；命令行导入时用 ffmpeg 生成 H.264 的 `view` 版本。
- 导入失败时 `Error.message` 一律是给人看的完整句子（浏览器自己的英文报错会被换掉），界面可以直接显示。
- **对外分享时**：图片一律用 canvas 重新编码（元数据必然丢失）；视频用 `scrubMp4` 把 `udta`、`meta` 等盒子原位改写为 `free` 并清零、把各级时间戳清零，不改变任何偏移量；无法解析的视频不允许分享。

## 7. 地图

- 库：MapLibre GL JS（按需加载）。
- **纸面底图**：随包携带 Natural Earth 的陆地轮廓（`world-atlas/land-50m.json`），只有海岸线，不画国界，不发任何第三方请求。公开首页与分享页强制使用。
- **街道底图**：解锁后可切换，来源在设备设置里选（OpenFreeMap、OSM、高德、自定义）。高德等 GCJ-02 底图只在渲染与拾取时换算，库内坐标始终是 WGS-84。
- 地点在地图上是一枚**邮戳**（见第 9 节）。坐标精度不是 `exact` 时，邮戳下面有一片与精度相称的浅色范围（street ≈ 300 m，district ≈ 3 km，city ≈ 15 km，region ≈ 100 km，country ≈ 400 km）。
- 框选视野时最多放大到 15 级；纸面底图只有海岸线，只框一个地方（或几个落在同一点）时停在 7 级（`frameMaxZoom`），免得满屏米色。选地点的小地图（有 `onMapClick`）不受这条限制。
- 没有坐标的地方不会被硬放到地图上，而是列在「还没放上地图的地方」里，随时可以补。
- 到访之间的连线按记录的先后：两个人确认过路线（`orderConfirmed`）的画实线；没确认过的画虚线，并注明「先后顺序，不是走过的路」。
- 地名搜索（Photon / Nominatim）只在用户主动搜索时发出请求，并在搜索框旁说明关键词会发给谁；由坐标反查城市时，先把坐标取整到约 1 公里再发送。可在设置里整体关闭。

## 8. 隐私与分享

访问模式是「半公开」：

| 谁 | 能看到什么 |
|---|---|
| 任何访客 | 公开首页（`public.json` 的内容）、陈列在首页的分享 |
| 拿到分享链接的人 | 那一个分享包里的内容，仅此而已 |
| 两个人 | 全部 |

**创建分享时逐项决定**：选哪些经历 / 相册 / 照片；位置披露到哪一级；时间披露到哪一级；是否带地点称呼；是否带文字；有效期；是否陈列在首页。创建前可以预览访客看到的样子。

**脱敏规则（`src/share/redact.ts`，纯函数，必须有测试）**

1. 分享包是一份独立生成的数据，不引用库内任何 id；所有 id 重新随机生成，不同分享之间无法互相对应。
2. 位置的生效级别 = `min(分享设置, Place.shareCap ?? 'city')`。
3. 各级别带出的内容：

   | 级别 | 文字标签 | 坐标 |
   |---|---|---|
   | hidden | 无 | 无 |
   | country | country | 无 |
   | region | country, region | 吸附到 1.5° 网格中心 |
   | city | …, city | 吸附到 0.25° 网格中心 |
   | district | …, district | 吸附到 0.02° 网格中心 |
   | exact | 全部，含 officialName | 原始坐标 |

   坐标用**确定性的网格吸附**而不是随机偏移：同一个地方无论分享多少次，得到的都是同一个网格中心，无法通过多次取样平均出真实位置。地点自身的精度比披露级别更粗时，以更粗者为准。
4. `Media.originalGeo`、`fileName`、`createdAt`、作者、原图一律不进分享包。
5. 时间按 `DateDisclosure` 截断；`note` 只在 `full` 时保留。
6. 只包含被选中的内容：分享一段经历不会带出同一地点的其他到访；分享一张照片只带出它自己（以及按级别脱敏后的地点）。
7. 已撤销或已过期的分享不参与生成。

**有效期与撤销**

- `shares/<id>/meta.json` 明文记录过期时间。访客页发现过期即拒绝显示；每天定时运行的工作流会把过期的分享包从 `shares` 分支删除并重新发布。
- 撤销 = 立即从 `shares` 分支删除该目录，并从 `public.json` 的陈列列表移除。

## 9. 设计方向

**概念：一叠寄了很多年的航空信。** 每一段回忆是一张明信片：正面是留着白边的照片，背面是两个人用各自的墨水写下的话。每去过一个地方，地图上就贴一枚「照片邮票」，上面压一枚酒红邮戳。年份是邮戳上能拨动的日期轮：拨到哪一年，那一年的邮票浮起来，其他年份退成浅浅的齿孔印。

邮戳同时盖下了时间和地点，正好是这个产品要回答的问题。记得越清楚，戳印越完整——

| 时间精度 | 戳印 |
|---|---|
| 到日或更细 | 完整的双环，日期清晰 |
| 只到月 | 单环 |
| 只到年 | 断续的环，只印年份 |
| 时间待补 | 很淡的环，中央留空 |

`approx`（大约）的戳印略微歪斜，墨色换成实色的浅墨 `--wine-approx`（不用透明度，任何底上都看得清）。同一地点多次到访显示为叠在一起的几枚戳。重要时刻用**纪念戳**：同一枚邮戳外加一圈波纹带，上弧印名称（最多 8 个字，与 `MOMENT_LABEL_MAX` 一致；7–8 个字时字号缩小，不截成半句）。心愿是还没贴上的邮票位：低饱和蓝的虚线框，中间一个「愿」。

**唯一被强调的是「照片邮票 + 酒红邮戳」这一组。** 地图标记、故事卡的一角、地方页的年轮、重要时刻、心愿的空邮票位，都是它的变体。其余界面保持安静：米白的纸，低饱和蓝的线条与海，文楷写的字，系统无衬线的控件。物件只有信封、邮票、邮戳、信纸、地图五种。

**色彩**（`src/styles/tokens.css`，对比度由 `src/ui/tokens.test.ts` 检查：文字 ≥ 4.5:1，图形 ≥ 3:1）：整体是「蓝黑墨水写在米白信笺上」。低饱和蓝撑起结构，酒红只出现在邮戳和每屏唯一的实心主操作上。

| 名称 | 值 | 用途 |
|---|---|---|
| 米白 `--rice` | `#F3EEE4` | 页面底色、时间线与地方页的纸面、纸面地图的陆地 |
| 卡纸白 `--card` | `#FCFAF5` | 明信片、信纸、抽屉、邮票白边、照片四周的留白、日期轮底 |
| 集邮册内页 `--rice-deep` | `#EDE6D8` | 插票条页面底、照片解密前的占位、分段切换的槽 |
| 低饱和蓝·浅 `--sea` | `#DCE4EA` | 地图的海、信封衬里 |
| 低饱和蓝·墨 `--blue` | `#3B5878` | 航空条纹、链接、无封面邮票的底色 |
| 雾蓝线 `--blue-line` | `#5E7791` | 要被看清的线和图形：输入下划线、心愿虚线、到访之间的分隔、海岸线 |
| 信纸横线 `--rule` | `rgb(94 119 145 / .22)` | 书写时的横线、装饰分隔、抽屉头部下沿 |
| 墨 `--ink` | `#1F2A3A` | 正文、标题、图标 |
| 次要墨 `--ink-soft` | `#4A5568` | 次要文字、未选中的导航、插票条说明 |
| 淡墨 `--ink-faint` | `#5F6B7C` | 第三级文字（「照片里读到的」「写于……」、占位提示）。**不能用在 `--sea`、`--rice-deep`、`--wine-wash` 上** |
| 酒红 `--wine` | `#7E2436` | 邮戳、每屏唯一的实心主操作、当前导航下的波纹戳、邮编格、信纸左边线 |
| 酒红·按下 `--wine-press` | `#661C2B` | 主操作的悬停与按下 |
| 大约的浅墨 `--wine-approx` | `#A65C68` | 「大约」的戳印（只作图形） |
| 酒红浅底 `--wine-wash` | `#F2E2E0` | 选中态浅底、季节与「大约」的选中底、纪念戳的波纹带 |
| 蓝黑墨水 `--person-a` | `#284A72` | 第一个人写的字、署名、段首竖笔画、光标 |
| 乌贼墨 `--person-b` | `#6B4430` | 第二个人写的字、署名、段首竖笔画、光标 |
| 暗房 `--darkroom` | `#18202B` | 照片查看器的底（不用纯黑）；上面的字用 `--darkroom-text` / `--darkroom-soft`，邮戳用 `--wine-on-dark`，焦点环用 `--focus-on-dark` |
| 焦点环 `--focus` | `#2F5C8A` | 键盘焦点：2px 实线，外留 2px 间隔 |
| 铁锈红 `--danger` | `#9B2C1A` | 只用在删除确认 |

两支墨水之间的亮度差很小，靠色相区分，所以两个人的文字必须同时用**墨色、署名、段首竖笔画**区分，不能只靠颜色。`Person.color` 设了就以库为准，但要在卡纸白上 ≥ 4.5:1（`isReadableInk`），不达标时退回 `--person-a/b`。原来的心愿黄退役；旧变量名（`--paper-sea`、`--stamp`、`--mist`、`--wish`、`--text*`、`--surface*` 等）保留为新色板的别名，新代码只用新名字，对照表见 `src/ui/README.md`。

纸纹 `--paper-grain` 透明度不超过 .3，只铺在纸面上，不铺在照片上。

**字体**：只有两种。**霞鹜文楷**（`--font-hand`，`lxgw-wenkai-webfont` 随站点自托管、按字符子集分片加载，只用 400 和 700）用在两个人写的字、标题、地点称呼、空状态的邀请、年份大字、邮戳弧上的地名、心愿。**系统无衬线**（`--font-ui`）用在按钮、导航、控件、元信息（日期文字、来源说明），以及邮戳中央的数字（700，等宽数字）。不出现第三种字体；字标「OurAtlas」画成 SVG 路径（`src/ui/Wordmark.tsx`），不依赖字体。

字号阶梯（文楷正文为基准，约 1.2 倍）：说明与摘录 15/1.7；正文 17（≥ 768 为 18）/1.85；小标题 21；故事标题 25；页面标题 30（≥ 768 为 36）；年份大字 56（≥ 768 为 72）。无衬线 12 / 13 / 15，手机上输入框 16（避免 iOS 放大）。文楷段落最宽 34em；默认左对齐，只有信封正面和空状态居中。

**动效**：只动 transform 和 opacity。时长与曲线在 tokens 里：`--dur-press` 120ms、`--dur-fade` 180ms、`--dur-slide` 320ms、`--dur-turn` 420ms、`--dur-stamp` 480ms；`--ease-paper`（纸落下）、`--ease-turn`（翻面）、`--ease-stamp`（盖戳后轻微回弹）。

- **页面载入时只有首页邮戳盖下是自动动画，其余动画都由人的动作触发。**
- 拆信（点「拆开这封信」）：信封翻到背面、封舌翻开、信纸抽出，再进入口令页；任意点击、Enter 或 Esc 都能跳到终点，同一会话只播一次。
- 点地图上的邮票：明信片浮层从标记的位置长出（桌面），或从底部升起（手机）；明信片翻面 420ms。
- 抽屉：桌面从左侧滑入，手机从底部升起；同一张信纸里换页只交叉淡入 180ms。
- 照片进暗房用 View Transitions 共享元素（缩略图和大图同一个 `view-transition-name: m-<id>`，300ms），由点击触发；不支持的浏览器退回淡入。
- 照片「显影」：解密前是集邮册内页色的方块，完成后从模糊、低饱和过渡到清晰（400ms）。显影本身就是进度反馈，不另加转圈。
- 保存一段回忆：盖一枚邮戳就是反馈，不弹「保存成功」。
- 时间线没有滚动进场动画，卡片没有悬停抬起，没有视差和循环动画。
- `prefers-reduced-motion: reduce`（以及低端设备）：翻面、拆信、信纸抽出改成 160ms 交叉淡入；标记同时出现；地图的 easeTo / flyTo 改成 jumpTo；关闭 view transition；显影只淡入不模糊；跟手拖动保留（它是直接操作），松手吸附改为瞬时；平滑滚动改为 auto。

**布局**：解锁后，地图是铺满屏幕的桌面，内容是放在桌面上的信纸抽屉。断点：< 768 手机，768–1099 平板（顶栏加左侧 400px 抽屉），≥ 1100 桌面（抽屉 440px；故事页、地方页 560px；时间线最宽 960px，右边至少露出地图）。桌面顶栏 64px：左边字标，中间四个入口（地图、时间、地方、心愿），当前项下面一道酒红小波纹；右边搜索、设置和主按钮「写一段」。

**手机导航**：先按 360×640 设计。底栏 64px 加安全区，五格等分：地图、时间、**写一段**、地方、心愿。「写一段」在正中，是一枚向上凸出的 56px 酒红邮戳按钮，下面带小字。当前项图标和文字变酒红，下面一道小波纹。搜索和设置不进底栏：地图页是右上角两个卡纸圆钮，其他页收进抽屉头部的「…」。抽屉有半开（44dvh）和全开两档，拖手和头部可以跟手拖动；抽屉头部 52px：返回、文楷标题、「…」。底栏在随手记、查看器、年度小册里隐藏。所有手势都有可见按钮替代，所有可点目标 ≥ 44×44（最低 40）。横屏且高度 < 500 时，抽屉改到右侧。

**公开首页**：一只航空信封的正面——左上寄件人（字标加「时空情书」），中间收件人，右上一枚盖着「在一起的日子」的邮戳（若选择公开），下方一句话和「拆开这封信」。公开页和分享页只用纸面底图。

**文案**：中文，口语，短句。按钮写清楚会发生什么（「保存这段回忆」，而不是「提交」「确定」），每屏最多一个酒红实心按钮。空状态是一句邀请加一个操作，不写「暂无数据」。报错说明发生了什么、怎么办，不道歉、不含糊。「时间待补」「地点待补」用淡环和平实的文字，不用红色警示。不用全大写标签、不在标题上方加小标签、不用「·」串联元信息、不在按钮文字后加箭头、不用「标签 — 片段」式标题；不编 01/02/03（只有确认过顺序的到访才能写「第一站」）。界面里不出现技术词（坐标系、编码格式、EXIF、命令行），高级设置除外。

**不做的事**（摘要）：

- 不做数据看板：没有「去过 23 座城市」的数字卡片、图表、进度条、按省点亮的地图；在一起的计时只印日期，不逐秒跳动。
- 不做后台表单：地点、年份、月份不用下拉框，改用地址签建议、日期轮和邮编格；卡片上不放编辑、删除按钮，都收进「…」。
- 不做 SaaS 卡片套件：不用同样圆角、同样灰阴影的卡片网格，不用渐变、毛玻璃、霓虹深色。
- 不堆拟物和情侣模板元素：没有胶带、回形针、木纹，没有飘落的爱心、打字机效果、自动播放的音乐或视频、emoji。
- 不虚构精度：城市级地点不画成针尖图钉；不用今天或文件修改时间填补空缺；只知道年份的回忆不归进 1 月；没确认过的先后不画成路线（虚线，并注明「先后顺序，不是走过的路」）。
- 不过度旋转：带照片的卡最多倾斜 ±1.5°，正文、输入区和阅读页里的照片永远不旋转。
- 不只靠颜色、手势或悬停传达信息。

**底线**：手机可用（最小 360px 宽）、键盘焦点可见、尊重 `prefers-reduced-motion`、对比度达标（`tokens.test.ts`）。样式用 CSS Modules（`*.module.css`）加 `tokens.css` 里的变量，不引入 CSS 框架。组件的用法见 `src/ui/README.md`。

## 10. 路由与页面布局

使用 HashRouter（`createHashRouter`；GitHub Pages 没有服务端路由，`#` 之后的内容也不会发给服务器）。路由表在 `src/main.tsx`：首屏只静态引入公开首页 `Home` 和 `app/routing.tsx`（根布局 `Root`、第一次下载页面时的纸面占位 `PaperLoading`、出错页 `RouteError`）；首页不引入 store、加密和 GitHub 代码，陈列的明信片 `Featured` 只在有陈列时才下载；其余页面、`Gate`、`Shell` 都用 `route.lazy` 按需下载，写成 `page(() => import('…'), '导出名')`，页面改导出名时要同步改这里。每一层都有 `ErrorBoundary: RouteError`：下载失败说明「可能是网断了，或者网站刚更新过」并给「重新载入」，地址不对给「回到首页」；`*` 重定向到 `/`。

| 路径 | 页面（`src/features/…` 模块 → 导出名） | 布局 | 解锁 |
|---|---|---|---|
| `/` | `home/Home` → `Home` | 独立页 | 否 |
| `/s/:shareId/:key` | `share/Viewer` → `ShareViewer` | 独立页 | 否 |
| `/setup`、`/unlock` | `access/Access` → `Gate`（这两条路由本身 `element: null`，信纸由 Gate 画） | 独立页 | 否 |
| `/atlas` | 只有地图（`app/Shell`） | map | 是 |
| `/time/:year?` | `memories/Stories` → `Timeline` | 抽屉（timeline 宽） | 是 |
| `/e/:id` | `memories/Stories` → `Story` | 抽屉（wide） | 是 |
| `/e/:id/edit`、`/new` | `editor/Editor` → `Editor`（有 `:id` 是修改，没有是新写） | 全屏 | 是 |
| `/m/:id` | `memories/Photo` → `Photo` | 全屏 | 是 |
| `/search` | `memories/Stories` → `SearchPage` | 抽屉（wide） | 是 |
| `/places` | `places/Places` → `Places` | 抽屉 | 是 |
| `/p/:id` | `places/Places` → `PlaceDetail` | 抽屉（wide） | 是 |
| `/wishes` | `wishes/Wishes` → `Wishes` | 抽屉 | 是 |
| `/albums/:id?` | `albums/Albums` → `Albums`（没有 id 是照片墙和相册架） | 抽屉（wide） | 是 |
| `/review/:year?` | `review/Review` → `Review`（没有 year 时 replace 到最近一个有回忆的年份） | 全屏 | 是 |
| `/tidy` | `tidy/Tidy` → `Tidy` | 抽屉 | 是 |
| `/shares` | `share/Manage` → `Shares` | 抽屉 | 是 |
| `/shares/new` | `share/Manage` → `NewShare` | 抽屉 | 是 |
| `/settings` | `settings/Settings` → `Settings` | 抽屉 | 是 |

`Gate`（没有 path 的布局路由）包住 `/setup`、`/unlock` 和外壳 `Shell`（也没有 path）：先读库（只读同源的 `vault/`，不碰 GitHub API）；站点上还没有库就去 `/setup`；锁着就在原地址上铺一张口令信纸，解开后留在原地址。

### 查询参数（两端已核对一致）

| 地址 | 参数 | 谁会带着它进来 |
|---|---|---|
| `/atlas` | `?year=2023` 或 `?year=unknown`（时间待补）；`&month=1..12` 或 `month=unknown`，只在 year 是数字时有效，读不懂的当没选。`?place=<placeId>` 打开这个地方的明信片 | 日期轮（replace）；时间线「在地图上看这一年」；地方页「在地图上看」 |
| `/time/:year?` | `:year` 是 4 位年份或 `unknown`，其他值 replace 到 `/time`；`?month=1..12` 或 `unknown`（跨月的回忆在所跨的每个月都出现） | 地图底部「翻开 2023 年[ 5 月]」；年度小册的关闭与「在时间线里看这一年」 |
| `/new` | `?place=<placeId>`、`?year=<yyyy>`、`?wish=<wishId>`，可以组合；只认库里真实存在、格式合法的值，其余忽略 | 明信片「在这里再记一笔」「实现了，写下来」（`?wish=&place=`）；地方页；心愿；时间线空年份 |
| `/e/:id/edit` | `?wish=<wishId>`：收好时把这个心愿算作在这段回忆里实现 | |
| `/search` | 不写进地址栏：搜过的词按历史记录（`location.key`）记在内存里，返回时恢复，锁上时清空。旧链接里的 `?q=` 读一次，随即 replace 去掉 | 顶栏、地图角的「找一找」 |
| `/places` | `?by=city` 按城市分组（缺省按最近去过），replace 写入 | |
| `/wishes` | `?w=<wishId>`：滚到并聚焦 `#wish-<id>` 这一条 | 地方页上没实现的心愿；搜索结果 |
| `/shares/new` | `?e=`（可重复，也可逗号分隔）、`?p=`（连同下级地方的全部回忆）、`?album=`、`?review=<yyyy>`（小册里挑过的回忆；没挑过就是那一年的全部）、`?m=`（可重复）；可以同时给，合在一起，不存在的 id 丢掉 | 故事页、地方页、相册页、年度小册、照片页的「分享…」 |

### location.state

- `{ from: 'envelope' }`：首页拆完信去 `/unlock`（已解锁时去 `/atlas`）；口令信纸据此「从信封里抽出来」，否则直接出现。
- `{ from: 'unlock' }`：只在 Gate 里亲手解开或建好库之后带上：`navigate(arrivalTarget(pathname, search), { replace: true, state: { from: 'unlock' } })`，`/`、`/unlock`、`/setup` 去 `/atlas`，深链接回到原地址（带 search）。Gate 等这条记录真正到了才挂上外壳；外壳第一次挂载时看到它，就在地图上让邮票逐枚落下一次（目标是全屏页时跳过，同一条历史记录不重播）。设备记住了口令、自动解开的不算。
- `{ postcard: true }`：明信片（`?place=`）从无到有时 push 带上，换一张用 replace 并保留原 state；关闭时有它就 `navigate(-1)`，否则 replace 去掉 `place`。
- `{ from: 'postcard' }`：手机上把明信片上拉到全开时 replace 进 `/p/:id`，抽屉不再滑入。
- `{ add: true }`（`albums/Albums` 导出的 `AlbumLocationState`）：进 `/albums/:id` 直接进入「挑照片放进来」，读完立刻清掉。新建相册后就这样跳。
- `{ sent: shareId }`（`share/Shares` 导出的 `SentState`）：寄出分享后 replace 到 `/shares`，列表标出刚寄出的那张、焦点放在它的「复制链接」上，读完清掉。

### 外壳与三种布局（`src/app`）

`layoutOf(pathname)`（`app/layout.ts`，纯函数）决定布局：

- **map**：`/atlas`。地图满屏，有一个视觉隐藏的 h1「我们的地图」。
- **sheet**（默认）：页面渲染在信纸抽屉 `Sheet` 里，地图在背后。桌面是左侧抽屉（宽度由 `sheetWidthOf` 决定：`/time` 用 timeline，`/e`、`/p`、`/search`、`/albums` 用 wide，其余 default）；手机是可拖动的底部抽屉（半开 44dvh / 全开）；横屏矮屏时在右侧。抽屉跨路由保持挂载，换页只让内容交叉淡入（`contentKey={pathname}`），只有从地图打开时才滑入。抽屉头部的标题就是这一页的 h1：页面用 `<PageTitle>` 接管（没接管时先显示 `defaultTitleOf` 的默认标题），「…」菜单放进 `<PageActions>`；页面内容的标题从 h2 开始，不要再写一遍标题。关掉抽屉时退回打开它的那张地图（`stepsBackToMap`：顺着外壳记在内存里的「从哪里来」往回退，抽屉里翻过的页面和开着明信片的那一步一起退掉，手机的返回键不会再把抽屉打开）；找不到（直接打开的链接、刷新过、中间隔着全屏页）时原地 replace 成 `/atlas`，带上离开地图时的 `year`、`month`（`atlasSearchOf`），不带 `place`。头部的「返回」只在上一条记录是由另一张抽屉页 push 过来时出现。
- **full**：`/new`、`/e/:id/edit`、`/review/*`、`/m/:id`。没有抽屉、顶栏、手机底栏，`useInSheet()` 为 false，`PageTitle` / `PageActions` 什么也不渲染。页面自己铺满视口、自己写 h1、自己放关闭按钮（照片页的暗房是带 `aria-label` 的模态对话框）。地图只是藏起来（visibility hidden + inert），不卸载。关闭：`location.key !== 'default'` 时 `navigate(-1)`，否则去合理的上一级：`/new` → `/atlas`，修改 → `/e/:id`，年度小册 → `/time/:year`，照片 → 照片所属的 `/e/:id`。

外壳统一做、页面不要自己做的事：

- **滚动**：按 pathname 记住抽屉的滚动位置，返回（POP）时恢复，新进入回到顶部；内容还没长够时随内容长高再试，人一动就停。
- **焦点**：抽屉里换页后原来的焦点丢了，就交给信纸（`Sheet` 的 `panelRef`）。
- **导航**：桌面和平板是 64px 顶栏：字标（链到 `/`）；地图、时间、地方、心愿四格（当前项下一道酒红波纹加 `aria-current`）；「找一找」、设置（同步状态的小圆点：蓝 = 待同步或同步中，带「!」的 14px 酒红圆章 = 出错，空心圈 = 只读；读屏念出同步状态）；「写一段」。手机是五格底栏：地图 `/atlas`（带上次的年份）、时间 `/time`、写一段 `/new`（中间凸起的 56px 酒红邮票按钮）、地方 `/places`、心愿 `/wishes`；外壳在根元素上写 `--bottom-nav-height: calc(64px + var(--safe-bottom))`（全屏页和桌面上移除），抽屉、提示条、Toast 据此让开。手机上「找一找」是地图右上角的圆钮，左上角是缩小的字标；照片墙 `/albums`、待整理 `/tidy`（有待整理时带数量）、分享 `/shares`、设置 `/settings` 收在地图右上角的「…」里（桌面也有），同步出错时「…」上有红点。当前项由 `navSectionOf` 给出：`/e/:id` 归「时间」，`/p/:id` 归「地方」，修改页、搜索、设置不属于任何一格。
- **每屏一个酒红实心按钮**：抽屉开着时，以及地图上空库时（地图上已经有「写下第一段回忆」），顶栏的「写一段」退成次要样式；抽屉里的页面各自最多一个 `variant="primary"`。手机底栏中间的酒红邮票是导航本身，不算在内。
- **同步提示**：同步出错或只读设备时，桌面在地图右上角、手机在地图页左上角出一张可以收起的纸条，带「去设置」。
- **地图上的入口**：「还没放上地图的地方（N）」链到 `/tidy`；「N 年前的今天」链到那段 `/e/:id`；明信片里回忆链到 `/e/:id`，「这个地方的全部回忆」链到 `/p/:id`，「在这里再记一笔」链到 `/new?place=`，心愿「实现了，写下来」链到 `/new?wish=&place=`；空库时是「第一封信，写在哪里？」加「写下第一段回忆」。

### 页面怎么告诉背后的地图：useMapFocus

```ts
useMapFocus(focus: { placeIds?: string[]; links?: MapLink[]; highlight?: string[] } | null)   // app/chrome.tsx
```

- 只按内容（JSON）比较：内容不变的重渲染不触发；内容变了先清空再设新值；卸载时清空。`placeIds` 和 `links` 都空时等于 null。
- 只在 sheet 布局里起作用。外壳把 `placeIds` 里有坐标的地方连同精度范围框进视野，让开信纸（桌面让左侧、横屏矮屏让右侧、手机让底部 44%），最大缩放 15（纸面底图上只框一个地方时 7）；同样的内容不框第二次，清空时不动视野。`highlight`（缺省 = `placeIds`）以外的邮票变淡；讲到但没去过的地方画成静止的铅笔草稿戳（`kind: 'mentioned'`）。连线说明和底图提示放在信纸旁边露出来的那段地图正中（`uncoveredSpan`，外壳写 `--map-legend-left`、`--map-legend-max`）。
- `links`（`stories.experienceLinks` 的结果）交给 MapCanvas：`confirmed` 画实线，`recorded` 画虚线；只要有一条不是 confirmed，地图上就有图例「先后顺序，不是走过的路」。
- 视野只在这几种时候动：第一次进入（框住全部，或页面焦点、年份筛选的范围）、拨日期轮、页面焦点的内容变了、从抽屉回到 `/atlas` 时这一年（月）的邮票一枚都不在眼前（`screenPoint` 判断）。同步数据、写字都不会把地图拉回去。抽屉开着时点地图上的邮票，直接 push 到 `/p/:id`；明信片（`?place=`）只在 `/atlas` 上打开。
- 各页的用法：时间线选中某一年时传那一年去过的地方；故事页传本段到访的地方和 `experienceLinks`；地方簿只在搜索时传筛出来、有坐标的地方；地方页传它和它的下级地方；心愿页传心愿所在、有坐标的地方；相册页传相册照片所在的地方；新建分享传这份分享涉及的地方。搜索、照片、待整理、设置、分享列表、相册架不传。

### 链接

一律用 react-router 的 `<Link to>` / `navigate`，或 `href="#/…"`（`Button`、`StampMarker`、`PlaceChip`、`MosaicPhoto`、`StoryCard` 收到 `#/` 开头的 `href` 会走路由）。跨功能跳转一律通过路由，不直接引用彼此的内部组件；例外是设置页沿用 `access/Access` 导出的 `Password`、`Repository`，口令页、分享页沿用 `home/Desk` 与 `home/Envelope`。

## 11. 模块之间的约定

除各 `types.ts` 契约外：

**`src/model/`**

```ts
// fuzzyDate.ts
precisionOf(d: FuzzyDate): DatePrecision
isValidFuzzyDate(d: FuzzyDate): boolean
parseFuzzyDate(text: string): FuzzyDate | null          // 接受 "2021"、"2021-5"、"2021年5月"、"2021/5/20 18:30" 等
formatFuzzyDate(d: FuzzyDate | undefined, opts?: { short?: boolean }): string   // 「2021 年 5 月」「约 2021 年夏天」「时间待补」
formatFuzzyTime(t: FuzzyTime | undefined, opts?): string
intervalOf(d: FuzzyDate): [number, number]              // 该精度覆盖的毫秒区间（按 UTC 计算即可）
compareFuzzyTime(a?: FuzzyTime, b?: FuzzyTime): number  // 未知时间排在最后
yearOf(t: FuzzyTime | FuzzyDate | undefined): number | undefined
yearsSpanned(t: FuzzyTime | undefined): number[]
truncateFuzzyDate(d: FuzzyDate, level: DateDisclosure): FuzzyDate | undefined
truncateFuzzyTime(t: FuzzyTime | undefined, level: DateDisclosure): FuzzyTime | undefined
fuzzyDateFromParts(y: number, m?: number, d?: number, hh?: number, mm?: number): FuzzyDate
timeFromMedia(dates: FuzzyDate[]): FuzzyTime | undefined   // 由一组拍摄时间推出时间段（保留各自精度）
sameMonthDay(d: FuzzyDate, month: number, day: number): boolean   // 「那年今日」
storyDay(d: FuzzyDate | undefined): string | undefined    // 'YYYY-MM-DD'，凌晨 4 点（STORY_DAY_START_HOUR）前算前一天；只用于分组

// geo.ts
distanceM(a: GeoPoint, b: GeoPoint): number
precisionRadiusM(p: GeoPrecision): number
snapToGrid(p: GeoPoint, cellDeg: number): GeoPoint
discloseLevelOrder: LocationDisclosure[];  minDisclosure(a, b): LocationDisclosure
wgs84ToGcj02(p: GeoPoint): GeoPoint;  gcj02ToWgs84(p: GeoPoint): GeoPoint   // 只在 MapCanvas 里用
coarsenForLookup(p: GeoPoint): GeoPoint                 // 取整到 0.01°
medianPoint(points): GeoPoint | undefined               // 纬度、经度各取中位数，跳过无效坐标

// ops.ts —— 全部是作用在 immer draft 上的函数，负责维护 updatedAt / updatedBy / 墓碑 / 顺序数组
createPlace(d, input, by): Place;  updatePlace(d, id, patch, by);  deletePlace(d, id, by)  // 被引用时把 Visit.placeId 置空
mergePlaces(d, keepId, absorbId, by)                    // 把 absorb 的到访、心愿、子地点都改指向 keep，别名并入
createExperience(d, input, by): Experience;  updateExperience(...);  deleteExperience(d, id, by)   // 连带删除其到访、照片、文字
//   moment.label 去首尾空白，空串存成 {}；超过 MOMENT_LABEL_MAX（8）个字抛 ModelError；{ moment: undefined } 取消重要时刻
charCount(text): number                                 // 按字素计字数，界面限制输入长度时用它
addVisit(d, experienceId, input, by): Visit;  updateVisit(...);  deleteVisit(...);  moveVisit(d, visitId, toIndex, by)
addMedia(d, media: Media, by);  updateMedia(...);  deleteMedia(...);  moveMedia(d, mediaId, toVisitId, toIndex | undefined, by)
//   updateMedia 忽略 patch 里的 takenAtFile、id、时间戳与 visitId；改 takenAt 不给来源时记为 'manual'
restoreTakenAtFile(d, mediaId, by)                      // 「恢复相机时间」；没有 takenAtFile 时抛 ModelError
upsertVoice(d, target, author, text): Voice;  deleteVoice(d, id, by)      // 每个人对每个目标只有一条
createWish / updateWish / deleteWish / fulfilWish(d, wishId, experienceId, by)
createAlbum / updateAlbum / deleteAlbum;  setYearReview(d, year, picks, by)
upsertShare(d, share, by);  revokeShare(d, id, by)
updateCouple(d, patch, by)
repairIndex(d): string[]                                // 修复顺序数组与悬空引用，返回修复说明

// queries.ts —— 纯函数，输入不可变索引
visitTime(index, visit): FuzzyTime | undefined          // visit.time ?? 由照片推出 ?? 所属经历的时间
experienceOfMedia(index, mediaId): { media, visit, experience, place? } | undefined
visitsAtPlace(index, placeId, opts?: { includeDescendants?: boolean }): { visit, experience }[]   // 按时间排序
placesOfExperience(index, experienceId): Place[]
experiencesInYear(index, year): Experience[];  placesInYear(index, year): { place, visits }[]
yearsWithMemories(index): number[]
siblingsOfMedia(index, mediaId): { sameVisit: Media[]; sameExperience: Media[]; samePlaceOtherVisits: { visit, experience, media: Media[] }[] }
placeAncestors(index, placeId): Place[];  placeDescendants(index, placeId): Place[]
unplacedPlaces(index): Place[];  undatedExperiences(index): Experience[];  visitsWithoutPlace(index): Visit[]
nearbyPlaces(index, point, radiusM): Place[]
onThisDay(index, month, day): { experience, visit? }[]
coverOf(index, experienceId): Media | undefined
blobRefsOf(index): BlobRef[]

// merge.ts
mergeIndex(local: AtlasIndex, remote: AtlasIndex): AtlasIndex      // 记录级后写为准 + 墓碑，再 repair

// search.ts
searchIndex(index, query): { places: Place[]; experiences: Experience[]; media: Media[]; wishes: Wish[] }
//   按空格分词、每个词都要命中；空关键词返回空结果；照片只按说明（caption）匹配，不匹配文件名和日期；
//   「重要时刻」（或其中两个字以上）列出全部重要时刻

// stories.ts —— 展示用的纯查询（故事卡片、同一地点历次回忆、那年今日、重要时刻、年度回顾、待整理）
storyCard(index, experienceId): StoryCard | undefined
placeYears(index, placeId, opts?): PlaceYear[];  thenAndNow(index, placeId, opts?)
coverOfVisit(index, visitId);  mediaDate(index, media);  mediaTimeline(index)
memoriesOnThisDay(index, today: LocalDay, windowDays?);  moments(index);  anniversaries(index, today, opts?)
reviewOf(index, year);  experienceLinks(index, experienceId);  voicesPending(index, me)
tidyBuckets(index, me?);  recentPlaces(index, limit?);  yearMonths(index)
wishesOfExperience(index, experienceId);  wishesAtPlace(index, placeId)
//   LocalDay 由调用方按本机日历给出，不要用 nowIso() 的 UTC 日期

// suggest.ts —— 记录流程里的建议（纯函数，不联网）。建议只给人点选，不自动写进记录
groupIngested(items, opts?): IngestGroup[]              // 按故事日、6 小时、2 公里切分一批照片
suggestPlaces(index, { point?, text?, limit? }): PlaceSuggestion[]
guessPlaceFromNeighbors(index, takenAt, batch?): NeighborGuess[]   // 只给地点，绝不给坐标
parseFileNameDate(name, opts?): { date: FuzzyDate; kind: 'camera' | 'saved' } | null
titleHint({ time?, places? }): string                   // 只用于占位，不写进 Experience.title
placeMatchRadiusM(precision);  nameSimilarity(a, b)
```

**`src/media/index.ts`**

```ts
ingestFile(file: File, opts: IngestOptions): Promise<IngestedMedia>   // opts: { keepOriginal, onProgress?, signal? }
ingestStageLabel(stage: IngestStage): string            // 「正在生成预览」这类进度说法
reencodeImage(bytes: Uint8Array, mime: string, maxEdge: number, quality?: number): Promise<EncodedBlob & { width: number; height: number }>
readMp4Info(bytes: Uint8Array): Mp4Info
scrubMp4(bytes: Uint8Array): { bytes: Uint8Array; ok: boolean }
```

**`src/vault/media.ts`**：`prepareMedia(ingested, putBlob): Promise<Omit<MediaInput, 'visitId'>>` —— 先放进暂存区，结果只含 BlobRef，可以原样放进草稿；`fileNameHint`、`warnings` 不进库。

**`src/share/`**

```ts
// redact.ts（纯函数）
planShare(index: AtlasIndex, share: Share): SharePlan
//   SharePlan = { manifest: ShareManifest; blobs: { blobId: string; source: BlobRef; kind: 'image-thumb'|'image-view'|'video'|'poster' }[] }
// bundle.ts
buildShareFiles(plan: SharePlan, share: Share, getBlobBytes): Promise<FileChange[]>   // 重编码/清理后用分享密钥加密
shareUrl(share: Share): string
// open.ts
openShare(shareId: string, key: string): Promise<{ manifest: ShareManifest; getUrl(blobId: string, mime: string): Promise<string> }>
//   过期、被撤销（404）、密钥错误分别抛出可区分的错误
```

**`src/ui/`** 至少提供：`Button`、`IconButton`、`Field`、`TextInput`、`TextArea`、`Select`、`Switch`、`Dialog`、`ConfirmDialog`、`Sheet`、`Toast`（`useToast`）、`Menu`、`Tabs`、`EmptyState`、`Spinner`、`Postmark`、`FuzzyDateText`、`FuzzyDateInput`、`FuzzyTimeInput`、`PersonBadge`、`PhotoTile`（按需解密、懒加载）、`PhotoGrid`、`PlaceChip`、`VoiceBlock`、`useBlobUrl`。从 `src/ui/index.ts` 统一导出。下一阶段新增的组件（暗房、明信片、故事卡片、邮票、日期轮、邮编式日期等）的 Props 见 `src/ui/README.md`；model 查询结果接到组件上的转换（`storyCardPropsOf`、`darkroomItemOf`、`darkroomItemOfShared`、`yearDialMonths`）在 `src/ui/fromModel.ts`。

**`src/state/`**：除 `AppState` 外，`syncLabel(status)` 给出同步状态的短说法；草稿方法见第 5 节。

**`src/map/`**：`MapCanvas`（默认导出，`forwardRef<MapHandle, MapCanvasProps>`）、`searchPlaces(query): Promise<GeoSearchResult[]>`、`reverseArea(point): Promise<AreaLabel | null>`。

**`src/app/`**（外壳与页面之间）

```ts
// chrome.tsx —— 页面只用这几样跟外壳打交道
PageTitle({ children })                 // 抽屉头部的 h1；全屏页里什么也不渲染
PageActions({ children })               // 抽屉头部右侧，通常是一个 OverflowMenu
useInSheet(): boolean                   // 全屏页为 false，页面据此自己画 h1
useMapFocus({ placeIds?, links?, highlight? } | null)   // 见第 10 节
// layout.ts（纯函数，测试见 layout.test.ts）
layoutOf(pathname): 'map' | 'sheet' | 'full';  sheetWidthOf(pathname): SheetWidth
defaultTitleOf(pathname): string;  navSectionOf(pathname): NavSection | null
atlasSearchOf(search): string           // 关掉抽屉回地图时保留 year、month，去掉 place
stepsBackToMap(originOf, key): number | null   // 关掉抽屉要退几步回到打开它的地图；null = 原地 replace
uncoveredSpan(width, sheet): { from; to }      // 抽屉旁边露出来的那段地图
frameInsets(input): MapPadding          // 框选时四边让开多少
// markers.ts、postcardData.ts：地图邮票与明信片的数据，按 places、visits、experiences、media、wishes 五张表缓存
//   timelineLinkOf(filter)：地图底部「翻开…」链到哪（时间待补 → /time/unknown，没记月份 → ?month=unknown）
```

**`src/map/`** 第二批新增（都是可选的，原有 props 行为不变）：`MapCanvasProps` 的 `markerStyle?: 'postmark' | 'stamp'`（默认 postmark；大地图用 stamp：照片邮票加 supercluster 聚合）、`gestures?: 'cooperative' | 'full'`（默认 cooperative：嵌在页面里时一根手指留给页面滚动）、`onReady(handle)`（每个地图实例一次）、`arrival`（邮票依次盖下）、`popup?: { markerId, content, inset? }`（桌面明信片浮层，跟着地图移动）、`maxPhotos`（同时解密几张封面，默认 40，只解密画面里的）。`MapMarker` 加 `photo`、`behind`、`moment: { label? }`，`kind` 多 `'draft'`（选地点时正在放置，虚线缓缓转动）和 `'mentioned'`（这一页讲到但没去过，静止的铅笔草稿戳），这两种在照片地图上也画成邮戳。`MapHandle` 加 `frame(targets, { padding?, animate? })`、`reveal(point, padding?)`。纯函数 `targetBounds`、`clampPadding`、`insidePadded`、`toPadding`、`FRAME_MAX_ZOOM`、`frameMaxZoom`（纸面底图只框一个地方时 `PAPER_SINGLE_MAX_ZOOM` = 7）、`screenPoint` 在 `map/frame.ts`；纸面底图的陆地数据由 `landLoader.loadLand()` 单独下载（独立 chunk）。

**页面里的流程**（「今天」一律 `localToday()`，记录时间戳一律由 ops 内部的 `nowIso()` 写；页面不 `new Date()`）

- **随手记 `/new`**：照片、视频经 `ingestFile` → `prepareMedia` 放进暂存区，草稿里只有 BlobRef 和文字（500ms 防抖，切后台、pagehide、卸载时立即存）。草稿键：没有预设是 `new:home`；有预设按 `wish:<id>`、`place:<id>`、`year:<yyyy>` 的顺序用 `:` 连起来。时间、地点都是建议（`groupIngested`、`suggestPlaces`、`guessPlaceFromNeighbors`、`parseFileNameDate`），点了才写进记录；读不到就留空。收好时：纯文字不建空到访，有照片才建到访；新地方的坐标用照片定位的中位点，所有点都在中位点 150 米内才算精确，否则按最远距离降成街道、区、市（`editor/save.ts` 的 `geoFromPoints`）；`?wish=` 调 `fulfilWish`；然后清掉草稿，replace 到 `/e/<id>`。
- **修改 `/e/:id/edit`**：草稿键 `edit:<id>`；收好时三方合并（`applyEdit`：只写打开以来改过的字段，不覆盖别处同时做的改动）。对方写的话只读。没收好就离开时 `useBlocker` 先问一句，另挂 `beforeunload`。照片的「改拍摄时间」可以「恢复相机时间」（`restoreTakenAtFile`）。
- **待整理 `/tidy`**：`tidyBuckets(index, me)` 的五叠：时间待补的回忆、没有地点的到访、还没放上地图的地方、时间只是估计的照片、等你回一句的话。补好的那件淡出后写入，toast 带「撤销」（会删掉刚为它新建、别处没用到的地方）。「先放着」只记在本机，不改记录。
- **时间线 `/time`**：`timelineVolumes` 按年分卷（新的在前），卷内按月（一月到十二月），只知道年份或季节的回忆放在当年最后的「这一年里」，没有时间的放在最后一卷「时间待补」。卡片每次摆 24 张，滚到附近再摆。只在「全部」视图里显示那年今天（`memoriesOnThisDay`，前后 3 天）、重要时刻和「等你回一句」。
- **故事 `/e/:id`**：自己那一侧的话就地写（700ms 防抖 `upsertVoice`，写空即删），对方没写时显示 `VoiceAwaiting`。删除前写清会一起删掉几次到访、几张照片、两个人的话，以及有几个还没收回的分享里带着它、几个陈列在首页（`sharesHolding`、`sharedNote`：分享包是寄出时的副本，删掉不会自动收回，对话框里给「先去分享里收回」）；删照片、修改页移出照片时同样提醒。删后 replace 到 `/time`。
- **照片 `/m/:id`**：左右翻用 replace，不多留历史。读不到拍摄时间就写「拍摄时间待补」。
- **地方与心愿**：`PlaceEditor` 写入的 `geo.source`：地图上点的 `map`（默认精度「就是这里」）、地名搜索的 `search`（保留结果自己的精度）、「就在这里」的 `device`（点了才定位，按误差选精度）、手填坐标的 `manual`；坐标只按 WGS-84 存。`area` 只会被搜索结果或人自己改。`shareCap` 只有人选过才写；`'hidden'` 在界面上叫「隐去位置」：分享时不写这个地方在哪，在那里拍的照片和写下的话仍跟着回忆带出。合并地方后 replace 到 `/p/<目标>`，删掉地方后 replace 到 `/places`。心愿「想在什么时候」暂存在 `Wish.note`。
- **年度小册 `/review/:year`**：一张都没挑时用 `reviewBook.autoPicks`（重要时刻 > 当年第一次去的地方 > 照片多，最多 9 张，按时间排），只用于展示，不写进库；「收进小册」才 `setYearReview`。写给这一年的话：`upsertVoice` 的目标是 `{ kind: 'review', id: reviewId }`。打印：把小册子 portal 到 body 的 `[data-print-book]`，A5 竖版，`afterprint` 时卸载。
- **相册**：相册封面就是 `album.mediaIds[0]`（「设为封面」= 挪到第一张）；放进相册按照片墙（`mediaTimeline`）的先后。
- **设置**：`updateCouple`、`savePublicConfig`（`since` 写 `YYYY`、`YYYY-MM` 或 `YYYY-MM-DD`，首页按三种都能读）、`changePassphrase`、`setPassphraseFor`、`forgetDevice`（连同本站点在 localStorage 里 `ouratlas:<路径>:` 开头的全部键：设备设置、仓库钥匙、上次是谁、各种提示）、`lock`、`storageUsage`；导出文件名「OurAtlas-回忆册-YYYY-MM-DD.zip」，日期用 `localToday()`。
- **分享**：`/shares/new` 只有一个主按钮「看看访客收到什么样」，预览和访客看到的是同一份计划；对话框里才真正寄出。分享包内容只来自 `planShare` 的白名单，页面之后只用 `finishPlan` 做两类处理：减少（只带小图）或加上两个人主动选的东西（署名 `manifest.from`、信封上的标题与留言）。「这份分享没有带出…」由 `shareReport` 用生成出来的分享包与库里的记录对比得出。地点默认档 `defaultLocation`：最多到城市，涉及的地方设了更低上限时取最保守的一档。寄出：`buildShareFiles` → 存 Share 记录 → `syncNow` → 写进 shares 分支 → 放首页时 `setFeatured` → 记下 `builtAt` → `syncNow`。收回：列出文件 → 提交删除 → 撤下首页 → `revokeShare` → `syncNow`。只从首页撤下不会让链接失效（见过首页的人还能打开），确认框和撤下后的提示都这样说，提示里带「收回它」。分享包里两个人的话不带作者（`author: ''`），访客页用中性墨色。
- **公开首页 `/`**：只读同源的 `./vault/public.json`，不启动解锁、设备恢复或同步；`featured` 的每一项画成一张明信片，滚进视野时才打开那份分享包（同源 `shares/<id>/`），过期、收回或钥匙不对时不显示那张，离线时只显示标题。拆信动画每个会话完整播一次。首页不引入 store：拆完信去哪由 `isUnlockedNow()` 判断（Gate 的代码下载后用 `registerUnlockedCheck` 登记，锁上后又是 false）。

**只记在这台设备上的小事**（不进库、不同步，只存 id 与开关）

| 存储 | 键 | 内容 |
|---|---|---|
| sessionStorage | `ouratlas:<路径>:envelope-opened` | `'1'`：这个会话已经完整播过拆信动画 |
| localStorage | `ouratlas:<路径>:last-person` | `'a'` 或 `'b'`：这台设备上次是谁解开的（不存名字） |
| localStorage | `ouratlas:<路径>:hint:ios-location-off` | iPhone 上「照片没有定位」的提示已经关掉 |
| localStorage | `ouratlas:<路径>:tidy-later:<me>` | 待整理里「先放着」的条目键（`story:`、`visit:`、`place:`、`media:`、`voice:` 加 id） |

`<路径>` 是站点所在的路径（`new URL('.', location.href).pathname`），同一域名下的两个站点互不干扰。

**`src/ui/`** 第二批补上的：`Sheet` 的 `panelRef`；`StoryCard` 的 `headingLevel`；`StampMarker` 的 `postmark`；`Stockbook` 缺省按自己的宽度分行（`stockbookPerRow`）；`Darkroom` 右上角的「照片信息」按钮和只摆前后 40 张的胶片条；`MosaicPhoto` 带过渡名的链接走 View Transitions；`useEscapeLayer`、`useFocusScope` 从 `@/ui` 导出。详见 `src/ui/README.md`。

## 12. 部署

`.github/workflows/deploy.yml`：

- 触发：推送到 `main` 或 `shares`、每天一次定时、手动。
- 步骤：检出 `main` → 若存在 `shares` 分支则检出到 `_shares/` → 运行过期清理（有删除则以无父提交强制更新 `shares` 分支）→ `npm ci && npm run build` → 把 `vault/` 与 `_shares/` 复制进 `dist/vault/`、`dist/shares/` → 发布到 GitHub Pages。
- 同一时间只保留最新一次发布（`concurrency` 取消进行中的旧任务）。

## 13. 长期保存

- **更正**：任何记录都可以修改；地点可以合并；照片可以挪到别的到访；时间和地点可以从「待补」逐步补全。git 历史保留了每一次改动前的密文。
- **取回**：设置里的「导出全部」生成一个 zip：`photos/`（原始文件，按时间和经历命名）、`ouratlas.json`（完整索引，字段含义见本文件）、`回忆录.md`（按时间排列的可读文本，写明每段经历的时间、地点、文字和对应的照片文件名）。不依赖本应用也能读懂。
- **迁移**：存储后端是一个接口。照片多到超出 GitHub 建议容量（仓库约 1 GB）时，可以新增一个后端把 `blobs/` 放到对象存储，而不改动其他部分。设置里显示当前占用。
