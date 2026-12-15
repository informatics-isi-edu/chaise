import '@isrd-isi-edu/chaise/src/assets/scss/_check-list.scss';
import '@isrd-isi-edu/chaise/src/assets/scss/_scrollbar.scss';

import { useEffect, useMemo, useRef, type JSX } from 'react';

// components
import ClearInputBtn from '@isrd-isi-edu/chaise/src/components/clear-input-btn';
import ChaiseTooltip from '@isrd-isi-edu/chaise/src/components/tooltip';
import EllipsisWrapper from '@isrd-isi-edu/chaise/src/components/ellipsis-wrapper';

/**
 * the summary line and show/hide all buttons only show on lists with at least this many items
 */
const MIN_ITEMS_FOR_SUMMARY = 6;

/**
 * a search box only shows on lists with at least this many items
 */
const MIN_ITEMS_FOR_SEARCH = 10;

export interface ModelChecklistItem {
  id: string;
  label: string;
}

interface ModelChecklistBaseProps {
  /**
   * singular and plural nouns for the items (e.g. 'table', 'tables'), used in the
   * summary line, search placeholder and button tooltips
   */
  itemName: string;
  itemsName: string;
  items: ModelChecklistItem[];
  /**
   * when onFilterTextChange is given, a search box filters the listed items once
   * there are at least MIN_ITEMS_FOR_SEARCH of them. the text is owned by the
   * parent so it survives this list unmounting with the side panel.
   */
  filterText?: string;
  onFilterTextChange?: (filterText: string) => void;
  emptyMessage: string;
  /**
   * added to the container, so each list can get its own height treatment
   */
  className?: string;
}

/**
 * checkboxes: any number of items can be checked
 */
interface ModelChecklistMultipleProps extends ModelChecklistBaseProps {
  selection?: 'multiple';
  checkedIds: Set<string>;
  onToggle: (id: string) => void;
  /**
   * when given, show all / hide all buttons join the summary line. called with only
   * the listed items whose state actually changes, and never with an empty list.
   */
  onSetMany?: (ids: string[], checked: boolean) => void;
}

/**
 * radios: exactly one item is selected, and there's no summary line
 */
interface ModelChecklistSingleProps extends ModelChecklistBaseProps {
  selection: 'single';
  selectedId: string;
  onSelect: (id: string) => void;
  /**
   * id of the element that names the radio group
   */
  labelId?: string;
}

type ModelChecklistProps = ModelChecklistMultipleProps | ModelChecklistSingleProps;

interface ModelChecklistRowProps {
  item: ModelChecklistItem;
  type: 'checkbox' | 'radio';
  checked: boolean;
  onToggle: (id: string) => void;
}

/*
 * radios keep the chaise-checkbox class, so they get the same row and box styles (app.scss draws
 * the round shape). they don't share a name: arrow keys would then select as they move, and each
 * selection switches the scope, relayouts and adds a history entry. so each is a tab stop, like
 * the checkboxes.
 */
const ModelChecklistRow = ({ item, type, checked, onToggle }: ModelChecklistRowProps): JSX.Element => {
  const labelRef = useRef<HTMLLabelElement>(null);

  return (
    <li className='chaise-checkbox ellipsis-text'>
      <input type={type} checked={checked} onChange={() => onToggle(item.id)} />
      <EllipsisWrapper tooltip={item.label} elementRef={labelRef} placement='right'>
        <label ref={labelRef}>{item.label}</label>
      </EllipsisWrapper>
    </li>
  );
};

/**
 * flat list of checkboxes (the schema and table visibility controls) or radios (the
 * model scope). reuses chaise's existing checkbox list styling and ellipsis +
 * tooltip pattern (see faceting/facet-check-list.tsx) rather than a new
 * dependency. the search box, summary line and show/hide buttons follow the
 * viewer's annotation list.
 */
