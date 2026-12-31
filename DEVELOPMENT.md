[← Novel Studio](./README.zh-CN.md)　·　[English](./DEVELOPMENT.en.md)　·　[连接说明](./INTEGRATIONS.md)

# 构建与调试

## 最短的验证路径

在仓库根目录使用 Node.js 24 和 npm。用单独的测试库开发，样稿取自 [demo](./demo)。

```sh
npm ci
npm run build
npm run check
npm --prefix plugin run test:ui
node bench/agent/workspace.cjs --english
node bench/agent/workspace.cjs --live
node bench/agent/workspace.cjs --notes
```

`verify` 从 `plugin/src/` 构建，检查生成文件，运行 ESLint 和 Node 测试。界面测试使用 Playwright Core，需本机有 Chrome、Edge 或 Chromium。找不到浏览器时把 `CHROME_PATH` 设为可执行文件的绝对路径。

| 改动位置 | 从这里开始 | 如何验证 |
| --- | --- | --- |
| 书架与章节 | [library.js](./plugin/src/library.js) · [chapters.js](./plugin/src/chapters.js) | 添加已有文件夹，先看预览数量，再打开第一章 |
| 写作、组件、浮窗 | [writer.js](./plugin/src/writer.js) · [writing-space.js](./plugin/src/writing-space.js) | `node bench/agent/workspace.cjs --writing --preview` |
| 语言和窄栏 | [i18n.js](./plugin/src/i18n.js) · [en.json](./plugin/src/en.json) · [布局测试](./bench/agent/language.cjs) | 切到 English，检查 228–480 像素的侧栏与组件选择器 |
| 本地记忆 | [local-index.js](./plugin/src/local-index.js) · [local-memory.js](./plugin/src/local-memory.js) | `node --test plugin/test/local-index.test.js`，再跑下方的双语样书测试 |
| 修改审阅 | [targets.js](./plugin/src/targets.js) · [review.js](./plugin/src/review.js) | `node --test plugin/test/targets.test.js`，再跑 `test:ui` |
| 播放器 | [site](./site) · [播放器测试](./bench/film/test-player.cjs) | `npm --prefix plugin run test:player` |

新增界面文字时通过 `tr()` 取翻译。正文、文件路径、组件自定义名称和持久化标识应保持原样。只改源码，使用 `npm --prefix plugin run build` 重新生成 `plugin/main.js`、`plugin/styles.css` 和校验清单。

## 在 Obsidian 里复核

将 `plugin/` 下的 `main.js`、`styles.css`、`manifest.json` 放入测试库的 `.obsidian/plugins/novel-studio/`。重载插件，打开开发者工具，在 Console 看异常，在 Sources 定位打包的 `main.js`。Windows/Linux 常用 `Ctrl + Shift + I`，macOS 用 `Cmd + Option + I`。

