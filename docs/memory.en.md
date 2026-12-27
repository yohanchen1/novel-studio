[← Novel Studio](../README.en.md) · [简体中文](./memory.md) · [Sample files](../demo/Tideglass)

# How a fact survives a chapter change

In chapter two of *Tideglass*, Cen Lu changes duty stations and forms a theory about a noise. When revising chapter one, you need her earlier location and knowledge. In local mode, the author records those details in Markdown. The chapter number determines when each one becomes available.

## Look up an earlier scene

1. Open [The Gauge](../demo/Tideglass/Chapters/Chapter%200002%20-%20The%20Gauge.md). In **Story memory**, select **Whole book · Latest** and all categories. Search for `Duty station`. The result is East breakwater.
2. Choose **Through chapter 1**. The manuscript stays on chapter two. The station changes to South greenhouse.
3. Search for `mallet`. Click **Show quote** to reveal “The mallet struck three times.” Click **The Buoy** to open the source. The excerpt is a copy saved with the record.
4. Switch back to the latest point without clearing the query. One entry describes the noise. Another describes what Cen Lu believes. The author supplied `truth: false` to identify her misunderstanding.

![Duty station, event, source and original passage from the first chapter](../media/memory.en.png)

**Chapter memory** follows the active chapter, showing events from that file and character states through that chapter. **Story memory** has its own cutoff and search controls. The **Memory center** beside the workbench groups records by people, events, relationships and beliefs.

## Write your first records

Use source mode to edit the YAML at the very top of a file. Merge these fields into existing frontmatter. Keep one frontmatter block and one `novel_memory` list per file. The following excerpts belong in two different chapter files.

[Full chapter one](../demo/Tideglass/Chapters/Chapter%200001%20-%20The%20Buoy.md)

```yaml
---
chapter: 1
novel_memory:
  - kind: event
    person: Cen Lu
    text: The buoy sounded three times before the ebb.
    quote: The mallet struck three times.
  - kind: state
    person: Cen Lu
    subject: Duty station
    text: South greenhouse
---
```

[Full chapter two](../demo/Tideglass/Chapters/Chapter%200002%20-%20The%20Gauge.md)

```yaml
---
chapter: 2
novel_memory:
  - kind: state
    person: Cen Lu
    subject: Duty station
    text: East breakwater
  - kind: relation
    person: Cen Lu
    subject: Ji Zhou
    text: On the same shift
  - kind: belief
    person: Cen Lu
    subject: Mallet
    text: Someone offshore struck the post.
    truth: false
---
```

### Four kinds of record

| `kind` | Question | Required fields | When the same subject changes |
| --- | --- | --- | --- |
| `event` | What happened? | `text` | All events are retained. `person` can name a participant. |
| `state` | Where is a character? What do they carry? | `person`, `subject`, `text` | The latest eligible value wins. |
| `relation` | How are two characters related? | `person`, `subject`, `text` | The other character goes in `subject`. Direction matters. |
| `belief` | What does a character think? | `person`, `subject`, `text` | The latest belief can also update its truth status. |

- Every entry needs `kind` and nonempty text. Quote numeric-looking strings such as `"007"`.
- A record's own `chapter` wins. Otherwise a chapter file supplies its number from top-level `chapter` or its filename. In a regular note, put a chapter number **on each record**. Use a nonnegative integer.
- `quote` is an optional, verbatim span of the source file. The record retains the text and the relative path. Review the quote after revising the source.
- Use the YAML booleans `true` or `false` for `truth`. Omit it to leave the question open. Quoted `"false"` is a string and displays as undetermined.
- Prefer one final value for a given kind, person and subject per chapter. Equal chapter numbers are resolved in traversal order. The index has no paragraph-level clock. Use separate events to keep every change.

### Keep several chapters in one note

For a separate story bible, put the following in a new book's `Worldbuilding/Stations.md`. Give each entry its own chapter. Avoid duplicating states already stored in chapter files.

```yaml
---
novel_memory:
  - kind: state
    chapter: 1
    person: Keeper
    subject: Duty station
    text: Lighthouse
  - kind: state
    chapter: 4
    person: Keeper
    subject: Duty station
    text: Ferry landing
---
```

A query through chapter three returns Lighthouse. Chapter four returns Ferry landing. The link opens the worldbuilding note. To link back to a particular passage in a chapter, store the record in that chapter.

## When you reopen a book

1. The [local index](../plugin/src/local-index.js) selects Markdown files in the book directory. It reads Obsidian's cached properties and reuses in-memory entries by relative path, modification time and size. It skips hidden paths and files larger than 8 MiB.
2. The [record reader](../plugin/src/local-memory.js) checks the kind, chapter number and required fields. Invalid entries are skipped. It keeps the relative source path and optional quote.
3. [Snapshot reconstruction](../plugin/src/local-memory.js) excludes records after the cutoff. It keeps all eligible events, groups everything else by `[kind, person, subject]` and keeps the greatest eligible chapter in each group. Spelling, case and character order matter.
4. The [Story memory panel](../plugin/src/global-memory.js) filters that snapshot by category and search terms. Search names, subjects, contents, quotes and source paths. To find a superseded state, move the cutoff back first.

Removing a record and reindexing removes it from the reconstructed history. Closing a chat or removing a panel leaves the source intact. Prose has its own full-text search. The local history needs no embeddings, trained model or chat transcript.

## Verification and troubleshooting

- **A recent edit is missing.** Automatic indexing is enabled by default. With the workspace open, indexing queues about two seconds after the last relevant Markdown change. Run **Index this book** from the chapter list for a manual update. The panel refresh button queries the existing index.
- **Search finds a file but memory is empty.** Check list indentation, nonempty `text`, the chapter number, active filters and cutoff. The file must be inside this book.
- **Two locations appear at once.** Check the exact person and subject. “Duty station” and “Location” are distinct. Local mode does not merge aliases automatically.
- **Include evidence in a prompt.** Use the star beside a record. Check the context before sending. Whole-book views, attachments and reference notes may reveal later events.
- **Move to another device.** Copy the book folder and add it on the new device. See [backup locations](../README.en.md#data-and-backups) for layouts, component notes, drafts and local sessions.

The optional Rust engine uses a separate SQLite database. It indexes text chunks and maintains structured facts through engine operations. Switching modes does not import frontmatter. See [Integrations](../INTEGRATIONS.en.md), [engine queries](../engine/src/query.rs) and [local index tests](../plugin/test/local-index.test.js).