const ModelChecklist = (props: ModelChecklistProps): JSX.Element => {
  const { itemName, itemsName, items, filterText = '', onFilterTextChange, emptyMessage, className } = props;
  const isSingle = props.selection === 'single';
  const checkedIds = props.selection === 'single' ? undefined : props.checkedIds;
  const selectedId = props.selection === 'single' ? props.selectedId : undefined;
  const onSetMany = props.selection === 'single' ? undefined : props.onSetMany;
  const onToggle = props.selection === 'single' ? props.onSelect : props.onToggle;
  const isChecked = (id: string) => (checkedIds ? checkedIds.has(id) : id === selectedId);

  const listRef = useRef<HTMLUListElement>(null);

  // kept while there's text, so a filter can't apply with no visible box
  const showSearch = !!onFilterTextChange && (items.length >= MIN_ITEMS_FOR_SEARCH || filterText !== '');
  const showSummary = !isSingle && (showSearch || items.length >= MIN_ITEMS_FOR_SUMMARY);

  const listedItems = useMemo(() => {
    const term = filterText.trim().toLowerCase();
    if (!term) return items;
    return items.filter((item) => item.label.toLowerCase().includes(term));
  }, [items, filterText]);

  const checkedCount = useMemo(
    () => (checkedIds ? items.filter((item) => checkedIds.has(item.id)).length : 0),
    [items, checkedIds]
  );

  const listedCheckedCount = useMemo(
    () => (checkedIds ? listedItems.filter((item) => checkedIds.has(item.id)).length : 0),
    [listedItems, checkedIds]
  );

  /*
   * radios: bring the selection into view when the list mounts (the side panel opens) or the
   * selection changes from outside, e.g. the back button. scrolls the list only, not the page.
   */
  useEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector('input:checked')?.closest('li');
    if (!isSingle || !list || !row) return;
    const rowTop = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    const rowBottom = rowTop + row.getBoundingClientRect().height;
    if (rowTop < list.scrollTop || rowBottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = rowTop - (list.clientHeight - (rowBottom - rowTop)) / 2;
    }
  }, [isSingle, selectedId]);

  /**
   * show or hide every listed item that would change. a click that changes nothing
   * must not reach the parent: a new but equal set would still trigger a relayout.
   */
  const setListed = (checked: boolean) => {
    if (!onSetMany) return;
    const ids = listedItems.filter((item) => isChecked(item.id) !== checked).map((item) => item.id);
    if (ids.length > 0) onSetMany(ids, checked);
  };

  // same wording as the viewer's annotation list; without a search, every item is listed
  const singular = listedCheckedCount === 1;
  const displayedTooltip = [
    `${listedCheckedCount} ${singular ? itemName : itemsName} `,
    showSearch ? 'in the search list ' : '',
    showSearch && checkedCount !== listedCheckedCount ? `(${checkedCount} total) ` : '',
    `${singular ? 'is' : 'are'} displayed in the diagram.`,
  ].join('');

  const renderSummary = () => (
    <div className='model-checklist-summary'>
      <span className='model-checklist-summary-text'>
        <span>{showSearch ? `Found ${listedItems.length} of ${items.length} ` : `Found ${items.length} `}</span>
        <ChaiseTooltip placement='right' tooltip={<span>{displayedTooltip}</span>}>
          <span className='chaise-icon-for-tooltip'>({listedCheckedCount} Displayed)</span>
        </ChaiseTooltip>
      </span>
      {onSetMany && (
        <div className='chaise-btn-group'>
          <ChaiseTooltip tooltip={`Show all listed ${itemsName}`} placement='bottom'>
            <button
              type='button'
              className='model-checklist-show-all chaise-btn chaise-btn-secondary'
              onClick={() => setListed(true)}
              disabled={listedItems.length === 0}
            >
              <span className='fa-solid fa-eye' />
            </button>
          </ChaiseTooltip>
          <ChaiseTooltip tooltip={`Hide all listed ${itemsName}`} placement='bottom'>
            <button
              type='button'
              className='model-checklist-hide-all chaise-btn chaise-btn-secondary'
              onClick={() => setListed(false)}
              disabled={listedItems.length === 0}
            >
              <span className='fa-solid fa-eye-slash' />
            </button>
          </ChaiseTooltip>
        </div>
      )}
    </div>
  );

  const renderList = () => {
    if (listedItems.length === 0) {
      return <div className='model-checklist-empty'>No {itemsName} match &ldquo;{filterText}&rdquo;.</div>;
    }
    const list = (
      <ul ref={listRef} className='chaise-list-container model-checklist chaise-scrollbar-y'>
        {listedItems.map((item) => (
          <ModelChecklistRow
            key={item.id}
            item={item}
            type={isSingle ? 'radio' : 'checkbox'}
            checked={isChecked(item.id)}
            onToggle={onToggle}
          />
        ))}
      </ul>
    );
    // the group wraps the list, so the ul keeps its list semantics
    if (props.selection === 'single') {
      return <div role='radiogroup' aria-labelledby={props.labelId}>{list}</div>;
    }
    return list;
  };

  return (
    <div className={`model-checklist-container${className ? ` ${className}` : ''}`}>
      {/* same markup as the viewer's annotation search, which also filters as you type */}
      {showSearch && onFilterTextChange && (
        <div className='model-checklist-search chaise-search-box chaise-input-group'>
          <div className='chaise-input-control has-feedback'>
            <input
              type='text'
              placeholder={`Search ${itemsName}`}
              value={filterText}
              onChange={(event) => onFilterTextChange(event.target.value)}
            />
            <ClearInputBtn
              btnClassName='remove-search-btn'
              clickCallback={() => onFilterTextChange('')}
              show={!!filterText}
            />
          </div>
          <div className='chaise-input-group-append'>
            <ChaiseTooltip placement='bottom-start' tooltip={`Search any keyword to filter ${itemsName}`}>
              <button type='button' className='chaise-search-btn chaise-btn chaise-btn-primary'>
                <span className='chaise-btn-icon fa-solid fa-magnifying-glass' />
              </button>
            </ChaiseTooltip>
          </div>
        </div>
      )}
      {items.length === 0 ? (
        <div className='model-checklist-empty'>{emptyMessage}</div>
      ) : (
        <>
          {showSummary && renderSummary()}
          {renderList()}
        </>
      )}
    </div>
  );
};

export default ModelChecklist;
