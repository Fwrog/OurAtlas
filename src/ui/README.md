# src/ui：设计系统

一叠寄了很多年的航空信：米白的纸、低饱和蓝的线、文楷写的字，唯一被强调的是「照片邮票 + 酒红邮戳」。
设计方向见 `docs/ARCHITECTURE.md` 第 9 节；这里写怎么用。

所有组件都从 `@/ui` 导出（`import { Sheet, StampMarker } from '@/ui'`）。旧页面里 `@/ui/Button` 这样的直接路径仍然可用。

## 写页面时的几条规矩

- 颜色、字号、时长只用 `src/styles/tokens.css` 里的变量，新代码只用新名字（见文末对照表）。
- `--ink-faint` 不能用在 `--sea`、`--rice-deep`、`--wine-wash` 上（不到 4.5:1），这些底上的小字用 `--ink-soft`。
- `--wine` 每屏只出现一个实心按钮（`<Button variant="primary">`）。暗房里不用 `--wine`，用 `--wine-on-dark`。
- 断点：`< 768` 手机，`768–1099` 平板，`≥ 1100` 桌面。CSS 里写 `@media (max-width: 767px)`、`(min-width: 768px)`、`(min-width: 1100px)`；JS 里用 `PHONE_QUERY` / `TABLET_QUERY` / `DESKTOP_QUERY`。
- 悬停效果都写在 `@media (hover: hover)` 里；可点目标 ≥ 44×44（最低 40）。
- 动画只动 transform 和 opacity，只在人的动作之后播放（首页邮戳除外）。装饰性动画前先看 `useReducedMotion()`。
- 手机底栏由外壳负责：把底栏高度（含安全区）写进 `--bottom-nav-height`，层级用 `--z-topbar`。抽屉、提示条会自动让开。
- 照片组件不读全局状态，解密走 `BlobSourceProvider`（默认是已解锁的库，分享页换成自己的来源）。

层级（低到高）：`--z-map-ui` 10、`--z-sheet` 20、`--z-topbar` 30（顶栏、手机底栏）、`--z-overlay` 40、`--z-viewer` 45（暗房）、`--z-dialog` 50、`--z-menu` 60、`--z-toast` 80。暗房比对话框和菜单低，所以暗房里的「…」菜单和修改说明的信纸浮层能盖在上面。

## Tokens

| 名称 | 值 | 用途 |
|---|---|---|
| `--rice` | `#F3EEE4` | 页面底色 |
| `--card` | `#FCFAF5` | 明信片、信纸、抽屉、邮票白边 |
| `--rice-deep` | `#EDE6D8` | 集邮册内页、照片解密前的占位 |
| `--sea` | `#DCE4EA` | 地图的海、信封衬里 |
| `--blue` | `#3B5878` | 链接、航空条纹、无封面邮票底 |
| `--blue-line` | `#5E7791` | 要看清的线：输入下划线、心愿虚线（只作线和图形，或 ≥ 4.4:1 的大字） |
| `--rule` | `rgb(94 119 145 / .22)` | 信纸横线、装饰分隔（不能是控件唯一的边界） |
| `--ink` / `--ink-soft` / `--ink-faint` | `#1F2A3A` / `#4A5568` / `#5F6B7C` | 正文 / 次要 / 第三级 |
| `--wine` / `--wine-press` | `#7E2436` / `#661C2B` | 邮戳、主操作 / 按下 |
| `--wine-approx` | `#A65C68` | 「大约」的戳印（只作图形） |
| `--wine-wash` | `#F2E2E0` | 选中态浅底 |
| `--person-a` / `--person-b` | `#284A72` / `#6B4430` | 两个人的墨水 |
| `--darkroom` | `#18202B` | 暗房底；字用 `--darkroom-text` / `--darkroom-soft`，戳用 `--wine-on-dark` / `--wine-approx-on-dark`，焦点用 `--focus-on-dark` |
| `--focus` | `#2F5C8A` | 焦点环 |
| `--danger` | `#9B2C1A` | 只用在删除确认 |

语义：`--on-wine`（酒红底上的字）、`--on-blue`、`--hover-wash`、`--press-wash`、`--line-soft`（顶栏底栏分界）、`--ink-disabled`、`--danger-press`、`--danger-wash`。
装饰：`--airmail-stripe`（航空条纹，用作 `border-image` 或背景）、`--paper-grain` + `--paper-grain-opacity`（≤ .3，不铺在照片上）、`--wave-mark`（28×8 的三重波纹，作 `mask-image`）。

