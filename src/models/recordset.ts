// components
import { TitleProps } from '@isrd-isi-edu/chaise/src/components/title';

// models
import { Displayname } from '@isrd-isi-edu/chaise/src/models/displayname'
import { RangeOption } from '@isrd-isi-edu/chaise/src/models/range-picker'
import { FlowControlQueueInfo } from '@isrd-isi-edu/chaise/src/models/flow-control';
import { LogObjectType } from '@isrd-isi-edu/chaise/src/models/log';

// utils
import { SavedQuery } from '@isrd-isi-edu/chaise/src/utils/config-utils';

export type RecordsetProviderGetDisabledTuples = (
  page: any, pageLimit: number, logStack: any,
  logStackPath: string, requestCauses?: any, reloadStartTime?: any
) => Promise<{ page: any, disabledRows?: DisabledRow[] }>;

export type RecordsetProviderOnSelectedRowsChanged = (selectedRows: SelectedRow[]) => boolean | string


export type RecordsetProps = {
  initialReference: any,
  config: RecordsetConfig,
  logInfo: {
    logObject?: LogObjectType,
    logStack: any,
    logStackPath: string,
    logAppMode?: string
  },
  savedQueryConfig?: SavedQuery,
  initialPageLimit?: number,
  getFavorites?: Function,
  getDisabledTuples?: RecordsetProviderGetDisabledTuples,
  initialSelectedRows?: SelectedRow[],
  onSelectedRowsChanged?: RecordsetProviderOnSelectedRowsChanged,
  onFavoritesChanged?: Function,
  parentReference?: any,
  parentTuple?: any,
  /**
   * The parent container that recordset will be part of
   * (used for scrollbar logic)
   */
  parentContainer?: HTMLElement,
  /**
   * The sticky area of the parent container
   * (used for scrollbar logic)
   */
  parentStickyArea?: HTMLElement,
  /**
   * the callback that will be called when the state of facet panel changed.
   * Currently used in recordset-modal to ensure the modal title's left-panel
   * is also closed with the panel
   */
  onFacetPanelOpenChanged?: (newState: boolean) => void,

  /**
   * The context of the page (the breadcrumb titles displayed above the facet popup).
   *
   * used by the facet popups to summarize how many level deep we are.
   */
  uiContextTitles?: TitleProps[]
};

export enum RecordsetSelectMode {
  NO_SELECT,
  SINGLE_SELECT,
  MULTI_SELECT
}

export enum RecordsetDisplayMode {
  FULLSCREEN = 'fullscreen',
  TABLE = 'table',
  // the table of records shown in recordedit after creating or editing multiple records
  RESULTSET = 'resultset',
  RELATED = 'related',
  INLINE = 'related/inline',
  POPUP = 'popup',
  FACET_POPUP = 'popup/facet',
  FK_POPUP = 'popup/foreignkey',
  FK_POPUP_BULK_CREATE = 'popup/foreignkey/bulk',
  FK_POPUP_CREATE = 'popup/foreignkey/create',
  FK_POPUP_EDIT = 'popup/foreignkey/edit',
  PURE_BINARY_POPUP_ADD = 'popup/purebinary/add',
  PURE_BINARY_POPUP_UNLINK = 'popup/purebinary/unlink',
  SAVED_QUERY_POPUP = 'popup/savedquery',
  VIEWER_CHANNEL_SELECTOR_POPUP = 'popup/viewer/channel'
}

export type RecordsetConfig = {
  viewable: boolean,
  editable: boolean,
  deletable: boolean,
  sortable: boolean,
  selectMode: RecordsetSelectMode,
  /**
   * completely disable the faceting feature.
   * if this is set to true, then we won't even show the facet chiclets
   */
  disableFaceting: boolean,
  displayMode: RecordsetDisplayMode,
  /**
   * used in record page to figure out where the edit/delete request is fired from
   */
  containerDetails?: {
    isInline: boolean,
    index: number
  },
  /**
   * limit the number of displayed records in the table (and trigger show more/less logic)
   * used in recordedit resultset-table
   */
  maxDisplayedRows?: number,

  /**
   * indicates how deep are we in the faceting feature.
   * - 1 would be when we're showing a recordset page with facet (or a link/unlink popup with facet).
   * - 2 is when you open the facet popup from the page or component with facetDepthLevel=1
   * - 3 is when you open the facet popup from the page or component with disableFaceting=2
   * - and so on.
   *
   * default: 1
   */
  facetDepthLevel?: number,

  // TODO enable favorites
  // enableFavorites: boolean
}

