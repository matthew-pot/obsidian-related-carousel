/**
 * Relevance of every note to the starting note, from links, tags and words together, by random walk with
 * restart (personalized PageRank). Pure functions, no Obsidian imports.
 *
 * The network has layers over the same notes:
 *   - links: a link between two notes is an undirected edge (a link relates both notes, whichever way it
 *     points);
 *   - tags: a bipartite network of notes and tags; notes that share a tag are joined through it;
 *   - title words: a bipartite network of notes and the words of their titles (and aliases);
 *   - body words: a weighted bipartite network of notes and the words of their text.
 * A walker starts at the starting note o. At each step it returns to o with probability α (restart);
 * otherwise it takes one step from its note u through one layer, chosen with the layer's weight w_c
 * (renormalized over the layers in which u has a neighbor; see channelWeights):
 *   - links: probability w_link / L(u) to each linked note             (L(u): number of linked notes)
 *   - a bipartite layer c: probability w_c · p(t | u) to each item t of u (a tag, a word), then
 *                          p(v | t) to each note v carrying t.
 * For tags and title words the edges are unweighted, so p(t | u) = 1 / K(u) and p(v | t) = 1 / df(t). The
 * body layer is weighted (see bodyLayer). A note with no neighbor in any layer sends the walker back to o.
 *
 * The relevance r(v) is the long-run share of time the walker spends at v:
 *   r = α e_o + (1 − α) Pᵀ r
 * P is a stochastic matrix (a convex combination of the stochastic matrices of the layers) and 0 < α ≤ 1,
 * so I − (1 − α)Pᵀ is invertible and r is unique; iterating the equation converges geometrically with rate
 * (1 − α) (Banach fixed-point theorem, ‖(1 − α)Pᵀ‖₁ = 1 − α). Adding layers keeps all of this.
 *
 * Through item t the walker spreads over the df(t) notes carrying it, so a rare tag or word passes more
 * probability to each of its notes than a common one: the IDF effect falls out of the network itself. The
 * two-step move note → item → note is the resource-allocation projection of the bipartite network
 * (Zhou, Ren, Medo, Zhang, "Bipartite network projection and personal recommendation", Phys. Rev. E 76,
 * 2007), taken as one step so that a link, a tag and a word are one step each. Summed over the items two
 * notes share, Σ_t 1/df(t) is the resource-allocation index of link prediction (Zhou, Lü, Zhang,
 * "Predicting missing links via local information", Eur. Phys. J. B 71, 2009), which predicts links better
 * than counting shared neighbors or weighting them by 1/log df (Adamic–Adar). So two notes whose titles
 * share a rare word are joined strongly, and words found in many titles join notes only weakly.
 *
 * Significance: popular notes are reached often from anywhere. The same walk restarted uniformly over all
 * notes gives the baseline π (global PageRank), and a note is shown only when r(v) > π(v): the starting
 * note makes it more likely to be reached than a random start does (lift r/π > 1). A word on many notes
 * raises all of them about equally from any start, so it rarely lifts a note above its baseline.
 */

import { isCut, tagStats, type NoteTags } from "./reel";

/** Restart probability α. The walker takes (1 − α)/α ≈ 2.3 steps on average before returning, so
 * relevance comes mostly from notes within two or three steps: links of links, and notes sharing a tag. */
export const RESTART = 0.3;
/** Body words kept per note, the strongest by tf-idf: the note's keywords. */
export const BODY_TERMS_PER_NOTE = 32;
/** Shared body words shown for a related note. */
const SHOWN_BODY_WORDS = 5;
const MAX_ITERATIONS = 300;
const TOLERANCE = 1e-12;

export interface RelevanceInput {
  origin: string;
  /** Every Markdown note with normalized tags */
  notes: NoteTags[];
  /** Resolved links between Markdown notes, as written (direction is ignored for relevance) */
  links: Map<string, Set<string>>;
  /** Tag (and word) cutoff as a fraction, and the count at or below which a tag or word is never cut */
  cutoff: number;
  limit: number;
  /** β: share of the link-and-tag part of each step taken along links (0–1) */
  linkWeight: number;
  /** Share of each step taken through title words (0–1); needs titleWords */
  titleWeight?: number;
  /** Share of each step taken through body words (0–1); needs bodyTerms */
  bodyWeight?: number;
  /** Content words of each note's title and aliases (see terms.ts), by path */
  titleWords?: Map<string, readonly string[]>;
  /** Term frequencies of each note's text (see terms.ts), by path */
  bodyTerms?: Map<string, Map<string, number>>;
  /** The body layer already built for these notes, in the same order, with the same cutoff (see BodyIndex) */
  bodyLayer?: Layer;
  /** Notes to leave out of the result (the origin is always left out) */
  exclude?: Set<string>;
  restart?: number;
}

