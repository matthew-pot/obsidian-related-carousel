# Related Carousel

Read the notes related to one note, one at a time. Related Carousel opens a dedicated view that starts from the current note. Swipe, or use the slider at the bottom, to move through the notes most related to it: links, tags and the words of note titles (and, if you turn it on, of note text) are combined into one network, and notes are ranked by how relevant they are to the starting note. Go the other way from the starting note to see the hub notes of the link network around it.

![Related Carousel demo: opening a note from the file explorer as a carousel, swiping and pressing the arrow key through related notes, dragging the slider, returning to the starting note and swiping back to the hub notes](https://raw.githubusercontent.com/matthew-pot/obsidian-related-carousel/main/docs/demo.gif)

## How the carousel is built

```
[hubs 3, 2, 1] ← [starting note] → [related notes 1, 2, 3, …]
```

- **The starting note stays fixed.** Moving to a note does not make it the new start. The carousel goes one way: *Next* moves forward and *Previous* moves back. It does not loop.
- **Related notes.** To the right of the starting note, most relevant first. Notes and tags form one network: a link joins two notes (in either direction) and a tag joins the notes that carry it. Relevance is computed by a random walk with restart (personalized PageRank) from the starting note: at each step the walker returns to the start with probability 0.3, and otherwise moves along a link or through a tag (half and half by default). A note's relevance is the share of time the walker spends there. Direct links, links of links and shared tags are all measured on the same scale, a note connected in several ways ranks higher, and rare tags count more than common ones because a tag's probability is split among the notes that carry it. A note is shown only when the walk from the starting note reaches it more often than a walk from a random note does (lift > 1), so notes that are popular everywhere do not crowd the list.
- **Title words.** The title (file name) and aliases of each note are split into words, and words join the network the way tags do. By default the walker takes 20% of each step through title words, and from a word it moves to each note with that word in its title equally. So, as with tags, a rare shared word relates two notes strongly (this is the resource-allocation index Σ 1/df, which Zhou, Lü and Zhang 2009 found to predict links better than counting shared neighbors) and a word found in many titles counts little. Languages written without spaces, such as Japanese and Chinese, are split into words with the platform's `Intl.Segmenter`. Numbers and dates, one-character words (except a single Han character), one- and two-character hiragana words (particles) and English function words are left out.
- **Body words (off by default).** With **Body word weight** above 0, the keywords of note text join the network too. Body words are weighted w = (1 + ln tf) · ln(N/df) (tf-idf), and each note keeps its 32 strongest words. The walker leaves a note through a word in proportion to its weight, so it prefers the note's distinctive words. Code, URLs, link targets, tags, comments and a first heading that repeats the title are not counted. Note files are read once and then only when they change.
- **Tag cutoff.** Tags on more than 10% of your notes are left out of the network, and so are title and body words. Tags on 30 notes or fewer are always kept, so a topic tag in a small vault is not lost. Links to missing notes and to files other than notes are ignored.
- **Hub section.** To the left of the starting note, strongest first. Hubs are found with Kleinberg's HITS algorithm on the link network around the starting note: a note is a good hub when it links to notes that are themselves linked from good hubs, which makes the hub scores the principal eigenvector of AAᵀ (A: the link matrix). A note is shown when it links to at least two notes around the start and carries more than an even share of the hub score (h² > 1/m). Maps of content are the typical hubs.
- **Each note appears once.** A hub stays in the hub section.
- **The order does not change while you read.** It is computed when the view opens. Use **Rebuild the carousel** to pick up new links, tags and titles. Edits to a note's text (in another tab, or by sync) show on its slide right away, without moving any note.
- **Start again from any note.** Select the crosshair icon, or run **Start the carousel from the current note**, to make the note in view the new starting note. The tab's Back button returns to the previous starting note.

Tags are case-insensitive and include both inline tags and the `tags` property. A note tagged `#travel/hakone` also counts as tagged `#travel`.

## How it behaves by default

Notes you open from the file explorer, search, links or the quick switcher, and notes open at startup, show as a carousel starting from that note, in the same tab.

To turn a tab back to the normal view, select the page icon at the top right of the carousel, or the ribbon icon. The tab stays normal while it shows that note; opening another note in it shows a carousel again. Selecting the ribbon icon in a normal tab switches it to a carousel.

Newly created notes, and links to a block or a search match, open in the normal view. To open notes in the normal view by default, turn off **Open notes in Related Carousel** in the plugin settings; you can still open a carousel with the command or the file menu.

## Usage

You can also run **Open Related Carousel from current note**, or right-click a note and choose **Open Related Carousel from this note**, to open a carousel in a new tab.

| Action | Result |
| --- | --- |
| Swipe right to left (the next note comes in from the right) | Next note |
| Swipe left to right | Previous note |
| Two-finger trackpad swipe (desktop) | Same as above |
| `→` / `←` | Next / previous note |
| Drag the slider, or tap a point on it | Go to that note; the note name shows while dragging |
| Select the starting note's name in the header | Go back to the starting note |
| Previous from the starting note | The strongest hub |
| Select a link in a note | Opens it in a new tab, leaving the carousel where it is |
| Select the crosshair icon in the header | Start the carousel again from the note in view; Back returns to the previous start |

Vertical scrolling works as usual. Wide tables and code blocks scroll sideways first; the carousel moves once they reach their edge.

The slider shows the hub section (purple), the starting note (◆) and the related notes, with a count for each. The color of a related note's tick tells why it is related: blue for a direct link, green for shared tags, blue with a green ring for both, a gray dot for shared words only or an indirect connection. Shared words are shown under the note's title in gray (solid outline: title words, dashed: body words). The header shows the relevance (1.00 for the most relevant note) and the same reasons. When there are too many notes to show a tick for each, ticks are thinned; the start, the section boundaries and the current note always keep theirs, and dragging still reaches every note.

### Commands

None of the commands have default hotkeys.

- **Toggle Related Carousel and normal view**
- **Open Related Carousel from current note**
- **Go to next note** / **Go to previous note**
- **Rebuild the carousel**
- **Open current note in editor**
- **Start the carousel from the current note**

### Settings

| Setting | Default | Description |
| --- | --- | --- |
| Open notes in Related Carousel | On | Show notes you open as a carousel starting from them |
| Swipe gestures | On | Accept sideways swipes inside the Related Carousel view |
| Related notes limit | 30 | The most notes listed right of the starting note |
| Link weight | 50% | How much links count against tags in relevance; 100% uses only links, 0% only tags. Splits what the word weights leave |
| Title word weight | 20% | Share of each step taken through words of titles and aliases (0–50%); 0 turns title words off |
| Body word weight | 0% | Share of each step taken through keywords of note text (0–50%); 0 reads no files |
| Suggest body words | On | When body words are off and fewer than 5 notes are related, suggest turning them on above the carousel, with what it costs |
| Tag cutoff | 10% | Ignore tags on more than this share of notes. Tags on no more notes than the related notes limit are always kept |
| Hub section limit | 10 | The most hubs shown left of the starting note; 0 turns the hub section off |
| Count embeds as links | On | Treat `![[note]]` as a link |
| Expand nested tags | On | A note tagged `#a/b` also counts as tagged `#a` |

The defaults for the cutoff and the limit are rough estimates for a typical personal vault (about 2,000 notes, 2–3 tags per note), not measured values.

The interface follows Obsidian's language setting and is available in English, Chinese (Simplified and Traditional), French, German, Indonesian, Italian, Japanese, Korean, Portuguese (Brazil), Russian, Spanish, Turkish, Ukrainian and Vietnamese. Other languages show English. The name "Related Carousel" is not translated.

## Installation

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release.
2. Copy them into `<your vault>/.obsidian/plugins/related-reel/`.
3. Reload Obsidian and enable **Related Carousel** in **Settings → Community plugins**.

The plugin was called Related Reel before 0.2.1. Its ID, and so its folder, is still `related-reel`: replacing the three files of an earlier version keeps your settings.
## Limitations

- A carousel tab is not a normal note tab, so sidebar features that follow the open note, such as the outline and backlinks, do not follow it while a carousel is shown.
- On mobile, a sideways swipe inside the carousel moves the carousel instead of opening a sidebar. Swipes outside the carousel are unchanged.
- Notes are shown in reading view. Checkboxes in the carousel cannot be toggled; use **Open in editor** to edit.
- Links, tags and titles are read from Obsidian's metadata cache when the carousel is built. Note files are read only for body words, when **Body word weight** is above 0; the first carousel after turning it on reads every note, which can take a few seconds in a large vault.
- Words are split by the platform's `Intl.Segmenter`, so word boundaries in languages written without spaces can differ slightly between desktop and mobile.

## Contributing

Related Carousel is written and maintained by Matthew alone, and pull requests are not accepted. Bug reports and suggestions are welcome as [issues](https://github.com/matthew-pot/obsidian-related-carousel/issues). See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

```sh
npm install
npm run dev        # watch build
npm run build      # type check and production build
npm test           # unit tests for the ordering rules
npm run lint
npm run sync-vault # copy the build into test-vault
```

## License

Copyright (c) 2026 Matthew. Released under the [MIT License](LICENSE).

The plugin bundles no third-party code. The algorithms it implements are described in the cited papers; no code from them is used.