字体：`--font-hand`（文楷）、`--font-ui`（系统无衬线）。文楷字号 `--hand-caption` 15、`--hand-body` 17/18、`--hand-subtitle` 21、`--hand-title` 25、`--hand-page` 30/36、`--hand-year` 56/72、`--hand-addressee`；无衬线 `--ui-xs` 12、`--ui-sm` 13、`--ui-base` 15、`--ui-input` 16。行高 `--leading-caption` 1.7、`--leading-hand` 1.85；段落宽 `--measure` 34em。

动效：`--dur-press` 120ms、`--dur-fade` 180ms、`--dur-slide` 320ms、`--dur-turn` 420ms、`--dur-stamp` 480ms；`--ease-paper`、`--ease-turn`、`--ease-stamp`。

形状与尺寸：`--radius-paper` 2px、`--radius-drawer` 10px；`--shadow-card`、`--shadow-drawer`、`--shadow-envelope`、`--shadow-press`、`--shadow-seal`、`--shadow-stamp`（`filter` 值，齿孔 mask 会剪掉 box-shadow）；`--touch-target` 44px、`--topbar-height` 64px、`--bottom-nav-height`（默认 0，外壳设置）、`--sheet-width` 440、`--sheet-width-wide` 560、`--sheet-width-timeline`。

`src/ui/tokens.test.ts` 解析 tokens.css 检查对比度：改了颜色先跑 `npx vitest run src/ui/tokens.test.ts`。

---

## 照片

### BlobSourceProvider / useBlobSource / useBlobUrl

```ts
interface BlobLike { id: string; mime: string }            // BlobRef 与分享包里的媒体都满足
interface BlobSource { getUrl(ref: BlobLike): Promise<string> }
function BlobSourceProvider(props: { value: BlobSource; children?: ReactNode }): JSX.Element
function useBlobSource(): BlobSource
function useBlobUrl(ref?: BlobLike | null): { url?: string; error?: string; retry: () => void }
```

默认来源是已解锁的库（`useAppStore.getState().getBlobUrl`，按需加载 store）。分享页：

```tsx
const source = useMemo<BlobSource>(() => ({ getUrl: (ref) => opened.getUrl(ref.id, ref.mime) }), [opened]);
<BlobSourceProvider value={source}>…</BlobSourceProvider>
```

- `value` 请用 `useMemo` 保持稳定，否则每次渲染都会重新解密。
- 不要 revoke 拿到的 URL：缓存与回收归提供方。`<img onError={retry}>`：同一个 URL 只重取一次。
- `ref` 为空时什么也不做（用来实现懒加载）。换了文件后旧 URL 立即作废。

### Reveal / BlobImage

照片「显影」：解密前是 `--rice-deep` 方块，图到了从模糊、低饱和过渡到清晰（400ms）。减少动态效果时只淡入。

| Props | 说明 |
|---|---|
| `src?` / `alt` | 图片地址；没有时只显示占位 |
| `placeholder?: ReactNode` | 占位上印的字（地名首字） |
| `fit?: 'cover' \| 'contain'` | 默认 cover |
| `position?: string` | object-position，默认 `50% 40%` |
| `error?: string` / `onError?` | 打不开时的说明 / `<img>` 加载失败 |
| `viewTransitionName?` | 共享元素过渡名 |
| `className?`、`imgClassName?`、`style?` | |

`BlobImage` = `Reveal` 去掉 `src/error/onError`，加 `blob?: BlobLike | null`、`lazy = true`（滚到附近 240px 才解密）。

```tsx
<div style={{ position: 'relative', aspectRatio: '4 / 3' }}>
  <BlobImage blob={media.variants.thumb} alt={media.caption ?? '照片'} placeholder="外" />
</div>
```

注意：两者都是 `position: absolute; inset: 0`，父级必须有定位和尺寸。

### Thumbnail / PhotoTile / PhotoGrid（旧接口，换了新外观）

- `Thumbnail({ blob: BlobLike, alt?, placeholder?, className? })`：方形小图。
- `PhotoTile({ media: Media, fill? })`：一张照片，链接到 `#/m/:id`，带共享元素过渡名。
- `PhotoGrid({ media: Media[], seed?, coverId? })`：照片拼贴（`PhotoMosaic`），种子默认第一张所在的到访。空数组返回 null。

### PhotoMosaic / MosaicPhoto / mosaicLayout / mediaTransitionName

