# 可选连接

默认的本地模式可直接写作、搜索并读取 Markdown 中的记忆记录。以下功能由使用者选择启用。

## Rust 引擎

在仓库根目录运行 `cargo build --release --locked --manifest-path engine/Cargo.toml`，在插件设置中填入生成的 `engine/target/release/novel-memory-engine` 的绝对路径。Windows 可执行文件以 `.exe` 结尾。重载后重新添加作品。

引擎写入插件目录的 `memory.sqlite`。它为正文和资料建立 SQLite 检索索引。通过引擎的 `ops` 命令查看支持的操作。引擎的记忆记录需要单独维护。清空设置后重载，即可重新打开本地书架。

## 本机 CLI 和 MCP

启用设置中的「本地 Studio Bridge」并重载。先打开需要操作的作品。将环境变量 `NOVEL_STUDIO_BRIDGE_FILE` 设置为插件目录下 `bridge.json` 的绝对路径。

```sh
node bridge/ns.js state
node bridge/ns.js library-list
node bridge/ns.js help
```

使用 MCP 时，把 `node` 作为命令，`bridge/novel-studio-bridge.js` 的绝对路径作为参数。在 MCP 客户端中传入上述环境变量。只给可信的客户端使用连接文件。插件卸载时关闭服务并清理本次生成的连接文件。

## 写作助手

另行安装 Agent Client，按其说明配置兼容的 ACP 助手。使用悬浮按钮打开对话，在发送前检查选区、引用和附件。通过 Studio Bridge 发起的修改提案需要作者审阅。助手本身拥有的工具权限取决于其配置。
