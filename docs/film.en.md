[← Back to Novel Studio](../README.en.md) · [简体中文](./film.md)

# Tideglass

[![A glasshouse lit by the moon. Play the short film.](../media/cover.en.webp)](https://yohanchen1.github.io/novel-studio/?lang=en)

[English MP4](https://yohanchen1.github.io/novel-studio/media/demo.en.mp4) · [English captions](../media/demo.en.vtt) · [中文短片](https://yohanchen1.github.io/novel-studio/media/demo.mp4) · [Sample ZIP](https://github.com/yohanchen1/novel-studio/releases/download/3.5.1/sample-book-en.zip)

40 seconds · 1920 × 1080 · 30 fps · Original instrumental score and effects, no narration

[Watch online](https://yohanchen1.github.io/novel-studio/?lang=en) · [Open with English captions](https://yohanchen1.github.io/novel-studio/?lang=en&cc=en) · [GIF preview](../media/overview.gif)

Use **EN / 中文** to switch the video and the page together. **CC** controls subtitles separately. Press `K` for play or pause, `C` for captions, `M` for mute, `F` for full screen and `←` or `→` to seek five seconds when a form field is not focused. **Copy at time** shares a link to the paused frame with your language and subtitle choice.

## Follow the clue

| Scene starts | Jump to a frame |
| --- | --- |
| [00:00](https://yohanchen1.github.io/novel-studio/?lang=en&t=0&cc=en) | At four in the morning, a wooden mallet sounds outside the greenhouse. Who knocked three times? |
| [00:04](https://yohanchen1.github.io/novel-studio/?lang=en&t=5.5&cc=en) | Open [The Gauge](../demo/Tideglass/Chapters/Chapter%200002%20-%20The%20Gauge.md) from [The Buoy](../demo/Tideglass/Chapters/Chapter%200001%20-%20The%20Buoy.md). The panels stay on the right. |
| [00:08](https://yohanchen1.github.io/novel-studio/?lang=en&t=9.4&cc=en) | Search Story memory for `mallet`. Cen Lu thinks someone offshore struck the post. The author marked this as a misunderstanding. |
| [00:14](https://yohanchen1.github.io/novel-studio/?lang=en&t=15.85&cc=en) | Set the cutoff to **Through chapter 1**. Open the quote. “The mallet struck three times.” |
| [00:20](https://yohanchen1.github.io/novel-studio/?lang=en&t=22.44&cc=en) | Open [Tide Clock](../demo/Tideglass/Worldbuilding/Tide%20Clock.md) in References. A wave can make it strike only once. |
| [00:26](https://yohanchen1.github.io/novel-studio/?lang=en&t=27&cc=en) | Check chapter two. “The white mark was underwater.” When water reaches that mark, the mallet strikes three times. |
| [00:30](https://yohanchen1.github.io/novel-studio/?lang=en&t=31.45&cc=en) | Press `F8` to hide the panels. Write the next line. |
| [00:36](https://yohanchen1.github.io/novel-studio/?lang=en&t=36.6&cc=en) | The project address appears as the music fades. |

<details>
<summary>What does the author write in the film?</summary>

> Below the surface, a second mallet was rising.

The sample ends a line earlier, with Ji Zhou feeling for the knot. Try your own ending.

</details>

## How it was made

Both editions use the same fictional story. An offline browser fixture runs the plugin against an in-memory implementation of the Obsidian interfaces and editor. It loads only the [published samples](../demo). Chapters, search results, evidence and panels come from the plugin. Camera movements, pointer, annotations, tide gauge and final line are animated for the film. No personal vault or desktop was recorded.

The [scenery](../bench/film/coast.js) and [shot sequence](../bench/film/sequence.js) draw the sea, glasshouse and tide gauge in code. Sound generated the instrumental score and one wooden knock. Three timed cuts of that knock were mixed with the score. See the [rendering guide](../DEVELOPMENT.en.md).