```ts
interface MosaicItem { id: string; width: number; height: number }
interface MosaicCell { id: string; index: number; aspect: number; kind: 'cover' | 'tall' | 'stack' | 'row' }
type MosaicRow =
  | { type: 'row'; cells: MosaicCell[]; fill: boolean }
  | { type: 'tall'; tall: MosaicCell; stack: [MosaicCell, MosaicCell]; tallFirst: boolean };
function mosaicLayout(items: readonly MosaicItem[], options: { width: number; seed: string; coverId?: string; targetRowHeight?: number; gap?: number; maxPerRow?: number; fillSingle?: boolean }): MosaicRow[]
function mediaTransitionName(id: string): string   // 'm-<id>'，缩略图和暗房大图用同一个
```

版式只取决于宽高和种子：同一段故事每次打开都一样。竖图可能排成「一竖两叠」，照片的先后不被打乱（拼贴顺序 ≠ 路线）。

```tsx
<PhotoMosaic
  items={media}                       // 每项要有 id、width、height
  seed={experience.id}
  coverId={experience.coverMediaId}
  renderItem={(m, cell) => (
    <MosaicPhoto photo={m.variants.thumb} alt={m.caption ?? '照片'} kind={m.kind} href={`#/m/${m.id}`}
      viewTransitionName={mediaTransitionName(m.id)} />
  )}
/>
```

`PhotoMosaicProps<T>`：`items`、`seed`、`coverId?`、`renderItem(item, cell)`、`targetRowHeight?`（窄屏 150，否则 200）、`gap?`（8）、`maxPerRow?`（窄屏 3，否则 4）、`fillSingle?`（默认 true：只有一张照片时铺满一行；照片墙这样一组组排下来的地方、故事里封面之外只剩一张的章节传 false，一张也按目标行高摆、靠左）、`aria-label?`、`className?`。
`MosaicPhotoProps`：`photo: BlobLike`、`alt`、`kind?: 'image' | 'video'`、`href?`、`onClick?`、`viewTransitionName?`、`className?`。给了 `viewTransitionName` 又是 `#/…` 链接时，链接带上 react-router 的 `viewTransition`，换页时缩略图连到暗房的大图上（浏览器不支持就直接换页）。

### Darkroom（照片查看器）

```ts
interface DarkroomItem { id: string; kind: 'photo' | 'video'; view: BlobLike; poster?: BlobLike; thumb?: BlobLike; width: number; height: number; alt?: string }
type DarkroomSlot = ReactNode | ((item: DarkroomItem, index: number) => ReactNode);
```

| Props | 说明 |
|---|---|
| `items`、`index`、`onIndexChange(i)` | 受控：左右滑、←/→、两侧按钮、胶片条都走 `onIndexChange` |
| `onClose()` | ×、Esc、下滑（> 120px 或 > .6px/ms） |
| `caption?: DarkroomSlot` | 底部说明层：Postmark（墨色自动换成 `--wine-on-dark`）、说明、地点和时间、「这张照片的故事」 |
| `info?: DarkroomSlot` | 信息层：右上角「照片信息」按钮（`aria-expanded`）、按 i 或上滑打开；开着时 Esc 先收起它 |
| `menu?: DarkroomSlot` | 右上角，放 `<OverflowMenu variant="onDark" />` |
| `filmstrip?` | 桌面底部胶片条，默认两张以上显示；手机不显示。只摆当前这张前后各 40 张，几千张的照片墙也可以开着 |
| `defaultChromeVisible?` | 默认 false：只有照片，点一下出现界面，不会自己消失 |
| `viewTransition?` | 默认 true：当前照片带 `m-<id>` |
| `videoErrorText?` | 视频放不了时的说明 |
| `aria-label?`（默认「看照片」）、`className?` | |

```tsx
<Darkroom items={items} index={i} onIndexChange={(n) => navigate(`/m/${items[n].id}`, { replace: true })}
  onClose={() => navigate(-1)}
  caption={(item) => <PhotoCaption media={byId[item.id]} />}
  menu={(item) => <OverflowMenu variant="onDark" items={menuFor(item)} />} />
```

- 自己渲染到 body（Portal），锁页面滚动，焦点圈在里面，关闭后归还。
- 手势：左右滑跟手（松手 240ms 吸附）、下滑关闭、上滑开信息层、双击 2 倍、两指缩放、放大后拖动。每个手势都有可见按钮。
- 视频先显示封面，点了才解密和播放（原生控件，不自动播放、不循环）。
- 焦点在输入框里时方向键不换照片。没有照片时显示一句话和关闭按钮。
- 库里的照片用 `darkroomItemOf(media)` 转成 `DarkroomItem`（`Media.kind` 的 `'image'` 在这里叫 `'photo'`），分享包里的用 `darkroomItemOfShared(sharedMedia)`。见下面「model 查询结果 → 组件」。

