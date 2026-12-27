# Novel Studio

A Chinese-language writing workspace for Obsidian Desktop. Keep a manuscript in the native editor while browsing a chapter list, reference notes and story memory. Each book has its own saved arrangements.

[Download](https://github.com/yohanchen1/novel-studio/releases/latest) · [Video](./media/demo.mp4) · [中文说明](./README.md)

![Writing with reference notes](./media/workspace.png)

## Try it with a fictional book

1. Place `main.js`, `manifest.json` and `styles.css` from the same release in `.obsidian/plugins/novel-studio/` in a test vault. Reload Obsidian and enable Novel Studio.
2. Copy the [sample book](./demo/潮汐温室) into the vault. In the command palette, open **Novel Studio → 打开创作空间**. Choose **添加作品 → 添加已有作品** and select the sample folder.
3. Open a chapter. Click a note in **作品相关** to keep it beside the manuscript. Use the pencil to edit, then save with Ctrl+S or Cmd+S.
4. In **全局记忆**, choose a chapter cutoff and search the book's memory. **章节记忆** follows the active chapter. Use **组件与笔记** to add panels or move them between the sidebars and floating windows.

The demo uses an offline browser fixture and a fictional story. No account or external executable is required for local writing, search and frontmatter-based memory.

## Memory

Put chapters in `正文/` with names like `第0001章-浮标.md`. Use the `novel_memory` YAML list in the [sample chapter](./demo/潮汐温室/正文/第0001章-浮标.md). Each record takes a `kind`, `text` and optional `chapter` and `quote`. States, beliefs and relations also need a `person` and `subject`. A relation's subject is the other character. A belief can have a boolean `truth` value.

## Data and optional integrations

The plugin stores folder selections, layout, note drafts, revision snapshots and chat history in its plugin directory. Check your vault's sync and backup settings before storing sensitive content.

- The optional Rust engine runs a user-selected executable. It uses a separate book list, SQLite database and temporary JSON argument files.
- Studio Bridge is off by default. Enabling it starts an authenticated loopback server for the CLI and MCP. Keep the connection file private.
- AI features require Agent Client and an ACP agent. Sending a request may share selected text, references, attachments and context with the chosen provider. The provider may require an account or charge fees.

[Development](./DEVELOPMENT.md) · [Integrations](./INTEGRATIONS.md) · [MIT license](./LICENSE)
