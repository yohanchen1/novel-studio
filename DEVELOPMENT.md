# 构建与调试

在独立测试库里开发。示例作品位于 [demo](./demo)，模拟浏览器用虚构文件和内存编辑器测试界面。

## 构建

使用 Node.js 24 和 npm。在仓库根目录运行以下命令。

```sh
npm --prefix plugin ci
npm --prefix plugin run verify
cargo test --manifest-path engine/Cargo.toml --locked
```

`plugin/src/main.js` 是插件入口。`plugin/build.cjs` 用 esbuild 打包并生成 CSS 和文件校验清单。只改源码，运行 `npm --prefix plugin run build` 后再复制生成文件。修改版本时同步更新 `plugin/manifest.json`、`plugin/package.json`、锁文件和根目录的 `manifest.json`。

## 在 Obsidian 中调试

把 `plugin/` 中的 `main.js`、`styles.css`、`manifest.json` 复制到测试库的 `.obsidian/plugins/novel-studio/`。禁用再启用插件。用 Ctrl+Shift+I 或 Cmd+Option+I 打开开发者工具，在 Console 查看报错，在 Sources 中定位 `main.js`。提交问题时只提供最小复现和脱敏后的堆栈。

重点检查首次启动、打开空作品、切章、外部修改冲突，以及在无外部引擎时对本地 Markdown 的读取。写作页由 `writer.js` 和 `writing-space.js` 管理，`local-index.js` 提供默认索引。

## 离线界面测试

有本地 Chromium 或 Chrome 时，设置 `CHROME_PATH` 指向浏览器可执行文件。脚本使用离线页面和模拟的 Obsidian 接口。

```sh
npm --prefix plugin run test:ui
node bench/agent/workspace.cjs --english
node bench/agent/workspace.cjs --demo
ffmpeg -f concat -safe 0 -i temp/demo/frames.txt -vf "fps=24,format=yuv420p" -c:v libx264 -crf 18 -movflags +faststart -an media/demo.mp4
```

简体中文和 English 共用组件标识。翻译表位于 `plugin/src/en.json`。新增界面标签时调用 `tr()`，保持自定义名称、原文、文件路径和存储键原样。测试会核对两种语言下的布局和笔记。

模拟测试覆盖主要交互。真实桌面兼容性需要在测试库里单独验证。
