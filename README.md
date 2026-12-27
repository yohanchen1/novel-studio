[![Novel Studio · Obsidian 桌面端长篇写作插件，播放 40 秒短片《潮汐温室》](./media/cover.zh.webp)](https://yohanchen1.github.io/novel-studio/?lang=zh)

<p align="center">
  <a href="./README.en.md">English</a> ·
  <a href="https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/novel-studio-3.5.1.zip"><strong>下载插件 3.5.1</strong></a> ·
  <a href="https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/sample-book.zip">下载样书</a> ·
  <a href="https://yohanchen1.github.io/novel-studio/?lang=zh">40 秒短片</a> ·
  <a href="./docs/film.md">分镜与字幕</a>
</p>

**Novel Studio** 让你在 Obsidian 里写长篇。正文留在原生 Markdown 编辑器，章节目录、人物记忆和设定笔记放在手边。换一章，笔记可以留在原位，记忆可以停在更早的一章。

适用于 **Obsidian 桌面版 1.5.0 及以上**。支持简体中文和 English。本地写作、资料检索与记忆回放都可以离线使用，无需账号或 AI 服务。

![《潮汐温室》第一章。左侧切章，中间写稿，右侧同时打开作品相关与全局记忆](./media/workspace.png)

[安装与试写](#安装与试写)　·　[长期记忆](#长期记忆如何工作)　·　[面板和快捷键](#把写作页摆成你习惯的样子)　·　[数据与备份](#数据与备份)　·　[排查问题](#常见问题)

## 安装与试写

[带字幕观看](https://yohanchen1.github.io/novel-studio/?lang=zh&cc=zh) · [打开 MP4](https://yohanchen1.github.io/novel-studio/media/demo.mp4) · [直接阅读两章原稿](./demo/潮汐温室/正文)

1. 下载 [Novel Studio 3.5.1](https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/novel-studio-3.5.1.zip)。将压缩包里的整个 `novel-studio` 文件夹放进测试库的 `.obsidian/plugins/`。打开 `.obsidian/plugins/novel-studio/`，确认其中直接包含 `main.js`、`manifest.json` 和 `styles.css` 三个文件。
2. 重新加载 Obsidian，在 **设置 → 第三方插件** 启用 Novel Studio。想换语言，可到 **设置 → Novel Studio → 界面语言**。工作室会立即更新，重载插件后命令和侧栏提示也会更新。
3. 把[样书《潮汐温室》](https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/sample-book.zip)解压到测试库根目录。打开命令面板，运行 **打开 Novel Studio 创作空间**，选 **添加作品 → 添加已有作品**。在作品文件夹填 `潮汐温室`，点 **加入作品库**。预览应显示 6 份 Markdown 文档。
4. 打开第二章《潮尺》。在右栏 **全局记忆** 搜 `木槌`，保持「全书 · 最新」，就能看到岑露以为有人在堤外敲木桩。把时间切到「截至第 1 章」，点 **查看引文**。那时的原句只写了三声响。
5. 在 **作品相关 → 设定集** 打开 **潮汐钟**。规则说，水升到白线才会连响三次。再看第二章，白线已经沉到水下了。按 `F8` 收起面板，接着写你的解释。

[短片的英文版](https://yohanchen1.github.io/novel-studio/?lang=en)和[英文样书 Tideglass](https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/sample-book-en.zip)使用同一条线索。两部样书均为虚构。短片用插件在离线测试环境中渲染，片尾另写了一句示范，下载的样书停在续写前。

<details>
<summary><strong>已经有稿件，怎样加入作品库？</strong></summary>

每本书选一个库内文件夹。假如作品在 `创作/冬港`，就填 `创作/冬港`。不要选择上一级的 `创作`。添加已有作品会读取文件并建立索引，保留现有 Markdown。

```text
冬港/
├── 正文/
│   ├── 第0001章-引航.md
│   └── 第0002章-雾笛.md
├── 设定集/
│   └── 航线.md
├── 大纲/
│   └── 第一幕.md
└── 笔记/
    └── 待查资料.md
```

本地模式也识别 `Chapters/Chapter 0001 - Harbor.md`、`Worldbuilding/` 和 `Outlines/`。正文文件名没有数字时，在文件开头用 `chapter: 1` 指定章号。书外笔记可以通过 **组件与笔记 → 全库笔记** 并排打开。

从空白开始时，选 **添加作品 → 创建新作品**，指定库内已有的上级目录和书名，再点 **新建章节**。

</details>

## 长期记忆如何工作

**事件会累积，人物状态会变化，角色的判断也可能是错的。** 你决定哪些细节值得记住。默认模式读取稿件或笔记开头的 `novel_memory` 属性。关掉对话、重启 Obsidian、换电脑后，带着这些 Markdown 文件就能重新构建故事时间线。

[![在第二章搜索木槌，切回第一章并展开引文](./media/recall.zh.webp)](https://yohanchen1.github.io/novel-studio/?lang=zh&t=9.40&cc=zh)

| 在第二章写作时 | 截至第 1 章 | 全书 · 最新 |
| --- | --- | --- |
| 岑露在哪里值班 | 南岸温室 | 东堤 |
| 已发生的事 | 浮标敲了三下 | 浮标敲了三下，潮尺白线消失 |
| 岑露对木槌的判断 | 还没有这条记录 | 她以为有人敲桩，标为「角色误解」 |

### 亲手记一条伏笔

在[第一章《浮标》](./demo/潮汐温室/正文/第0001章-浮标.md)的源码模式下，找到开头的 `novel_memory:`。在现有记录后、结尾的 `---` 前加上这条记录，保持缩进。

```yaml
  - kind: state
    person: 岑露
    subject: 随身物品
    text: 铜钥匙
    quote: 取下挂在墙上的铜钥匙。
```

保存后等自动索引完成，在「全局记忆」里搜 `铜钥匙`。第二章没有更新这个主题，所以钥匙仍在。若她在第二章交出了钥匙，给第二章追加一条同名人物、同一主题的新状态，就能来回核对交接前后。原来的记录保留在第一章。

插件先排除截止章之后的记录，再按 **类型、人物、主题** 取最新的状态、关系与认知。事件逐条保留。`quote` 是你保存的原文片段，改过正文后要重新核对。**普通段落可以检索，只有显式记录会进入记忆。** 片中的误解由样书作者用 `truth: false` 标注。

[完整字段与两章示例](./docs/memory.md) · [本地读取代码](./plugin/src/local-index.js) · [时间回放代码](./plugin/src/local-memory.js) · [可选的 SQLite 引擎](./INTEGRATIONS.md)

## 把写作页摆成你习惯的样子

| 想做什么 | 在写作页操作 |
| --- | --- |
| 边写边翻设定 | **作品相关** 自动汇集本书资料。「资料」按文件夹列出文件，「笔记」保留原来的组件笔记。每部作品都有这个入口，资料范围按书保存。 |
| 同时开几份笔记 | 在 **组件与笔记** 选择左栏、右栏或浮窗，再勾选 **本书文稿** 或 **全库笔记** 中的文件。拖动面板手柄排序，拖边缘调大小。用 **保存组合** 记住布局。 |
| 只看主角当时知道的事 | **章节记忆** 跟着当前章显示事件和人物状态。**全局记忆** 可以独立选时间点，再按人物、事件、关系或认知筛选。 |
| 修改一份设定 | 点笔记面板的铅笔。`Ctrl + S` 或 `⌘ + S` 写回该笔记。看到“草稿已保留”时，改动还在插件草稿中。 |
| 保持写作节奏 | `Alt + ←` / `Alt + →` 切章。`F8` 收起或恢复面板。`Esc` 可先退出展开阅读，再退出写作。 |
| 只请助手改一段 | 配好可选助手后，选中本书的正文或笔记文字，按 `Alt + K` 指定目标。检查引用和选区，发送后审阅修改提案。 |

[并排打开设定](./media/reference.png) · [查看面板选择器](./media/components.png) · [展开阅读引文](./media/memory.png) · [专注写作](./media/focus.png)

### 试一次只改一句

在第二章里只选中“那道白线已经沉到水下。”，按 `Alt + K`。确认目标是这一句，再把设定笔记《潮汐钟》加为引用。试着问“借手电筒的光写清水位，先别解释敲击声”。这样，助手能参考潮汐钟的规则，修改目标仍是正文里选中的一句。

接入兼容助手和 Studio Bridge 后，可以在审阅时对照原句与提案。试着拒绝一次，确认原句保留。等待期间如果自己改过那句话，请重新选取再试。[连接写作助手](./INTEGRATIONS.md#写作助手)

## 数据与备份

| 你想保留的内容 | 备份位置 |
| --- | --- |
| 原稿、设定与默认长期记忆 | 整部作品的 Markdown 文件夹。单独打开的书外笔记也要另外备份。 |
| 书架、布局、组件笔记和侧栏草稿 | 插件目录下的 `data.json`。升级时只替换程序的三个文件。 |
| 工作室修改快照和本地会话 | 插件目录下的 `.studio-revisions/` 和 `.studio-sessions/`。这些文件可能含原文。 |
| 可选 Rust 引擎的结构化记忆 | 关闭相关进程后，连同作品一起备份 `memory.sqlite` 及其现存的 `-wal`、`-shm` 伴随文件。 |

默认本地模式无需联网。外部引擎使用单独的书架与 SQLite 数据库，切换模式要重新添加作品，YAML 和数据库记录分别维护。Studio Bridge 默认关闭，启用后会在回环地址启动带凭据的服务，`bridge.json` 应保密。

写作助手依赖另装的 Agent Client 和兼容的 ACP 助手。发送请求可能把选区、引用、附件和上下文交给所选服务商，账号、费用、留存策略和工具权限取决于配置。[连接说明与权限边界](./INTEGRATIONS.md)

## 常见问题

<details>
<summary>加了书却看不到章节或记忆？</summary>

先核对作品根目录、章节号和 YAML 缩进。本地索引跳过隐藏路径和超过 8 MiB 的文件。修改过文件后，从章节目录页点 **更新本书索引**。写作页里的 **刷新全局记忆** 只重新查询已有索引。还要检查是否切到了外部引擎、限定了时间点或留下了类型筛选。

</details>

<details>
<summary>右边找不到作品相关或全局记忆？</summary>

按 `F8` 确认已退出专注模式，再用顶栏 **作品相关**，或在 **组件与笔记** 中勾选「全局记忆」并选择右栏。窗口较窄时，侧栏可能以抽屉形式展开。已保存的空布局也会被保留。

</details>

<details>
<summary>原文和引文已经不一样了，怎么办？</summary>

「查看引文」显示保存时的摘录。点旁边的章节名核对现稿，在原记录里修订 `quote` 和摘要。修改笔记时如提示文件已变化，请先对照新文件与保留的草稿，再保存。

</details>

[版本与校验文件](https://github.com/yohanchen1/novel-studio/releases/tag/3.5.1) · [构建、测试和制作演示](./DEVELOPMENT.md) · [报告问题](https://github.com/yohanchen1/novel-studio/issues/new) · [MIT](./LICENSE) · [第三方许可](./THIRD_PARTY_NOTICES.txt)

报告问题时请用虚构片段复现，附插件和 Obsidian 版本、操作系统及操作步骤。请勿上传自己的稿件、聊天记录或连接凭据。
