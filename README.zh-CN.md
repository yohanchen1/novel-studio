[English](./README.md) | **简体中文**

# Novel Studio

在 Obsidian 里写长篇小说。正文留在中间，章节目录、人物记忆和设定笔记可以拖到两侧，也可以浮在纸面上。每本书都能保存几套布局。

[下载插件](https://github.com/yohanchen1/novel-studio/releases/download/3.6.1/novel-studio-3.6.1.zip) · [下载样书](https://github.com/yohanchen1/novel-studio/releases/download/3.6.1/sample-book.zip) · [看完整视频（48 秒）](https://yohanchen1.github.io/novel-studio/?film=studio&lang=zh)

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

**社区插件市场安装**（上架审核中，通过前请先手动安装）：

1. 打开 **设置 → 第三方插件**，选择 **浏览**。
2. 搜索 **Novel Studio**，安装并启用。

**手动安装：**

1. 解压插件，把 `novel-studio` 文件夹放到知识库的 `.obsidian/plugins/` 下。
2. 重载 Obsidian，在 **设置 → 第三方插件** 启用 Novel Studio。插件设置里可以切换简体中文和 English。

## 使用

在 **设置 → Novel Studio** 中切换中英文、预览主题、调整排版与侧栏宽度，并查看当前记忆模式。外部引擎的改动在重载插件后生效。

1. 在命令面板运行 **打开 Novel Studio 创作空间**，选 **添加作品 → 添加已有作品**，填入作品文件夹。试用样书时，解压到知识库根目录，填 `潮汐温室`。
2. 在 **组件与笔记** 里挑面板，按住标题拖到左栏、右栏或正文上方。
3. 在 **布局** 菜单保存当前摆放；按 `F8` 收起或恢复面板。
4. 打开 **全局记忆**，搜索记录并设定章节截止。
5. 对话需要 Agent Client 和兼容的 ACP 助手。没有它们时，写作、查资料和回看记忆照常离线可用。

## 桌面权限

插件仅支持桌面端，本地功能用到了 Node.js 的 `fs` 和 `child_process`：

- **文件系统（`fs`）** — 编辑前校验文件位置，稿件通过 Obsidian 的知识库接口读写。修改记录和会话保存在插件目录中。启用 Studio Bridge 后，服务只监听本机回环地址，连接文件保存在插件目录。
- **进程启动（`child_process`）** — 内置索引在 Obsidian 中运行。配置外部 Rust 引擎后，插件通过 `execFile` 传入独立参数启动引擎。每次调用在系统临时目录写入 JSON 请求，结束时尝试删除。引擎使用插件目录下的 `memory.sqlite`。

Novel Studio 本身不发起任何网络请求，也不发送遥测数据。对话时只会把你选定的上下文交给你自己配置的 ACP 助手。

## 文档

[使用手册、快捷键和备份](./docs/guide.md) · [连接助手与权限说明](./INTEGRATIONS.md) · [构建与测试](./DEVELOPMENT.md) · [MIT 许可](./LICENSE)
