[Novel Studio](../README.md) · [简体中文](./guide.md)

# Writing with Novel Studio

## Get started

1. Download [Novel Studio 3.6.4](https://github.com/yohanchen1/novel-studio/releases/download/3.6.4/novel-studio-3.6.4.zip). Place the enclosed `novel-studio` folder in `.obsidian/plugins/` in a test vault. The `.obsidian/plugins/novel-studio/` directory should directly contain `main.js`, `manifest.json` and `styles.css`.
2. Reload Obsidian and enable Novel Studio in **Settings → Community plugins**. For English, open **Settings → Novel Studio → 界面语言** and select **English**. The workspace updates immediately. Reload the plugin to update command names and ribbon tooltips.
3. Extract [Tideglass](https://github.com/yohanchen1/novel-studio/releases/download/3.6.4/sample-book-en.zip) at the root of your test vault. In the command palette, run **Open Novel Studio workspace**. Choose **Add book → Add existing book**, enter `Tideglass` as the book folder and click **Add to library**. The preview should count six Markdown files.
4. Open chapter two, *The Gauge*. In **Story memory**, search for `mallet` with **Whole book · Latest** selected. Cen Lu thinks someone offshore struck the post. Switch to **Through chapter 1** and click **Show quote**. The original sentence mentions three knocks. Who made them?
5. Open **References → Worldbuilding → Tide Clock**. Three strikes mean the water has reached the white mark. Read the first paragraph of chapter two again. Where is that mark now? Press `F8` to hide the panels and write the next line.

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

## Manage chapters while writing

Select **+** beside the chapter search box or in the writing toolbar. In a narrow window, choose **More writing actions → New chapter**. Check the chapter number and filename, then choose **Create and write**. The editor saves your current draft before opening the new file.

Click a chapter to edit its text. To change a title, select the pencil beside the chapter or click the current title in the toolbar. The title is saved in the Markdown file. Existing links still point to the same path. Use **Revision history** to undo a title change.

## How long-term memory works

**A story has a history. A character has a point of view.** You choose which details to record in the `novel_memory` frontmatter of a chapter or note. The default index can reconstruct that history from the book's Markdown after a restart, a change of computer or the end of a chat.

| While drafting chapter two | Through chapter 1 | Whole book · Latest |
| --- | --- | --- |
| Cen Lu's duty station | South greenhouse | East breakwater |
| Events so far | The buoy sounds three times | The buoy sounds and the white mark disappears |
| Her theory about the mallet | No record yet | She thinks someone struck the post. The author marks this as a misunderstanding. |

### Track a clue yourself

Open [chapter one](../demo/Tideglass/Chapters/Chapter%200001%20-%20The%20Buoy.md) in source mode. Add this entry below the other `novel_memory` records, before the closing `---`. Keep the indentation.

```yaml
  - kind: state
    person: Cen Lu
    subject: Carrying
    text: Brass key
    quote: took the brass key from its hook.
```

Save, let the index update and search for `brass key` in **Story memory**. The key carries forward because chapter two has no newer value for that subject. If Cen Lu hands it over, record the change in chapter two with the same person and subject. Move the cutoff back and forth to check both states.

The index drops records beyond the cutoff, then keeps the latest state, relationship or belief for each combination of **kind, person and subject**. Events accumulate. The `quote` field holds a literal excerpt, so check it again after revising the source. Plain paragraphs are searchable. Explicit records supply the memory panel. The sample marks Cen Lu’s mistake with `truth: false`.

[Field reference and worked example](./memory.en.md) · [Indexer](../plugin/src/local-index.js) · [Snapshot logic](../plugin/src/local-memory.js) · [Optional SQLite engine](../INTEGRATIONS.en.md)

## Set up your writing space

| Task | In the writing view |
| --- | --- |
| Keep a reference beside the draft | **References** lists the current book's files by folder. The **Notes** tab keeps the component's original note. Every book has this panel with its own scope. |
| Work with several notes | In **Panels & notes**, choose a sidebar or floating window. Check files under **Book files** or **Vault notes**. Drag the handles to reorder or resize. Choose **Save layout** to recall that arrangement. |
| Check a character's knowledge | **Chapter memory** follows the active chapter's events and character states. **Story memory** has an independent cutoff and filters for people, events, relationships and beliefs. |
| Edit a note | Type in the panel, paste or drop an image and press `Ctrl + S` or `⌘ + S` to save immediately. “Draft saved” means the plugin still holds a draft. |
| Reuse a panel | Click the pin to follow your next selection, even after moving the panel. Click again to keep this note open. |
| File a card | Drag a note card by its handle onto **References** or a folder inside it. Review the Markdown copy and choose its name. |
| Remove a note | Check the name and action in the trash dialog. Files move to the vault’s `.trash`. For cards, choose whether to clear the text or remove the card. The × closes the panel. |
| Keep writing | `Alt + ←` / `Alt + →` switch chapters. `F8` hides or restores the panels. `Esc` closes an expanded view before leaving writing mode. |
| Ask about a selection | `Alt + Shift + K` opens a read-only question. Check the reference and send when ready. |
| Request a targeted edit | With an optional assistant configured, select text in the book and press `Alt + K`. Check the target and references, send your request, then review the proposal. |

[Side-by-side notes](../media/reference.en.png) · [Panel picker](../media/components.en.png) · [Expanded evidence](../media/memory.en.png) · [Focus mode](../media/focus.en.png)

### Let the assistant arrange panels

With [Studio Bridge connected](../INTEGRATIONS.en.md#connect-to-the-open-book), clear any edit target and enable proposals. Try “Keep chapters and story memory on the left, references on the right, and leave my notes open.” An agent with the `studio_space_arrange` tool can offer a layout for you to preview. **Apply layout** changes the panels. **Restore previous layout** brings the last arrangement back.

In the assistant, choose **Arrange panels** to draft the request, change it to suit your book and send when ready. The preview highlights the panels that will move.

<img src="../media/layout.en.png" width="668" alt="The preview shows Story memory moving under Chapters. Reject or apply the proposed layout.">

## Data and backups

| What to keep | What to back up |
| --- | --- |
| Drafts, worldbuilding and local story memory | The full book folder. Include external notes separately. |
| Library, layouts, component notes and side-panel drafts | `data.json` in the plugin directory. Replace only the three plugin files on upgrade. |
| Revision snapshots and local sessions | `.studio-revisions/` and `.studio-sessions/` in the plugin directory. Both may contain manuscript text. |
| Optional engine records | Close the engine and back up `memory.sqlite` with any existing `-wal` and `-shm` sidecars alongside the book. |

Local mode works offline. The optional Rust engine has a separate library and SQLite database. Add your book again when switching modes. YAML and database records are maintained independently. Studio Bridge is off by default. Enabling it starts an authenticated loopback server. Keep `bridge.json` private.

AI features require a separate Agent Client installation and a compatible ACP agent. Sending a request may share selected passages, references, attachments and context with the chosen service. Check the provider's fees, retention practices and tool permissions. [Configuration and boundaries](../INTEGRATIONS.en.md)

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

[Release & checksums](https://github.com/yohanchen1/novel-studio/releases/tag/3.6.4) · [Build, test and render](../DEVELOPMENT.en.md) · [Report an issue](https://github.com/yohanchen1/novel-studio/issues/new) · [MIT](../LICENSE) · [Third-party notices](../THIRD_PARTY_NOTICES.txt)

For bug reports, include the plugin and Obsidian versions, operating system, reproduction steps and a fictional example. Please keep manuscripts, chats and connection credentials private.
