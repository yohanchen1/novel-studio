# Novel Studio

A writing workspace for long-form fiction in Obsidian Desktop. Keep a manuscript in the native editor while browsing a chapter list, reference notes and story memory. Each book has its own saved arrangements.

[Download](https://github.com/yohanchen1/novel-studio/releases/latest) · [Watch the video](https://raw.githubusercontent.com/yohanchen1/novel-studio/main/media/demo.mp4) · [中文说明](./README.md)

[![Find a memory, check its source, edit a reference and switch chapters](./media/overview.gif)](https://raw.githubusercontent.com/yohanchen1/novel-studio/main/media/demo.mp4)

**21-second demo.** The offline test workspace uses a fictional story. The interface is shown in Chinese. Choose **Settings → Novel Studio → 界面语言 → English** for the English interface. Reload the plugin to update command names and ribbon tooltips. Your manuscript, file names and custom labels keep their original text.

## Try it with a fictional book

1. Place `main.js`, `manifest.json` and `styles.css` from the same release in `.obsidian/plugins/novel-studio/` in a test vault. Reload Obsidian and enable Novel Studio.
2. Extract the [sample book](https://github.com/yohanchen1/novel-studio/releases/latest/download/sample-book.zip) into the vault. In the command palette, open **Novel Studio → Open Novel Studio workspace**. Choose **Add book → Add existing book** and select the sample folder.
3. Open a chapter. Click a note in **References** to keep it beside the manuscript. Use the pencil to edit, then save with Ctrl+S or Cmd+S.
4. In **Story memory**, choose a chapter cutoff and search the book's memory. **Chapter memory** follows the active chapter. Use **Panels & notes** to add panels or move them between the sidebars and floating windows.

No account or external executable is required for local writing, search and frontmatter-based memory.

## Organize a manuscript

Use a separate folder for each book. English books can use `Chapters/Chapter 0001 - Harbor.md`, `Outlines/` and `Worldbuilding/`. Chinese folders such as `正文/` and files such as `第0001章-浮标.md` also work. Use Alt + Left or Alt + Right to switch chapters and F8 to hide the panels temporarily. Drag a panel by its handle to float it or move it between sidebars.

## How long-term memory works

The default index reads structured records from the book's Markdown files. Reopening the vault rebuilds the same history from those files. Each record has a chapter number and a source path. An optional quote ties it to the exact passage.

In the fictional sample, Cen Lu works in the south greenhouse in [chapter 1](./demo/潮汐温室/正文/第0001章-浮标.md). By [chapter 2](./demo/潮汐温室/正文/第0002章-潮尺.md) she has moved to the east breakwater.

| Cutoff | Duty station | Events | Belief |
| --- | --- | --- | --- |
| Chapter 1 | South greenhouse | The buoy sounds three times | No record |
| Chapter 2 | East breakwater | The buoy sounds and the tide mark disappears | She mistakenly believes someone struck the post |

**Persistence.** Write `novel_memory` in the YAML frontmatter of a chapter or note. You can draft records with an assistant and review them before saving. Plain prose is indexed for search. It does not create facts automatically.

**Reconstruction.** The index filters out later records, keeps events in chapter order and uses the latest eligible value for each combination of record type, character and subject. Moving the cutoff changes the view while retaining the history in the original files.

**Evidence.** Expand a quote or open the source file beside the manuscript. If the quoted text changes, check the source and update the record. Use `truth: false` to distinguish a character's mistaken belief from an established fact.

**Assistant context.** Use the star beside a record to include it and its evidence in the next request. The writing assistant still checks the current chapter cutoff. Closing a chat has no effect on the book's records.

### A minimal record

```yaml
---
chapter: 1
novel_memory:
  - kind: event
    person: Mira
    text: The buoy sounded three times.
    quote: The hammer struck the post three times.
  - kind: state
    person: Mira
    subject: Duty station
    text: South greenhouse
---
```

A record inherits the file's chapter number unless it specifies its own. Use `state` for an attribute, `relation` with the other character as `subject`, or `belief` with the topic as `subject`. Refresh the book index after changing records.

### Storage options

| | Local mode | Optional Rust engine |
| --- | --- | --- |
| Persistent records | Markdown frontmatter | SQLite in the plugin directory |
| Retrieval | Chapter cutoff and keyword search | Text chunks, FTS5 search and temporal queries |
| Backups | Copy the book folder | Keep the book and database together |

The engine uses its own book list. Switching modes requires adding the book again. YAML records and database records are maintained independently. See [integration details](./INTEGRATIONS.md).

## Data and optional integrations

The plugin stores folder selections, layout, note drafts, revision snapshots and chat history in its plugin directory. Check your vault's sync and backup settings before storing sensitive content.

- The optional Rust engine runs a user-selected executable. It uses a separate book list, SQLite database and temporary JSON argument files.
- Studio Bridge is off by default. Enabling it starts an authenticated loopback server for the CLI and MCP. Keep the connection file private.
- AI features require Agent Client and an ACP agent. Sending a request may share selected text, references, attachments and context with the chosen provider. The provider may require an account or charge fees.

[Development](./DEVELOPMENT.md) · [Integrations](./INTEGRATIONS.md) · [MIT license](./LICENSE)
