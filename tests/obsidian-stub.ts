/** Minimal stand-ins for the parts of the obsidian module that collect.ts uses. */
export class TFile {
  constructor(public path: string, public stat = { mtime: 0 }) {}
  get extension(): string { return this.path.split(".").pop() ?? ""; }
  get basename(): string { return (this.path.split("/").pop() ?? "").replace(/\.[^.]+$/, ""); }
}
export function getLinkpath(link: string): string {
  return link.replace(/[#|^].*$/, "");
}
interface Cache { tags?: { tag: string }[]; frontmatter?: { tags?: string[] } }
export function getAllTags(cache: Cache): string[] {
  return [...(cache.tags ?? []).map((t) => t.tag), ...(cache.frontmatter?.tags ?? []).map((t) => "#" + t)];
}
export function parseFrontMatterAliases(fm: { aliases?: string | string[] } | null): string[] | null {
  const a = fm?.aliases;
  return a === undefined ? null : Array.isArray(a) ? a : [a];
}
