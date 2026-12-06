/**
 * Words of note titles and note text, for the word layers of the relevance network (see relevance.ts).
 * Pure functions, no Obsidian imports.
 *
 * Text is split into words with Intl.Segmenter, which finds word boundaries in scripts written without
 * spaces (Japanese, Chinese, Thai) from the dictionaries of the platform's ICU. Where Intl.Segmenter is
 * missing, words are runs of letters, and runs of Han and kana are split where the script changes, with
 * long Han runs split into overlapping pairs of characters.
 *
 * Words are normalized (NFKC, lowercase) and these are left out, since they say nothing about a topic:
 *  - words with no letter: numbers and dates ("2026", "12", "06" from a daily note's title);
 *  - one-character words, except a single Han character ("宿", "旅" are words);
 *  - words of one or two hiragana: particles and endings ("の", "と", "だけ");
 *  - a short list of English function words.
 * Common words in other languages need no list: a word on many notes passes little probability to each
 * of them (see relevance.ts), and words on more than the cutoff share of notes are left out like tags.
 */

const STOPWORDS = new Set(
  ("a an and are as at be but by for from has have how i if in into is it its my no not of on or our so " +
    "than that the their then there these this to vs was we were what when where which who why will with " +
    "you your").split(" "),
);

const HAS_LETTER = /\p{L}/u;
const HAN = /^\p{Script=Han}+$/u;
const HIRAGANA = /^\p{Script=Hiragana}+$/u;
const WORD_RUN = /[\p{L}\p{M}\p{N}_'’-]+/gu;
const SCRIPT_RUN = /\p{Script=Han}+|\p{Script=Hiragana}+|[\p{Script=Katakana}ー]+|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu;

type Segment = { segment: string; isWordLike?: boolean };
type SegmenterLike = { segment(text: string): Iterable<Segment> };

let segmenter: SegmenterLike | null | undefined;

function getSegmenter(): SegmenterLike | null {
  if (segmenter !== undefined) return segmenter;
  const Ctor = (Intl as unknown as { Segmenter?: new (locale?: string, opts?: { granularity: string }) => SegmenterLike }).Segmenter;
  try {
    segmenter = Ctor ? new Ctor(undefined, { granularity: "word" }) : null;
  } catch {
    segmenter = null;
  }
  return segmenter;
}

/** For tests: split words without Intl.Segmenter (true), or go back to detecting it (false). */
export function useFallbackSegmenter(on: boolean): void {
  segmenter = on ? null : undefined;
}

/** The fallback splitter: runs of letters, split at script changes between Han, hiragana and katakana. */
function fallbackWords(text: string): string[] {
  const out: string[] = [];
  for (const run of text.match(WORD_RUN) ?? []) {
    for (const part of run.match(SCRIPT_RUN) ?? []) {
      if (HAN.test(part) && part.length > 2) {
        for (let i = 0; i + 1 < part.length; i++) out.push(part.slice(i, i + 2));
      } else out.push(part);
    }
  }
  return out;
}

function rawWords(text: string): string[] {
  const seg = getSegmenter();
  if (!seg) return fallbackWords(text);
  const out: string[] = [];
  for (const s of seg.segment(text)) if (s.isWordLike !== false) out.push(s.segment);
  return out;
}

/** Whether a normalized word says something about a topic (see the list at the top of this file). */
export function isContentWord(w: string): boolean {
  if (!HAS_LETTER.test(w)) return false;
  const chars = [...w];
  if (chars.length === 1 && !HAN.test(w)) return false;
  if (chars.length <= 2 && HIRAGANA.test(w)) return false;
  return !STOPWORDS.has(w);
}

/** Content words of a text, normalized, in order, with repeats. */
export function words(text: string): string[] {
  const out: string[] = [];
  for (const raw of rawWords(text.normalize("NFKC").toLowerCase())) {
    const w = raw.replace(/^['’_-]+|['’_-]+$/g, "");
    if (w && isContentWord(w)) out.push(w);
  }
  return out;
}

/** Distinct content words of a note's title and its aliases. */
export function titleWords(title: string, aliases: readonly string[] = []): string[] {
  return [...new Set([title, ...aliases].flatMap((s) => words(s)))];
}

/**
 * The prose of a Markdown note, without the parts that are not its own words or that the network already
 * counts: frontmatter (pass the text after it), code, comments, HTML tags, URLs, link targets and tags.
 * The text shown for a link ([[target|text]], [text](url)) is kept.
 */
export function proseOf(markdown: string): string {
  return markdown
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?(^\1[^\n]*$|(?![\s\S]))/gm, " ")
    .replace(/^\$\$[\s\S]*?\$\$/gm, " ")
    .replace(/%%[\s\S]*?%%/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/!?\[\[([^\]|]*)\|([^\]]*)\]\]/g, " $2 ")
    .replace(/!?\[\[[^\]]*\]\]/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, " $1 ")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/(^|\s)#[^\s#]+/g, " ")
    .replace(/\^[\w-]+\s*$/gm, " ");
}

/**
 * Term frequencies of the content words in a note's prose (pass the text after the frontmatter). A first
 * heading that repeats the note's `title` is left out, so title words are not counted again as body words.
 */
export function bodyTermCounts(markdown: string, title?: string): Map<string, number> {
  let text = markdown;
  if (title !== undefined) {
    const m = /^\s*#\s+(.*?)\s*#*\s*(\n|$)/.exec(text);
    const norm = (x: string) => x.normalize("NFKC").trim().toLowerCase();
    if (m && norm(m[1]) === norm(title)) text = text.slice(m[0].length);
  }
  const tf = new Map<string, number>();
  for (const w of words(proseOf(text))) tf.set(w, (tf.get(w) ?? 0) + 1);
  return tf;
}
