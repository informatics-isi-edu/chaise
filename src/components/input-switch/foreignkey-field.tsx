import type { RefObject } from 'react';

// components
import ClearInputBtn from '@isrd-isi-edu/chaise/src/components/clear-input-btn';
import InputField, {
  InputFieldProps,
} from '@isrd-isi-edu/chaise/src/components/input-switch/input-field';
import RecordsetModal from '@isrd-isi-edu/chaise/src/components/modals/recordset-modal';
import DisplayValue from '@isrd-isi-edu/chaise/src/components/display-value';
import Spinner from 'react-bootstrap/Spinner';
import EllipsisWrapper from '@isrd-isi-edu/chaise/src/components/ellipsis-wrapper';

// hooks
import { useRef, useState, type JSX } from 'react';
import { useFormContext } from 'react-hook-form';

// models
import {
  appModes,
  RecordeditColumnModel,
  RecordeditForeignkeyCallbacks,
} from '@isrd-isi-edu/chaise/src/models/recordedit';
import {
  RecordsetConfig,
  RecordsetDisplayMode,
  RecordsetSelectMode,
  SelectedRow,
  RecordsetProps,
} from '@isrd-isi-edu/chaise/src/models/recordset';
import { LogStackPaths } from '@isrd-isi-edu/chaise/src/models/log';

// services
import { LogService } from '@isrd-isi-edu/chaise/src/services/log';

// utils
import { RECORDSET_DEFAULT_PAGE_SIZE } from '@isrd-isi-edu/chaise/src/utils/constants';
import {
  callOnChangeAfterSelection,
  clearForeignKeyData,
  createForeignKeyReference,
  validateForeignkeyValue,
} from '@isrd-isi-edu/chaise/src/utils/recordedit-utils';
import { makeSafeIdAttr } from '@isrd-isi-edu/chaise/src/utils/string-utils';
import { isStringAndNotEmpty } from '@isrd-isi-edu/chaise/src/utils/type-utils';

type ForeignkeyFieldProps = InputFieldProps & {
  /**
   * The column model representing this field in the form.
   */
  columnModel: RecordeditColumnModel;
  /**
   * the mode of the app
   */
  appMode?: string;
  /**
   * the "formNumber" that this input belongs to
   */
  formNumber?: number;
  /**
   * The reference that is used for the form
   */
  parentReference?: any;
  /**
   * The tuple representing the row.
   * Available only in edit mode.
   */
  parentTuple?: any;
  /**
   * the log stack of the form
   */
  parentLogStack?: any;
  /**
   * the log stack path of the form
   */
  parentLogStackPath?: string;
  /**
   * the ref used to capture the foreignkey data
   */
  foreignKeyData?: RefObject<any>;
  /**
   * whether we're still waiting for foreignkey data
   */
  waitingForForeignKeyData?: boolean;
  /**
   * customize the foreignkey callbacks
   */
  foreignKeyCallbacks?: RecordeditForeignkeyCallbacks;
  /**
   * the value to show instead of the form value while a change is waiting for review.
   * a null value means the input will be cleared.
   */
  pendingValue?: { value: string | null };
};

