import { jsonLd, ldTypes, metaTags, plainText } from './receipt-html.js';

/** Paragraphs kept: enough to find the sentence a line reads, small enough for the record. */
const MAX_PASSAGES = 12;
/** Shorter paragraphs are captions, bylines and buttons, not the story. */
const LEAST_CHARS = 60;
const SENTENCE_END = /[.!?…]["”’)]?$/u;
/** Newsletter and cookie boxes sit inside many articles; they are never the story. */
const BOILERPLATE = /newsletter|subscribe|sign up|inbox|cookie|all rights reserved/iu;

function storyParagraph(text: string): boolean {
  return text.length >= LEAST_CHARS && SENTENCE_END.test(text) && !BOILERPLATE.test(text);
}

/** The `<article>` element's inner HTML, else the `<body>`'s. */
function storyHtml(html: string): string {
  const article = /<article\b[^>]*>([\s\S]*?)<\/article>/iu.exec(html)?.[1];
  if (article !== undefined) return article;
  return /<body\b[^>]*>([\s\S]*?)<\/body>/iu.exec(html)?.[1] ?? '';
}

function articleBody(html: string): string[] {
  const article = jsonLd(html).find((o) => ldTypes(o).some((t) => /Article/u.test(t)));
  const body = article?.['articleBody'];
  if (typeof body !== 'string') return [];
  return body
    .split(/\n\s*\n|\r?\n/u)
    .map((p) => p.replace(/\s+/gu, ' ').trim())
    .filter(storyParagraph);
}

function paragraphs(html: string): string[] {
  const story = storyHtml(html).replace(/<(script|style|figure|aside)\b[\s\S]*?<\/\1>/giu, '');
  return [...story.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/giu)]
    .map(([, inner]) => plainText(inner ?? '').replace(/\s+/gu, ' '))
    .filter(storyParagraph);
}

/** Starts the list at the paragraph the page's own description opens with, when one does. */
function fromLead(found: string[], description: string | undefined): string[] {
  const opening = description?.replace(/\s+/gu, ' ').trim().slice(0, 40);
  if (opening === undefined || opening.length < 20) return found;
  const at = found.findIndex((p) => p.startsWith(opening));
  return at <= 0 ? found : found.slice(at);
}

/**
 * The story's paragraphs as published, the lead first: JSON-LD `articleBody`, else the `<p>`
 * elements of `<article>` (or `<body>`). Copied word for word, never summarised.
 */
export function pagePassages(html: string): { passages: string[]; from: string } | undefined {
  const fromLd = articleBody(html);
  const found = fromLd.length > 0 ? fromLd : paragraphs(html);
  if (found.length === 0) return undefined;
  const lead = fromLead(found, metaTags(html).get('og:description'));
  const from = fromLd.length > 0 ? 'JSON-LD articleBody' : '<article> or <body> <p> elements';
  return { passages: lead.slice(0, MAX_PASSAGES), from };
}