export interface RelevanceResult {
  path: string;
  /** r(v), the walker's long-run probability at v */
  score: number;
  /** r(v) / π(v) */
  lift: number;
  /** score relative to the most relevant note shown (0–1) */
  relative: number;
  /** The starting note links to this note */
  linkOut: boolean;
  /** This note links to the starting note */
  linkIn: boolean;
  /** Tags shared with the starting note after the cutoff, rarest first */
  sharedTags: string[];
  /** Title words shared with the starting note after the cutoff, rarest first */
  sharedTitleWords: string[];
  /** Keywords of the text shared with the starting note, strongest first (at most 5) */
  sharedBodyWords: string[];
}

/** A bipartite layer: notes on one side, items (tags or words) on the other. */
export interface Layer {
  names: string[];
  /** Items of each note, and p(t | u) for each (summing to 1 when the note has items) */
  noteItems: number[][];
  noteWeights: number[][];
  /** Notes carrying each item, and p(v | t) for each (summing to 1) */
  itemNotes: number[][];
  itemWeights: number[][];
}

export interface Network {
  paths: string[];
  index: Map<string, number>;
  linkAdj: number[][];
  tags: Layer;
  title: Layer | null;
  body: Layer | null;
}

export interface WordInput {
  titleWords?: Map<string, readonly string[]>;
  bodyTerms?: Map<string, Map<string, number>>;
  /** A body layer built earlier for the same notes and cutoff; used instead of bodyTerms */
  bodyLayer?: Layer;
}

/** The body layer of `paths` (in that order), with words cut like tags. Does not depend on the starting note. */
export function buildBodyLayer(paths: readonly string[], bodyTerms: Map<string, Map<string, number>>, cutoff: number, limit: number): Layer {
  const n = paths.length;
  return bodyLayer(paths.map((p) => bodyTerms.get(p)), (df) => isCut(df, n, cutoff, limit));
}

/** Share of a step taken through each layer, before renormalizing over the layers a note has. */
export interface ChannelWeights {
  link: number;
  tag: number;
  title: number;
  body: number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0));

/**
 * Title words take `title` of each step and body words `body`; links and tags share the rest as β : 1 − β.
 * If title and body add up to more than 1 they are scaled down to 1.
 */
export function channelWeights(linkWeight: number, title = 0, body = 0): ChannelWeights {
  const beta = clamp01(linkWeight);
  let ti = clamp01(title);
  let bo = clamp01(body);
  if (ti + bo > 1) {
    const s = ti + bo;
    ti /= s;
    bo /= s;
  }
  const rest = 1 - ti - bo;
  return { link: rest * beta, tag: rest * (1 - beta), title: ti, body: bo };
}

/** An unweighted bipartite layer. Items on fewer than `minDf` notes, or cut by `cut(df)`, are left out. */
export function unweightedLayer(itemsOfNote: Iterable<string>[], minDf: number, cut: (df: number) => boolean): Layer {
  const lists = itemsOfNote.map((it) => [...new Set(it)]);
  const df = new Map<string, number>();
  for (const list of lists) for (const x of list) df.set(x, (df.get(x) ?? 0) + 1);
  const itemIndex = new Map<string, number>();
  const names: string[] = [];
  const itemNotes: number[][] = [];
  const noteItems = lists.map((list, i) => {
    const out: number[] = [];
    for (const x of list) {
      const d = df.get(x) ?? 0;
      if (d < minDf || cut(d)) continue;
      let t = itemIndex.get(x);
      if (t === undefined) {
        t = names.length;
        itemIndex.set(x, t);
        names.push(x);
        itemNotes.push([]);
      }
      itemNotes[t].push(i);
      out.push(t);
    }
    return out;
  });
  return {
    names,
    noteItems,
    noteWeights: noteItems.map((items) => items.map(() => 1 / items.length)),
    itemNotes,
    itemWeights: itemNotes.map((notes) => notes.map(() => 1 / notes.length)),
  };
}

