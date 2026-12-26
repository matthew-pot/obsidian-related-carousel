# Changelog

[日本語](CHANGELOG.ja.md)

## 0.5.1

- `instanceOf()`, deprecated in Obsidian 1.16, is only used with earlier versions, where pop-out windows need it. Nothing changes in how the carousel works.

## 0.5.0

- **Hint for body words.** When body words are off and fewer than 5 notes are related to the starting note, a hint above the carousel suggests turning them on. The hint always says what that costs: the first carousel reads every note (with the number of notes in the vault), which can take a few seconds in a large vault or on mobile, the words are kept in memory, and the order of every carousel changes; and it says how to undo it. **Turn on body words** sets **Body word weight** to 20%; **Don't show again** hides the hint. New setting **Suggest body words** (on by default) brings it back.
- While body words are read for the first time, the carousel says so instead of only "Collecting related notes".

## 0.4.0

- **Start again from the note in view.** The new crosshair icon in the header, and the new command **Start the carousel from the current note**, make the note in view the starting note, in the same tab. The change is recorded in the tab's history, so Back returns to the carousel of the previous starting note. This reaches further from notes found through tags or words, which have no link to follow.
- **Edits show right away.** When a note in view is edited in another tab, or changed by sync, its slide is rendered again (keeping the scroll position). The order of the carousel does not change.
- **Deleted or renamed starting note.** When the starting note is deleted, the carousel says so instead of showing a start that no longer exists. When it is renamed, the tab title follows.
- **Faster in large vaults.** The network of links, tags and words and the baseline walk (global PageRank) do not depend on the starting note, so they are kept and reused until a note, a link, a tag or a setting changes. Opening a note as a carousel now takes one walk instead of rebuilding the whole network and taking two walks.
- Tests for the settings, the language detection and the reuse of the network, and a CI workflow that lints, tests and builds every push.

## 0.3.3

- The slider is back to the colors of the demo in the README: related notes that share only words get a gray dot, like an indirect connection, instead of a gray ring. The header and the word chips under the title still tell shared words apart.

## 0.3.2

- On phones, the slider sits right under the note again, just above Obsidian's navigation bar. 0.3.1 estimated the bar's height from Obsidian's style variables, which missed on some devices; now the bar is measured on screen, and the slider is lifted by exactly the part of the view it covers (measured again when the window, the theme or the bar changes).
- Shared words no longer use orange next to the green of tags: word chips under the note title are gray (solid outline for title words, dashed for body words), and related notes that share only words get a gray ring on the slider, apart from the gray dot of an indirect connection.

## 0.3.1

- On phones, the slider is no longer hidden behind Obsidian's floating navigation bar (or the bar in auto full screen): the carousel leaves room for the bar at the bottom of the view.

## 0.3.0

- Title words: the words of note titles and aliases join the relevance network as a third layer next to links and tags, so notes whose titles share a rare word are related even without links or tags. Words are split with `Intl.Segmenter`, which handles Japanese and Chinese. New setting **Title word weight** (20% by default; 0 turns it off).
- Body words: the keywords of note text (tf-idf, 32 per note) can join the network as a fourth layer. New setting **Body word weight** (0%, off, by default). Note files are read once and then only when they change, and the body layer is kept between carousels.
- Shared title and body words are shown under the note title, and related notes that share only words get an orange tick.
- With both word weights at 0 the ranking is exactly that of 0.2.1.

## 0.2.1

- Renamed from Related Reel to Related Carousel. The plugin ID (`related-reel`), the plugin folder, the command IDs and the view type are unchanged, so settings, hotkeys and open tabs carry over.
- The English interface and the README call the view a carousel instead of a reel, for example **Rebuild the carousel**.

## 0.2.0

- Notes open in Related Reel by default: notes opened from the file explorer, search, links or the quick switcher, and notes open at startup, show as a reel starting from that note, in the same tab.
- Turn a tab back to the normal view with the page icon at the top right of the reel, or with the ribbon icon. The ribbon icon and the new command **Toggle Related Reel and normal view** switch the current tab either way.
- Newly created notes, and links to a block or a search match, open in the normal view.
- New setting **Open notes in Related Reel** (on by default).

## 0.1.1

- Update the plugin description to match how the reel is built: related notes ranked over one network of links and tags, and hub notes on the other side.
- State the copyright holder (Matthew) and the MIT License in the built main.js and the READMEs, and add a contribution policy.

## 0.1.0

First version.

- Related Reel view: hubs to the left of the starting note, related notes to the right.
- Related notes: links and tags in one network, ranked by random walk with restart (personalized PageRank) from the starting note; shown when the lift over a random start is above 1. Link weight setting (default 50%).
- Tag cutoff (default 10%) with the exemption for tags on no more notes than the related notes limit (default 30).
- Swipe, trackpad and arrow-key navigation; slider with section bands, counts, thinning, name tooltip and tick colors for why a note is related.
- Hub section left of the starting note: hubs of the surrounding link network by HITS (Kleinberg 1999), on the base set around the start, kept when their share of the hub mass is above average.
- Only the current note and its two neighbors are rendered.
- Interface in 15 languages.