1. 按[安装与试写](./docs/guide.md#安装与试写)添加样书。首次加载、从空书架添加和切换语言都要测。
2. 在第二章把全局记忆切到第一章。展开引文，切换正文，确认面板与时间点保留。再按两次 `F8` 检查布局恢复。
3. 打开设定笔记，留下草稿，再从另一个编辑器改动磁盘文件。检查保存时能识别冲突。回到正文确认光标和文字保持正确。
4. 只在测试库验证可选助手。对同一处测试拒绝、接受和撤销。不要用真实稿件作为公开问题附件。

离线界面测试使用内存中的 Obsidian 接口和编辑器替身。真实桌面端的输入法、快捷键、插件冲突和焦点行为需要单独检查。

## 可选引擎

```sh
cargo test --locked --manifest-path engine/Cargo.toml
cargo build --release --locked --manifest-path engine/Cargo.toml
node bench/agent/memory-example.cjs
node bench/agent/memory-example.cjs --english
```

最后两条命令用不同的临时 SQLite 库，在新进程里查询第 2、1、2 章。详见[预期值和存储方式](./INTEGRATIONS.md#用临时库验证长期记忆)。

## 重建短片

先运行 `verify`。另外准备 FFmpeg、FFprobe 和支持 H.264 的浏览器。编码需要 libx264、AAC、mov_text 和 libwebp。片中用到 Noto Serif SC、Noto Sans SC、Baskerville Old Face 与 Georgia，系统字体差异可能改变换行。构建插件无需生成影片。

```sh
node bench/agent/workspace.cjs --demo
node bench/agent/workspace.cjs --demo --english
node bench/film/render.cjs zh proof
node bench/film/render.cjs en proof
```

[样书测试](./bench/agent/demo.cjs)只读两份虚构样书，检查每种语言的 6 份文档、6 条记录和引文。测试在 `temp/demo/{zh,en}/` 生成界面和定位信息。`proof` 将关键帧及封面底图写入 `temp/film/{zh,en}/`。用 `node bench/film/render.cjs en sample 9.4 18.5 27` 只检查几个时刻。

```sh
node bench/film/render.cjs zh film
node bench/film/render.cjs en film
node bench/film/render.cjs zh hero
node bench/film/render.cjs en hero
node bench/film/render.cjs zh loop
node bench/film/render.cjs en loop
node bench/film/package.cjs
npm --prefix plugin run test:player
```

`film` 默认复用仓库 `media/demo.mp4` 里的音轨。也可在 `film` 后指定自己拥有的 40 秒混音文件。`hero` 生成循环封面，`loop` 生成记忆回放片段。先检查临时输出，再运行 `package.cjs`。它会更新 `media/`，把两份 WebVTT 转成两条内嵌字幕轨，并保留网页用的独立字幕。

### 工作台与 AI 短片

使用上面构建的插件和断网测试环境。脚本操作运行中的插件，每种语言记录 185 个界面状态。宿主和助手都在内存中模拟，无需登录，也不会打开个人知识库。

```sh
node bench/agent/workspace.cjs --demo --arrangement
node bench/agent/workspace.cjs --demo --arrangement --english
node bench/agent/workspace.cjs --demo --tour
node bench/agent/workspace.cjs --demo --tour --english
node bench/film/render-tour.cjs zh proof
node bench/film/render-tour.cjs en proof
node bench/film/render-tour.cjs zh film
node bench/film/render-tour.cjs en film
node bench/film/render-tour.cjs zh arrange
node bench/film/render-tour.cjs en arrange
node bench/film/render-tour.cjs zh assist
node bench/film/render-tour.cjs en assist
node bench/film/package-tour.cjs
npm --prefix plugin run test:player
```

`--arrangement` 会独立验证面板排列提案并生成 README 中的预览截图。[录制脚本](./bench/agent/tour.cjs)按标题拖动、调整大小并保存两套布局。[模拟对话](./bench/agent/tour-chat.cjs)检查实际选区、保留重复出现的记忆引文，最后撤销并比对全文。录制命令加 `--quick` 可只测交互。渲染前请完整录制。

渲染器从 `temp/demo/{zh,en}/tour/` 读取界面，输出到 `temp/tour/{zh,en}/`。`proof` 生成两种封面和检查帧。`film` 默认使用 `media/studio.mp4` 里的音轨，也可在后面指定自己拥有的 48 秒混音文件。`arrange` 和 `assist` 生成 README 的两段动图。打包脚本会检查总帧数、完整解码、音频时长、两条字幕轨和动图帧数。剪辑时间变化时，同步调整[细看步骤](./site/guide.js)。

## 播放页与发布

`node bench/film/site.cjs` 按白名单组装 `temp/pages/`。测试播放器时会自动组装，临时服务只在本机监听。可在 `temp/player-proof/` 检查中英文截图。测试包含播放、暂停、切换视频、独立字幕、全屏、带时间链接和重播。两支短片会分别在 7 种尺寸下检查两种语言，还会核对 38 个分步画面、倍速、步骤分享和返回播放。

发布时检查根目录与 `plugin/` 的 `manifest.json` 一致，版本号也要匹配 `plugin/package.json` 和锁文件。用相同的数字版本打 Git 标签。GitHub Release 需要分开提供 `main.js`、`manifest.json`、`styles.css`，另附安装包、两份样书和 SHA-256 校验清单。

播放器从独立的 `gh-pages` 分支根目录发布，只复制 `temp/pages/` 中核验过的 17 个文件。请核对播放页、README 和样书链接指向同一版。不要发布测试库、配置、令牌、聊天日志、临时目录或未筛选的录屏。

### 发布新版

推送新版本的源码和标签后，运行 `node scripts/keep-latest.cjs publish <发布包目录> <更新说明文件>`。脚本发布并校验新版后，清理旧的正式版本和对应标签。