/**
 * The weighted bipartite layer of body words. A note's text has many words and repeats them, so edges are
 * weighted (Salton, Buckley, "Term-weighting approaches in automatic text retrieval", Inf. Process. Manag.
 * 24(5), 1988):
 *   w(u, t) = (1 + ln tf(u, t)) · ln(N / df(t))
 * and the walker moves along an edge with probability proportional to its weight:
 *   p(t | u) = w(u, t) / Σ_t' w(u, t'),   p(v | t) = w(v, t) / Σ_v' w(v', t).
 * Leaving a note, the walker prefers its distinctive words (IDF); arriving at a word, idf(t) is the same on
 * every edge and cancels, so it spreads over the notes carrying the word by how much each uses it. Each
 * note keeps only its `perNote` strongest words, its keywords: the layer stays sparse (at most perNote·N
 * edges) and words a note only mentions in passing do not join it to others. Words on fewer than two notes
 * join nothing and are left out, as are words cut like tags.
 */
export function bodyLayer(termsOfNote: (Map<string, number> | undefined)[], cut: (df: number) => boolean, perNote = BODY_TERMS_PER_NOTE): Layer {
  const n = termsOfNote.length;
  const df = new Map<string, number>();
  for (const tf of termsOfNote) if (tf) for (const [w, c] of tf) if (c > 0) df.set(w, (df.get(w) ?? 0) + 1);
  const itemIndex = new Map<string, number>();
  const names: string[] = [];
  const itemNotes: number[][] = [];
  const itemRaw: number[][] = [];
  const noteItems: number[][] = [];
  const noteWeights: number[][] = [];
  for (let i = 0; i < n; i++) {
    const tf = termsOfNote[i];
    const cand: { w: string; tfw: number; score: number }[] = [];
    if (tf) {
      for (const [w, c] of tf) {
        const d = df.get(w) ?? 0;
        if (c <= 0 || d < 2 || cut(d)) continue;
        const idf = Math.log(n / d);
        if (idf <= 0) continue;
        const tfw = 1 + Math.log(c);
        cand.push({ w, tfw, score: tfw * idf });
      }
    }
    cand.sort((a, b) => b.score - a.score || (a.w < b.w ? -1 : a.w > b.w ? 1 : 0));
    const kept = cand.slice(0, perNote);
    const total = kept.reduce((s, k) => s + k.score, 0);
    const items: number[] = [];
    const weights: number[] = [];
    for (const k of kept) {
      let t = itemIndex.get(k.w);
      if (t === undefined) {
        t = names.length;
        itemIndex.set(k.w, t);
        names.push(k.w);
        itemNotes.push([]);
        itemRaw.push([]);
      }
      itemNotes[t].push(i);
      itemRaw[t].push(k.tfw);
      items.push(t);
      weights.push(k.score / total);
    }
    noteItems.push(items);
    noteWeights.push(weights);
  }
  const itemWeights = itemRaw.map((ws) => {
    const s = ws.reduce((a, b) => a + b, 0);
    return ws.map((x) => x / s);
  });
  return { names, noteItems, noteWeights, itemNotes, itemWeights };
}

export function buildNetwork(notes: NoteTags[], links: Map<string, Set<string>>, cutoff: number, limit: number, words: WordInput = {}): Network {
  const paths = notes.map((n) => n.path);
  const index = new Map(paths.map((p, i) => [p, i]));
  const adj = paths.map(() => new Set<number>());
  for (const [u, vs] of links) {
    const i = index.get(u);
    if (i === undefined) continue;
    for (const v of vs) {
      const j = index.get(v);
      if (j === undefined || j === i) continue;
      adj[i].add(j);
      adj[j].add(i);
    }
  }
  const n = tagStats(notes).n;
  const cut = (df: number) => isCut(df, n, cutoff, limit);
  const tags = unweightedLayer(notes.map((note) => note.tags), 1, cut);
  // As with tags, a word in only one title is kept: the walker that takes it comes back to the same note.
  // This is the diagonal of the resource-allocation projection; leaving it out would send all of a note's
  // title share through its other words, so one generic word shared with one other note would count fully.
  const title = words.titleWords ? unweightedLayer(paths.map((p) => words.titleWords?.get(p) ?? []), 1, cut) : null;
  const body = words.bodyLayer ?? (words.bodyTerms ? buildBodyLayer(paths, words.bodyTerms, cutoff, limit) : null);
  return { paths, index, linkAdj: adj.map((s) => [...s]), tags, title, body };
}

