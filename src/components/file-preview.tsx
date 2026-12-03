import '@isrd-isi-edu/chaise/src/assets/scss/_file-preview.scss';
import 'yet-another-react-lightbox/styles.css';

import { useState, useEffect, useRef, type JSX } from 'react';
import Card from 'react-bootstrap/Card';
import Lightbox from 'yet-another-react-lightbox';
import Zoom from 'yet-another-react-lightbox/plugins/zoom';

// components
import DisplayValue from '@isrd-isi-edu/chaise/src/components/display-value';
import { Alert, Spinner } from 'react-bootstrap';
import ChaiseTooltip from '@isrd-isi-edu/chaise/src/components/tooltip';

// ermrestjs
import type { AssetPseudoColumn } from '@isrd-isi-edu/ermrestjs/src/models/reference-column';

// models
import { Displayname } from '@isrd-isi-edu/chaise/src/models/displayname';

// services
import { ConfigService } from '@isrd-isi-edu/chaise/src/services/config';
import $log from '@isrd-isi-edu/chaise/src/services/logger';

// utils
import {
  getFileInfo,
  FilePreviewTypes,
  formatJSONContent,
  parseCsvContent,
} from '@isrd-isi-edu/chaise/src/utils/file-utils';
import { errorMessages } from '@isrd-isi-edu/chaise/src/utils/constants';

interface FilePreviewProps {
  /**
   * displayed value
   */
  value?: Displayname;
  /**
   * URL of the file to preview
   */
  url: string;
  /**
   * the stored filename of the asset
   *
   * (used for determining the file extension)
   */
  filename?: string;
  /**
   * the underlying asset column
   */
  column?: AssetPseudoColumn;
  /**
   * Additional CSS class name for the container
   */
  className?: string;
  /**
   * whether to add a download button
   */
  addDownloadBtn?: boolean;
  /**
   * if adding a download button, the class name for it
   */
  downloadBtnClassName?: string;
  /**
   * if adding a download button, force a specific caption for it
   */
  forcedDownloadBtnCaption?: string;
  /**
   * force a specific preview type
   * (used by the markdown renderer to set the preview type)
   */
  forcedPreviewType?: FilePreviewTypes;
  /**
   * force prefetch bytes for the file preview
   */
  forcedPrefetchBytes?: number;
  /**
   * force prefetch max file size for the file preview
   */
  forcedPrefetchMaxFileSize?: number;
}

