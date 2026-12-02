/**
 * Relevance of every note to the starting note, from links and tags together, by random walk with restart
 * (personalized PageRank). Pure functions, no Obsidian imports.
 *
 * The network: notes are nodes; a link between two notes is an undirected edge (a link relates both notes,
 * whichever way it points); notes that share a tag are joined through that tag. A walker starts at the
 * starting note o. At each step it returns to o with probability α (restart); otherwise it moves from its
 * note u:
 *   - along a link:  probability β / L(u) to each linked note        (L(u): number of linked notes)
 *   - through a tag: probability (1 − β) / K(u) to each of u's tags,  (K(u): number of tags)
 *                    then 1 / df(t) to each note carrying tag t
 * When u has only links or only tags, the whole step goes that way. A note with neither sends the walker
 * back to o.
 *
 * The relevance r(v) is the long-run share of time the walker spends at v:
 *   r = α e_o + (1 − α) Pᵀ r
 * P is a stochastic matrix and 0 < α ≤ 1, so I − (1 − α)Pᵀ is invertible and r is unique; iterating the
 * equation converges geometrically with rate (1 − α) (Banach fixed-point theorem, ‖(1 − α)Pᵀ‖₁ = 1 − α).
 *
 * Through tag t the walker spreads over df(t) notes, so a rare tag passes more probability to each of its
 * notes than a common one: the IDF effect of the earlier tag score falls out of the network itself. The
 * two-step move note → tag → note is the resource-allocation projection of the note–tag bipartite network
 * (Zhou, Ren, Medo, Zhang, "Bipartite network projection and personal recommendation", Phys. Rev. E 76, 2007),
 * taken as one step so that a tag and a link are one step each.
 *
 * Significance: popular notes are reached often from anywhere. The same walk restarted uniformly over all
 * notes gives the baseline π (global PageRank), and a note is shown only when r(v) > π(v): the starting
 * note makes it more likely to be reached than a random start does (lift r/π > 1).
 */

import { isCut, tagStats, type NoteTags } from "./reel";

/** Restart probability α. The walker takes (1 − α)/α ≈ 2.3 steps on average before returning, so
 * relevance comes mostly from notes within two or three steps: links of links, and notes sharing a tag. */
export const RESTART = 0.3;
const MAX_ITERATIONS = 300;
const TOLERANCE = 1e-12;

export interface RelevanceInput {
  origin: string;
  /** Every Markdown note with normalized tags */
  notes: NoteTags[];
  /** Resolved links between Markdown notes, as written (direction is ignored for relevance) */
  links: Map<string, Set<string>>;
  /** Tag cutoff as a fraction, and the count at or below which a tag is never cut */
  cutoff: number;
  limit: number;
  /** β: share of each step taken along links when a note has both links and tags (0–1) */
  linkWeight: number;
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
}

export interface Network {
  paths: string[];
  index: Map<string, number>;
  linkAdj: number[][];
  noteTags: number[][];
  tagNotes: number[][];
  tagNames: string[];
}

export function buildNetwork(notes: NoteTags[], links: Map<string, Set<string>>, cutoff: number, limit: number): Network {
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
  const stats = tagStats(notes);
  const tagIndex = new Map<string, number>();
  const tagNames: string[] = [];
  const tagNotes: number[][] = [];
  const noteTags = notes.map((note, i) => {
    const out: number[] = [];
    for (const tag of note.tags) {
      if (isCut(stats.df.get(tag) ?? 0, stats.n, cutoff, limit)) continue;
      let t = tagIndex.get(tag);
      if (t === undefined) {
        t = tagNames.length;
        tagIndex.set(tag, t);
        tagNames.push(tag);
        tagNotes.push([]);
      }
      tagNotes[t].push(i);
      out.push(t);
    }
    return out;
  });
  return { paths, index, linkAdj: adj.map((s) => [...s]), noteTags, tagNotes, tagNames };
}

/** Stationary distribution of the walk with restart distribution `restartVec` (sums to 1). */
export function walk(net: Network, restartVec: Float64Array, linkWeight: number, alpha: number, init?: Float64Array, maxIterations = MAX_ITERATIONS): Float64Array {
  const n = net.paths.length;
  let x = Float64Array.from(init ?? restartVec);
  const tagMass = new Float64Array(net.tagNotes.length);
  for (let iter = 0; iter < maxIterations; iter++) {
    const y = new Float64Array(n);
    tagMass.fill(0);
    let dangling = 0;
    for (let u = 0; u < n; u++) {
      const m = x[u];
      if (m === 0) continue;
      const nbrs = net.linkAdj[u];
      const tags = net.noteTags[u];
      if (nbrs.length === 0 && tags.length === 0) {
        dangling += m;
        continue;
      }
      const bl = nbrs.length === 0 ? 0 : tags.length === 0 ? 1 : linkWeight;
      if (bl > 0) for (const v of nbrs) y[v] += (m * bl) / nbrs.length;
      if (bl < 1) for (const t of tags) tagMass[t] += (m * (1 - bl)) / tags.length;
    }
    for (let t = 0; t < tagMass.length; t++) {
      const mass = tagMass[t];
      if (mass === 0) continue;
      const members = net.tagNotes[t];
      const share = mass / members.length;
      for (const v of members) y[v] += share;
    }
    // x' = (1 − α)·(P-step of x) + (α + (1 − α)·dangling)·restart; total mass stays 1
    const back = alpha + (1 - alpha) * dangling;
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

/** Notes more relevant to the origin than to a random start (lift > 1), most relevant first. */
export function rankRelated(input: RelevanceInput, mtime: (path: string) => number = () => 0): RelevanceResult[] {
  const net = buildNetwork(input.notes, input.links, input.cutoff, input.limit);
  const o = net.index.get(input.origin);
  if (o === undefined || input.limit <= 0) return [];
  const n = net.paths.length;
  const alpha = input.restart ?? RESTART;
  const beta = Math.min(1, Math.max(0, input.linkWeight));
  const personal = new Float64Array(n);
  personal[o] = 1;
  const r = walk(net, personal, beta, alpha);
  const pi = walk(net, new Float64Array(n).fill(1 / n), beta, alpha);

  const originOut = input.links.get(input.origin) ?? new Set<string>();
  const originTags = new Set(net.noteTags[o]);
  const out: RelevanceResult[] = [];
  for (let v = 0; v < n; v++) {
    const path = net.paths[v];
    if (v === o || input.exclude?.has(path)) continue;
    const score = r[v];
    const base = pi[v];
    if (score <= 1e-15 || base <= 0 || score <= base) continue;
    const shared = net.noteTags[v].filter((t) => originTags.has(t));
    shared.sort((a, b) => net.tagNotes[a].length - net.tagNotes[b].length || net.tagNames[a].localeCompare(net.tagNames[b]));
    out.push({
      path,
      score,
      lift: score / base,
      relative: 0,
      linkOut: originOut.has(path),
      linkIn: input.links.get(path)?.has(input.origin) ?? false,
      sharedTags: shared.map((t) => net.tagNames[t]),
    });
  }
  out.sort((a, b) => b.score - a.score || mtime(b.path) - mtime(a.path) || a.path.localeCompare(b.path));
  const top = out.slice(0, input.limit);
  const max = top[0]?.score ?? 1;
  for (const e of top) e.relative = e.score / max;
  return top;
}