## 信纸、明信片、邮票

### Sheet（信纸抽屉）

桌面：左侧抽屉（`width`：`default` 440 / 平板 400、`wide` 560、`timeline` 最宽 960）。手机：底部抽屉，半开 44dvh / 全开两档，拖手和头部可以跟手拖，从半开再往下拖就关闭。横屏矮屏时在右侧。

| Props | 说明 |
|---|---|
| `open`、`title`、`onClose?` | 不传 `onClose` 就没有关闭按钮，Esc 和下滑也不关 |
| `subtitle?`、`titleLevel?: 1 \| 2 \| 3 \| false`（默认 1）、`hideTitle?` | 内容里已有大标题时 `hideTitle`；页面自己有 h1 时 `titleLevel={false}` |
| `onBack?`、`backLabel?`（「返回」）、`closeLabel?`（「关闭」） | |
| `headerActions?`、`menu?` | 头部右侧；`menu` 放 `<OverflowMenu>` |
| `footer?` | 固定在底部的操作区 |
| `width?: 'default' \| 'wide' \| 'timeline'` | |
| `modal?`、`closeOnBackdrop?`、`closeOnEscape?`、`autoFocus?` | 默认非模态：地图照常可以操作 |
| `animateIn?`（true）、`contentKey?` | 同一张信纸换页：外壳关掉滑入，传 `contentKey={pathname}` 让正文交叉淡入 |
| `mobileSize?: 'half' \| 'full'`（full）、`onMobileSizeChange?` | 手机吸附高度 |
| `aria-label?`、`className?`、`bodyClassName?`、`scrollRef?` | `scrollRef` 指向滚动区（外壳用它记住滚动位置） |
| `panelRef?: Ref<HTMLElement>` | 信纸本身（section）；外壳用它算框选时要让开的范围、换页后把焦点交给信纸 |

横屏矮屏时抽屉在右侧，上沿让开 `--sheet-top`（与安全区取大），下沿让开 `--bottom-nav-height`。

注意：半开时 `footer` 在屏幕外，有 footer 的页面请用 `full`。头部 52px，标题用文楷。

### LetterSheet

```ts
type LetterSheetProps = Omit<ComponentPropsWithoutRef<'form'>, 'children'> & {
  children?: ReactNode; writing?: boolean; airmail?: boolean; as?: 'article' | 'div' | 'section' | 'form'; ref?: Ref<HTMLElement>;
};
function useLetterSheet(): { writing: boolean } | null
```

一张信纸：卡纸白、左边一道半透明酒红线、文楷 18/1.85。手机上内边距 `24px 22px 40px 34px`（右边和红线外的留白相称，页面不必再补）。`writing` 时占满宽度（阅读时最宽 640）；`airmail` 在上沿加航空条纹（只在信纸本身是页面主体时用：口令页、随手记）。

```tsx
<LetterSheet as="form" writing airmail onSubmit={save}>…</LetterSheet>
```

### Postcard / PostcardImage / postcardTilt

| Props | 说明 |
|---|---|
| `id` | 决定倾斜（±1.4° 以内）和邮戳角度 |
| `photo?`、`postmark?`、`children?` | 正面照片（通常 `PostcardImage`）、邮戳（一半压在照片右上角）、照片下的文字 |
| `back?` | 给了就能翻面 |
| `flipped?`、`defaultFlipped?`、`onFlippedChange?`、`hideFlipButton?` | 内置文字按钮「翻到背面」「翻回正面」 |
| `tilt?` | 默认有照片时倾斜；纯文字卡永远不倾斜 |
| `as?: 'article' \| 'div' \| 'li' \| 'section'`、`className?`、`style?`、`aria-label?` | |

`PostcardImage({ photo: BlobLike, width, height, alt, minAspect = 4/5, maxAspect = 3/2, viewTransitionName?, lazy = true, className? })`：画框跟照片比例走，限制在 4:5–3:2。

翻面 420ms；减少动态效果时改成交叉淡入。阅读页里的照片不要用 Postcard（不旋转）。

### StoryCard

```tsx
<StoryCard id={e.id} href={`#/e/${e.id}`} title={e.title} time={e.time} places={places}
  cover={thumb} extraPhotos={more} moreCount={rest} voices={voices} moment={e.moment}
  variant={thumb ? 'photo' : 'text'} viewTransitionName={thumb ? mediaTransitionName(coverId) : undefined} />