const ForeignkeyField = (props: ForeignkeyFieldProps): JSX.Element => {
  const usedFormNumber = typeof props.formNumber === 'number' ? props.formNumber : 1;

  const { setValue, getValues } = useFormContext();

  const [recordsetModalProps, setRecordsetModalProps] = useState<RecordsetProps | null>(null);
  const [showSpinner, setShowSpinner] = useState<boolean>(false);

  const ellipsisRef = useRef(null);

  /**
   * - while loading the foreignkey data, users cannot interact with fks with defaulr or domain-filter.
   * - the same goes for fks that share columns with other fks (requestFkChange is set), since the change
   *   is worked out from the other fks' data.
   * - we don't need to show spinner for prefilled fks since the inputs are already disabled
   */
  const showSpinnerOnLoad =
    props.waitingForForeignKeyData &&
    (props.columnModel.hasDomainFilter ||
      (props.appMode !== appModes.EDIT && props.columnModel.column.default !== null) ||
      (!!props.foreignKeyCallbacks?.requestFkChange && !props.disableInput));

  /**
   * make sure the underlying raw columns as well as foreignkey data are also emptied.
   */
  const onClear = () => {
    const column = props.columnModel.column;

    if (props.foreignKeyCallbacks?.updateBulkForeignKeySelectedRows) {
      props.foreignKeyCallbacks.updateBulkForeignKeySelectedRows(usedFormNumber);
    }

    clearForeignKeyData(props.name, column, usedFormNumber, props.foreignKeyData, setValue);
  };

  /**
   * the clear button of an input that shares columns with other foreign keys. the default clear would empty the
   * displayed value and all the columns right away, so instead the change is handed over to the caller.
   */
  const requestClear = (e: any) => {
    e.stopPropagation();
    e.preventDefault();
    if (showSpinnerOnLoad) return;
    props.foreignKeyCallbacks?.requestFkChange?.(null);
  };

  const openRecordsetModal = (e: any) => {
    e.preventDefault();
    e.stopPropagation();

    // the spinner covers the input while the data is loading, but the button can still be reached with the keyboard
    if (showSpinnerOnLoad) return;

    if (props.foreignKeyCallbacks && props.foreignKeyCallbacks.onAttemptToChange) {
      setShowSpinner(true);
      props.foreignKeyCallbacks
        .onAttemptToChange()
        .then((res) => {
          if (res.allowed) {
            populateRecordsetModalProps(res.domainFilterFormNumber);
          }
        })
        .finally(() => setShowSpinner(false));
      return;
    } else {
      populateRecordsetModalProps();
    }
  };

  const populateRecordsetModalProps = (domainFilterFormNumber?: number) => {
    const recordsetConfig: RecordsetConfig = {
      viewable: true,
      editable: true,
      deletable: true,
      sortable: true,
      selectMode: RecordsetSelectMode.SINGLE_SELECT,
      disableFaceting: false,
      displayMode:
        props.appMode === appModes.EDIT
          ? RecordsetDisplayMode.FK_POPUP_EDIT
          : RecordsetDisplayMode.FK_POPUP_CREATE,
    };

    const ref = createForeignKeyReference(
      props.columnModel.column,
      props.parentReference,
      typeof domainFilterFormNumber === 'number' ? domainFilterFormNumber : usedFormNumber,
      props.foreignKeyData,
      getValues
    );

    let currentSelectedRow;
    const inputFKData =
      props.foreignKeyData?.current[`c_${usedFormNumber}-${props.columnModel.column.RID}`];
    if (inputFKData) {
      currentSelectedRow = {
        displayname: {
          value: getValues(props.name),
          isHTML: false,
        },
        uniqueId: props.columnModel.column.generateUniqueId(inputFKData),
      };
    }

    setRecordsetModalProps({
      initialSelectedRows: currentSelectedRow ? [currentSelectedRow] : undefined,
      parentReference: props.parentReference,
      parentTuple: props.parentTuple,
      initialReference: ref.contextualize.compactSelectForeignKey,
      initialPageLimit: RECORDSET_DEFAULT_PAGE_SIZE,
      config: recordsetConfig,
      logInfo: {
        logStack: LogService.addExtraInfoToStack(
          LogService.getStackObject(props.columnModel.logStackNode, props.parentLogStack),
          { picker: 1 }
        ),
        logStackPath: LogService.getStackPath(
          props.parentLogStackPath ? props.parentLogStackPath : null,
          LogStackPaths.FOREIGN_KEY_POPUP
        ),
      },
      getDisabledTuples: props.foreignKeyCallbacks
        ? props.foreignKeyCallbacks.getDisabledTuples
        : undefined,
    });
  };

  const hideRecordsetModal = () => {
    setRecordsetModalProps(null);
  };

  const onDataSelected = (onChange: any) => {
    return (selectedRows: SelectedRow[]) => {
      // close the modal
      hideRecordsetModal();

      const selectedRow = selectedRows[0];
      const column = props.columnModel.column;

      // the input shares columns with other foreign keys, so the change is resolved and written by the caller
      if (props.foreignKeyCallbacks?.requestFkChange) {
        props.foreignKeyCallbacks.requestFkChange(selectedRow);
        return;
      }

      // if the recordedit page's table is an association table with a unique key pair, track the selected rows
      if (props.foreignKeyCallbacks?.updateBulkForeignKeySelectedRows) {
        props.foreignKeyCallbacks.updateBulkForeignKeySelectedRows(usedFormNumber, selectedRow);
      }

      callOnChangeAfterSelection(
        selectedRow,
        onChange,
        props.name,
        column,
        usedFormNumber,
        props.foreignKeyData,
        setValue
      );
    };
  };

  const rules: any = {};
  if (props.foreignKeyCallbacks && props.foreignKeyCallbacks.onChange) {
    rules.validate = validateForeignkeyValue(
      props.name,
      props.columnModel.column,
      props.foreignKeyData,
      props.foreignKeyCallbacks
    );
  }

  // TODO - Multiple fields use a similar function and few other components in a similar way. Refactor to consolidate and create reusable helper(s) to eliminate code redundancy.
  /**
   * returns the value to be rendered for the provided field
   */
  const existingValuePresentation = (field: any): JSX.Element => {
    if (props.pendingValue) {
      if (isStringAndNotEmpty(props.pendingValue.value)) {
        return <DisplayValue className='popup-select-value' value={{ value: props.pendingValue.value, isHTML: true }} />;
      }
      // TEMP: both are rendered so the meeting can compare them (the fk-review-cleared-alt class shows the placeholder instead)
      return (<>
        <span className='popup-select-value fk-review-cleared' contentEditable={false}>Cleared</span>
        <span className='chaise-input-placeholder popup-select-value fk-review-cleared-placeholder' contentEditable={false}>
          {props.placeholder ? props.placeholder : 'Select a value'}
        </span>
      </>);
    }

    if (isStringAndNotEmpty(field?.value)) {
      return (
        <DisplayValue
          className='popup-select-value'
          value={{ value: field?.value, isHTML: true }}
        />
      );
    }

    return (
      <span className='chaise-input-placeholder popup-select-value' contentEditable={false}>
        {props.placeholder ? props.placeholder : 'Select a value'}
      </span>
    );
  };

  return (
    <InputField {...props} onClear={onClear} controllerRules={rules}>
      {(field, onChange, showClear, clearInput) => (
        <div className='input-switch-foreignkey'>
          {(showSpinnerOnLoad || showSpinner) && (
            <div className='foreignkey-input-spinner-container'>
              <div className='foreignkey-input-spinner-backdrop'></div>
              <Spinner animation='border' size='sm' />
            </div>
          )}
          <EllipsisWrapper elementRef={ellipsisRef} tooltip={existingValuePresentation(field)}>
            <div
              className='chaise-input-group'
              {...(!props.disableInput && { onClick: openRecordsetModal })}
            >
              <div
                id={`form-${usedFormNumber}-${makeSafeIdAttr(props.columnModel.column.displayname.value)}-display`}
                className={`chaise-input-control has-feedback ellipsis ${props.classes} ${props.disableInput ? ' input-disabled' : ''}`}
                ref={ellipsisRef}
              >
                {existingValuePresentation(field)}
                <ClearInputBtn
                  btnClassName={`${props.clearClasses} input-switch-clear`}
                  clickCallback={props.foreignKeyCallbacks?.requestFkChange ? requestClear : clearInput}
                  show={!props.disableInput && showClear && !props.pendingValue}
                />
              </div>
              {!props.disableInput && (
                <div className='chaise-input-group-append'>
                  <button
                    id={`form-${usedFormNumber}-${makeSafeIdAttr(props.columnModel.column.displayname.value)}-button`}
                    className='chaise-btn chaise-btn-primary modal-popup-btn'
                    role='button'
                    type='button'
                  >
                    <span className='chaise-btn-icon fa-solid fa-chevron-down' />
                  </button>
                </div>
              )}
            </div>
          </EllipsisWrapper>
          <input
            className={`${props.inputClasses} ${props.inputClassName}`}
            {...field}
            type='hidden'
          />
          {recordsetModalProps && (
            <RecordsetModal
              modalClassName='foreignkey-popup'
              recordsetProps={recordsetModalProps}
              onClose={hideRecordsetModal}
              onSubmit={onDataSelected(onChange)}
              displayname={props.columnModel.column.displayname}
            />
          )}
        </div>
      )}
    </InputField>
  );
};

export default ForeignkeyField;
