// components
import DisplayValue from '@isrd-isi-edu/chaise/src/components/display-value';

// models
import { CommentType } from '@isrd-isi-edu/chaise/src/models/displayname';

// utils
import { CLASS_NAMES } from '@isrd-isi-edu/chaise/src/utils/constants';
import { type SanitizeLevel } from '@isrd-isi-edu/chaise/src/utils/string-utils';

import type { JSX } from 'react';

type DisplayCommentValueProps = {
  comment: CommentType,
  /**
   * the sanitize level (see the `sanitize` prop of DisplayValue). defaults to 'strict'.
   * use 'relaxed' for comments shown inline in the page body, and leave it off for tooltips.
   */
  sanitize?: SanitizeLevel
};

/**
 * should be used for showing the .comment API coming rom the Reference API of ERMrest
 */
const DisplayCommentValue = ({ comment, sanitize }: DisplayCommentValueProps): JSX.Element => {
  if (!comment) {
    return <></>;
  }

  const className = [CLASS_NAMES.COMMENT];
  if (comment && comment.isHTML) className.push(CLASS_NAMES.COMMENT_IS_HTML);

  return <DisplayValue value={comment} addClass={comment.isHTML} className={className.join(' ')} sanitize={sanitize} />
};

export default DisplayCommentValue;
