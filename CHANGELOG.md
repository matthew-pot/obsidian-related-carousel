# Changelog

## 0.1.0

First version.

- Related Reel view: hubs to the left of the starting note, related notes to the right.
- Related notes: links and tags in one network, ranked by random walk with restart (personalized PageRank) from the starting note; shown when the lift over a random start is above 1. Link weight setting (default 50%).
- Tag cutoff (default 10%) with the exemption for tags on no more notes than the related notes limit (default 30).
- Swipe, trackpad and arrow-key navigation; slider with section bands, counts, thinning, name tooltip and tick colors for why a note is related.
- Hub section left of the starting note: hubs of the surrounding link network by HITS (Kleinberg 1999), on the base set around the start, kept when their share of the hub mass is above average.
- Only the current note and its two neighbors are rendered.
- Interface in 15 languages.
