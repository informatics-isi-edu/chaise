import { type ElementType } from 'react';
// hooks
import { memo, useEffect, useRef, type JSX } from 'react';

// models
import { Displayname } from '@isrd-isi-edu/chaise/src/models/displayname';


// utils
import { DEFAULT_DISPLAYNAME } from '@isrd-isi-edu/chaise/src/utils/constants';
import { createChaiseTooltips, createChaiseFilePreviews } from '@isrd-isi-edu/chaise/src/utils/ui-utils';
import { sanitizeHTML, type SanitizeLevel } from '@isrd-isi-edu/chaise/src/utils/string-utils';

type DisplayValueProps = {
  /**
   * The value that should be displayed.
   */
  value?: Displayname,
  /**
   * whether the component should return a special value for null and empty
   */
  specialNullEmpty?: boolean,
  /**
   * whether we should add the `markdown-container` class
   */
  addClass?: boolean,
  /**
   * class names that should be added
   */
  className?: string,
  /**
   * styels that should be added
   */
  styles?: object,
  /**
   * DisplayValue always sanitizes the output (no scripts, event handlers, javascript: urls, or style tags).
   * This prop sets how much else is kept.
   *
   * - 'strict' (default): also removes iframes, video/audio, form controls, file previews, and inline styles
   *   other than text formatting (e.g. no positioning); formatting, links, images, and tooltips are kept.
   *   Use it for labels and messages, e.g. names, titles, chips, menus, input values, column headers,
   *   anything inside a tooltip, and messages built in code.
   *
   * - 'relaxed': keeps those. Only use it when both are true:
   *   - the value is shown in the page body, e.g. column values, related or page markdown, inline comments,
   *     page instructions, banner, footer, help pages, and previews.
   *   - it comes from annotations, data, or files, and never from the url or a message built in code.
   *   If unsure, ask whether an admin's `:::iframe` or `:::filePreview` would work in that spot today.
   */
  sanitize?: SanitizeLevel,
  /**
   * set the wrapper element that should be used.
   * if not defined, we will use a span.
   */
  as?: ElementType,
  /**
   * the extra props that we should add to the element
   */
  props?: any,
};

const DisplayValue = ({
  addClass,
  value,
  specialNullEmpty,
  className,
  styles,
  sanitize = 'strict',
  as = 'span',
  props
}: DisplayValueProps): JSX.Element => {
  const Wrapper = as;

  const spanRef = useRef<HTMLSpanElement | null>(null);
  // to make sure we only setup once
  const setupDone = useRef<boolean>(false);

  /**
   * handle tooltips and file previews that might be in the value
   */
  useEffect(() => {
    if (!spanRef.current) return;
    if (setupDone.current) return;
    setupDone.current = true;
    createChaiseTooltips(spanRef.current);
    createChaiseFilePreviews(spanRef.current);
  }, []);

  if (specialNullEmpty) {
    if (value?.value === '') {
      return (
        <Wrapper
          dangerouslySetInnerHTML={{ __html: DEFAULT_DISPLAYNAME.empty }}
          style={styles}
          {...props}
        ></Wrapper>
      );
    }

    if (value?.value == null) {
      return (
        <Wrapper
          dangerouslySetInnerHTML={{ __html: DEFAULT_DISPLAYNAME.null }}
          style={styles}
          {...props}
        ></Wrapper>
      );
    }
  }

  const usedClassNames: string[] = [];
  if (className) usedClassNames.push(className);
  if (addClass) usedClassNames.push('markdown-container');

  const usedClassName = usedClassNames.length > 0 ? usedClassNames.join(' ') : undefined;

  if (value?.isHTML && value?.value) {
    return (
      <Wrapper
        ref={spanRef}
        style={styles}
        // the HTML can come from data, annotations, urls, or messages, so it must be sanitized
        dangerouslySetInnerHTML={{ __html: sanitizeHTML(value.value, { sanitize }) }}
        className={usedClassName}
        // for foreign-key inputs display value
        contentEditable={false}
        {...props}
      ></Wrapper>
    );
  }
  return (
    <Wrapper style={styles} className={usedClassNames.join(' ')} {...props}>
      {value?.value}
    </Wrapper>
  );
}

export default memo(DisplayValue, (prevProps, nextProps) => {
  return (
    prevProps.value?.isHTML === nextProps.value?.isHTML &&
    prevProps.value?.value === nextProps.value?.value &&
    prevProps.addClass === nextProps.addClass &&
    prevProps.className === nextProps.className &&
    prevProps.specialNullEmpty === nextProps.specialNullEmpty &&
    prevProps.sanitize === nextProps.sanitize &&
    prevProps.as === nextProps.as &&
    prevProps.styles === nextProps.styles &&
    prevProps.props === nextProps.props
  );
});
