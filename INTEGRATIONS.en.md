[← Novel Studio](./README.md) · [简体中文](./INTEGRATIONS.md) · [Story memory](./docs/memory.en.md)

# Optional integrations

To follow the [mallet in the film](https://yohanchen1.github.io/novel-studio/?film=story&lang=en&t=9.4&cc=en), install only the plugin and the sample book. Add an integration when you have a specific use for it.

| Goal | What you need | Data involved |
| --- | --- | --- |
| Recall a clue from an earlier chapter | Default local mode | YAML in Markdown and an in-memory index |
| Maintain facts from a separate program or rank passages in full-text search | Optional Rust engine | SQLite stores documents, chunks, the search index and independent structured records |
| Let a CLI or MCP client inspect the current book and propose changes | Local Studio Bridge and Node.js | A local loopback connection. The client can receive manuscript text and memory records. |
| Talk to an agent from the sidebar | Agent Client and a compatible ACP agent | Messages, selections and references can reach the provider. Connect the Bridge separately for studio tools. |

## Writing assistant

[Watch the read-only exchange](https://yohanchen1.github.io/novel-studio/?film=studio&lang=en&step=7) · [Check the edit target](https://yohanchen1.github.io/novel-studio/?film=studio&lang=en&step=9) · [Compare the proposal](https://yohanchen1.github.io/novel-studio/?film=studio&lang=en&step=11)

The film uses a local scripted agent. To try a live one, enable Agent Client in a test vault, configure a compatible ACP agent and check the selected agent, account and session. Your provider may charge for requests. You can inspect the target and context without sending a prompt.

| Intent | Action | What to check |
| --- | --- | --- |
| Ask a question | Select a rule in a reference and use **Ask AI** or `Alt + Shift + K`. | The assistant opens in read-only mode. Check the quote and any existing attachments before sending. |
| Edit a sentence | Select “The white mark was underwater.” in chapter two and use **Targeted edit** or `Alt + K`. | Check the target, then send “Give the line movement. Keep the water level.” Use **Review replacement** on a plain reply, or review the proposal from a [connected Bridge](#connect-to-the-open-book). |
| Work outside the draft | Choose a passage in the expanded reader, a component in the workbench or a saved note from the book. | Editing depends on the target. A selection outside the book can be quoted. Save pending note drafts before targeting them. |
| Start a conversation | Run **Open writing assistant** in the command palette. | Verify the active book. Invoking the assistant does not send a message. |

Reject a suggestion and check that the original is intact. After accepting a replacement use **Review undo** to compare it with the last version. If the file or selected text has changed, read it again and choose a fresh target. A warning about a missing quote means a `novel_memory` entry still needs checking. Editing the body leaves the saved quote alone.

Use the shield in the assistant to choose how Studio Bridge handles changes in this conversation.

- **Request approval** opens a review before each write.
- **Accept edits** applies targeted text changes and keeps a revision for undo.
- **Full control** also allows changes to the current book’s text, panels and layout. Removing a card still requires confirmation.

Read-only questions disable writes. New conversations start with **Request approval**.

**Permissions** An external agent may have other file, terminal or network privileges. Check those permissions in Agent Client and in the agent itself. Inspect the context preview, session history and attachments. Reference notes and previous conversations may reveal later events. Canceling a request cannot recall content already sent.

[Prompt construction](./plugin/src/prompt.js) · [Target scope](./plugin/src/targets.js) · [Review flow](./plugin/src/review.js)

## Connect to the open book

Turn on **Settings → Novel Studio → Local Studio Bridge**. Reload the plugin and open chapter two of the sample book in the studio. The server listens on `127.0.0.1`. Its current port and access token are stored in `bridge.json` in the plugin directory. Keep this file out of chats and public repositories. The connection can change on restart.

### Read the book from the CLI

Run the following commands from the repository root. Replace the example path with the path in your test vault. For Windows PowerShell, use the following assignment.

```powershell
$env:NOVEL_STUDIO_BRIDGE_FILE = 'C:\ExampleVault\.obsidian\plugins\novel-studio\bridge.json'
```

For macOS or Linux, set the variable in your shell.

```sh
export NOVEL_STUDIO_BRIDGE_FILE="/path/to/vault/.obsidian/plugins/novel-studio/bridge.json"
```

```sh
node bridge/ns.js state --json
node bridge/ns.js memory --at 1 --json
node bridge/ns.js search --needle mallet --at 1
node bridge/ns.js library-list
node bridge/ns.js help
```

Check `projectId`, `chapter` and `at` first. The chapter-one snapshot should include South greenhouse. Search returns matching chapter locations. Use `library-list` for reference material. The current chapter limits the cutoff for memory and search. Reference notes can still contain spoilers.

### Configure an MCP client

For a client that uses an `mcpServers` block, replace both example paths with absolute paths. Keep the repository's `bridge/` and `plugin/manifest.json` in place. Other clients may have separate fields for the command, arguments and environment.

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

Restart that client and call `studio_get_state`. A tool-capable agent can read an active selection with `studio_target_read` and propose a replacement with `studio_target_patch`. Only `applied` confirms the change. After a timeout, check the review window and revision history before retrying.

If the client cannot connect, verify that Obsidian is running, that the plugin has reloaded and that the client process received the environment variable. To stop the server, turn off the setting and reload. [Tools](./bridge/tools.js) · [Local server](./plugin/src/bridge.js)

### Propose a writing layout

Open a chapter in immersive writing, leave focus mode, clear any selected edit target and enable proposals. Choose **Arrange panels** to draft the request. This mode limits Bridge tools to reading the panel list and proposing one layout. Ask the agent to put Chapters above Story memory on the left and References on the right. It can call `studio_get_state` for `projectId` and `writingSpace.available`, then pass those exact panel IDs in `left`, `right` or `float` arrays to `studio_space_arrange`. For a CLI client, replace `BOOK_ID` with the returned ID.

```sh
node bridge/ns.js state --json
node bridge/ns.js space-arrange --project BOOK_ID --left chapters,globalMemory --right widget:作品相关
```

The example uses the built-in reference panel's stable ID, including in the English interface. Each panel can appear once. Notes and unlisted panels stay open. The layout tool does not accept file paths. With approval required, the writer sees a diagram and can reject the change. If the book or layout changes during review, request a fresh preview. **Layouts → Restore previous layout** restores the preceding arrangement.

## Rust engine

Rebuild an external engine from this release before renaming a book. The `project_relocate` operation updates the folder path and preserves the project ID.

The default Markdown records travel with the book. For structured updates across processes, the optional local engine maintains its own library and database. **Switching to SQLite does not import `novel_memory` records.**

### Test persistent memory with a temporary database

Install the Rust toolchain and Node.js. From the repository root, run the following commands.

```sh
cargo build --release --locked --manifest-path engine/Cargo.toml
node bench/agent/memory-example.cjs --english
```

The [example](./bench/agent/memory-example.cjs) creates a temporary database and indexes *Tideglass*. It verifies that searching for “mallet” works while there are still no character records. It then adds Cen Lu and her two duty stations. Every operation starts a fresh process. The script checks the results below and removes its temporary database.

| Query | Through chapter | Duty station |
| --- | --- | --- |
| 1 | 2 | East breakwater |
| 2 | 1 | South greenhouse |
| 3 | 2 | East breakwater |

`grep` searches indexed text. `state_query` retrieves a recorded state at a given chapter. Reopening the same database makes earlier records available to each new process.

### Use the engine from Obsidian and scripts

Set **Settings → Novel Studio → External memory engine** to the absolute path of `engine/target/release/novel-memory-engine`. On Windows the executable ends in `.exe`. Reload and add your book to the engine library. Clear the path and reload to return to the local library.

The plugin sets `NOVEL_MEMORY_DB` to `memory.sqlite` in the plugin directory. Set the same variable explicitly in the shell to use the same database. Otherwise the CLI opens `novel-memory.db` in its working directory. Use a test database first. Close relevant processes before copying the database and any existing `-wal` and `-shm` files.

```sh
./engine/target/release/novel-memory-engine ops
./engine/target/release/novel-memory-engine call project_list
./engine/target/release/novel-memory-engine call memory_snapshot "@params.json"
```

For the last command create a UTF-8 file named `params.json` in the current directory containing `{"project":"REPLACE_WITH_PROJECT_ID","at":1}`. Use an ID returned by `project_list`. The `ops` command lists the arguments for `entity_add`, `state_add`, `event_add`, `relation_add` and `belief_add`. Calling those operations directly changes the database.

[Ingestion](./engine/src/ingest.rs) splits manuscripts and notes into chunks. Full-text search uses FTS5 with BM25 ranking. [Queries](./engine/src/query.rs) filter by chapter before selecting the latest eligible values by chapter, story order and row ID. A single memory snapshot includes at most 1,000 events. Keep separate backups of the book and database.

## Desktop permissions

Novel Studio is desktop-only. Reviewers and users can check exactly where Node.js APIs are used:

| API | Used for | When it runs |
| --- | --- | --- |
| `fs` | File location checks, revision history, chat transcripts, bridge connection file and temporary engine requests | During file checks, history and session access, bridge startup and optional engine calls |
| `child_process` (`execFile`) | launching the optional Rust memory engine | only when a memory engine path is set in the settings; no shell string is built |

Before an edit, the plugin checks the actual file path against the vault and the relevant book or explicitly opened note. The optional engine reads a temporary JSON request in the system temp directory. The plugin attempts to delete this file after each call.
- With no engine path set, no external process is ever started and all memory work runs in the built-in local index.
- No network requests are made by the plugin itself. Chat context is sent only to the ACP agent you configure.
