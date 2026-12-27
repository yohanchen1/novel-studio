[![Novel Studio for Obsidian Desktop. Watch the 40-second film Tideglass.](./media/cover.en.webp)](https://yohanchen1.github.io/novel-studio/?lang=en)

<p align="center">
  <a href="./README.md">简体中文</a> ·
  <a href="https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/novel-studio-3.5.1.zip"><strong>Get version 3.5.1</strong></a> ·
  <a href="https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/sample-book-en.zip">Sample book</a> ·
  <a href="https://yohanchen1.github.io/novel-studio/?lang=en">40-second film</a> ·
  <a href="./docs/film.en.md">Transcript & captions</a>
</p>

**Novel Studio** is a workspace for writing fiction in Obsidian. Draft in the native Markdown editor, keep a setting note open next to the page, and look up what a character knew three chapters ago. Your reference panels and the point in time you are inspecting can stay put as you move through the manuscript.

For **Obsidian Desktop 1.5.0 or later**. English and Simplified Chinese interfaces. Writing, search and story memory work offline, without an account or AI service.

![Chapter one of Tideglass. Chapters on the left, the manuscript in the center and References above Story memory on the right.](./media/workspace.en.png)

[Get started](#get-started) · [Story memory](#how-long-term-memory-works) · [Panels & shortcuts](#set-up-your-writing-space) · [Backups](#data-and-backups) · [Troubleshooting](#troubleshooting)

## Get started

[Watch with captions](https://yohanchen1.github.io/novel-studio/?lang=en&cc=en) · [Download the film](https://yohanchen1.github.io/novel-studio/media/demo.en.mp4) · [See the two chapters](./demo/Tideglass/Chapters)

1. Download [Novel Studio 3.5.1](https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/novel-studio-3.5.1.zip). Place the enclosed `novel-studio` folder in `.obsidian/plugins/` in a test vault. The `.obsidian/plugins/novel-studio/` directory should directly contain `main.js`, `manifest.json` and `styles.css`.
2. Reload Obsidian and enable Novel Studio in **Settings → Community plugins**. For English, open **Settings → Novel Studio → 界面语言** and select **English**. The workspace updates immediately. Reload the plugin to update command names and ribbon tooltips.
3. Extract [Tideglass](https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/sample-book-en.zip) at the root of your test vault. In the command palette, run **Open Novel Studio workspace**. Choose **Add book → Add existing book**, enter `Tideglass` as the book folder and click **Add to library**. The preview should count six Markdown files.
4. Open chapter two, *The Gauge*. In **Story memory**, search for `mallet` with **Whole book · Latest** selected. Cen Lu thinks someone offshore struck the post. Switch to **Through chapter 1** and click **Show quote**. The original sentence mentions three knocks. Who made them?
5. Open **References → Worldbuilding → Tide Clock**. Three strikes mean the water has reached the white mark. Read the first paragraph of chapter two again. Where is that mark now? Press `F8` to hide the panels and write the next line.

The [Chinese film](https://yohanchen1.github.io/novel-studio/?lang=zh) and [Chinese sample](https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/sample-book.zip) follow the same clue. Both editions are fictional. The films use the plugin in an offline test workspace. The extra line at the end is one possible continuation. The sample leaves that line to you.

<details>
<summary><strong>Bring an existing manuscript</strong></summary>

Choose one folder inside the vault per book. For a book under `Fiction/Winter Port`, enter `Fiction/Winter Port`. Adding an existing book indexes its files and keeps your original Markdown intact.

```text
Winter Port/
├── Chapters/
│   ├── Chapter 0001 - Pilot.md
│   └── Chapter 0002 - Foghorn.md
├── Worldbuilding/
│   └── Shipping lanes.md
├── Outlines/
│   └── Act One.md
└── Notes/
    └── Research.md
```

Local mode also recognizes `正文/第0001章-引航.md`, `设定集/` and `大纲/`. For a file in `Chapters/` without a number in its name, add `chapter: 1` to its frontmatter. Open notes from elsewhere through **Panels & notes → Vault notes**.

For a new project, choose **Add book → Create new book**, pick an existing parent folder in the vault, give the book a title and create the first chapter.

</details>

## How long-term memory works

**A story has a history. A character has a point of view.** You choose which details to record in the `novel_memory` frontmatter of a chapter or note. The default index can reconstruct that history from the book's Markdown after a restart, a change of computer or the end of a chat.

[![Search for mallet in chapter two, rewind to chapter one and expand the original quote](./media/recall.en.webp)](https://yohanchen1.github.io/novel-studio/?lang=en&t=9.40&cc=en)

| While drafting chapter two | Through chapter 1 | Whole book · Latest |
| --- | --- | --- |
| Cen Lu's duty station | South greenhouse | East breakwater |
| Events so far | The buoy sounds three times | The buoy sounds and the white mark disappears |
| Her theory about the mallet | No record yet | She thinks someone struck the post. The author marks this as a misunderstanding. |

### Track a clue yourself

Open [chapter one](./demo/Tideglass/Chapters/Chapter%200001%20-%20The%20Buoy.md) in source mode. Add this entry below the other `novel_memory` records, before the closing `---`. Keep the indentation.

```yaml
  - kind: state
    person: Cen Lu
    subject: Carrying
    text: Brass key
    quote: took the brass key from its hook.
```

Save, let the index update and search for `brass key` in **Story memory**. The key carries forward because chapter two has no newer value for that subject. If Cen Lu hands it over, record the change in chapter two with the same person and subject. Move the cutoff back and forth to check both states.

The index drops records beyond the cutoff, then keeps the latest state, relationship or belief for each combination of **kind, person and subject**. Events accumulate. The `quote` field holds a literal excerpt, so check it again after revising the source. Plain paragraphs are searchable. Explicit records supply the memory panel. In the film, the author marked the character's mistake with `truth: false`.

[Field reference and worked example](./docs/memory.en.md) · [Indexer](./plugin/src/local-index.js) · [Snapshot logic](./plugin/src/local-memory.js) · [Optional SQLite engine](./INTEGRATIONS.en.md)

## Set up your writing space

| Task | In the writing view |
| --- | --- |
| Keep a reference beside the draft | **References** lists the current book's files by folder. The **Notes** tab keeps the component's original note. Every book has this panel with its own scope. |
| Work with several notes | In **Panels & notes**, choose a sidebar or floating window. Check files under **Book files** or **Vault notes**. Drag the handles to reorder or resize. Choose **Save layout** to recall that arrangement. |
| Check a character's knowledge | **Chapter memory** follows the active chapter's events and character states. **Story memory** has an independent cutoff and filters for people, events, relationships and beliefs. |
| Revise a reference | Click the pencil in a note, then press `Ctrl + S` or `⌘ + S` to update the file. “Draft saved” means the panel still holds a draft. |
| Keep writing | `Alt + ←` / `Alt + →` switch chapters. `F8` hides or restores the panels. `Esc` closes an expanded view before leaving writing mode. |
| Request a targeted edit | With an optional assistant configured, select text in the book and press `Alt + K`. Check the target and references, send your request, then review the proposal. |

[Side-by-side notes](./media/reference.en.png) · [Panel picker](./media/components.en.png) · [Expanded evidence](./media/memory.en.png) · [Focus mode](./media/focus.en.png)

### Try an edit with a clear boundary

Select only the sentence “The white mark was underwater.” in chapter two. Press `Alt + K`, check the target and attach the *Tide Clock* note as a reference. Ask the assistant to show the water level in the torch beam without explaining the sound. Keep the target on the sentence. The note supplies context.

With a compatible agent and Studio Bridge, inspect the proposed replacement before accepting. Reject the first suggestion to keep the sentence unchanged. If you edit the same passage while waiting, select it again before retrying. [Connect a writing assistant](./INTEGRATIONS.en.md#writing-assistant)

## Data and backups

| What to keep | What to back up |
| --- | --- |
| Drafts, worldbuilding and local story memory | The full book folder. Include external notes separately. |
| Library, layouts, component notes and side-panel drafts | `data.json` in the plugin directory. Replace only the three plugin files on upgrade. |
| Revision snapshots and local sessions | `.studio-revisions/` and `.studio-sessions/` in the plugin directory. Both may contain manuscript text. |
| Optional engine records | Close the engine and back up `memory.sqlite` with any existing `-wal` and `-shm` sidecars alongside the book. |

Local mode works offline. The optional Rust engine has a separate library and SQLite database. Add your book again when switching modes. YAML and database records are maintained independently. Studio Bridge is off by default. Enabling it starts an authenticated loopback server. Keep `bridge.json` private.

AI features require a separate Agent Client installation and a compatible ACP agent. Sending a request may share selected passages, references, attachments and context with the chosen service. Check the provider's fees, retention practices and tool permissions. [Configuration and boundaries](./INTEGRATIONS.en.md)

## Troubleshooting

<details>
<summary>Why are chapters or memories missing?</summary>

Check the selected folder, chapter numbers and indentation. Local mode skips hidden paths and files larger than 8 MiB. After a file edit, choose **Index this book** in the chapter list. **Refresh story memory** in the writing view queries the current index. Check the active engine, cutoff and filters too.

</details>

<details>
<summary>Where did References or Story memory go?</summary>

Check whether focus mode is on. Use **References** in the top bar or check **Story memory** in **Panels & notes** and choose the right sidebar. On narrow windows a sidebar may open as a drawer. Saved layouts can intentionally have no panels.

</details>

<details>
<summary>What if the quote and the draft disagree?</summary>

**Show quote** displays the saved excerpt. Open the source chapter, check the current wording and update the record. If a side-panel file has changed externally, compare the retained draft with the new version before saving.

</details>

[Release & checksums](https://github.com/yohanchen1/novel-studio/releases/tag/3.5.1) · [Build, test and render](./DEVELOPMENT.en.md) · [Report an issue](https://github.com/yohanchen1/novel-studio/issues/new) · [MIT](./LICENSE) · [Third-party notices](./THIRD_PARTY_NOTICES.txt)

For bug reports, include the plugin and Obsidian versions, operating system, reproduction steps and a fictional example. Please keep manuscripts, chats and connection credentials private.
