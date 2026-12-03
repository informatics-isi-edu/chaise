import DOMPurify, { type Config, type DOMPurify as DOMPurifyInstance } from 'dompurify';

/**
 * How much HTML is kept when sanitizing. Both levels remove scripts and other active content.
 * - strict (default): also removes iframes, video/audio, form controls, file previews, and inline styles
 *   other than text formatting.
 * - relaxed: keeps those. Only for page-body values from annotations, data, or files (never from the url
 *   or messages built in code). See the `sanitize` prop of DisplayValue.
 */
export type SanitizeLevel = 'strict' | 'relaxed';

/*
 * any well-formed attribute name except event handlers and the ones that carry a URL or HTML.
 * NOTE: mirrors ALLOWED_MARKDOWN_ATTRIBUTE in ermrestjs, keep them in sync.
 */
const SANITIZE_EXTRA_ATTRIBUTE =
  /^(?!on|xlink:|(?:href|src|srcdoc|formaction|action)$)[a-z][\w:.-]*$/i;

const SANITIZE_BASE: Config = {
  // a predicate, so attributes that markdown allows (iframe margins, custom ones, etc.) are not dropped
  ADD_ATTR: (name: string) => SANITIZE_EXTRA_ATTRIBUTE.test(name),
  // keep links with schemes like doi: (script and data: values are still removed)
  ALLOW_UNKNOWN_PROTOCOLS: true,
  // keep links to data:image (markdown allows them)
  ADD_DATA_URI_TAGS: ['a'],
};

const SANITIZE_STRICT: Config = {
  ...SANITIZE_BASE,
  FORBID_TAGS: [
    'style',
    'iframe',
    'form',
    'input',
    'button',
    'select',
    'textarea',
    'video',
    'audio',
    'source',
  ],
  FORBID_ATTR: ['data-chaise-file-preview'],
};

const SANITIZE_RELAXED: Config = {
  ...SANITIZE_BASE,
  ADD_TAGS: ['iframe'],
  FORBID_TAGS: ['style'],
};

// the data: urls that markdown-it allows (image types only)
const SANITIZE_SAFE_DATA_URL = /^data:image\/(gif|png|jpeg|webp);/i;

// the inline styles kept by the strict level: text formatting only, no positioning or sizing
const SANITIZE_SAFE_STYLE_PROPERTY =
  /^(color|background-color|font-weight|font-style|font-family|text-decoration(-[a-z]+)?|text-align|vertical-align)$/;

let sanitizers: Record<SanitizeLevel, DOMPurifyInstance> | null = null;

/**
 * chaise's own DOMPurify instances, created on first use.
 * hooks are per instance, so they don't affect other users of DOMPurify (e.g. jspdf).
 */
const getSanitizers = () => {
  if (sanitizers) return sanitizers;

  const create = (strict: boolean) => {
    const purifier = DOMPurify(window);

    // DOMPurify doesn't check the media type of data: urls, so only keep the image types that markdown allows
    purifier.addHook('uponSanitizeAttribute', (node, data) => {
      const value = data.attrValue.trim();
      if (
        ['href', 'src', 'xlink:href'].indexOf(data.attrName.toLowerCase()) !== -1 &&
        /^data:/i.test(value) &&
        !SANITIZE_SAFE_DATA_URL.test(value)
      ) {
        data.keepAttr = false;
      }
    });

    // labels can carry inline styles from the url, so only keep the ones for text formatting
    if (strict) {
      purifier.addHook('afterSanitizeAttributes', (node) => {
        if (!(node instanceof HTMLElement) || !node.hasAttribute('style')) return;
        const kept = Array.from(node.style)
          .filter((prop) => SANITIZE_SAFE_STYLE_PROPERTY.test(prop))
          .map((prop) => `${prop}: ${node.style.getPropertyValue(prop)}`);
        if (kept.length > 0) {
          node.setAttribute('style', kept.join('; '));
        } else {
          node.removeAttribute('style');
        }
      });
    }

    return purifier;
  };

  sanitizers = { strict: create(true), relaxed: create(false) };
  return sanitizers;
};

export function toTitlecase(str: string) {
  return str.replace(/[^-'\s]+/g, function (word) {
    return word.replace(/^./, function (first) {
      return first.toUpperCase();
    });
  });
}

export function underscoreToSpace(str: string) {
  return str.replace(/_/g, ' ');
}

const ID_SAFE_REGEX = /[^\w-]+/g;
/**
 *
 * @desc This function is used to make sure the input `string` is id/class safe
 * For both class and id:
 *   - Must begin with a letter A-Z or a-z
 *   - Can be followed by: letters (A-Za-z), digits (0-9), hyphens ("-"), and underscores ("_")
 * NOTE: this won't ensure the very beginning of the input string is safe
 * it assumes the input string is being appended to an already safe string
 * @param {String} string
 * @return {String} a string suitable for use in the `id` attributes of HTML elements
 */
export function makeSafeIdAttr(string: string) {
  return String(string).replace(ID_SAFE_REGEX, '-');
}

export function hasTrailingPeriod(str: string) {
  return str[str.length - 1] === '.';
}

/**
 * Convert a string to a number. If conversion fails, return null.
 */
export function stringToNumber(val: string): number | null {
  let result: number | null = null;
  const parsed = parseInt(val, 10);
  if (!isNaN(parsed)) {
    result = parsed;
  }
  return result;
}

/**
 * Make sure the text is not rendered as HTML (by replacing speciall characters).
 * @returns HTML-escaped text
 */
export function escapeHTML(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Remove scripts and other active content (event handlers, javascript: urls, srcdoc, style tags) from an HTML string.
 * data: URLs are only kept for the image types markdown allows.
 * @param html the HTML string
 * @param options.sanitize the level (see SanitizeLevel). defaults to 'strict'.
 * @returns the sanitized HTML string
 */
export function sanitizeHTML(html: string, options?: { sanitize?: SanitizeLevel }): string {
  const level = options?.sanitize ?? 'strict';
  return getSanitizers()[level].sanitize(
    html,
    level === 'relaxed' ? SANITIZE_RELAXED : SANITIZE_STRICT
  );
}

/**
 * Unescape HTML special characters in a string.
 */
export function unescapeHTML(str: string) {
  const doc = new DOMParser().parseFromString(str, 'text/html');
  return doc.documentElement.textContent;
}
