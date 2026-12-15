import type { CitationObject } from '@isrd-isi-edu/ermrestjs/src/models/reference/citation';

/**
 * BibTeX's parser counts every raw brace, including `\{`, so braces are replaced
 * with commands instead of being backslash-escaped.
 */
const BIBTEX_ESCAPE_MAP: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\textbraceleft{}',
  '}': '\\textbraceright{}',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
  '&': '\\&',
  '%': '\\%',
  '$': '\\$',
  '#': '\\#',
  '_': '\\_',
};

/**
 * Escape a plain-text value so it can be used in a BibTeX field.
 * All characters are replaced in a single pass, so the braces we insert are not escaped again.
 * @param value the plain-text value
 */
export const escapeBibtexValue = (value: string): string => {
  return value.replace(/[\\{}^~&%$#_]/g, (c) => BIBTEX_ESCAPE_MAP[c]);
};

/**
 * Encode the characters of a URL that would break a BibTeX field.
 * The URL is not LaTeX-escaped, since styles wrap it in `\url{}`.
 * @param url the URL
 */
export const encodeBibtexURL = (url: string): string => {
  return url.replace(/[{} ]/g, (c) => encodeURIComponent(c));
};

/**
 * Replace the characters that are not allowed in a BibTeX citation key with `_`.
 * `/` is kept so DOIs can be used as keys.
 * @param key the citation key
 */
export const sanitizeBibtexKey = (key: string): string => {
  return key.replace(/[^A-Za-z0-9_:./-]/g, '_');
};

/**
 * Create the content of the BibTeX file for the given citation.
 * @param citation the computed citation, which always has journal, year, and url
 * @param fallbackKey the citation key to use when the citation doesn't have an id
 */
export const createBibtexContent = (
  citation: CitationObject & { journal: string, year: string, url: string },
  fallbackKey: string
): string => {
  let content = `@article{${sanitizeBibtexKey(citation.id || fallbackKey)},\n`;
  if (citation.author) content += `author = {${escapeBibtexValue(citation.author)}},\n`;
  // the extra braces stop styles from changing the title's casing
  if (citation.title) content += `title = {{${escapeBibtexValue(citation.title)}}},\n`;
  content += `journal = {${escapeBibtexValue(citation.journal)}},\n`;
  content += `year = {${escapeBibtexValue(citation.year)}},\n`;
  content += `URL = {${encodeBibtexURL(citation.url)}}\n}`;
  return content;
};