interface Channel {
  layer: Layer;
  /** Share of each note's step taken through this layer */
  share: Float64Array;
  mass: Float64Array;
}

/** Stationary distribution of the walk with restart distribution `restartVec` (sums to 1).
 * `weights` is the layers' weights, or a number β for links and tags only. */
export function walk(net: Network, restartVec: Float64Array, weights: ChannelWeights | number, alpha: number, init?: Float64Array, maxIterations = MAX_ITERATIONS): Float64Array {
  const w = typeof weights === "number" ? channelWeights(weights) : weights;
  const n = net.paths.length;
  const layers: [Layer, number][] = [[net.tags, w.tag]];
  if (net.title) layers.push([net.title, w.title]);
  if (net.body) layers.push([net.body, w.body]);
  const channels: Channel[] = layers.map(([layer]) => ({ layer, share: new Float64Array(n), mass: new Float64Array(layer.names.length) }));
  const linkShare = new Float64Array(n);
  const dangling = new Uint8Array(n);
  // Split each note's step over the layers in which it has a neighbor, in proportion to their weights.
  // When all of those have weight 0, the step is split evenly among them, so the walk never stalls.
  for (let u = 0; u < n; u++) {
    const hasLink = net.linkAdj[u].length > 0;
    const has = layers.map(([layer]) => layer.noteItems[u].length > 0);
    let total = (hasLink ? w.link : 0) + layers.reduce((s, [, c], k) => s + (has[k] ? c : 0), 0);
    const count = (hasLink ? 1 : 0) + has.filter(Boolean).length;
    if (count === 0) {
      dangling[u] = 1;
      continue;
    }
    const even = total <= 0;
    if (even) total = count;
    if (hasLink) linkShare[u] = (even ? 1 : w.link) / total;
    for (let k = 0; k < layers.length; k++) if (has[k]) channels[k].share[u] = (even ? 1 : layers[k][1]) / total;
  }

  let x = Float64Array.from(init ?? restartVec);
  for (let iter = 0; iter < maxIterations; iter++) {
    const y = new Float64Array(n);
    for (const ch of channels) ch.mass.fill(0);
    let lost = 0;
    for (let u = 0; u < n; u++) {
      const m = x[u];
      if (m === 0) continue;
      if (dangling[u]) {
        lost += m;
        continue;
      }
      const ls = linkShare[u];
      if (ls > 0) {
        const nbrs = net.linkAdj[u];
        const each = (m * ls) / nbrs.length;
        for (const v of nbrs) y[v] += each;
      }
      for (const ch of channels) {
        const s = ch.share[u];
        if (s === 0) continue;
        const items = ch.layer.noteItems[u];
        const ws = ch.layer.noteWeights[u];
        for (let k = 0; k < items.length; k++) ch.mass[items[k]] += m * s * ws[k];
      }
    }
    for (const ch of channels) {
      for (let t = 0; t < ch.mass.length; t++) {
        const mass = ch.mass[t];
        if (mass === 0) continue;
        const members = ch.layer.itemNotes[t];
        const ws = ch.layer.itemWeights[t];
        for (let k = 0; k < members.length; k++) y[members[k]] += mass * ws[k];
      }
    }
    // x' = (1 − α)·(P-step of x) + (α + (1 − α)·dangling)·restart; total mass stays 1
    const back = alpha + (1 - alpha) * lost;
    let diff = 0;
    for (let v = 0; v < n; v++) {
      const next = (1 - alpha) * y[v] + back * restartVec[v];
      diff += Math.abs(next - x[v]);
      y[v] = next;
    }
    x = y;
    if (diff < TOLERANCE) break;
  }
  return x;
}

/** Items of note v that note o also has, rarest first. */
function sharedRarest(layer: Layer | null, o: number, v: number): string[] {
  if (!layer) return [];
  const mine = new Set(layer.noteItems[o]);
  const shared = layer.noteItems[v].filter((t) => mine.has(t));
  shared.sort((a, b) => layer.itemNotes[a].length - layer.itemNotes[b].length || layer.names[a].localeCompare(layer.names[b]));
  return shared.map((t) => layer.names[t]);
}

