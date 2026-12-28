# Novel Studio

Write a novel in Obsidian. Keep the draft in the middle, drag a chapter list to one side and float a note over the page. Save the arrangement for this book.

[Download the plugin](https://github.com/yohanchen1/novel-studio/releases/download/3.6.0/novel-studio-3.6.0.zip) · [Sample book](https://github.com/yohanchen1/novel-studio/releases/download/3.6.0/sample-book-en.zip) · [Watch the full video · 48s](https://yohanchen1.github.io/novel-studio/?film=studio&lang=en) · [简体中文](#novel-studio-1)

## What it does

- **Writing page** — dock chapter list, story memory and notes to either side, or float a note over the draft. Each book saves its own layouts.
- **Story memory** — query characters, events, relationships and beliefs through any chapter, with quotes back to the source Markdown.
- **Assistant** — select a passage and ask a read-only question (`Alt + Shift + K`), or select a sentence and propose an edit (`Alt + K`). You review every change before it is written.

## Installation

Requires Obsidian Desktop 1.5.0 or later.

1. Extract the plugin ZIP. Put the `novel-studio` folder in `.obsidian/plugins/` inside your vault.
2. Reload Obsidian and enable **Novel Studio** under **Settings → Community plugins**. Pick English or Simplified Chinese in the plugin settings.
3. Run **Open Novel Studio workspace** from the command palette. Choose **Add book → Add existing book** and select a folder in your vault. To try the sample, extract it at the vault root and enter `Tideglass`.

## Usage

1. Open the writing view and pick panels under **Panels & notes**. Drag a panel by its title to dock or float it.
2. Save the arrangement under **Layouts**. Press `F8` to hide or restore the panels.
3. Open **Story memory** to search records and set the chapter cutoff.
4. Chat needs Agent Client and a compatible ACP agent. Without them, writing, browsing notes and story memory still work offline.

## Desktop permissions

The plugin is desktop-only because it uses Node.js `fs` and `child_process` for local work:

- **Filesystem (`fs`)** — read and write inside your vault and the plugin's own data folder (revision snapshots, session transcripts, bridge token file). It validates paths so files stay inside the vault and the active book.
- **Process launch (`child_process`)** — only when you set an optional Rust memory engine path in the settings. The engine binary is launched with `execFile` and a fixed argument list, never a shell string. With no engine path set, nothing is launched.

Nothing is sent to a server. Chat context goes only to the ACP agent you configure.

## Documentation

[Installation, shortcuts and backups](./docs/guide.en.md) · [Assistant setup and permissions](./INTEGRATIONS.en.md) · [Build and test](./DEVELOPMENT.en.md) · [MIT license](./LICENSE)

---

# Novel Studio（简体中文）

在 Obsidian 里写长篇小说。正文留在中间，章节目录、人物记忆和设定笔记可以拖到两侧，也可以浮在纸面上。每本书都能保存几套布局。

[下载插件](https://github.com/yohanchen1/novel-studio/releases/download/3.6.0/novel-studio-3.6.0.zip) · [下载样书](https://github.com/yohanchen1/novel-studio/releases/download/3.6.0/sample-book.zip) · [看完整视频 · 48 秒](https://yohanchen1.github.io/novel-studio/?film=studio&lang=zh) · [English](./README.en.md)

[![把章节目录拖到左栏，将全局记忆放在下方，再把设定笔记拖成浮窗。点击播放完整视频。](./media/arrange.zh.webp)](https://yohanchen1.github.io/novel-studio/?film=studio&lang=zh)

## 在写作页摆好手边的东西

打开 **组件与笔记**，勾选要用的面板和库里的 Markdown 文件。按住标题拖到左栏或右栏，松手就能停靠。想把一条设定放到正在写的那句话旁边，就把笔记拖到正文上方，拉住右下角调大小。

写初稿时，选 **布局 → 从空白开始**，存成「独写」。改稿时把资料摆回来，另存一套「推敲」。切换时仍在原章。临时想清静一会儿，按 `F8` 收起面板，再按一次恢复。

## 写到第二章，她还记得什么？

[《潮汐温室》](./demo/潮汐温室/正文)里，岑露听见三声响。到了第二章，她以为堤外有人在敲木桩。打开 **全局记忆**，搜「木槌」，切到 **截至第 1 章**，点 **查看引文**。

> 木槌在水面上敲了三下。

原文只交代了声音。样书作者在第二章把岑露的判断记为「角色误解」。

默认模式会读取 Markdown 文件开头的 `novel_memory` 记录。事件逐条保留，人物状态、关系和认知按人物与主题取截至所选章节的最新记录。换电脑后，带着原稿和笔记就能重建索引。[看两章的记录和原文](./docs/memory.md)

## 问一段，改一句

[![选中设定问 AI，再指定正文中的一句话，审阅修改。点击观看这一段。](./media/assist.zh.webp)](https://yohanchen1.github.io/novel-studio/?film=studio&lang=zh&t=23.22)

选中正文或笔记里的文字，按 `Alt + Shift + K` 只读提问。要改一句话，选中它，按 `Alt + K` 指定目标。对照原句和建议稿，可以再改、拒绝或接受。接受后也能在助手里选择「审阅撤销」。

写作、查资料和回看记忆都可以离线完成。对话需要 Agent Client 和兼容的 ACP 助手，发送时会把所选上下文交给助手。想让助手帮忙摆面板，接入 Studio Bridge 后选 **排列面板**，预览满意再应用。[连接助手与权限说明](./INTEGRATIONS.md)

## 安装

适用于 Obsidian 桌面版 1.5.0 及以上。

1. 解压插件，把 `novel-studio` 文件夹放到知识库的 `.obsidian/plugins/` 下。
2. 重载 Obsidian，在 **设置 → 第三方插件** 启用 Novel Studio。插件设置里可以切换简体中文和 English。
3. 在命令面板运行 **打开 Novel Studio 创作空间**，选 **添加作品 → 添加已有作品**，填入作品文件夹。试用样书时，解压到知识库根目录，填 `潮汐温室`。

[使用手册、快捷键和备份](./docs/guide.md) · [构建与测试](./DEVELOPMENT.md) · [MIT 许可](./LICENSE)