```

| Props | 说明 |
|---|---|
| `id`、`href?` / `onClick?` | 整张卡可点（标题链接盖住整张卡，焦点环画在卡上） |
| `title` | 空标题显示「没有名字的回忆」 |
| `time?: FuzzyTime` | 原样保留精度 |
| `places: { id; name }[]` | 空数组写「地点待补」 |
| `cover?: StoryPhoto`、`extraPhotos?`（最多显示 3）、`moreCount?` | `StoryPhoto = BlobLike & { width; height }` |
| `voices: { person: Person; text: string }[]` | 每人最多 2 行；只有一个人写了就只有一段 |
| `moment?: { label?: string }` | 邮戳换成纪念戳 |
| `revisitNote?` | 一行补充，例如「这里来过 3 次」 |
| `variant: 'photo' \| 'text'` | 没有照片时用 text（信纸片段） |
| `viewTransitionName?`、`className?`、`style?` | |
| `headingLevel?: 2 \| 3 \| 4`（默认 3） | 标题层级。放在月份 h3 下面时传 4（时间线就是这样），标题导航不跳级 |

从 `stories.storyCard` 的结果直接得到这些字段：`<StoryCard {...storyCardPropsOf(card, index.couple.people)} href={`#/e/${card.experience.id}`} />`。注意 model 里也有一个叫 `StoryCard` 的类型，同一个文件里两个都要用时把类型改名导入：`import type { StoryCard as StoryCardView } from '@/model/stories'`。

### model 查询结果 → 组件（fromModel.ts）

| 函数 | 说明 |
|---|---|
| `storyCardPropsOf(card: StoryCardView, people: Record<PersonId, Person>): StoryCardData` | 给出 `id title time places cover extraPhotos moreCount voices moment? revisitNote? variant`；`href`、`onClick`、`viewTransitionName` 由页面加。标题原样传；没有照片时 `variant: 'text'` |
| `revisitNoteOf(card)` | 「第 2 次来这里，第一次是 2019 年 6 月 14 日」；卡片上有几个地方时把「这里」换成地方的称呼。第一次的时间最多写到日，只到月或年的保持原样 |
| `storyPhotoOf(media: Media): StoryPhoto` | 缩略图加原图宽高 |
| `darkroomItemOf(media: Media): DarkroomItem` | 说明文字当读屏描述 |
| `darkroomItemOfShared(media: SharedMedia): DarkroomItem` | 分享页用，配合 `BlobSourceProvider` |
| `yearDialMonths(stories.yearMonths(index))` | 转成 `YearDial` 的 `months` |

### StampMarker / describeStamp

照片邮票：白边、齿孔、照片，右上角压一枚酒红邮戳。

| Props | 说明 |
|---|---|
| `photo?: BlobLike \| null` | 没有时是低饱和蓝底上印地名首字 |
| `label` | 地名：首字占位、选中标签、读屏说明 |
| `date?: FuzzyDate` | 邮戳上的时间 |
| `postmark?`（默认 true） | false = 不压邮戳。还没去过、没写过回忆的地方传 false，免得一枚淡淡的「时间待补」戳看起来像盖过章 |
| `count?`、`behind?: (BlobLike \| null \| undefined)[]` | 大于 1 时后面叠出最多 2 层，左上角标数量 |
| `variant?: 'visit' \| 'wish' \| 'moment'`、`momentLabel?` | wish：虚线空邮票位加「愿」；moment：纪念戳 |
| `dimmed?` | 其他年份：缩成小齿孔方块，仍然能点（命中区不变小） |
| `selected?` | 外圈墨线，下方出现地名标签；按钮上写 `aria-current` |
| `size?: 'map' \| 'card'` | map 44×54（选中 60×74）；card 96×118（手机 84×104） |
| `onClick?` / `href?` | 按钮 / 链接（`#/…` 走路由）；都没有时是 `role="img"` |
| `aria-label?`、`className?` | 默认由 `describeStamp` 生成 |

```tsx
<StampMarker label={place.name} photo={cover} date={last.time.start} count={visits.length}
  selected={selected} dimmed={!inYear} onClick={() => select(place.id)} />
```

根元素上有 `data-variant`、`data-size`、`data-selected`、`data-dimmed`、`data-count`，地图层可以据此做动画（盖戳 `--dur-stamp`、缩成齿孔 `--dur-fade`）。

### Stockbook / StockbookRow / StockbookSlot

集邮册内页：邮票的下半截插在半透明插条里。

