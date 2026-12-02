import type { JSX } from 'react';

// ermrestjs
import type { Reference } from '@isrd-isi-edu/ermrestjs/src/models/reference';

// components
import ChaiseTooltip from '@isrd-isi-edu/chaise/src/components/tooltip';

// utils
import {
  getCatalogSnapshotDates,
  getHumanizeVersionDate,
  getLiveButtonText,
  getLiveButtonTooltip,
  getVersionDate,
  goToLiveData,
} from '@isrd-isi-edu/chaise/src/utils/snapshot-utils';
import { MESSAGE_MAP } from '@isrd-isi-edu/chaise/src/utils/message-map';

type TitleVersionProps = {
  /**
   * the reference object. without one (e.g. the model app), the snapshot in the url's catalog id is used
   */
  reference?: Reference;
};

const TitleVersion = ({ reference }: TitleVersionProps): JSX.Element => {

  // -------------------  render logic:   --------------------//

  let versionInfo: { [key: string]: string } | null = null;
  if (!reference) {
    versionInfo = getCatalogSnapshotDates();
  } else if (reference.location.version) {
    versionInfo = {
      date: getVersionDate(reference.location),
      humanized: getHumanizeVersionDate(reference.location),
    };
  }

  if (!versionInfo || !versionInfo.humanized) return <></>;

  return (
    <div className='chaise-title-version-info chaise-btn-group'>
      <ChaiseTooltip
        placement='bottom-start'
        tooltip={`${MESSAGE_MAP.tooltip.versionTime} ${versionInfo.date}.`}
      >
        <div className='chaise-btn chaise-btn-tertiary version-text'>
          <i className='chaise-btn-icon fa-solid fa-clock-rotate-left'></i>
          <span>Snapshot from {versionInfo.humanized}</span>
        </div>
      </ChaiseTooltip>
      <ChaiseTooltip placement='bottom' tooltip={getLiveButtonTooltip()}>
        <div
          className='chaise-btn chaise-btn-secondary show-live-btn'
          onClick={goToLiveData}
          aria-label={getLiveButtonText().toLowerCase()}
        >
          {getLiveButtonText()}
        </div>
      </ChaiseTooltip>
    </div>
  );
};

export default TitleVersion;
