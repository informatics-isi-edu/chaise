// components
import Alert from 'react-bootstrap/Alert';
import ChaiseTooltip from '@isrd-isi-edu/chaise/src/components/tooltip';
import DisplayValue from '@isrd-isi-edu/chaise/src/components/display-value';

// hooks
import { Fragment, useEffect, useRef, type JSX, type ReactNode } from 'react';
import useFkChangeStore from '@isrd-isi-edu/chaise/src/hooks/fk-change';
import useRecordedit from '@isrd-isi-edu/chaise/src/hooks/recordedit';

// utils
import { chaiseBaseURL, fixedEncodeURIComponent } from '@isrd-isi-edu/chaise/src/utils/uri-utils';

type FkChangeBeforeProps = {
  /**
   * the displayed value before the change (empty string if the input was empty)
   */
  before: string;
  /**
   * whether the change clears the input
   */
  cleared: boolean;
};

/**
 * The "Before: <old value>" line under an input that's part of the change waiting for review.
 */
export const FkChangeBefore = ({ before, cleared }: FkChangeBeforeProps): JSX.Element => (
  <span className='fk-change-before'>
    <span className='fk-change-before-label'>Before:</span>
    {before ?
      <DisplayValue className='fk-change-before-value' value={{ value: before, isHTML: true }} /> :
      <span className='fk-change-before-empty'>empty</span>
    }
    {/* TEMP: only shown with the fk-review-cleared-alt class, see 07.poc-testing-guide.md */}
    {cleared && <span className='fk-review-cleared-suffix'><span className='fa-solid fa-arrow-right' /> cleared</span>}
  </span>
);

/**
 * Locks the page while a foreign key change is resolving or waiting for review.
 * It doesn't render a box (display: contents), so it doesn't affect the layout.
 */
export const FkChangeLock = ({ children }: { children: ReactNode }): JSX.Element => {
  const lockState = useFkChangeStore((s) => (s.pending ? 'reviewing' : (s.resolving ? 'resolving' : '')));
  return (
    <div className={`fk-change-lock${lockState ? ` fk-change-locked fk-change-${lockState}` : ''}`}>
      {children}
    </div>
  );
};

/**
 * Disables every control inside it (mouse and keyboard) while a foreign key change is resolving or waiting for review,
 * so only the alert's buttons stay active. It doesn't render a box (display: contents), so it doesn't affect the layout.
 */
export const FkChangeFieldset = ({ children }: { children: ReactNode }): JSX.Element => {
  const locked = useFkChangeStore((s) => !!s.pending || s.resolving);
  return <fieldset className='fk-change-fieldset' disabled={locked}>{children}</fieldset>;
};

/**
 * list the given columns as `A`, `A and B`, `A, B and C`, or with more than three, `4 other fields: A, B, C, D`
 * @param columns the columns (ERMrestJS column objects)
 */
const renderColumnNames = (columns: any[]): ReactNode => {
  const names = columns.map((col) => <code key={col.name}><DisplayValue value={col.displayname} /></code>);
  if (columns.length > 3) {
    return <>{columns.length} other fields: {names.map((name, i) => <Fragment key={i}>{i > 0 && ', '}{name}</Fragment>)}</>;
  }

  return names.map((name, i) => (
    <Fragment key={i}>
      {i > 0 && (i === names.length - 1 ? ' and ' : ', ')}
      {name}
    </Fragment>
  ));
};

/**
 * The alert above the form for the pending foreign key change: Undo and Proceed for a review, only Undo for a refusal.
 */
const FkChangeReview = (): JSX.Element | null => {
  const { columnModels, forms, reference } = useRecordedit();
  const pending = useFkChangeStore((s) => s.pending);
  const proceed = useFkChangeStore((s) => s.proceed);
  const undo = useFkChangeStore((s) => s.undo);

  const undoButton = useRef<HTMLButtonElement>(null);
  const proceedButton = useRef<HTMLButtonElement>(null);

  /**
   * - show the first affected input
   * - focus the main button (Proceed, or Undo for a refusal where it's the only one), so Enter picks it
   *   and it's clear a decision is needed
   */
  useEffect(() => {
    if (!pending) return;
    const affected = document.querySelector('.fk-review-affected');
    if (affected) affected.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });

    const mainButton = pending.plan.type === 'review' ? proceedButton.current : undoButton.current;
    if (mainButton) mainButton.focus({ preventScroll: true });
  }, [pending]);

  if (!pending) return null;

  const plan = pending.plan;
  const isReview = plan.type === 'review';
  // with more than one form, say which record ("Changing `Biosample` in record 2 also changes ...")
  const source = <>
    <code><DisplayValue value={columnModels[plan.sourceIndex].column.displayname} /></code>
    {forms.length > 1 && <> in record {forms.indexOf(pending.formNumber) + 1}</>}
  </>;
  const verb = plan.sourceRow ? 'Changing' : 'Clearing';

  let message: ReactNode;
  if (isReview) {
    const effect = plan.changes.every((c) => c.kind === 'clear') ? 'also clears' : 'also changes';
    message = <>{verb} {source} {effect} {renderColumnNames(plan.changes.map((c) => columnModels[c.index].column))}.</>;
  } else if (plan.refusal) {
    const blocking = <code><DisplayValue value={columnModels[plan.refusal.index].column.displayname} /></code>;
    switch (plan.refusal.reason) {
      case 'locked':
        message = <>{verb} {source} would also change {blocking}, which can&apos;t be changed.</>;
        break;
      case 'no-row':
        message = <>{verb} {source} would need a {blocking} that isn&apos;t available.</>;
        break;
      default:
        message = <>{verb} {source} conflicts with {blocking}.</>;
    }
  }

  return (
    <Alert variant='primary' className='fk-change-review'>
      <div className='fk-change-review-message'>
        {message}{' '}
        {/* TEMP: the model app doesn't focus on the given table yet, so for now this shows the whole catalog */}
        <span className='fk-change-review-model'>
          <a
            href={`${chaiseBaseURL()}/model/#${reference.location.catalog}/${fixedEncodeURIComponent(reference.table.schema.name)}:${fixedEncodeURIComponent(reference.table.name)}`}
            target='_blank'
            rel='noreferrer'
          >
            Open the model
          </a> to see how these fields are connected.
        </span>
      </div>
      <div className='fk-change-review-buttons'>
        <ChaiseTooltip placement='bottom-end' tooltip='Discard this change and keep the previous values.'>
          <button
            ref={undoButton}
            className='chaise-btn chaise-btn-secondary fk-change-review-undo'
            type='button'
            onClick={undo}
          >
            <span className='chaise-btn-icon fa-solid fa-undo' />
            <span>Undo</span>
          </button>
        </ChaiseTooltip>
        {isReview &&
          <ChaiseTooltip placement='bottom-end' tooltip='Apply this change, including the changes to the other fields.'>
            <button
              ref={proceedButton}
              className='chaise-btn chaise-btn-primary fk-change-review-proceed'
              type='button'
              onClick={proceed}
            >
              <span className='chaise-btn-icon fa-solid fa-check' />
              <span>Proceed</span>
            </button>
          </ChaiseTooltip>
        }
      </div>
    </Alert>
  );
};

export default FkChangeReview;