- `Stockbook({ children, perRow?, layout?: 'rows' | 'scroll', aria-label?, className? })`：`perRow` 缺省时按集邮册自己的宽度算（`stockbookPerRow(width)`：每格至少 112px、间距 24、两端各 16；375 的手机 2 枚、440 的抽屉 3 枚、560 的宽抽屉 4 枚），量到之前先按桌面 4、手机 3；`scroll` 只有一条横向滚动（时间线顶部的入口）。
- `StockbookRow({ children, scroll?, className? })`：自己分组时用。
- `StockbookSlot({ stamp, caption?, date?, className? })`：邮票，下面是名字（文楷 15）和日期（无衬线 12，`--ink-soft`）。

```tsx
<Stockbook aria-label="我们的重要时刻">
  {moments.map((m) => (
    <StockbookSlot key={m.id} stamp={<StampMarker size="card" variant="moment" momentLabel={m.label} … />}
      caption={m.label} date={<FuzzyTimeText time={m.time} />} />
  ))}
</Stockbook>
```

### Postmark

| Props | 说明 |
|---|---|
| `date?: FuzzyDate` | 缺省 = 时间待补（淡环，中央留空） |
| `label?` | 地名（≥ 84px 沿环排字）；纪念戳的名称（印在上弧；与库里的上限一致，最多 8 个字，7–8 个字时字号缩小印全，读屏念全名） |
| `size?` | 默认 56。< 28 只画环；28–43 只印年份；≥ 44 印年份与日期 |
| `variant?: 'visit' \| 'wish' \| 'draft' \| 'mentioned' \| 'commemorative'` | draft 是正在放置的位置，虚线缓缓转动；mentioned 是讲到但还没去过的地方，铅笔色虚线，不动。纪念戳外圈占去一部分直径，建议卡片 72、地图 38 |
| `count?`、`dimmed?`、`selected?`、`decorative?`、`title?`、`className?` | 纪念戳不叠戳 |

工具：`hashString(text)`、`postmarkTilt(value)`（大约时的歪斜）、`postmarkPlacementTilt(seed)`（压在卡片上的角度，±12°）。墨色可以用 `--postmark-ink` / `--postmark-approx-ink` 从外面覆盖。

## 两个人写的字

`personInk(person)`：`Person.color` 在卡纸白上 ≥ 4.5:1 时用它，否则 `var(--person-a|b)`。`formatWrittenAt(iso)` →「2024 年 5 月 20 日」。

- `Signature({ person, writtenAt?, className? })`：署名，可带「写于 …」。
- `PersonBadge({ person, className? })`：名字（文楷粗体，用这个人的墨色）。
- `VoiceBlock({ voice, person, signature = true, className? })`：一段话，段首一道竖笔画，段末署名。
- `VoiceEditor({ person, value, onChange(text), placeholder = '在这里写几句', writtenAt?, signature = true, minRows = 3, ruled = true, autoFocus?, disabled?, onBlur?, aria-label?, id?, className?, ref? })`：在信纸横线上写字，墨色和光标是这个人的颜色。
- `VoiceAwaiting({ person, children?, className? })`：还没写的人：两道淡横线加「等{名字}来写」。

两个人的文字靠墨色、署名、段首笔画一起区分，不要只换颜色。

```tsx
{voices.a ? <VoiceBlock voice={voices.a} person={a} /> : <VoiceAwaiting person={a} />}
```

### PlaceChip

`PlaceChip({ place?: { id; name } | null, href?: string | false, onClick?, missingText = '地点待补', size?: 'sm' | 'md', className? })`：地址签。默认链接到 `#/p/:id`；`href={false}` 只是一张签；`onClick` 渲染成按钮（「补上地点」）。没有地点时是虚线空签，不用红色。

### EmptyState

`EmptyState({ title?, children?, action?, illustration?: 'envelope' | 'stamp' | 'postcards' | 'none' | ReactNode, size?: 'page' | 'inline', className? })`：一句邀请加一个操作。旧用法 `<EmptyState>一句话</EmptyState>` 仍然可用。

```tsx
<EmptyState size="page" illustration="envelope" title="第一封信，写在哪里？"
  action={<Button variant="primary" href="#/new">写一段</Button>} />
```

## 时间

### PostcodeDate（邮编格日期）

年 4 格、月 2 格、日 2 格（`withTime` 加时分）。填到哪一格就是哪一级精度，后面不补。年份填好后出现：春夏秋冬（只在月份为空时）、「大约」（任何精度）、「我们自己的说法」（写进 `FuzzyDate.note`）。左边一枚邮戳实时预览。

