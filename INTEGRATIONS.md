[← Novel Studio](./README.md)　·　[English](./INTEGRATIONS.en.md)　·　[长期记忆](./docs/memory.md)

# 可选连接

要重现[短片里的木槌线索](https://yohanchen1.github.io/novel-studio/?lang=zh&t=9.4&cc=zh)，只需要插件和样书。下面三种连接各有用途，按需启用。

| 你想做什么 | 需要什么 | 会保存或传递什么 |
| --- | --- | --- |
| 按章回看手写的伏笔 | 默认本地模式 | 稿件中的 YAML，插件在内存里重建索引 |
| 从脚本登记状态、关系和认知，或对分段正文排序检索 | 可选 Rust 引擎 | SQLite 内的文档、片段、索引和独立的结构化记录 |
| 让命令行或 MCP 客户端查询当前作品、提出修改 | 本地 Studio Bridge + Node.js | 本机回环连接，调用者可收到正文和记忆 |
| 在侧栏与模型对话 | Agent Client 和启用的 ACP 助手 | 对话、选区与引用可能交给所选服务商。要让助手调用工作室工具，另接 Bridge |

## 写作助手

1. 在独立测试库安装并启用 Agent Client，按该插件的说明配置兼容 ACP 的助手。先确认它能处理一条不带附件的测试消息。
2. 在 Novel Studio 中打开《潮汐温室》的第二章，检查写作助手选的是哪一个助手和会话。先用只读模式提问“这段有没有直接写出敲木桩的人？”。
3. 要做局部修改，先按[下方步骤](#让助手连接当前作品)给该助手接入 Bridge。在正文里选中“那道白线已经沉到水下。”，按 `Alt + K`。在「作品相关」里引用《潮汐钟》，核对选区和引用，再切换到允许提案的模式。
4. 发送“只重写选中这句。写出手电筒的光，没有人解释水位。”工作室的审阅窗口应只显示这一处的改动。第一次可以拒绝，再核对原稿。助手只发了文字时，检查它能否列出 `studio_get_state` 和 `studio_target_patch`。
5. 选区过期、文件被移动或目标文字已变化时，重新读取原文并指定目标。要修改资料笔记，先将侧栏草稿保存到文件，再选中本书资料中的片段。

**权限边界**　工作室的审阅只覆盖通过 Bridge 发出的修改提案。外部助手还可能拥有自己的文件、终端或联网权限，请在 Agent Client 和助手端检查这些设置。发送前检查上下文预览、会话历史和附件。书外笔记、后续章节及设定都可能提前透露剧情。停止生成无法收回已经发送的内容。

[请求内容](./plugin/src/prompt.js) · [目标范围](./plugin/src/targets.js) · [修改审阅](./plugin/src/review.js)

## 让助手连接当前作品

在 **设置 → Novel Studio → 本地 Studio Bridge** 打开开关，重载插件，在工作室里打开样书第二章。服务只监听 `127.0.0.1`。插件目录中的 `bridge.json` 记录本次端口和访问凭据，重启后可能改变。不要公开这个文件或把内容写进提示词。

### 先用命令行读一次

在本仓库根目录运行。把示例路径改成当前测试库的实际路径。Windows PowerShell 可这样设置。

```powershell
$env:NOVEL_STUDIO_BRIDGE_FILE = 'C:\ExampleVault\.obsidian\plugins\novel-studio\bridge.json'
```

macOS 或 Linux 的 shell 可这样设置。

```sh
export NOVEL_STUDIO_BRIDGE_FILE="/path/to/vault/.obsidian/plugins/novel-studio/bridge.json"
```

```sh
node bridge/ns.js state --json
node bridge/ns.js memory --at 1 --json
node bridge/ns.js search --needle 木槌 --at 1
node bridge/ns.js library-list
node bridge/ns.js help
```

先确认 `projectId`、`chapter`、`at` 属于当前作品。第一章的记忆应该有南岸温室，正文检索会返回章内位置。资料用 `library-list` 查看。当前章限制了可查询的时间上限，资料本身仍可能涉及后续章节。

### 配置 MCP 客户端

常见的 stdio 配置如下。将两个占位路径换成绝对路径，保留仓库中的 `bridge/` 和 `plugin/manifest.json`。如果客户端使用不同的配置格式，分别填入命令、参数和环境变量。

```json
{
  "mcpServers": {
    "novel-studio-bridge": {
      "command": "node",
      "args": ["/path/to/novel-studio/bridge/novel-studio-bridge.js"],
      "env": {
        "NOVEL_STUDIO_BRIDGE_FILE": "/path/to/vault/.obsidian/plugins/novel-studio/bridge.json"
      }
    }
  }
}
```

重启该客户端，先调用 `studio_get_state` 确认作品。一个有工具调用能力的助手可以用 `studio_target_read` 获取本次目标，再用 `studio_target_patch` 提议替换。只有 `applied` 表示已应用。等待超时后先检查审阅窗口和修改记录，再决定是否重试。

若提示无法连接，检查 Obsidian 是否运行、插件是否重载、环境变量是否传入了启动客户端的进程。关闭开关再重载可停用服务。[工具参数](./bridge/tools.js) · [本地服务](./plugin/src/bridge.js)

## Rust 引擎

默认模式适合随书携带的 Markdown 记录。希望从独立进程管理大量结构化记录时，可以选择本机引擎。它会建立另一套书架和数据库。**切换模式不会把 `novel_memory` 自动导入 SQLite。**

### 用临时库验证长期记忆

安装 Rust 工具链和 Node.js。在仓库根目录运行以下命令。

```sh
cargo build --release --locked --manifest-path engine/Cargo.toml
node bench/agent/memory-example.cjs
```

[示例脚本](./bench/agent/memory-example.cjs)创建临时 SQLite 库，先索引《潮汐温室》，验证能够找到“木槌”而人物表仍为空，再显式登记岑露的两次换班记录。每次调用都重新启动引擎进程。脚本断言下列结果并清理临时库。

| 查询顺序 | 截至章节 | 值班地点 |
| --- | --- | --- |
| 1 | 2 | 东堤 |
| 2 | 1 | 南岸温室 |
| 3 | 2 | 东堤 |

这次实验区分了两种检索。`grep` 找已索引的文字，`state_query` 读作者登记的历史状态。关闭进程后仍能查到记录，依据是同一个数据库文件。

### 接到插件和脚本

将 `engine/target/release/novel-memory-engine` 的**绝对路径**填入 **设置 → Novel Studio → 外部记忆引擎**。Windows 文件名带 `.exe`。重载后重新添加作品。清空此项再重载可回到本地书架。

插件把 `NOVEL_MEMORY_DB` 指向插件目录下的 `memory.sqlite`。独立运行引擎时也要显式设置这个变量才能访问同一个库，否则会使用当前目录的 `novel-memory.db`。先在测试库运行。备份时关闭相关进程，连同可能存在的 `-wal`、`-shm` 文件一起保存。

```sh
./engine/target/release/novel-memory-engine ops
./engine/target/release/novel-memory-engine call project_list
./engine/target/release/novel-memory-engine call memory_snapshot "@params.json"
```

最后一条命令需要同目录下的 UTF-8 文件 `params.json`，内容如 `{"project":"REPLACE_WITH_PROJECT_ID","at":1}`，用上一步的作品 ID 替换占位值。`ops` 列出 `entity_add`、`state_add`、`event_add`、`relation_add` 与 `belief_add` 等操作的参数。直接调用这些操作会修改数据库。

[分段与索引](./engine/src/ingest.rs)把稿件和资料切成片段，全文检索支持 FTS5 和 BM25 排序。[查询代码](./engine/src/query.rs)先限定章号，再按章号、故事顺序及记录编号选取最新值。单个记忆快照最多包含 1,000 条事件。请保留作品和数据库的独立备份。
