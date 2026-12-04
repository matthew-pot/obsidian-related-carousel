# Changelog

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