| Props | 说明 |
|---|---|
| `value?: FuzzyDate`、`onChange(next?: FuzzyDate)` | 读得出来的每一次变化都通知；清空时传 `undefined`。写错的值不会传出去，只在下面提示 |
| `source?: 'exif' \| 'file' \| 'manual' \| 'unknown'` | 一行小字：「照片里读到的」「文件里记的时间，可能不准」（file 既可能是视频容器时间，也可能是相机文件名）「我们填的」。改过以后由调用方改成 manual；需要更具体的说法（例如视频「可能是转码时间」）时不传 source，由页面自己写 |
| `withTime?`（false）、`label?`（「时间」，false 只给读屏）、`preview?`（true）、`allowNote?`（true）、`clearable?`（true）、`disabled?`、`autoFocus?`、`className?` | |

```tsx
<PostcodeDate value={media.takenAt} source={media.takenAtSource}
  onChange={(next) => update({ takenAt: next, takenAtSource: next ? 'manual' : 'unknown' })} />
```

- 从不用今天作默认值；`value` 为空时格子全空。
- 输入：只收数字（全角也认），填满自动跳下一格，月份第一位 2–9 直接跳，空格里退格回上一格。
- `readPostcode(drafts: PostcodeDrafts, extras: PostcodeExtras)` 是同样规则的纯函数版。

### FuzzyTimeField

`FuzzyTimeField({ value?: FuzzyTime, onChange(next: FuzzyTime), source?, endSource?, withTime?, label = '什么时候', disabled?, className? })`：一段时间，默认一个邮编格，「加上结束时间」再出现第二个。`fuzzyTimeProblem(time)` 返回「结束早于开始」的提示。

### YearDial（邮戳日期轮）

| Props | 说明 |
|---|---|
| `years: readonly number[]` | 有回忆的年份（会去重、从早到晚排） |
| `value: number \| 'all' \| 'unknown'`、`onChange(next)` | 滚动停稳（scrollend 或 120ms 没动）、点选、键盘切换后才调用 |
| `onReselect?(value)` | 再点一下已经选中的那一项时调用（地图用它把这一年或全部的邮票重新框进视野）；选中的年份能展开月份尺时，同时展开 |
| `showAll?`（true，「全部」在最前）、`showUnknown?`（false，「待补」在最后） | |
| `months?: Record<year, (number \| 'unknown')[]>`、`month?: number \| 'unknown' \| null`、`onMonthChange?` | 三个都给了，再点一次居中的年份会展开月份尺：整年、1–12、不详；有回忆的月份下面一个酒红小点 |
| `compact?` | 44px 高（时间线抽屉顶部） |
| `aria-label?`（「按年份翻看」）、`className?` | |

键盘：←/→（↑/↓）逐个切换，Home/End 到两端；月份尺里 Esc 收起。`role="radiogroup"`，只有选中的一项在 Tab 顺序里。

### FuzzyDateText / FuzzyTimeText / FuzzyDateInput / FuzzyTimeInput

不变：`FuzzyDateText({ date?, short?, showNote?, emptyText?, className? })`、`FuzzyTimeText({ time?, … })`。旧的文本输入 `FuzzyDateInput` / `FuzzyTimeInput` / `readDate` / `readTime` 保留给还没改的页面，新页面用 `PostcodeDate`。

## 控件

