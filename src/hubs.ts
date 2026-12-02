/**
 * Hub notes around the starting note, by Kleinberg's HITS (J. M. Kleinberg, "Authoritative sources in a
 * hyperlinked environment", Journal of the ACM 46(5), 1999). Pure functions, no Obsidian imports.
 *
 * Notes are nodes and resolved links are directed edges u → v. HITS gives every node a hub score h and an
 * authority score a that reinforce each other:
 *
 *   a(v) = Σ_{u → v} h(u)      (linked from good hubs → good authority)
 *   h(u) = Σ_{u → v} a(v)      (links to good authorities → good hub)
 *
 * With adjacency matrix A this is a = Aᵀh, h = Aa, so h converges to the principal eigenvector of AAᵀ.
 * AAᵀ is symmetric, positive semidefinite and nonnegative, so repeated multiplication from a positive
 * vector, normalized each time, converges (no oscillation is possible since all eigenvalues are ≥ 0), and
 * by Perron–Frobenius the limit is nonnegative. When the largest eigenvalue is repeated the limit depends
 * on the start vector; starting from all ones keeps the result deterministic.
 *
 * As in Kleinberg's paper, HITS runs on a "base set" around the query rather than on the whole graph,
 * which makes the hubs specific to the starting note: the root set is the starting note and its linked
 * notes in both directions; the base set adds everything linked to or from the root set. Each node adds
 * at most `inCap` of the notes linking to it (Kleinberg's d = 50), so a note with thousands of backlinks
 * cannot pull the whole vault in.
 */

export interface LinkGraph {
  /** Outgoing links per note (resolved, Markdown notes only) */
  out: Map<string, Set<string>>;
  /** Modification time per note, for tie-breaks and for choosing capped in-links */
  mtime: Map<string, number>;
}

export interface HubResult {
  path: string;
  /** Hub score, normalized so that the squares over the base set sum to 1 */
  hub: number;
  /** Hub score relative to the strongest hub around the starting note (0–1) */
  relative: number;
  /** Outgoing links inside the base set */
  outDegree: number;
}

export interface HitsResult {
  hub: Map<string, number>;
  authority: Map<string, number>;
  iterations: number;
}

export const IN_LINK_CAP = 50;
const MAX_ITERATIONS = 200;
const TOLERANCE = 1e-10;

function reverse(graph: LinkGraph): Map<string, Set<string>> {
  const inn = new Map<string, Set<string>>();
  for (const [u, vs] of graph.out) {
    for (const v of vs) {
      let s = inn.get(v);
      if (!s) inn.set(v, (s = new Set()));
      s.add(u);
    }
  }
  return inn;
}

/** In-links of `v`, at most `cap`, newest first. */
function cappedIn(inn: Map<string, Set<string>>, graph: LinkGraph, v: string, cap: number): string[] {
  const all = [...(inn.get(v) ?? [])];
  if (all.length <= cap) return all;
  all.sort((x, y) => (graph.mtime.get(y) ?? 0) - (graph.mtime.get(x) ?? 0) || x.localeCompare(y));
  return all.slice(0, cap);
}

/** Kleinberg's base set: root set R = {origin} ∪ its neighbors; base set S = R ∪ the neighbors of R. */
export function baseSet(graph: LinkGraph, origin: string, inCap = IN_LINK_CAP): Set<string> {
  const inn = reverse(graph);
  const neighbors = (v: string) => [...(graph.out.get(v) ?? []), ...cappedIn(inn, graph, v, inCap)];
  const root = new Set<string>([origin, ...neighbors(origin)]);
  const base = new Set<string>(root);
  for (const r of root) for (const v of neighbors(r)) base.add(v);
  return base;
}

/** HITS by power iteration on the subgraph induced by `nodes`. Self-links are ignored. */
export function hits(graph: LinkGraph, nodes: Set<string>): HitsResult {
  const ids = [...nodes].sort();
  const index = new Map(ids.map((p, i) => [p, i]));
  const edges: [number, number][] = [];
  for (const u of ids) {
    const i = index.get(u)!;
    for (const v of graph.out.get(u) ?? []) {
      const j = index.get(v);
      if (j !== undefined && j !== i) edges.push([i, j]);
    }
  }
  const n = ids.length;
  let h = new Float64Array(n).fill(1);
  let a = new Float64Array(n);
  const normalize = (x: Float64Array) => {
    let s = 0;
    for (const v of x) s += v * v;
    const norm = Math.sqrt(s);
    if (norm > 0) for (let k = 0; k < x.length; k++) x[k] /= norm;
  };
  normalize(h);
  let iterations = 0;
  for (; iterations < MAX_ITERATIONS; iterations++) {
    a = new Float64Array(n);
    for (const [i, j] of edges) a[j] += h[i];
    normalize(a);
    const next = new Float64Array(n);
    for (const [i, j] of edges) next[i] += a[j];
    normalize(next);
    let diff = 0;
    for (let k = 0; k < n; k++) diff = Math.max(diff, Math.abs(next[k] - h[k]));
    h = next;
    if (diff < TOLERANCE) {
      iterations++;
      break;
    }
  }
  return {
    hub: new Map(ids.map((p, k) => [p, h[k]])),
    authority: new Map(ids.map((p, k) => [p, a[k]])),
    iterations,
  };
}

/**
 * Hubs around `origin`, strongest first. A note qualifies when
 *  - it is not the starting note,
 *  - it links to at least two notes in the base set (a note with one link only mirrors one authority), and
 *  - its share of the hub mass h² is above average: h² > 1 / m, where m is the number of notes with a
 *    nonzero hub score. Since Σh² = 1, this keeps the notes that carry more hub weight than an even split.
 */
export function rankHubs(graph: LinkGraph, origin: string, limit: number, inCap = IN_LINK_CAP): HubResult[] {
  if (limit <= 0 || !graph.out.has(origin) && ![...graph.out.values()].some((s) => s.has(origin))) return [];
  const base = baseSet(graph, origin, inCap);
  if (base.size < 3) return [];
  const { hub } = hits(graph, base);
  const nonzero = [...hub.values()].filter((h) => h > 1e-12).length;
  if (nonzero === 0) return [];
  const threshold = 1 / nonzero;
  const out: HubResult[] = [];
  for (const [path, h] of hub) {
    if (path === origin || h * h <= threshold) continue;
    let outDegree = 0;
    for (const v of graph.out.get(path) ?? []) if (v !== path && base.has(v)) outDegree++;
    if (outDegree < 2) continue;
    out.push({ path, hub: h, relative: 0, outDegree });
  }
  out.sort((x, y) => y.hub - x.hub || (graph.mtime.get(y.path) ?? 0) - (graph.mtime.get(x.path) ?? 0) || x.path.localeCompare(y.path));
  const top = out.slice(0, limit);
  const max = top[0]?.hub ?? 1;
  for (const r of top) r.relative = r.hub / max;
  return top;
}
