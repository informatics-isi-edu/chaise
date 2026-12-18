// ermrestjs
import type { Reference, Page, Tuple } from '@isrd-isi-edu/ermrestjs/src/models/reference';

// hooks
import { createContext, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import useStateRef from '@isrd-isi-edu/chaise/src/hooks/state-ref';
import useError from '@isrd-isi-edu/chaise/src/hooks/error';

// models
import {
  LogActions,
  LogObjectType,
  LogReloadCauses,
  LogStackPaths,
  LogStackTypes,
} from '@isrd-isi-edu/chaise/src/models/log';
import { LogService } from '@isrd-isi-edu/chaise/src/services/log';
import { MultipleRecordError, NoRecordError } from '@isrd-isi-edu/chaise/src/models/errors';
import {
  ChangeContainerDetails,
  CitationModel,
  RecordColumnModel,
  RecordConditionModel,
  RecordRelatedModel,
  RecordRelatedModelRecordsetProps,
  RecordRequestModel,
} from '@isrd-isi-edu/chaise/src/models/record';
import {
  RecordsetProviderAddUpdateCauses,
  RecordsetProviderFetchSecondaryRequests,
  RecordsetProviderUpdateMainEntity,
} from '@isrd-isi-edu/chaise/src/models/recordset';

// services
import RecordFlowControl from '@isrd-isi-edu/chaise/src/services/record-flow-control';
import { ConfigService } from '@isrd-isi-edu/chaise/src/services/config';
import $log from '@isrd-isi-edu/chaise/src/services/logger';

// utilities
import { windowRef } from '@isrd-isi-edu/chaise/src/utils/window-ref';
import {
  isNonEmptyObject,
  isObjectAndKeyDefined,
  isObjectAndNotNull,
} from '@isrd-isi-edu/chaise/src/utils/type-utils';
import { createRedirectLinkFromPath } from '@isrd-isi-edu/chaise/src/utils/uri-utils';
import { attachGoogleDatasetJsonLd } from '@isrd-isi-edu/chaise/src/utils/google-dataset';
import { logPerformanceError } from '@isrd-isi-edu/chaise/src/utils/performance-logging-utils';
import {
  canCreateRelated,
  generateRelatedRecordModel,
  getRelatedPageLimit,
} from '@isrd-isi-edu/chaise/src/utils/record-utils';

export const RecordContext = createContext<{
  /**
   * The main page
   */
  page: any;
  /**
   * The main record values
   */
  recordValues: any;
  /**
   * the citation object
   */
  citation: CitationModel;
  /**
   * can be used to manually trigger a read of the main entity
   */
  readMainEntity: any;
  /**
   * the main entity reference
   */
  reference: Reference;
  /**
   * Whether the data for the main entity is fetched or not
   */
  initialized: boolean;
  /**
   * The column models
   */
  columnModels: RecordColumnModel[];
  /**
   * Whether we should show empty sections or not
   */
  showEmptySections: boolean;
  toggleShowEmptySections: () => void;
  /**
   * forcefully show the spinner if set to true
   */
  showMainSectionSpinner: boolean;
  /**
   * Whether to show the spinner for the related section
   */
  relatedSectionInitialized: boolean;
  /**
   * The related entity models
   */
  relatedModels: RecordRelatedModel[];
  /**
   * allows related models to update their captured state in this provider
   * based on the changes in their inner recordsetProvider
   */
  updateRelatedRecordsetState: (
    index: number,
    isInline: boolean,
    values: RecordRelatedModelRecordsetProps
  ) => void;
  /**
   * register the functions from recordsetProvider that we want to use here.
   */
  registerRelatedModel: (
    index: number,
    isInline: boolean,
    updateMainEntity: RecordsetProviderUpdateMainEntity,
    fetchSecondaryRequests: RecordsetProviderFetchSecondaryRequests,
    addUpdateCauses: RecordsetProviderAddUpdateCauses
  ) => void;
  toggleRelatedDisplayMode: (index: number, isInline: boolean) => void;
  /**
   * log client actions
   * Notes:
   *   - the optional `ref` parameter can be used to log based on a different reference object
   */
  logRecordClientAction: (
    action: LogActions,
    childStackElement?: any,
    extraInfo?: any,
    ref?: any
  ) => void;
  /**
   * get the appropriate log action
   */
  getRecordLogAction: (actionPath: LogActions, childStackPath?: any) => string;
  /**
   * get the appropriate log stack
   */
  getRecordLogStack: (childStackElement?: any, extraInfo?: any) => any;
  /**
   * ask for the page to be updated
   */
  updateRecordPage: (
    isUpdate: boolean,
    cause?: string,
    changedContainers?: ChangeContainerDetails[]
  ) => void;
  /**
   * will pause the requests that are pending for updating the page.
   */
  pauseUpdateRecordPage: () => void;
  /**
   * Resume the requests after pausing
   */
  resumeUpdateRecordPage: () => void;
} | null>(null);

type RecordProviderProps = {
  children: JSX.Element;
  reference: Reference;
  logInfo: {
    logObject?: LogObjectType;
    logStack: any;
    logStackPath: string;
    logAppMode?: string;
  };
};

export default function RecordProvider({
  children,
  reference,
  logInfo,
}: RecordProviderProps): JSX.Element {
  const { dispatchError } = useError();
  const [page, setPage, pageRef] = useStateRef<Page>();
  const [recordValues, setRecordValues] = useState<any>([]);
  const [initialized, setInitialized, initializedRef] = useStateRef(false);
  const [citation, setCitation] = useState<CitationModel>({
    value: null,
    isReady: false,
  });

  /**
   * whether we should show the main section spinner or not
   * if false, you can be sure that the recordsetSet is updated
   */
  const [showMainSectionSpinner, setShowMainSectionSpinner] = useState(true);
  /**
   * whether the related section has been initialized or not
   */
  const [relatedSectionInitialized, setRelatedSectionInitialized] = useState(false);

  const [modelsInitialized, setModelsInitialized] = useState(false);
  const [modelsRegistered, setModelsRegistered] = useState(false);

  const [showEmptySections, setShowEmptySections] = useState(false);

  const [relatedModels, setRelatedModels, relatedModelsRef] = useStateRef<RecordRelatedModel[]>([]);
  const setRelatedModelsByIndex = (index: number, updatedVals: { [key: string]: any }) => {
    setRelatedModels((prevModels: RecordRelatedModel[]) => {
      return prevModels.map((pm: RecordRelatedModel, pmIndex: number) => {
        if (index !== pmIndex) return pm;
        return { ...pm, ...updatedVals };
      });
    });
  };

  const [columnModels, setColumnModels, columnModelsRef] = useStateRef<RecordColumnModel[]>([]);
  const setColumnModelValues = (
    indexes: { [key: string]: any },
    values: { [key: string]: any }
  ) => {
    setColumnModels((prevColumnModels: any) => {
      return prevColumnModels.map((cm: any, index: number) => {
        return index in indexes ? { ...cm, ...values } : cm;
      });
    });
  };
  const setColumnModelsRelatedModelByIndex = (
    index: number,
    updatedVals: { [key: string]: any }
  ) => {
    setColumnModels((prevModels: RecordColumnModel[]) => {
      return prevModels.map((pm: RecordColumnModel, pmIndex: number) => {
        if (index !== pmIndex || !pm.relatedModel) return pm;
        return { ...pm, relatedModel: { ...pm.relatedModel, ...updatedVals } };
      });
    });
  };

  const pauseProcessingRequests = useRef(false);

  const flowControl = useRef(new RecordFlowControl(logInfo));

  /**
   * After the main read is done, the modelsInitialized will change to true
   * signaling that all the flow-control and state related models are ready.
   * Which means we can  set the page as initialized so we can show the models and register them.
   */
  useEffect(() => {
    if (!modelsInitialized) return;
    setInitialized(true);

    // if there aren't any related models, just set registered, so we can
    // then update the whole page.
    if (
      flowControl.current.relatedRequestModels.length === 0 &&
      !isNonEmptyObject(flowControl.current.inlineRelatedRequestModels)
    ) {
      setModelsRegistered(true);
    }
  }, [modelsInitialized]);

  /**
   * After all the components are drawn in DOM and therefore registered,
   * we should send the requests and initialize the record page's data.
   */
  useEffect(() => {
    if (!modelsRegistered) return;
    updateRecordPage(false);
  }, [modelsRegistered]);

  /**
   * hide the related spinner if all are initialized
   */
  useEffect(() => {
    if (!modelsRegistered || relatedSectionInitialized) return;
    // see if there's a related model that has not been initialized yet
    const notInitialized = relatedModels.some(
      (rm) => !rm.recordsetState.isInitialized || !rm.tableMarkdownContentInitialized
    );
    if (notInitialized) return;
    setRelatedSectionInitialized(true);
  }, [modelsRegistered, relatedSectionInitialized, relatedModels]);

  /**
   * hide the main spinner if there aren't any pending requests
   */
  useEffect(() => {
    if (!modelsRegistered) return;

    // see if there's a column model that we're for its value
    // NOTE the main spinner should also spin while updating, that's why we're looking at `isLoading` as well
    const havePending = columnModels.some(
      (cm) =>
        cm.isLoading ||
        (!!cm.relatedModel &&
          (!cm.relatedModel.recordsetState.isInitialized ||
            !cm.relatedModel.tableMarkdownContentInitialized ||
            cm.relatedModel.recordsetState.isLoading))
    );

    if (!havePending) {
      setShowMainSectionSpinner(false);
    }
  }, [modelsRegistered, columnModels]);

  /**
   * Ask flow-control to update the displayed data on page
   * @param isUpdate whether it's the initial load or update
   * @param cause if it's update, this will allow us to send a cause for it
   * @param changedContainers more complicated way of sending causes to signal which part of page chagned
   */
  const updateRecordPage = (
    isUpdate: boolean,
    cause?: string,
    changedContainers?: ChangeContainerDetails[]
  ) => {
    printDebugMessage('update called');

    if (!isUpdate) {
      flowControl.current.slots.counter = 0;
      flowControl.current.slots.occupiedSlots = 0;
      // the main request is already fetched
      flowControl.current.dirtyMain = false;
    } else {
      flowControl.current.dirtyMain = true;

      flowControl.current.addCauses([cause]);
    }

    flowControl.current.slots.counter++;

    // collect dependents of conditions so the requestModels.forEach below
    // doesn't re-enqueue them (they're upserted by evaluateConditionModel
    // when/if the condition resolves to show).
    const dependentRequestSet = new Set<RecordRequestModel>();
    flowControl.current.conditionModels.forEach((cm) => {
      cm.dependentRequestModels.forEach((rm) => {
        dependentRequestSet.add(rm);
      });
    });

    // For an actual update (not the initial-load flush), reset every
    // condition so it re-evaluates against the new tuple. Skip on the
    // initial load — readMainEntity already evaluated sync conditions and
    // their state shouldn't be clobbered.
    if (isUpdate) {
      flowControl.current.conditionModels.forEach((cm) => {
        cm.evaluated = false;
        cm.shouldShow = false;
        // mark dependents as processed so any stale queue entry from the
        // previous run is a no-op until evaluateConditionModel re-decides.
        // For async conditions this gating is load-bearing: the async early
        // return in evaluateConditionModel doesn't touch dep.processed, so
        // without this a queued dep would fire before re-evaluation.
        // evaluateConditionModel flips this back to false (and re-upserts)
        // when the new condition resolves to show.
        cm.dependentRequestModels.forEach((rm) => {
          rm.processed = true;
        });
      });

      /**
       * we used to set conditionHide to true here, but I decided to remove it
       * to reduce the flickering. This way, on update the element stays in
       * its current state until the condition is evaluated.
       *
       * Setting the .evaluated and .procesesed above is already ensuring
       * the condition is re-evaluated and the dependent models are re-queued if needed.
       */
    }

    // request models — skip dependents of conditions (they'll be enqueued after condition evaluation)
    flowControl.current.requestModels.forEach(function (m) {
      if (dependentRequestSet.has(m)) return;
      // the cause for related and inline are handled by columnModels and relatedTableModels
      if (m.activeListModel.entityset || m.activeListModel.aggregate) {
        flowControl.current.addCausesToRequestModel(m, [cause]);
      }
      m.processed = false;
      flowControl.current.requestQueue.upsert(m);
    });

    // inline table
    const inlineRequestModels = Object.values(flowControl.current.inlineRelatedRequestModels);
    inlineRequestModels.forEach(function (m) {
      // the third parameter is making sure we're using the same slots for the main and inline
      // the fourth parameter will make sure we're showing the loading spinner right away
      m.addUpdateCauses([cause], true, !isUpdate ? flowControl.current.slots : undefined, isUpdate);
      if (m.hasWaitFor) {
        m.waitForDataLoaded = false;
      }
      m.tableMarkdownContentProcessed = false;
    });

    // related table
    flowControl.current.relatedRequestModels.forEach(function (m) {
      // the third parameter is making sure we're using the same slots for the main and related
      // the fourth parameter will make sure we're showing the loading spinner right away
      m.addUpdateCauses([cause], true, !isUpdate ? flowControl.current.slots : undefined, isUpdate);
      if (m.hasWaitFor) {
        m.waitForDataLoaded = false;
      }
      m.tableMarkdownContentProcessed = false;
    });

    // update the cause list
    const uc = LogReloadCauses;
    const selfCause: any = {};
    selfCause[uc.RELATED_BATCH_UNLINK] = selfCause[uc.RELATED_INLINE_BATCH_UNLINK] =
      uc.ENTITY_BATCH_UNLINK;
    selfCause[uc.RELATED_CREATE] = selfCause[uc.RELATED_INLINE_CREATE] = uc.ENTITY_CREATE;
    selfCause[uc.RELATED_DELETE] = selfCause[uc.RELATED_INLINE_DELETE] = uc.ENTITY_DELETE;
    selfCause[uc.RELATED_UPDATE] = selfCause[uc.RELATED_INLINE_UPDATE] = uc.ENTITY_UPDATE;
    if (Array.isArray(changedContainers)) {
      changedContainers.forEach(function (container) {
        // add it to main causes
        flowControl.current.addCauses([container.cause]);

        // add it to request models for aggregate and entity set
        flowControl.current.requestModels.forEach((m) => {
          if (m.activeListModel.entityset || m.activeListModel.aggregate) {
            flowControl.current.addCausesToRequestModel(m, [container.cause]);
          }
        });

        // add it to inline related
        inlineRequestModels.forEach((m) => {
          let c = container.cause;
          // if this is the container that changed, use self-cause instead
          if (container.isInline && container.index === m.index) {
            c = selfCause[c];
          }
          m.addUpdateCauses([c]);
        });

        // add it to related
        flowControl.current.relatedRequestModels.forEach((m) => {
          let c = container.cause;
          // if this is the container that changed, use self-cause instead
          if (!container.isInline && container.index === m.index) {
            c = selfCause[c];
          }
          m.addUpdateCauses([c]);
        });
      });
    }

    pauseProcessingRequests.current = false;
    processRequests(isUpdate);
  };

  /**
   * will pause the requests that are pending for updating the page.
   * Currently it's only setting a variable, but we might want to add
   * more logic later.
   *  it's used to pause requests after opening a p&b popup.
   */
  const pauseUpdateRecordPage = () => {
    pauseProcessingRequests.current = true;
  };

  /**
   * Resume the requests after pausing
   */
  const resumeUpdateRecordPage = () => {
    if (!pauseProcessingRequests.current) return;
    pauseProcessingRequests.current = false;
    processRequests(true);
  };

  // -------------------------- flow control function ---------------------- //
  const printDebugMessage = (
    message: string,
    relatedModel?: RecordRelatedModel,
    counter?: number
  ): void => {
    counter = typeof counter !== 'number' ? flowControl.current.slots.counter : counter;
    let dm = `${Date.now()}, ${counter}: `;
    if (relatedModel) {
      dm += `${relatedModel.isInline ? 'inline' : 'related'}(index=${relatedModel.index}), `;
    }
    dm += `${message}`;
    $log.debug(dm);
  };

  /**
   * The function that actually sends the requests
   * @param isUpdate whether it's the initial load or update
   */
  const processRequests = (isUpdate?: boolean) => {
    if (!flowControl.current.haveFreeSlot() || pauseProcessingRequests.current) {
      return;
    }
    printDebugMessage('processing requests');

    isUpdate = typeof isUpdate === 'boolean' ? isUpdate : false;

    if (flowControl.current.dirtyMain) {
      readMainEntity(isUpdate)
        .then(function (tuple) {
          flowControl.current.dirtyMain = false;
          processRequests(isUpdate);
        })
        .catch((error: any) => {
          dispatchError({ error });
        });
      return;
    }

    let i;
    while (flowControl.current.requestQueue.size() > 0 && flowControl.current.haveFreeSlot()) {
      const reqModel = flowControl.current.requestQueue.dequeue() as RecordRequestModel;
      if (!reqModel || reqModel.processed) continue;

      const activeListModel = reqModel.activeListModel;
      reqModel.processed = true;

      // inline
      if (activeListModel.inline) {
        const rm = flowControl.current.inlineRelatedRequestModels[activeListModel.index];
        rm.updateMainEntity(
          processRequests,
          !isUpdate,
          true,
          afterUpdateRelatedEntity(!!isUpdate, reqModel, rm.index, true)
        );
        continue;
      }

      // related
      if (activeListModel.related) {
        const rm = flowControl.current.relatedRequestModels[activeListModel.index];
        rm.updateMainEntity(
          processRequests,
          !isUpdate,
          true,
          afterUpdateRelatedEntity(!!isUpdate, reqModel, rm.index, false)
        );
        continue;
      }

      // entityset or aggregate — occupies a slot
      flowControl.current.slots.occupiedSlots++;
      fetchSecondaryRequest(reqModel, isUpdate, flowControl.current.slots.counter)
        .then((res: boolean) => {
          flowControl.current.slots.occupiedSlots--;
          reqModel.processed = res;
          if (!res) {
            flowControl.current.requestQueue.upsert(reqModel);
          }
          processRequests(isUpdate);
        })
        .catch((err: any) => {
          flowControl.current.slots.occupiedSlots--;
          dispatchError({ error: err });
        });
    }

    // aggregates in inline
    for (i = 0; i < columnModels.length; i++) {
      if (!flowControl.current.haveFreeSlot()) return;
      const cm = columnModels[i];
      if (cm.relatedModel) {
        const rm = flowControl.current.inlineRelatedRequestModels[cm.index];
        rm.fetchSecondaryRequests(processRequests, false);
      }
    }

    // aggregates in related
    for (i = 0; i < flowControl.current.relatedRequestModels.length; i++) {
      if (!flowControl.current.haveFreeSlot()) return;
      const rm = flowControl.current.relatedRequestModels[i];
      rm.fetchSecondaryRequests(processRequests, false);
    }
  };

  /**
   * Read data for the main entity
   * @param {boolean} isUpdate whether this is update request or load
   */
  const readMainEntity = (isUpdate: boolean) => {
    return new Promise<any>((resolve, reject) => {
      setShowMainSectionSpinner(true);

      // clear the value of citation, so we can fetch it again.
      setCitation({ isReady: isObjectAndNotNull(reference.citation), value: null });

      const logParams: any = flowControl.current.logObject ? flowControl.current.logObject : {};

      const action = isUpdate ? LogActions.RELOAD : LogActions.LOAD;
      logParams.action = LogService.getActionString(action);
      logParams.stack = LogService.getStackObject();

      let causes: string[] = [];
      if (
        Array.isArray(flowControl.current.reloadCauses) &&
        flowControl.current.reloadCauses.length > 0
      ) {
        causes = flowControl.current.reloadCauses;
      }
      if (causes.length > 0) {
        logParams.stack = LogService.addCausesToStack(
          logParams.stack,
          causes,
          flowControl.current.reloadStartTime
        );
      }

      // making sure we're asking for TRS for the main entity
      reference
        .read(1, logParams, false, false, true)
        .then((page) => {
          let recordSetLink;
          const tableDisplayName = page.reference.displayname.value!;
          if (page.tuples.length < 1) {
            //  recordSetLink should be used to present user with an option in case of no data found
            recordSetLink = page.reference.unfilteredReference.contextualize.compact.appLink;
            reject(new NoRecordError({}, tableDisplayName, recordSetLink));
            return;
          } else if (page.hasNext || page.hasPrevious) {
            recordSetLink = page.reference.contextualize.compact.appLink;
            reject(new MultipleRecordError(tableDisplayName, recordSetLink));
            return;
          }

          const tuple = page.tuples[0];

          // create the models if this is the first time calling this function
          if (!initializedRef.current) {
            initializeModels(tuple);
          }

          // if the main section is not waiting for any other requests, hide the spinner
          if (flowControl.current.numColsRequireSecondaryRequests === 0) {
            setShowMainSectionSpinner(false);
          }

          // if there aren't any related entities don't show the spinner
          if (flowControl.current.relatedRequestModels.length === 0 && !relatedSectionInitialized) {
            setRelatedSectionInitialized(true);
          }

          // Collate tuple.isHTML and tuple.values into an array of objects
          // i.e. {isHTML: false, value: 'sample'}
          const rv: any[] = [];
          tuple.values.forEach(function (value: any, index: number) {
            // let the old aggregate value be there until we have the new one
            // TODO test this
            if (isUpdate && columnModels[index].requireSecondaryRequest) {
              rv.push(recordValues[index]);
              return;
            }
            rv.push({
              isHTML: tuple.isHTML[index],
              value: value,
            });
          });

          setPage(page);
          setRecordValues(rv);

          // the initial values for the templateVariables
          flowControl.current.templateVariables = tuple.templateVariables.values;
          // the aggregate values
          flowControl.current.aggregateResults = {};
          // indicator that the entityset values are fetched
          flowControl.current.entitySetResults = {};

          //whether citation is waiting for other data or we can show it on load
          const refCitation = reference.citation;
          if (isObjectAndNotNull(refCitation)) {
            setCitation({
              isReady: !refCitation!.hasWaitFor,
              value: refCitation!.hasWaitFor
                ? null
                : refCitation!.compute(tuple, flowControl.current.templateVariables),
            });
          } else {
            setCitation({ isReady: true, value: null });
          }

          flowControl.current.reloadCauses = [];
          flowControl.current.reloadStartTime = -1;

          // initial request should attach the google json-ld
          if (!isUpdate) {
            attachGoogleDatasetJsonLd(reference, tuple, flowControl.current.templateVariables);
          }

          // (re-)evaluate every condition now that templateVariables are fresh
          // and the new main tuple is in hand. Sync conditions (no async source /
          // wait_for) decide immediately and either upsert their dependents to
          // the queue (show) or mark them processed (hide). Async conditions
          // no-op here — the hasColumnData gate returns false until their
          // source request lands, at which point attachPseudoColumnValue
          // dispatches evaluateConditionModel for them.
          flowControl.current.conditionModels.forEach((_, i) => evaluateConditionModel(i, tuple));

          resolve(page);
        })
        .catch(function (exception: any) {
          // show modal with different text if 400 Query Timeout Error
          if (exception instanceof windowRef.ERMrest.QueryTimeoutError) {
            exception.subMessage = exception.message;
            exception.message =
              'The main entity cannot be retrieved. Refresh the page later to try again.';
          } else {
            if (isObjectAndKeyDefined(exception.errorData, 'redirectPath')) {
              const redirectLink = createRedirectLinkFromPath(exception.errorData.redirectPath);
              exception.errorData.redirectUrl = redirectLink.replace('record', 'recordset');
            }
          }
          logPerformanceError('main', exception);
          reject(exception);
        });

      // clear logObject since it was used just for the first request
      flowControl.current.logObject = {};
    });
  };

  /**
   * create the state variables and references
   */
  const initializeModels = (tuple: Tuple) => {
    // if users have create permission to at least one of the inline or related entities,
    // we should show all  empty sections by default.
    let canCreateAtLeastOne = false;

    // NOTE: when the read is called, reference.activeList will be generated
    // autmoatically but we want to make sure that urls are generated using tuple,
    // so the links are based on facet. We might be able to improve this and avoid
    // duplicated logic.
    const activeList = reference.generateActiveList(tuple);

    // request models
    activeList.requests.forEach((req: any, index: number) => {
      let rm: RecordRequestModel = {
        activeListModel: req,
        processed: false,
        priority: index,
      };

      if (req.entityset || req.aggregate) {
        const extra: { source: any; entity: boolean; agg?: string } = {
          source: req.column.compressedDataSource,
          entity: req.column.isEntityMode,
        };
        if (req.aggregate) {
          extra.agg = req.column.aggregateFn;
        }

        rm = {
          ...rm,
          // these attributes are used for logging purposes:
          logStack: LogService.getStackObject(
            LogService.getStackNode(LogStackTypes.PSEUDO_COLUMN, req.column.table, extra)
          ),
          logStackPath: LogService.getStackPath(null, LogStackPaths.PSEUDO_COLUMN),
          reloadCauses: [],
          reloadStartTime: -1,
          // to avoid computing this multiple times
          // this reference is going to be used for getting the values
          ...(req.entityset && { reference: req.column.reference.contextualize.compactBrief }),
        };
      }

      flowControl.current.requestModels.push(rm);
      flowControl.current.requestQueue.upsert(rm);
    });

    // conditional groups — track which columns/related entities are gated behind conditions
    const conditionedColumnIndices = new Set<number>();
    const conditionedRelatedIndices = new Set<number>();

    if (activeList.conditionalGroups) {
      activeList.conditionalGroups.forEach((group) => {
        // ermrestjs only groups conditions that have a column (no-source conditions are evaluated there)
        const condColName = group.condition.column!.name;

        // for async sources the condition's column is in `activeList.requests`,
        // so we'll find a request model. For purely sync sources (local /
        // all-outbound, no async wait_for) the condition has no fetch and no
        // request model — that's expected; chaise just evaluates it against
        // the main tuple after the main entity is read.
        // After the consolidation pass the source may instead live on a display
        // request (inline/related) whose `entitysetSourceName` is the source
        // hash — match that too, so the display read drives the condition.
        const condReqModel = flowControl.current.requestModels.find(
          (m) =>
            m.activeListModel.column?.name === condColName ||
            m.activeListModel.entitysetSourceName === condColName
        );

        // dependents inherit the condition source's priority when async, or get
        // a synthetic late priority when sync (they're upserted at evaluation
        // time, so the priority only matters relative to other queued items).
        const dependentPriority = condReqModel
          ? condReqModel.priority
          : flowControl.current.requestModels.length;

        // create request models for dependent items but do NOT add to requestQueue
        const dependentModels: RecordRequestModel[] = [];
        // TODO fix types
        group.dependentRequests.forEach((req: any) => {
          const rm: RecordRequestModel = {
            activeListModel: req,
            processed: false,
            priority: dependentPriority,
          };

          if (req.entityset || req.aggregate) {
            const extra: { source: any; entity: boolean; agg?: string } = {
              source: req.column.compressedDataSource,
              entity: req.column.isEntityMode,
            };
            if (req.aggregate) {
              extra.agg = req.column.aggregateFn;
            }
            rm.logStack = LogService.getStackObject(
              LogService.getStackNode(LogStackTypes.PSEUDO_COLUMN, req.column.table, extra)
            );
            rm.logStackPath = LogService.getStackPath(null, LogStackPaths.PSEUDO_COLUMN);
            rm.reloadCauses = [];
            rm.reloadStartTime = -1;
            if (req.entityset) {
              rm.reference = req.column.reference.contextualize.compactBrief;
            }
          }

          flowControl.current.requestModels.push(rm); // track but NOT in queue
          dependentModels.push(rm);
        });

        // mark every conditioned column/related index from the group's
        // conditionedItems list (this covers sync scalar columns whose
        // dependentRequests entry is empty).
        const items = (group as any).conditionedItems || [];
        items.forEach((item: any) => {
          if ((item.column || item.inline) && Number.isInteger(item.index)) {
            conditionedColumnIndices.add(item.index);
          } else if (item.related && Number.isInteger(item.index)) {
            conditionedRelatedIndices.add(item.index);
          }
        });

        flowControl.current.conditionModels.push({
          condition: group.condition,
          conditionRequestModel: condReqModel,
          conditionedItems: items,
          dependentRequestModels: dependentModels,
          evaluated: false,
          shouldShow: false,
        });
      });
    }

    printDebugMessage(
      `initialized ${flowControl.current.conditionModels.length} condition models — ` +
        `column-conditioned indices: [${Array.from(conditionedColumnIndices).join(',')}], ` +
        `related-conditioned indices: [${Array.from(conditionedRelatedIndices).join(',')}]`
    );

    // column models
    const computedColumnModels: RecordColumnModel[] = [];
    reference.columns.forEach((col: any, index: number) => {
      const requireSecondaryRequest = col.hasWaitFor || !col.isUnique;
      if (requireSecondaryRequest) {
        ++flowControl.current.numColsRequireSecondaryRequests;
      }
      const isConditioned = conditionedColumnIndices.has(index);
      const cm: RecordColumnModel = {
        index,
        column: col,
        hasTimeoutError: false,
        isLoading: false,
        requireSecondaryRequest,
        ...(isConditioned && { isConditioned: true, conditionHide: true }),
      };

      // inline
      if (
        col.isInboundForeignKey ||
        (col.isPathColumn && col.hasPath && !col.isUnique && !col.hasAggregate)
      ) {
        cm.relatedModel = generateRelatedRecordModel(
          col.reference.contextualize.compactBriefInline,
          index,
          true,
          tuple,
          reference
        );

        if (!canCreateAtLeastOne && cm.relatedModel.canCreate) {
          canCreateAtLeastOne = true;
        }

        flowControl.current.inlineRelatedRequestModels[index] = {
          index,
          // whether we should do the waitfor logic:
          hasWaitFor: col.hasWaitFor,
          // this indicates that we got the waitfor data:
          // only if w got the waitfor data, and the main data we can popuplate the tableMarkdownContent value
          waitForDataLoaded: !col.hasWaitFor,
          tableMarkdownContentProcessed: false,
          updateMainEntity: () => {
            throw new Error('function not registered');
          },
          fetchSecondaryRequests: () => {
            throw new Error('function not registered');
          },
          addUpdateCauses: () => {
            throw new Error('function not registered');
          },
          registered: false,
        };
      }

      computedColumnModels.push(cm);
    });

    setColumnModels(computedColumnModels);

    // related models
    const related = reference.related;
    const computedRelatedModels: RecordRelatedModel[] = [];
    related.forEach((item: any, index: number) => {
      const ref = item.contextualize.compactBrief;
      const canCreate = canCreateRelated(ref);

      if (!canCreateAtLeastOne && canCreate) {
        canCreateAtLeastOne = true;
      }

      flowControl.current.relatedRequestModels.push({
        index,
        hasWaitFor: ref.display.sourceHasWaitFor,
        waitForDataLoaded: false,
        tableMarkdownContentProcessed: false,
        updateMainEntity: () => {
          throw new Error('function not registered');
        },
        fetchSecondaryRequests: () => {
          throw new Error('function not registered');
        },
        addUpdateCauses: () => {
          throw new Error('function not registered');
        },
        registered: false,
      });

      const relModel = generateRelatedRecordModel(ref, index, false, tuple, reference);
      if (conditionedRelatedIndices.has(index)) {
        relModel.isConditioned = true;
        relModel.conditionHide = true;
      }
      computedRelatedModels.push(relModel);
    });
    setRelatedModels(computedRelatedModels);

    // chaiseConfig.showWriterEmptyRelatedOnLoad takes precedence over heuristics above for $rootScope.showEmptyRelatedTables when true or false
    // showWriterEmptyRelatedOnLoad only applies to users with write permissions for current table
    if (
      reference.canCreate &&
      typeof ConfigService.chaiseConfig.showWriterEmptyRelatedOnLoad === 'boolean'
    ) {
      setShowEmptySections(ConfigService.chaiseConfig.showWriterEmptyRelatedOnLoad);
    } else {
      setShowEmptySections(canCreateAtLeastOne);
    }

    setModelsInitialized(true);
  };

  /**
   * This function will make sure the captured state of related entities is always updated.
   * used in `related-table.tsx`
   * @param index the index of related enitiy
   * @param isInline whether it's inline or not
   * @param values the updated values
   */
  const updateRelatedRecordsetState = (
    index: number,
    isInline: boolean,
    values: RecordRelatedModelRecordsetProps
  ) => {
    printDebugMessage(
      `${isInline ? 'inline' : 'related'}(index=${index}), updating recordset state isLoading: ${values.isLoading}`
    );
    const updatedValues: { [key: string]: any } = { recordsetState: values };

    /**
     * There might be a delay between recieving the data and updating the state. If the delay is long enough that the
     * waitForDataLoaded is set to true but the recordsetState still is not updated, the attachPseudoColumnValue might not
     * be able to process the markdown content. So the following checks if that the case and if so, it would compute the
     * markdown content.
     */
    const rm = isInline
      ? flowControl.current.inlineRelatedRequestModels[index]
      : flowControl.current.relatedRequestModels[index];
    const m = isInline ? columnModels[index].relatedModel : relatedModels[index];
    const hasMainData = values.page && !values.isLoading;
    const hasWaitForData = !rm.hasWaitFor || rm.waitForDataLoaded;
    if (!rm.tableMarkdownContentProcessed && hasMainData && hasWaitForData) {
      printDebugMessage('updating markdown content in updateRelatedRecordsetState', m);
      rm.tableMarkdownContentProcessed = true;
      updatedValues.tableMarkdownContentInitialized = true;
      updatedValues.tableMarkdownContent = values.page.getContent(
        flowControl.current.templateVariables
      );
    }

    if (isInline) {
      setColumnModelsRelatedModelByIndex(index, updatedValues);
    } else {
      setRelatedModelsByIndex(index, updatedValues);
    }
  };

  /**
   * Register the recordset provider functions in the request models,
   * so we can manually call them from here.
   * This function is called in the `related-table.tsx`
   */
  const registerRelatedModel = (
    index: number,
    isInline: boolean,
    updateMainEntity: RecordsetProviderUpdateMainEntity,
    fetchSecondaryRequests: RecordsetProviderFetchSecondaryRequests,
    addUpdateCauses: RecordsetProviderAddUpdateCauses
  ) => {
    if (isInline) {
      flowControl.current.inlineRelatedRequestModels[index].updateMainEntity = updateMainEntity;
      flowControl.current.inlineRelatedRequestModels[index].fetchSecondaryRequests =
        fetchSecondaryRequests;
      flowControl.current.inlineRelatedRequestModels[index].addUpdateCauses = addUpdateCauses;
      flowControl.current.inlineRelatedRequestModels[index].registered = true;
    } else {
      flowControl.current.relatedRequestModels[index].updateMainEntity = updateMainEntity;
      flowControl.current.relatedRequestModels[index].fetchSecondaryRequests =
        fetchSecondaryRequests;
      flowControl.current.relatedRequestModels[index].addUpdateCauses = addUpdateCauses;
      flowControl.current.relatedRequestModels[index].registered = true;
    }

    const allInlineRegistered = Object.values(flowControl.current.inlineRelatedRequestModels).every(
      (el) => el.registered
    );
    const allRelatedRegistered = flowControl.current.relatedRequestModels.every(
      (el) => el.registered
    );
    if (allInlineRegistered && allRelatedRegistered) {
      setModelsRegistered(true);
    }
  };

  /**
   * When the data for inline or related entities are loaded,
   * - if there's no wait for, or waitfor is loaded: sets the tableMarkdownContent value.
   * - otherwise it will not do anyting.
   */
  const afterUpdateRelatedEntity = (
    isUpdate: boolean,
    reqModel: RecordRequestModel,
    index: number,
    isInline: boolean
  ) => {
    return function (res: { success: boolean; page: any }) {
      const activeListModel = reqModel.activeListModel;

      // a stale response shouldn't change the flag, since a newer request for this table might be queued
      if (res.success) reqModel.processed = false;

      const rm = isInline
        ? flowControl.current.inlineRelatedRequestModels[index]
        : flowControl.current.relatedRequestModels[index];
      const m = isInline ? columnModels[index].relatedModel : relatedModels[index];

      /*
       * the returned `res` boolean indicates whether we should consider this response final or not.
       * it doesn't necessarily mean that the response was successful, so we should not use the page blindly.
       * If the request errored out (timeout or other types of error) page will be undefined.
       */
      const hasMainData = res.success && res.page;

      /**
       * when consolidation folded data consumers (value / wait_for / citation / condition)
       * onto this display, the display read is the single read for the source,
       * so store its page and dispatch those consumers like fetchSecondaryRequest does.
       * before the markdown block so a self-referential markdown table sees its own page variables.
       */
      if (
        hasMainData &&
        activeListModel.entitysetSourceName &&
        Array.isArray(activeListModel.objects) &&
        activeListModel.objects.length > 0
      ) {
        const sourceName: string = activeListModel.entitysetSourceName;
        flowControl.current.entitySetResults[sourceName] = res.page;
        const sm = reference.table.sourceDefinitions.sourceMapping[sourceName];
        if (Array.isArray(sm)) {
          sm.forEach((k: string) => {
            flowControl.current.templateVariables[k] = res.page.templateVariables;
          });
        }
        attachPseudoColumnValue(activeListModel, isUpdate);
      }

      const hasWaitForData = !rm.hasWaitFor || rm.waitForDataLoaded;
      if (hasMainData && hasWaitForData) {
        printDebugMessage('updating markdown content in afterUpdateRelatedEntity', m);

        rm.tableMarkdownContentProcessed = true;
        const updatedValues = {
          tableMarkdownContentInitialized: true,
          tableMarkdownContent: res.page.getContent(flowControl.current.templateVariables),
        };
        if (isInline) {
          setColumnModelsRelatedModelByIndex(index, updatedValues);
        } else {
          setRelatedModelsByIndex(index, updatedValues);
        }
      } else {
        printDebugMessage(
          `unable to update markdown content, main:${hasMainData}, waitFor: ${hasWaitForData}`,
          m
        );
      }
    };
  };

  /**
   * @private
   * Generate request for each individual aggregate columns.
   * Returns a promise. The resolved value denotes the success or failure.
   */
  const fetchSecondaryRequest = (
    reqModel: RecordRequestModel,
    isUpdate: boolean,
    current: number
  ) => {
    return new Promise<boolean>((resolve, reject) => {
      const activeListModel = reqModel.activeListModel;

      // show spinner for all the dependent columns
      const updatedColumnModels: any = {};
      activeListModel.objects.forEach(function (obj: any) {
        if (obj.column || obj.inline) {
          updatedColumnModels[obj.index] = true;
        }
        // what about related? we're not showing any spinner...
      });
      setColumnModelValues(updatedColumnModels, { isLoading: true });

      const action = isUpdate ? LogActions.RELOAD : LogActions.LOAD;
      let stack = reqModel.logStack;
      if (Array.isArray(reqModel.reloadCauses) && reqModel.reloadCauses.length > 0) {
        stack = LogService.addCausesToStack(stack, reqModel.reloadCauses, reqModel.reloadStartTime);
      }
      const logObj = {
        action: LogService.getActionString(action, reqModel.logStackPath),
        stack: stack,
      };

      let cb;
      if (activeListModel.entityset) {
        cb = reqModel.reference.read(getRelatedPageLimit(reqModel.reference), logObj);
      } else {
        cb = activeListModel.column.getAggregatedValue(pageRef.current, logObj);
      }

      const dependentSummary = activeListModel.objects.map((obj: any) => {
        let objType;
        if (obj.column) {
          objType = 'column';
        } else if (obj.inline) {
          objType = 'inline';
        } else {
          objType = 'related';
        }
        return `${objType}(index=${obj.index})`;
      });

      const description = `(${activeListModel.entityset ? 'entityset' : 'aggregate'}) for: ${dependentSummary.join(', ')}`;
      printDebugMessage(`fetching 2nd req ${description}`);
      cb.then(function (values: any) {
        if (flowControl.current.slots.counter !== current) {
          resolve(false);
          return;
        }

        printDebugMessage(`successful 2nd req fetch ${description}`);

        // remove the column error (they might retry)
        const errroIndexes: any = {};
        activeListModel.objects.forEach(function (obj: any) {
          if (obj.column) {
            errroIndexes[obj.index] = false;
          }
        });
        setColumnModelValues(errroIndexes, { hasError: false });

        //update the templateVariables
        const sourceDefinitions = reference.table.sourceDefinitions;
        const sm = sourceDefinitions.sourceMapping[activeListModel.column.name];

        if (activeListModel.entityset) {
          // entitysets
          // this check is unnecessary, otherwise ermrestjs wouldn't add them to the active list
          // but for consistency I left this check here
          // entitysets are fetched to be used in waitfor, so we don't need to do anything else with
          // the returned object apart from updating the templateVariables
          if (activeListModel.objects.length > 0 && Array.isArray(sm)) {
            sm.forEach(function (k) {
              // the returned values is a page object in this case
              flowControl.current.templateVariables[k] = values.templateVariables;
            });
          }

          // store the page result so condition evaluation can access it.
          // `values` is the Page object (has .length and .templateVariables);
          // ActiveListCondition's evaluateCondition consumes both fields.
          flowControl.current.entitySetResults[activeListModel.column.name] = values;
        } else {
          // aggregates
          // use the returned value (assumption is that values is an array of 0)
          const val = values[0];

          if (activeListModel.objects.length > 0 && Array.isArray(sm)) {
            sm.forEach(function (k) {
              if (val.templateVariables['$self']) {
                flowControl.current.templateVariables[k] = val.templateVariables['$self'];
              }
              if (val.templateVariables['$_self']) {
                flowControl.current.templateVariables[`_${k}`] = val.templateVariables['$_self'];
              }
            });
          }

          //update the aggregateResults
          flowControl.current.aggregateResults[activeListModel.column.name] = val;
        }

        // attach the value if all has been returned
        attachPseudoColumnValue(activeListModel, isUpdate);

        // clear the causes
        reqModel.reloadCauses = [];
        reqModel.reloadStartTime = -1;

        resolve(true);
      }).catch(function (err: any) {
        if (flowControl.current.slots.counter !== current) {
          reject(false);
          return;
        }

        printDebugMessage(`failed 2nd req ${description}`);

        const errorIndexes: any = {};
        activeListModel.objects.forEach(function (obj: any) {
          if (obj.column || obj.inline) {
            errorIndexes[obj.index] = false;
          }
          // what about the related entities?
        });

        if (err instanceof ConfigService.ERMrest.QueryTimeoutError) {
          // show the timeout error in dependent models
          setColumnModelValues(errorIndexes, { isLoading: false, hasError: true });

          // mark this request as done
          resolve(true);
        } else {
          setColumnModelValues(errorIndexes, { isLoading: false });
          logPerformanceError('full', err);
          reject(err);
        }
      });
    });
  };

  /**
   * Whether the data for the column is fetched
   * @param column
   */
  const hasColumnData = (column: any): boolean => {
    return (
      column.isUnique ||
      column.name in flowControl.current.aggregateResults ||
      column.name in flowControl.current.entitySetResults
    );
  };

  /**
   * @private
   * This function is called inside `_readPseudoColumn`, after
   * the value is attached to the appropriate objects.
   * The purpose of this function is to show value of a model,
   * if all its dependencies are available.
   * @param {any} activeListModel - the model that ermrestjs returns
   */
  const attachPseudoColumnValue = (activeListModel: any, isUpdate: boolean) => {
    const newRecordVals: { [key: number]: any } = {}, // the new values
      doneInlines: { [key: number]: boolean } = {}, // index of inlines that are done
      doneRelated: { [key: number]: boolean } = {}; // index of relateds that are done
    activeListModel.objects.forEach(function (obj: any) {
      if (obj.citation) {
        // we don't need to validate the .citation here because obj.citation means that the citation is available and not null
        const hasAll = reference.citation!.waitFor.every(hasColumnData);

        // if all the waitfor values are fetched, we can change the citation value
        if (hasAll) {
          setCitation({
            value: reference.citation!.compute(
              pageRef.current!.tuples[0],
              flowControl.current.templateVariables
            ),
            isReady: true,
          });
        }
        return;
      } else if (obj.column) {
        const cmodel = columnModelsRef.current[obj.index];
        const hasAll = cmodel.column.waitFor.every(hasColumnData);
        // we need the second check because ermrestjs is not adding the current column,
        // NOTE I might be able to improve ermrestjs for this purpose
        if (!(hasAll && hasColumnData(cmodel.column))) {
          return;
        }

        const displayValue = cmodel.column.sourceFormatPresentation(
          flowControl.current.templateVariables,
          flowControl.current.aggregateResults[cmodel.column.name],
          pageRef.current!.tuples[0]
        );

        newRecordVals[obj.index] = displayValue;
      } else if (obj.condition && Number.isInteger(obj.index)) {
        evaluateConditionModel(obj.index);
        return;
      } else if (obj.inline || obj.related) {
        let ref: any, reqModel: any;
        if (obj.related) {
          ref = relatedModelsRef.current[obj.index].initialReference;
          reqModel = flowControl.current.relatedRequestModels[obj.index];
        } else {
          ref = columnModels[obj.index].relatedModel!.initialReference;
          reqModel = flowControl.current.inlineRelatedRequestModels[obj.index];
        }
        const hasAll = ref.display.sourceWaitFor.every(hasColumnData);
        printDebugMessage(
          `hasAll: ${hasAll}`,
          obj.related
            ? relatedModelsRef.current[obj.index]
            : columnModelsRef.current[obj.index].relatedModel
        );
        if (!hasAll) return;

        // in case the main request was slower, this will just signal so the other
        // code path can just set the values
        reqModel.waitForDataLoaded = true;

        // after this we will make sure to set the state variables based on these
        if (obj.related) {
          doneRelated[obj.index] = true;
        } else {
          doneInlines[obj.index] = true;
        }
      }
    });

    printDebugMessage(
      `attachPseudoColumnValue, doneInlines: ${Object.keys(doneInlines)}, doneRelated: ${Object.keys(doneRelated)}`
    );

    // set the values
    setRecordValues((prevValues: any) =>
      prevValues.map((val: any, index: number) => {
        if (index in newRecordVals) {
          return newRecordVals[index];
        }
        return val;
      })
    );

    // update column models
    setColumnModels((prevModels: RecordColumnModel[]) =>
      prevModels.map((val: RecordColumnModel, index: number) => {
        if (index in newRecordVals) {
          return { ...val, isLoading: false };
        } else if (index in doneInlines && !!val.relatedModel) {
          // if the page data is already fetched, we can just popuplate the tableMarkdownContent value.
          // otherwise we should just wait for the related/inline table data to get back to popuplate the tableMarkdownContent
          let mdProps:
            | { tableMarkdownContentInitialized: boolean; tableMarkdownContent: string | null }
            | object = {};
          if (val.relatedModel.recordsetState.page && !val.relatedModel.recordsetState.isLoading) {
            printDebugMessage(
              'updating markdown content in attachPseudoColumnValue',
              val.relatedModel
            );
            const rm = flowControl.current.inlineRelatedRequestModels[index];
            rm.tableMarkdownContentProcessed = true;
            mdProps = {
              tableMarkdownContentInitialized: true,
              tableMarkdownContent: val.relatedModel.recordsetState.page.getContent(
                flowControl.current.templateVariables
              ),
            };
          } else {
            printDebugMessage(
              'unable to update markdown content since main page is still not loaded',
              val.relatedModel
            );
          }
          return { ...val, isLoading: false, relatedModel: { ...val.relatedModel, ...mdProps } };
        }
        return val;
      })
    );

    // update related model state
    setRelatedModels((prevModels: RecordRelatedModel[]) =>
      prevModels.map((val: RecordRelatedModel, index: number) => {
        if (index in doneRelated) {
          // if the page data is already fetched, we can just popuplate the tableMarkdownContent value.
          // otherwise we should just wait for the related/inline table data to get back to popuplate the tableMarkdownContent
          if (val.recordsetState.page && !val.recordsetState.isLoading) {
            printDebugMessage('updating markdown content in attachPseudoColumnValue', val);
            const rm = flowControl.current.relatedRequestModels[index];
            rm.tableMarkdownContentProcessed = true;
            return {
              ...val,
              tableMarkdownContentInitialized: true,
              tableMarkdownContent: val.recordsetState.page.getContent(
                flowControl.current.templateVariables
              ),
            };
          } else {
            printDebugMessage(
              'unable to update markdown content since main page is still not loaded',
              val
            );
          }
        }
        return val;
      })
    );
  };

  /**
   * Evaluate a condition model when its source + wait_for data are available.
   * Uses the same hasColumnData() pattern as the column waitFor check, which
   * means sync conditions (whose source is local / all-outbound) pass the
   * gate immediately and evaluate against the main tuple.
   * If the condition evaluates to "show", enqueue the dependent requests.
   * If "hide", mark dependents as processed (they won't fire).
   *
   * @param mainTuple optional tuple to evaluate against. Pass this when the
   *   freshly-fetched main entity isn't yet reflected in `pageRef.current`
   *   (initial load, or just after `setPage(...)` on the update path).
   */
  const evaluateConditionModel = (condModelIndex: number, mainTuple?: Tuple) => {
    const condModel = flowControl.current.conditionModels[condModelIndex];
    if (!condModel || condModel.evaluated) return;

    // check if condition source data is available; for sync sources this is
    // immediate, for async we wait until the source's secondary fetch lands.
    if (!hasColumnData(condModel.condition.column)) return;

    // check if all wait_for data is available (same pattern as column waitFor check)
    const hasAllWaitFor = condModel.condition.waitFor.every(hasColumnData);
    if (!hasAllWaitFor) return;

    // all data available -- get the condition value and evaluate
    // condition models come from activeList.conditionalGroups, so the column is defined
    const condColName = condModel.condition.column!.name;
    const conditionValue =
      flowControl.current.aggregateResults[condColName] ??
      flowControl.current.entitySetResults[condColName] ??
      null;

    const result = condModel.condition.evaluateCondition(
      flowControl.current.templateVariables,
      conditionValue,
      mainTuple ?? pageRef.current!.tuples[0]
    );

    condModel.evaluated = true;
    condModel.shouldShow = result.shouldShow;

    printDebugMessage(
      `condition evaluated, key=${condModel.condition.conditionKey || '<inline>'} ` +
        `source=${condColName} shouldShow=${result.shouldShow}`
    );

    if (result.shouldShow) {
      // enqueue dependent requests
      condModel.dependentRequestModels.forEach((rm) => {
        rm.processed = false;
        flowControl.current.requestQueue.upsert(rm);
      });

      // update UI: set conditionHide = false on affected column/related models
      updateConditionedVisibility(condModel, false);
    } else {
      // mark dependents as done (they won't fire)
      condModel.dependentRequestModels.forEach((rm) => {
        rm.processed = true;
      });
      // mark affected models as initialized so they don't block the spinners
      updateConditionedVisibility(condModel, true);
    }
  };

  /**
   * Update conditionHide on column and related models based on condition evaluation.
   */
  const updateConditionedVisibility = (condModel: RecordConditionModel, hide: boolean) => {
    const affectedColumnIndices = new Set<number>();
    const affectedRelatedIndices = new Set<number>();

    condModel.conditionedItems.forEach((item) => {
      if ((item.column || item.inline) && Number.isInteger(item.index)) {
        affectedColumnIndices.add(item.index);
      } else if (item.related && Number.isInteger(item.index)) {
        affectedRelatedIndices.add(item.index);
      }
    });

    printDebugMessage(
      `updateConditionedVisibility hide=${hide} key=${condModel.condition.conditionKey || '<inline>'} ` +
        `colIdxs=[${Array.from(affectedColumnIndices).join(',')}] ` +
        `relIdxs=[${Array.from(affectedRelatedIndices).join(',')}]`
    );
    if (affectedColumnIndices.size > 0) {
      setColumnModels((prevModels: RecordColumnModel[]) =>
        prevModels.map((val, index) => {
          if (!affectedColumnIndices.has(index)) return val;
          const updated: RecordColumnModel = { ...val, conditionHide: hide };
          // when hiding, mark inline related models as initialized so they don't block the spinner
          if (hide && updated.relatedModel) {
            updated.relatedModel = {
              ...updated.relatedModel,
              tableMarkdownContentInitialized: true,
              recordsetState: {
                ...updated.relatedModel.recordsetState,
                isInitialized: true,
                isLoading: false,
              },
            };
          }
          return updated;
        })
      );
    }

    if (affectedRelatedIndices.size > 0) {
      setRelatedModels((prevModels: RecordRelatedModel[]) =>
        prevModels.map((val, index) => {
          if (!affectedRelatedIndices.has(index)) return val;
          const updated: RecordRelatedModel = { ...val, conditionHide: hide };
          // when hiding, mark as initialized so the related section spinner stops
          if (hide) {
            updated.tableMarkdownContentInitialized = true;
            updated.recordsetState = {
              ...updated.recordsetState,
              isInitialized: true,
              isLoading: false,
            };
          }
          return updated;
        })
      );
    }
  };

  // ---------------- log related function --------------------------- //

  const logRecordClientAction = (
    action: LogActions,
    childStackElement?: any,
    extraInfo?: any,
    ref?: any
  ) => {
    const usedRef = ref ? ref : reference;
    LogService.logClientAction(
      {
        action: flowControl.current.getLogAction(action),
        stack: flowControl.current.getLogStack(childStackElement, extraInfo),
      },
      usedRef.defaultLogInfo
    );
  };

  const getRecordLogAction = (actionPath: LogActions, childStackPath?: any) => {
    return flowControl.current.getLogAction(actionPath, childStackPath);
  };

  const getRecordLogStack = (childStackElement?: any, extraInfo?: any) => {
    return flowControl.current.getLogStack(childStackElement, extraInfo);
  };

  // ----------------- utility/misc functions ---------------------------- //

  /**
   * Toggle the empty section
   * @returns
   */
  const toggleShowEmptySections = () => {
    setShowEmptySections((curr) => {
      logRecordClientAction(curr ? LogActions.EMPTY_RELATED_HIDE : LogActions.EMPTY_RELATED_SHOW);
      // TODO test and see if the footer issue still persists
      return !curr;
    });
  };

  const toggleRelatedDisplayMode = (index: number, isInline: boolean) => {
    if (isInline) {
      // NOTE we want to know the current value, that's why we couldn't use the utility function
      setColumnModels((prevModels: RecordColumnModel[]) => {
        return prevModels.map((pm: RecordColumnModel, pmIndex: number) => {
          if (index !== pmIndex || !pm.relatedModel) return pm;

          const isTableDisplay = !pm.relatedModel.isTableDisplay;
          const action = isTableDisplay
            ? LogActions.RELATED_DISPLAY_TABLE
            : LogActions.RELATED_DISPLAY_MARKDOWN;

          // log the action
          LogService.logClientAction(
            {
              action: LogService.getActionString(
                action,
                pm.relatedModel.recordsetProps.logInfo.logStackPath
              ),
              stack: pm.relatedModel.recordsetProps.logInfo.logStack,
            },
            pm.relatedModel.initialReference.defaultLogInfo
          );

          return { ...pm, relatedModel: { ...pm.relatedModel, isTableDisplay } };
        });
      });
    } else {
      // NOTE we want to know the current value, that's why we couldn't use the utility function
      setRelatedModels((prevModels: RecordRelatedModel[]) => {
        return prevModels.map((pm: RecordRelatedModel, pmIndex: number) => {
          if (index !== pmIndex) return pm;
          const isTableDisplay = !pm.isTableDisplay;
          const action = isTableDisplay
            ? LogActions.RELATED_DISPLAY_TABLE
            : LogActions.RELATED_DISPLAY_MARKDOWN;

          // log the action
          LogService.logClientAction(
            {
              action: LogService.getActionString(action, pm.recordsetProps.logInfo.logStackPath),
              stack: pm.recordsetProps.logInfo.logStack,
            },
            pm.initialReference.defaultLogInfo
          );

          return { ...pm, isTableDisplay };
        });
      });
    }
  };

  const providerValue = useMemo(() => {
    return {
      // main entity:
      page,
      recordValues,
      readMainEntity,
      reference,
      initialized,
      citation,
      columnModels,
      showMainSectionSpinner,
      // both main and related entities section:
      showEmptySections,
      toggleShowEmptySections,
      updateRecordPage,
      pauseUpdateRecordPage,
      resumeUpdateRecordPage,
      // log related:
      logRecordClientAction,
      getRecordLogAction,
      getRecordLogStack,
      // related section:
      relatedSectionInitialized,
      relatedModels,
      updateRelatedRecordsetState,
      registerRelatedModel,
      toggleRelatedDisplayMode,
    };
  }, [
    // main entity:
    page,
    recordValues,
    initialized,
    citation,
    columnModels,
    showMainSectionSpinner,
    // mix:
    showEmptySections,
    // related entities:
    relatedSectionInitialized,
    relatedModels,
  ]);

  return <RecordContext.Provider value={providerValue}>{children}</RecordContext.Provider>;
}