- `Button`：`variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'text'`、`size?: 'sm' | 'md' | 'lg'`、`loading?`、`loadingText?`、`iconStart?`、`iconEnd?`、`block?`；给 `href` 渲染成链接（`#/…` 走路由）。primary 是酒红底卡纸白字、2px 圆角，每屏最多一个；`text` 是蓝色带下划线的文字按钮（命中区自动扩到 44）。按钮文字写清会发生什么，后面不加箭头。
- `IconButton`：必填 `aria-label` 和 `icon`；`variant?: 'ghost' | 'secondary' | 'primary' | 'danger' | 'onDark' | 'paper'`（onDark 暗房里，paper 压在地图上的卡纸圆钮）、`size?`、`loading?`、`pressed?`。
- `OverflowMenu({ items: MenuEntry[], label = '更多操作', align = 'end', variant = 'ghost', size = 'md', className? })`：右上角的「…」。修改、分享、删除都收在这里；没有可用项时不渲染。
- `Menu({ trigger, items, align?, aria-label?, className? })`：下拉菜单。
- `Chip({ selected, onChange?(selected), children, icon?, font?: 'hand' | 'ui', ...button })`：可切换的签（`aria-pressed`）。选中时酒红浅底、2px 酒红边，`icon` 的位置换成一个勾，不只靠颜色区分。
- `SuggestionChip({ label, detail?, icon?, accepted, onToggle(accepted), ...button })`：识别出的建议（地名、时间）：未采纳是虚线，采纳后酒红浅底加勾，再点撤销。照片里读到的定位只是建议，不要自动采纳。
- `ChipGroup({ children, aria-label?, aria-labelledby?, layout?: 'wrap' | 'scroll', className? })`。
- `TextInput`：新增 `variant?: 'box' | 'line'`（line 是只有下划线的输入，用在信纸上）；`hand?`、`size?`、`prefix?`、`suffix?`、`invalid?`。
- `TextArea`：新增 `variant?: 'box' | 'letter'`、`ruled?`（letter 时默认 true，画信纸横线）；`hand?`、`minRows?`、`maxRows?`、`invalid?`。
- `Field`、`Select`、`Checkbox`、`Switch`、`SegmentedControl`、`Tabs`（选中项下面一道酒红波纹）、`Tooltip`、`Spinner`、`Dialog`、`ConfirmDialog`、`Toast` / `useToast`（纸条样式，自动让开底栏）：接口不变。地点、年份、月份不要用 `Select`，用地址签建议、日期轮和邮编格。
- `Wordmark({ size = 28, withTagline?, decorative?, className? })`：「OurAtlas」字标（SVG 路径，颜色跟随 `color`）；`withTagline` 在下面写文楷「时空情书」。
- `useMediaQuery(query, fallback?)`、`useIsMobile()`（< 768）、`useIsPhoneLayout()`（手机竖屏，横屏矮屏不算）、`usePrefersReducedMotion()`、`useReducedMotion()`（加上低端设备）、`isLowEndDevice()`、`BREAKPOINTS`、`PHONE_QUERY`、`TABLET_QUERY`、`DESKTOP_QUERY`、`SHORT_LANDSCAPE_QUERY`、`HOVER_QUERY`、`REDUCED_MOTION_QUERY`、`MOBILE_QUERY`（= PHONE_QUERY）。
- `contrastRatio(a, b)`、`isReadableInk(hex)`、`CARD_HEX`：保存 `Person.color` 前校验。
- `useEscapeLayer(active, onEscape)`、`useFocusScope(ref, active, { trap, initialFocus?, restoreFocus? })`：自己做浮层（不用 `Dialog` / `Sheet`，例如地图上的明信片浮层）时用。Esc 只交给最上面一层；打开时把焦点移进容器、关闭时归还，`trap` 为 true 时 Tab 在里面循环。容器要有 `tabIndex={-1}`。

## 旧变量名 → 新名字

旧名仍然有效（都指向新色板），现有页面不用马上改；新代码只用右边的名字。

| 旧名 | 新名 |
|---|---|
| `--paper-sea` | `--sea` |
| `--paper-land`、`--surface`、`--surface-raised` | `--card` |
| `--surface-page` | `--rice` |
| `--surface-sunken` | `--rice-deep` |
| `--stamp` | `--wine` |
| `--stamp-hover` | `--wine-press` |
| `--stamp-soft`、`--surface-selected` | `--wine-wash` |
| `--stamp-faint` | `--wine-faint` |
| `--stamp-ink-light` | `--wine-approx` |
| `--mist`、`--border-control` | `--blue-line` |
| `--wish` | `--blue-line`（心愿黄退役） |
| `--wish-ink`、`--text-link` | `--blue` |
| `--wish-soft` | `--sea` |
| `--text` | `--ink` |
| `--text-secondary`、`--border-control-hover` | `--ink-soft` |
| `--text-tertiary` | `--ink-faint` |
| `--text-disabled` | `--ink-disabled` |
| `--text-on-stamp` | `--on-wine` |
| `--text-on-ink` | `--card` |
| `--surface-hover` / `--surface-active` | `--hover-wash` / `--press-wash` |
| `--danger-hover` / `--danger-soft` | `--danger-press` / `--danger-wash` |
| `--focus-ring-color` | `--focus` |
| `--line`、`--line-strong` | 装饰用 `--rule`，要看清的线用 `--blue-line` |
| `--radius-xs`、`--radius-sm`、`--radius-md` | `--radius-paper`（都是 2px） |
| `--radius-lg` | `--radius-drawer` |
| `--shadow-sheet`、`--shadow-raised` | `--shadow-card` |
| `--shadow-overlay` | `--shadow-drawer` |
| `--duration-fast` / `--duration-normal` / `--duration-slow` | `--dur-press` / `--dur-fade` / `--dur-slide` |
| `--ease-out` / `--ease-in-out` | `--ease-paper` / `--ease-turn` |
| `--text-xs` … `--text-3xl` | 无衬线 `--ui-*`，文楷 `--hand-*` |
| `--weight-*` | 直接写 400 / 500 / 700 |
