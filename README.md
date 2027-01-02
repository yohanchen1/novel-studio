**English** | [简体中文](./README.zh-CN.md)

# Novel Studio

Write a novel in Obsidian. Keep the draft in the middle, drag a chapter list to one side and float a note over the page. Save the arrangement for this book.

[Download the plugin](https://github.com/yohanchen1/novel-studio/releases/download/3.6.4/novel-studio-3.6.4.zip) · [Sample book](https://github.com/yohanchen1/novel-studio/releases/download/3.6.4/sample-book-en.zip) · [Watch video (48s)](https://yohanchen1.github.io/novel-studio/?film=studio&lang=en)

[![Drag the chapter list to the left, dock Story memory below it and resize a floating note. Play the full video.](./media/arrange.en.webp)](https://yohanchen1.github.io/novel-studio/?film=studio&lang=en)

## Set up the page

Open **Panels & notes** in the writing view. Pick a few panels or Markdown files from your vault. Drag a panel by its title to either sidebar, or drop it over the draft to float it. Resize it from the lower right corner.

For a first draft, choose **Layouts → Start with a blank page**. Save that layout as “Draft”. Bring back your notes and save a second layout for revisions. Switch between them in the same chapter, or press `F8` to hide the panels until you need them.

## What did she know in chapter one?

In [Tideglass](./demo/Tideglass/Chapters), Cen Lu hears three knocks. In chapter two she thinks someone struck the post. Search **Story memory** for `mallet` and set the cutoff to **Through chapter 1**. Open **Show quote** to read what she actually heard.

> The mallet struck three times.

The local index reads the `novel_memory` entries you keep in your Markdown files. Events accumulate. For a character’s state, relationships and beliefs, the plugin shows the latest entry up to the chosen chapter. The sample marks Cen Lu’s guess as a misunderstanding. [See the records and their source passages](./docs/memory.en.md).

## Ask about a note or revise a line

[![Select a passage, ask AI about it and review a proposed edit. Watch this part of the demo.](./media/assist.en.webp)](https://yohanchen1.github.io/novel-studio/?film=studio&lang=en&t=23.22)

Select a passage in the draft or a note and press `Alt + Shift + K` to ask a read-only question. For a change, select the sentence and press `Alt + K`. Check the target, then compare the proposed wording with the original. You can edit it, reject it or accept it and later use **Review undo**.

Writing, browsing notes and checking story memory work offline. Chat requires Agent Client and a compatible ACP agent. The agent receives the context you send. To let it propose a panel arrangement, connect Studio Bridge and choose **Arrange panels**. [Assistant setup and permissions](./INTEGRATIONS.en.md).

## Installation

Requires Obsidian Desktop 1.5.0 or later.

**Community plugins**

1. Open **Settings → Community plugins** and select **Browse**.
2. Search for **Novel Studio**, install it, and enable it.

**Manual installation:**

1. Extract the plugin ZIP. Put the `novel-studio` folder in `.obsidian/plugins/` inside your vault.
2. Reload Obsidian and enable **Novel Studio** under **Settings → Community plugins**. Pick English or Simplified Chinese in the plugin settings.

## Usage

In writing mode, select **+** next to chapter search to start a new chapter. Click the current title or the pencil beside another chapter to rename it. The file path stays the same.

Use the pencil beside a book title to rename the book and its folder. Open a note in **References** to edit it alongside your draft and paste images directly. **Typewriter scrolling** follows the cursor once it reaches the middle of the page.

Select part of an assistant reply and choose **Review and place** to preview it in a chapter, an existing note or a new file. [Approval settings](./INTEGRATIONS.en.md).

In **Settings → Novel Studio**, switch between English and Simplified Chinese, preview the theme, adjust typography and panel widths, and check the active memory mode. Changes to the external engine take effect after a plugin reload.

1. Run **Open Novel Studio workspace** from the command palette. Choose **Add book → Add existing book** and select a folder in your vault. To try the sample, extract it at the vault root and enter `Tideglass`.
2. Pick panels under **Panels & notes** and drag them by the title to dock or float them.
3. Save the arrangement under **Layouts**. Press `F8` to hide or restore the panels.
4. Open **Story memory** to search records and set the chapter cutoff.
5. Chat needs Agent Client and a compatible ACP agent. Without them, writing, browsing notes and story memory still work offline.

## Desktop permissions

The plugin is desktop-only because it uses Node.js `fs` and `child_process` for local work:

- **Filesystem (`fs`)** — Novel Studio checks file locations before editing and uses Obsidian’s vault API for manuscripts. The plugin folder stores local revision history and chat transcripts. The optional Studio Bridge writes a connection file there and listens on loopback only.
- **Process launch (`child_process`)** — The built-in index runs in Obsidian. If you configure an external Rust engine, the plugin runs it with `execFile` and separate arguments, without a shell. It writes each request to a temporary JSON file in the system temp directory and attempts to remove it after the call. The engine uses `memory.sqlite` in the plugin folder.

Novel Studio itself makes no direct network requests and sends no telemetry. Chat context is sent only to the ACP agent you configure.

## Documentation

[Installation, shortcuts and backups](./docs/guide.en.md) · [Assistant setup and permissions](./INTEGRATIONS.en.md) · [Build and test](./DEVELOPMENT.en.md) · [MIT license](./LICENSE)
