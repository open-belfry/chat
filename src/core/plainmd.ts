// Markdown as plain words for titles and one-line previews (no store, no imports: plainmd test runs it alone).

/** The lead, 22 Dec (seen on iOS: a thread's title "**Yas Place in Etterbeek…"): Markdown as plain words, for
 *  titles and one-line previews. Bold, italics, strike-through, code, headings, quotes, [words](link) → words. */
export function plainMarkdown(t: string): string {
  return t
    .replace(/```[^\n]*\n?/g, '')
    .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^)\s]+\)/g, '$1')
    .replace(/^[ \t]{0,3}(#{1,6}[ \t]+|>[ \t]?)/gm, '')
    .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/~~(?=\S)([^\n]*?\S)~~/g, '$1')
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, '$1$2')
    .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/g, '$1$2')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*\*|~~/g, '')
}