const FilePreview = ({
  url,
  className,
  value,
  filename,
  column,
  addDownloadBtn = false,
  downloadBtnClassName = '',
  forcedPreviewType,
  forcedPrefetchBytes,
  forcedPrefetchMaxFileSize,
  forcedDownloadBtnCaption,
}: FilePreviewProps): JSX.Element => {
  /**
   * whether we're waiting for the file content to load
   */
  const [isLoading, setIsLoading] = useState(false);

  /**
   * content of the file
   */
  const [fileContent, setFileContent] = useState<string>('');
  /**
   * error that should be displayed to the users
   */
  const [error, setError] = useState<string>('');
  const [previewType, setPreviewType] = useState<FilePreviewTypes | null>(null);

  /**
   * If the fileContent value is truncated or not
   */
  const [isTruncated, setIsTruncated] = useState(false);
  const [downloadBtnCaption, setDownloadBtnCaption] = useState<string>('');

  /**
   * if the file is CSV or markdown, and the parser didn't throw an error, we can show the rendered content
   */
  const [canShowRendered, setCanShowRendered] = useState(false);

  /**
   * whether we're currently showing the rendered markdown content
   */
  const [showMarkdownRendered, setShowMarkdownRendered] = useState(true);
  /**
   * whether we're currently showing the rendered CSV content
   */
  const [showCsvRendered, setShowCsvRendered] = useState(true);

  /**
   * whether the image preview modal is open or not
   */
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const isInitialized = useRef(false);
  const imageWrapperRef = useRef<HTMLDivElement>(null);

  const DEFAULT_HEIGHT =
    column && column.filePreview && column.filePreview.defaultHeight
      ? column.filePreview.defaultHeight
      : 300;

  // Initialize on component mount - always call HEAD request
  useEffect(() => {
    if (isInitialized.current) return;
    isInitialized.current = true;

    const initializeFile = async () => {
      const info = await getFileInfo(
        url,
        filename,
        column,
        forcedPreviewType,
        forcedPrefetchBytes,
        forcedPrefetchMaxFileSize
      );

      if (addDownloadBtn) {
        setDownloadBtnCaption(
          forcedDownloadBtnCaption
            ? forcedDownloadBtnCaption
            : info.filename
              ? info.filename
              : 'Download'
        );
      }
      setPreviewType(info.previewType);
      setError(info.errorMessage || '');

      if (info.previewType === null || info.errorMessage) return;

      // For images, just set loading state and return (no content fetch needed)
      if (info.previewType === FilePreviewTypes.IMAGE) {
        setIsLoading(true);
        return;
      }

      try {
        setIsLoading(true);
        const headers: Record<string, string> = {};
        if (
          info.canHandleRange &&
          info.prefetchBytes &&
          info.size &&
          info.size > info.prefetchBytes
        ) {
          headers.Range = `bytes=${0}-${info.prefetchBytes}`;
          setIsTruncated(true);
        }

        const response = await ConfigService.http.get(url, {
          responseType: 'text',
          skipHTTP401Handling: true,
          skipRetryBrowserError: true,
          headers,
        });

        const content = response.data;

        // if parsing the markdown or CSV throws an error, don't show the rendered content
        if (info.previewType === FilePreviewTypes.MARKDOWN) {
          try {
            void ConfigService.ERMrest.renderMarkdown(content, false, true);
            setCanShowRendered(true);
          } catch (exp) {
            $log.warn('Unable to parse markdown content', exp);
          }
        }

        if (
          info.previewType === FilePreviewTypes.CSV ||
          info.previewType === FilePreviewTypes.TSV
        ) {
          const csvData = parseCsvContent(content, info.previewType === FilePreviewTypes.TSV);
          if (csvData !== null && csvData.length > 0) {
            setCanShowRendered(true);
          }
        }

        setFileContent(content);
      } catch (err: unknown) {
        const errorMessage = (err as Error).message
          ? (err as Error).message
          : 'Failed to load file content';
        setError(errorMessage);
      } finally {
        setIsLoading(false);
      }
    };

    void initializeFile();
  }, [url, isInitialized]);

  /**
   * Handle image load event and set initial wrapper height
   */
  const handleImageLoad = () => {
    if (imageWrapperRef.current) {
      const img = imageWrapperRef.current.querySelector('img');
      if (!img) return;
      const displayHeight = Math.min(img.naturalHeight, DEFAULT_HEIGHT);
      imageWrapperRef.current.style.height = `${displayHeight}px`;
    }
    setIsLoading(false);
  };

  // show the content if there's no error and we got it
  const shouldShowContent = fileContent && !error;
  const isCsv = previewType === FilePreviewTypes.CSV;
  const isTsv = previewType === FilePreviewTypes.TSV;
  const isMarkdown = previewType === FilePreviewTypes.MARKDOWN;
  const isJSON = previewType === FilePreviewTypes.JSON;
  const isImage = previewType === FilePreviewTypes.IMAGE;
  const hasToggle = !!shouldShowContent && canShowRendered;
  // toggle button goes in the top-section row when there's no truncation alert;
  // otherwise it lives in the alert row alongside the alert
  const showToggleInTopSection = hasToggle && !isTruncated;

  /**
   * Render CSV as HTML table
   */
  const renderCsvTable = (csvContent: string): JSX.Element => {
    const rows = parseCsvContent(csvContent, isTsv);
    // the following should not happen because we check canShowRendered before calling this function but leaving it just in case
    if (!rows || rows.length === 0)
      return <div>Unable to render the {isCsv ? 'CSV' : 'TSV'} content.</div>;

    const showHeaders = column && column.filePreview && column.filePreview.showCsvHeader;
    const headers = showHeaders ? rows[0] : [];

    return (
      <div className='file-preview-csv-table'>
        <table className='table chaise-table'>
          <thead>
            <tr>
              {headers.map((header, index) => (
                <th key={index} scope='col'>
                  {header.replace(/^"|"$/g, '')} {/* Remove surrounding quotes */}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) =>
              // if we're showing headers, skip the first row
              rowIndex === 0 && showHeaders ? null : (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex}>
                      {cell.replace(/^"|"$/g, '')} {/* Remove surrounding quotes */}
                    </td>
                  ))}
                </tr>
              )
            )}
          </tbody>
        </table>
      </div>
    );
  };

  const renderAlert = (message: string): JSX.Element => {
    return (
      <Alert variant='warning' className='file-preview-error'>
        <span className='fa-solid fa-triangle-exclamation'></span>
        <strong className='error-title'>Warning:</strong>
        <span>{message}</span>
      </Alert>
    );
  };

  /**
   * Render the markdown/CSV/TSV "Show raw" toggle button (or null if not applicable).
   * Rendered next to either the download row or the truncated alert so the button
   * sits flush above the card and shares vertical space with the row to its left.
   */
  const renderToggleControls = (): JSX.Element | null => {
    if (!hasToggle) return null;
    return (
      <div className='file-preview-controls'>
        {isMarkdown && (
          <ChaiseTooltip
            placement='top'
            tooltip={
              showMarkdownRendered
                ? 'Click to show the raw content of the file.'
                : 'Click to show rendered markdown content.'
            }
          >
            <button
              className='chaise-btn chaise-btn-secondary file-preview-toggle-btn'
              onClick={() => setShowMarkdownRendered(!showMarkdownRendered)}
            >
              <span
                className={`chaise-btn-icon fas ${showMarkdownRendered ? 'fa-code' : 'fa-eye'} file-preview-btn-icon`}
              ></span>
              <span>{showMarkdownRendered ? 'Show raw' : 'Show rendered'}</span>
            </button>
          </ChaiseTooltip>
        )}
        {(isCsv || isTsv) && (
          <ChaiseTooltip
            placement='top'
            tooltip={
              showCsvRendered
                ? 'Click to show the raw content of the file.'
                : `Click to show rendered ${isCsv ? 'CSV' : 'TSV'} content.`
            }
          >
            <button
              className='chaise-btn chaise-btn-secondary file-preview-toggle-btn'
              onClick={() => setShowCsvRendered(!showCsvRendered)}
            >
              <span
                className={`chaise-btn-icon fas ${showCsvRendered ? 'fa-code' : 'fa-table'} file-preview-btn-icon`}
              ></span>
              <span>{showCsvRendered ? 'Show raw' : 'Show table'}</span>
            </button>
          </ChaiseTooltip>
        )}
      </div>
    );
  };

  return (
    <div className={`chaise-file-preview-container${className ? ` ${className}` : ''}`}>
      {(value || addDownloadBtn || showToggleInTopSection) && (
        <div className='file-preview-top-section'>
          {(value || addDownloadBtn) && (
            <div className='file-preview-download-btn'>
              {value && <DisplayValue sanitize='relaxed' addClass value={value} />}
              {addDownloadBtn && downloadBtnCaption && (
                <a href={url} download className={downloadBtnClassName}>
                  {downloadBtnCaption}
                </a>
              )}
            </div>
          )}
          {showToggleInTopSection && renderToggleControls()}
        </div>
      )}

      {error && renderAlert(error)}

      {!error && isImage && (
        <div className='file-preview-image-wrapper' ref={imageWrapperRef}>
          {isLoading && (
            <div className='file-preview-spinner manual-position-spinner'>
              <Spinner animation='border' size='sm' />
            </div>
          )}
          <img
            src={url}
            alt={filename || 'Image preview'}
            className={!isLoading ? 'loaded' : ''}
            style={{ visibility: isLoading ? 'hidden' : 'visible' }}
            onLoad={handleImageLoad}
            onError={handleImageLoad}
            onClick={() => setLightboxOpen(true)}
          />
        </div>
      )}

      {(shouldShowContent || isLoading) && !isImage && (
        <>
          {shouldShowContent && isTruncated && (
            <div className='file-preview-alert-row'>
              {renderAlert(errorMessages.filePreview.truncatedFile)}
              {renderToggleControls()}
            </div>
          )}
          <div className='file-preview-card-wrapper'>
            <Card className='file-preview-container-inner' style={{ height: DEFAULT_HEIGHT }}>
              <Card.Body>
                {isLoading && (
                  <div className='file-preview-spinner manual-position-spinner'>
                    <Spinner animation='border' size='sm' />
                  </div>
                )}

                {shouldShowContent && (
                  <>
                    {canShowRendered && isMarkdown && showMarkdownRendered ? (
                      <div className='file-preview-content file-preview-markdown'>
                        <DisplayValue sanitize='relaxed'
                          addClass
                          value={{
                            value: ConfigService.ERMrest.renderMarkdown(fileContent, false),
                            isHTML: true,
                          }}
                        />
                      </div>
                    ) : canShowRendered && (isCsv || isTsv) && showCsvRendered ? (
                      <div className='file-preview-content file-preview-csv'>
                        {renderCsvTable(fileContent)}
                      </div>
                    ) : (
                      <pre className='file-preview-content file-preview-text'>
                        {isJSON ? formatJSONContent(fileContent) : fileContent}
                      </pre>
                    )}
                  </>
                )}
              </Card.Body>
            </Card>
          </div>
        </>
      )}

      <Lightbox
        className='chaise-file-preview-lightbox'
        open={lightboxOpen}
        close={() => setLightboxOpen(false)}
        slides={[{ src: url, alt: filename || 'Image preview' }]}
        plugins={[Zoom]}
        // prevent infinite looping since we only have one image
        carousel={{ finite: true }}
        // hide the next/prev buttons since we only have one image
        render={{
          buttonPrev: () => null,
          buttonNext: () => null,
        }}
        zoom={{
          maxZoomPixelRatio: 5,
          zoomInMultiplier: 2,
          doubleTapDelay: 300,
          doubleClickDelay: 300,
          doubleClickMaxStops: 2,
          keyboardMoveDistance: 50,
          wheelZoomDistanceFactor: 100,
          pinchZoomDistanceFactor: 100,
          scrollToZoom: true,
        }}
      />
    </div>
  );
};

export default FilePreview;