/** Keywords of note v that note o also has, by how much probability they carry from o to v. */
function sharedStrongest(layer: Layer | null, o: number, v: number, max: number): string[] {
  if (!layer) return [];
  const mine = new Map(layer.noteItems[o].map((t, k) => [t, layer.noteWeights[o][k]]));
  const shared: [number, number][] = [];
  layer.noteItems[v].forEach((t, k) => {
    const p = mine.get(t);
    if (p !== undefined) shared.push([t, p * layer.noteWeights[v][k]]);
  });
  shared.sort((a, b) => b[1] - a[1] || layer.names[a[0]].localeCompare(layer.names[b[0]]));
  return shared.slice(0, max).map(([t]) => layer.names[t]);
}

/** The part of the ranking that does not depend on the starting note: the network and the baseline π. */
export interface PreparedRelevance {
  net: Network;
  weights: ChannelWeights;
  alpha: number;
  /** The walk restarted uniformly over all notes (global PageRank), the baseline of the lift */
  pi: Float64Array;
}

/**
 * Builds the network and computes the baseline π. Neither depends on the starting note, so the result can
 * be kept and reused for every carousel until the vault or the settings change (see collect.ts).
 */
export function prepareRelevance(input: Omit<RelevanceInput, "origin" | "exclude">): PreparedRelevance {
  const titleWeight = input.titleWords ? input.titleWeight ?? 0 : 0;
  const bodyWeight = input.bodyTerms || input.bodyLayer ? input.bodyWeight ?? 0 : 0;
  const net = buildNetwork(input.notes, input.links, input.cutoff, input.limit, {
    titleWords: titleWeight > 0 ? input.titleWords : undefined,
    bodyTerms: bodyWeight > 0 ? input.bodyTerms : undefined,
    bodyLayer: bodyWeight > 0 ? input.bodyLayer : undefined,
  });
  const n = net.paths.length;
  const alpha = input.restart ?? RESTART;
  const weights = channelWeights(input.linkWeight, titleWeight, bodyWeight);
  const pi = n > 0 ? walk(net, new Float64Array(n).fill(1 / n), weights, alpha) : new Float64Array(0);
  return { net, weights, alpha, pi };
}

/** Notes more relevant to `origin` than to a random start (lift > 1), most relevant first, on a prepared network. */
export function rankPrepared(
  prepared: PreparedRelevance,
  query: { origin: string; links: Map<string, Set<string>>; limit: number; exclude?: Set<string> },
  mtime: (path: string) => number = () => 0,
): RelevanceResult[] {
  const { net, weights, alpha, pi } = prepared;
  const o = net.index.get(query.origin);
  if (o === undefined || query.limit <= 0) return [];
  const n = net.paths.length;
  const personal = new Float64Array(n);
  personal[o] = 1;
  const r = walk(net, personal, weights, alpha);

  const originOut = query.links.get(query.origin) ?? new Set<string>();
  const out: RelevanceResult[] = [];
  for (let v = 0; v < n; v++) {
    const path = net.paths[v];
    if (v === o || query.exclude?.has(path)) continue;
    const score = r[v];
    const base = pi[v];
    if (score <= 1e-15 || base <= 0 || score <= base) continue;
    out.push({
      path,
      score,
      lift: score / base,
      relative: 0,
      linkOut: originOut.has(path),
      linkIn: query.links.get(path)?.has(query.origin) ?? false,
      sharedTags: sharedRarest(net.tags, o, v),
      sharedTitleWords: sharedRarest(net.title, o, v),
      sharedBodyWords: sharedStrongest(net.body, o, v, SHOWN_BODY_WORDS),
    });
  }
  out.sort((a, b) => b.score - a.score || mtime(b.path) - mtime(a.path) || a.path.localeCompare(b.path));
  const top = out.slice(0, query.limit);
  const max = top[0]?.score ?? 1;
  for (const e of top) e.relative = e.score / max;
  return top;
}

/** Notes more relevant to the origin than to a random start (lift > 1), most relevant first. */
export function rankRelated(input: RelevanceInput, mtime: (path: string) => number = () => 0): RelevanceResult[] {
  return rankPrepared(prepareRelevance(input), input, mtime);
}