export type SortColumn = {
  column: string,
  descending?: boolean
}

export type FacetCheckBoxRow = {
  uniqueId?: string | null,
  displayname: Displayname,
  selected?: boolean,
  isNotNull?: boolean,
  tuple?: any,
  isFavorite?: boolean,
  metaData?: {
    min: RangeOption,
    minExclusive: boolean,
    max: RangeOption,
    maxExclusive: boolean
  }
}

export type FacetModel = {
  initialized: boolean,
  isOpen: boolean,
  isLoading: boolean,
  noConstraints: boolean,
  facetHasTimeoutError: boolean,
  // if the stable key is greater than length 1, the favorites won't be supported for now
  // TODO: support this for composite stable keys
  enableFavorites: boolean,
  parentLogStackPath: string
};

export type FacetRequestModel = {
  // some facets require extra step to process preselected filters
  preProcessed: boolean,
  // whether the preprocessing failed with a timeout, so it should be done again on retry
  preProcessFailed?: boolean,
  processed: boolean,
  // TODO why??
  // appliedFilters: [],
  registered: boolean,
  processFacet: (reloadCauses: string[], reloadStartTime: number) => Promise<boolean>,
  preProcessFacet: () => Promise<boolean>,
  getAppliedFilters: () => FacetCheckBoxRow[],
  removeAppliedFilters: () => void,
  reloadCauses: string[], // why the reload request is being sent to the server (might be empty)
  reloadStartTime: number, //when the facet became dirty
  // TODO log stuff
  // I could capture the whole logStack,
  // but only did logStackNode so I can call the recordTableUtils.getLogStack with it.
  logStackNode: any
}

/**
 * The selected row in recordset
 * NOTE while we could just use "tuple" type, in case of
 * faceting we don't necessarily have the "tuple" object and
 * therefore we're creating this object ourselves.
 */
export type SelectedRow = {
  displayname: Displayname;
  uniqueId: string | null;
  data?: any; // TODO
  tupleReference?: any; // TODO
  /**
   * the tuple object
   * NOTE: this type was originally added for faceting,
   * where we don't necessarily have the tuple object.
   * But I realized that for the viewer channel selector, I need 
   * to pass the tuple object so I can properly check the permissions for each channel and decide whether to disable them or not.
   */
  tuple?: any; // TODO
  // the following can be added for plot app and might require change:
  // cannotBeRemoved?: boolean;
}

export enum DisabledRowType {
  ASSOCIATED= 'associated', // a row that is already associated
  SELECTED= 'selected' // a row that is already selected in another recordedit form
}

export type DisabledRow = {
  disabledType?: DisabledRowType;
  tuple: any;
}

export interface RecordsetRequestModel {
  activeListModel: any;       // ERMrestJS ActiveListRequest — can't type further without ERMrestJS imports
  processed: boolean;
  priority: number;
  reloadCauses: string[];
  reloadStartTime: number;
  logStackNode: any;          // ERMrestJS log stack node — same limitation
}

export type RecordsetProviderAddUpdateCauses = (
  /**
   * an array of strings that will be logged with the request
   */
  causes: any[],
  /**
   * manually change the dirtyResult flag
   */
  setDirtyResult?: boolean,
  /**
   * send a queue object so both recordset and other flow-control use the same queue.
   */
  queue?: FlowControlQueueInfo,
  /**
   * force the isLoading state to show the spinner right away
   */
  forceIsLoading?: boolean
) => void;

export type RecordsetProviderUpdateMainEntity = (
  updatePageCB: Function, notTerminal?: boolean, dontFetchSecondary?: boolean, cb?: Function
) => void;

export type RecordsetProviderFetchSecondaryRequests = (
  updatePageCB: Function, hideSpinner?: boolean
) => void;


export type FacetOrderProps = {
  isFacetOrderModified: boolean,
  hasStoredFacetOrder: boolean,
  isStoredFacetOrderApplied: boolean,
  storeFacetOrder: () => void,
  applyDefaultOrder: () => void,
  applyStoredOrder: () => void
}
