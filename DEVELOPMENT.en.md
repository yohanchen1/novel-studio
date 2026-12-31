[← Novel Studio](./README.md) · [简体中文](./DEVELOPMENT.md) · [Integrations](./INTEGRATIONS.en.md)

# Build and debug

## First checks

Use Node.js 24 and npm from the repository root. Develop in a separate test vault with the [sample books](./demo).

```sh
npm ci
npm run build
npm run check
npm --prefix plugin run test:ui
node bench/agent/workspace.cjs --english
node bench/agent/workspace.cjs --live
node bench/agent/workspace.cjs --notes
```

`verify` builds the plugin from `plugin/src/`, checks generated files and runs ESLint and the Node tests. UI checks use Playwright Core with a locally installed Chrome, Edge or Chromium. Set `CHROME_PATH` to the absolute executable path if detection fails.

| Area | Start here | Check |
| --- | --- | --- |
| Library and chapters | [library.js](./plugin/src/library.js) · [chapters.js](./plugin/src/chapters.js) | Add an existing folder, check the preview count and open chapter one. |
| Writing, panels and floating notes | [writer.js](./plugin/src/writer.js) · [writing-space.js](./plugin/src/writing-space.js) | `node bench/agent/workspace.cjs --writing --preview` |
| Languages and narrow sidebars | [i18n.js](./plugin/src/i18n.js) · [en.json](./plugin/src/en.json) · [layout checks](./bench/agent/language.cjs) | Switch to English. Inspect 228–480 px sidebars and the panel picker. |
| Local memory | [local-index.js](./plugin/src/local-index.js) · [local-memory.js](./plugin/src/local-memory.js) | `node --test plugin/test/local-index.test.js` followed by the sample tests below |
| Reviewing edits | [targets.js](./plugin/src/targets.js) · [review.js](./plugin/src/review.js) | `node --test plugin/test/targets.test.js` followed by `test:ui` |
| Film player | [site](./site) · [browser checks](./bench/film/test-player.cjs) | `npm --prefix plugin run test:player` |

Use `tr()` for new interface labels. Keep manuscript text, paths, custom names and persistent identifiers intact. Edit source files and regenerate `plugin/main.js`, `plugin/styles.css` and the hash manifest with `npm --prefix plugin run build`.

## Check a desktop vault

Copy `main.js`, `styles.css` and `manifest.json` from `plugin/` to `.obsidian/plugins/novel-studio/` inside the test vault. Reload the plugin. Use the developer tools Console for errors and Sources to inspect the bundled `main.js`. Typical shortcuts are `Ctrl + Shift + I` on Windows/Linux and `Cmd + Option + I` on macOS.

1. Follow [Get started](./docs/guide.en.md#get-started). Check first launch, adding a book to an empty library and changing language.
2. While chapter two is open, rewind Story memory to chapter one. Expand a quote, switch chapters and verify that the panels and cutoff stay put. Press `F8` twice to restore the layout.
3. Start editing a worldbuilding note in a side panel. Change the same file from a second editor, then check the conflict warning before saving. Return to the manuscript and verify the caret and text.
4. For an optional agent, test rejecting, accepting and undoing a change on the same target. Keep personal manuscripts out of public issue attachments.

Offline UI tests use in-memory Obsidian and editor substitutes. Check input methods, hotkey conflicts, focus and third-party plugins separately in Obsidian Desktop.

## Optional engine

```sh
cargo test --locked --manifest-path engine/Cargo.toml
cargo build --release --locked --manifest-path engine/Cargo.toml
node bench/agent/memory-example.cjs
node bench/agent/memory-example.cjs --english
```

The last two commands use separate temporary databases. They start fresh processes to query chapters 2, 1 and 2. See [expected values and storage](./INTEGRATIONS.en.md#test-persistent-memory-with-a-temporary-database).

## Render the short film

Run `verify` first. For media work you also need FFmpeg, FFprobe and a browser with H.264 support. Encoding uses libx264, AAC, mov_text and libwebp. The design uses Noto Serif SC, Noto Sans SC, Baskerville Old Face and Georgia. Font substitutions may affect wrapping. Rendering is separate from building the plugin.

```sh
node bench/agent/workspace.cjs --demo
node bench/agent/workspace.cjs --demo --english
node bench/film/render.cjs zh proof
node bench/film/render.cjs en proof
```

The [fixture](./bench/agent/demo.cjs) loads only the two fictional books and checks six documents, six records and their quotes per language. It writes screens and measured text positions to `temp/demo/{zh,en}/`. Proof frames and the poster go to `temp/film/{zh,en}/`. For a few specific frames, use `node bench/film/render.cjs en sample 9.4 18.5 27`.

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

`film` reuses the existing soundtrack in `media/demo.mp4`. You can also pass a 40-second mix you own as the argument after `film`. `hero` renders an animated cover and `loop` renders the memory excerpt. Inspect the temporary outputs before packaging. `package.cjs` updates `media/` and embeds both subtitle tracks in each film. The WebVTT files also remain available to the player.

### Workspace and AI tour

The offline fixture runs the compiled plugin in a simulated host. It records 185 interface states per language. A local stub supplies the assistant replies. No personal vault, login or model request is needed.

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

The `--arrangement` checks also capture the proposal screenshot for the README. The [capture](./bench/agent/tour.cjs) drags panels, resizes a note and saves two layouts. The [scripted conversation](./bench/agent/tour-chat.cjs) checks the exact selection, verifies a repeated quote in the metadata is untouched and undoes the change. Add `--quick` to either capture command for an interaction check only. Run the full capture before rendering.

The renderer reads `temp/demo/{zh,en}/tour/` and writes `temp/tour/{zh,en}/`. `proof` creates both covers and review frames. `film` accepts an optional path to your own 48-second mix, defaulting to the audio in `media/studio.mp4`. `arrange` and `assist` render the README loops. Packaging checks the frame count, a full decode, audio duration, both subtitle tracks and loop lengths. Update [the guided frames](./site/guide.js) if timings change.

## Player and release

`node bench/film/site.cjs` assembles the approved files in `temp/pages/`. The player test builds this directory and serves it on loopback for the duration of the test. Inspect both languages in `temp/player-proof/`. The test exercises playback, pause, edition switching, independent captions, full screen, timestamp links and replay. It covers both films in two languages at seven viewport sizes, 38 guided frames, playback speed, step links and resuming playback.

Match the root and plugin manifests and the versions in `plugin/package.json` and its lockfile. Use the numeric version as the Git tag. Attach `main.js`, `manifest.json` and `styles.css` individually to the GitHub release, plus the installable ZIP, two sample books and SHA-256 checksums.

The player is served from the root of a separate `gh-pages` branch with only the 17 verified files from `temp/pages/`. Check the sample links in the player and both READMEs against the release. Exclude test vaults, settings, tokens, chat logs, working directories and unreviewed screen captures.

### Publish a new version

After pushing the source and version tag, run `node scripts/keep-latest.cjs publish <asset-folder> <release-notes-file>`. The script publishes and verifies the release before removing older stable releases and their tags.
