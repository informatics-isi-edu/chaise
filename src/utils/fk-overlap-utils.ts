/**
 * Detecting and resolving conflicts between foreign key inputs that share columns.
 *
 * Two foreign key inputs overlap when they write the same raw column (for example `file.dataset` is used by
 * both the Dataset and the Biosample inputs). Picking or clearing one of them can make another one stale.
 * The planner below decides what should happen to the other inputs before anything is written.
 */

// models
import { RecordeditColumnModel } from '@isrd-isi-edu/chaise/src/models/recordedit';

// services
import $log from '@isrd-isi-edu/chaise/src/services/logger';

// utils
import { isObjectAndNotNull } from '@isrd-isi-edu/chaise/src/utils/type-utils';

/**
 * A foreign key input that shares at least one column with another foreign key input.
 */
export type OverlappingFkInput = {
  /**
   * index of the column model
   */
  index: number;
  /**
   * the ERMrestJS ForeignKeyPseudoColumn
   */
  column: any;
  /**
   * names of the columns of the foreign key (in this table)
   */
  colNames: string[];
  /**
   * column name to the Column object (needed for the RID that form values are keyed by)
   */
  colsByName: { [colName: string]: any };
  /**
   * column name (in this table) to the referenced column name
   */
  refColName: { [colName: string]: string };
  /**
   * keys of the referenced table, as lists of referenced column names
   */
  refKeys: string[][];
};

export type FkOverlapMap = {
  inputs: OverlappingFkInput[];
  /**
   * column model index to the input
   */
  byIndex: { [index: number]: OverlappingFkInput };
};

/**
 * A row that a foreign key input could hold.
 */
export type FkRow = {
  /**
   * the referenced row data (keyed by referenced column names)
   */
  data: any;
  /**
   * the displayed rowname
   */
  display: string;
};

export type FkChange = {
  index: number;
  kind: 'fill' | 'clear';
  /**
   * the displayed value before the change
   */
  before: string;
  /**
   * the displayed value after the change (null for a clear)
   */
  after: string | null;
  /**
   * the new referenced row data (fill)
   */
  row: any | null;
};

export type FkRefusal = {
  reason: 'locked' | 'no-row' | 'conflict';
  /**
   * the input that caused the refusal
   */
  index: number;
};

export type FkChangePlan = {
  /**
   * - none: no other input changes, so the change is applied right away
   * - review: other inputs change, so the user has to proceed or undo
   * - refuse: the change can't be made (see refusal)
   */
  type: 'none' | 'review' | 'refuse';
  sourceIndex: number;
  /**
   * the picked row, or null for a clear
   */
  sourceRow: FkRow | null;
  /**
   * every raw column the plan fixed or emptied (null means empty). apply writes these.
   */
  columns: { [colName: string]: any };
  changes: FkChange[];
  refusal?: FkRefusal;
};

/**
 * Everything the planner needs to read from the form. All the functions are for the form that's being changed.
 */
export type FkPlannerContext = {
  map: FkOverlapMap;
  /**
   * the selection (referenced row data) of an input, or null/empty object
   */
  getSelection: (index: number) => any;
  /**
   * the displayed value of an input
   */
  getDisplay: (index: number) => string;
  isLocked: (index: number) => boolean;
  /**
   * the raw form value of a column
   */
  getRawValue: (colName: string) => any;
  /**
   * look up a row of the input's referenced table.
   * @param index the input
   * @param filters referenced column name to value
   * @param fixed the column values the plan has decided so far (so the domain_filter can see them)
   * @param selections the selections the plan has decided so far (index to row data, null for cleared)
   */
  lookup: (
    index: number,
    filters: { [refColName: string]: any },
    fixed: { [colName: string]: any },
    selections: { [index: number]: any }
  ) => Promise<FkRow | null>;
};

const normalize = (v: any) => (v === undefined || v === null || v === '' ? null : v);

const sameValue = (a: any, b: any) => {
  const na = normalize(a);
  const nb = normalize(b);
  if (na === null || nb === null) return na === nb;
  return String(na) === String(nb);
};

/**
 * whether the given foreign key data (selection) is an actual row
 */
export const isFkRowSelected = (data: any): boolean => isObjectAndNotNull(data) && Object.keys(data).length > 0;

/**
 * Whether input `j` determines input `i`: the columns they share map (through i's foreign key)
 * to columns that contain a key of i's referenced table.
 */
const determines = (j: OverlappingFkInput, i: OverlappingFkInput): boolean => {
  const mapped = j.colNames.filter((c) => i.colNames.includes(c)).map((c) => i.refColName[c]);
  return i.refKeys.some((key) => key.length > 0 && key.every((k) => mapped.includes(k)));
};

/**
 * Find the foreign key inputs that share columns with each other.
 * @param columnModels the column models of the form
 */
export const computeFkOverlapMap = (columnModels: RecordeditColumnModel[]): FkOverlapMap => {
  const candidates: OverlappingFkInput[] = [];
  columnModels.forEach((cm, index) => {
    const column = cm.column;
    if (!column || !column.isForeignKey || !column.foreignKey) return;

    const fk = column.foreignKey;
    const colNames: string[] = [];
    const colsByName: { [colName: string]: any } = {};
    const refColName: { [colName: string]: string } = {};
    fk.colset.columns.forEach((col: any) => {
      colNames.push(col.name);
      colsByName[col.name] = col;
      refColName[col.name] = fk.mapping.get(col).name;
    });

    /**
     * shortest first, so a lookup uses the smallest key the fixed values contain. the order from ermrestjs isn't
     * stable (computing the shortest or display key sorts it), and with a bigger key an inconsistent combination
     * would be reported as a missing row instead of a conflict.
     */
    const refKeys: string[][] = fk.key.table.keys.all()
      .map((key: any) => key.colset.columns.map((c: any) => c.name))
      .sort((a: string[], b: string[]) => a.length - b.length);
    candidates.push({ index, column, colNames, colsByName, refColName, refKeys });
  });

  const inputs = candidates.filter((input) => candidates.some((other) => (
    other.index !== input.index && other.colNames.some((c) => input.colNames.includes(c))
  )));

  const byIndex: { [index: number]: OverlappingFkInput } = {};
  inputs.forEach((input) => { byIndex[input.index] = input; });

  if (inputs.length > 0) {
    $log.debug('fk overlap map:', inputs.map((input) => ({
      input: input.column.displayname.value,
      columns: input.colNames,
      sharesWith: inputs
        .filter((o) => o.index !== input.index && o.colNames.some((c) => input.colNames.includes(c)))
        .map((o) => ({
          input: o.column.displayname.value,
          columns: o.colNames.filter((c) => input.colNames.includes(c)),
          determinesThisOne: determines(o, input)
        }))
    })));
  }

  return { inputs, byIndex };
};

/**
 * Decide what a pick (or a clear) does to the other foreign key inputs. Nothing is written here;
 * the only side effect is looking up rows through `ctx.lookup`.
 *
 * The rules (see 06.poc-plan.md, section 3):
 * - the change fixes column values. a pick fixes the source's columns, a clear empties them (with the clear rule).
 * - every other input that uses a fixed column is checked: it still fits, it's identified (filled from a row looked
 *   up by a key its fixed values contain), it's cleared, or it's empty and fully set (checked by its full key).
 * - identified fills go first, then clears, then fully-set checks. an input is changed at most once.
 * - any refusal refuses the whole change. otherwise, changing any other input needs a review.
 * @param ctx the planner context
 * @param sourceIndex the input that changed
 * @param sourceRow the picked row, or null for a clear
 */
export const planFkChange = async (ctx: FkPlannerContext, sourceIndex: number, sourceRow: FkRow | null): Promise<FkChangePlan> => {
  const { map } = ctx;
  const src = map.byIndex[sourceIndex];

  const fixed: { [colName: string]: any } = {};
  const selections: { [index: number]: any } = {};
  const done = new Set<number>([sourceIndex]);
  const changes: FkChange[] = [];

  const result = (type: FkChangePlan['type'], refusal?: FkRefusal): FkChangePlan => ({
    type, sourceIndex, sourceRow, columns: { ...fixed }, changes, refusal
  });

  const selectionOf = (index: number) => (index in selections ? selections[index] : ctx.getSelection(index));
  const hasSelection = (index: number) => isFkRowSelected(selectionOf(index));
  const valueFromRow = (input: OverlappingFkInput, data: any, colName: string) => (
    isFkRowSelected(data) ? normalize(data[input.refColName[colName]]) : null
  );
  const isFixed = (colName: string) => Object.prototype.hasOwnProperty.call(fixed, colName);

  /**
   * the current value of a column: the fixed value, else a selected input's value, else the raw value.
   */
  const current = (colName: string) => {
    if (isFixed(colName)) return fixed[colName];
    for (const input of map.inputs) {
      if (!input.colNames.includes(colName) || !hasSelection(input.index)) continue;
      const v = valueFromRow(input, selectionOf(input.index), colName);
      if (v !== null) return v;
    }
    return normalize(ctx.getRawValue(colName));
  };

  const fits = (input: OverlappingFkInput) => (
    input.colNames.every((c) => sameValue(valueFromRow(input, selectionOf(input.index), c), current(c)))
  );

  /**
   * the key (referenced column names) that the input's fixed, non-empty values contain
   */
  const identifyingKey = (input: OverlappingFkInput): string[] | null => {
    const mapped = input.colNames.filter((c) => isFixed(c) && fixed[c] !== null).map((c) => input.refColName[c]);
    return input.refKeys.find((key) => key.length > 0 && key.every((k) => mapped.includes(k))) || null;
  };

  const localColFor = (input: OverlappingFkInput, refCol: string) => input.colNames.find((c) => input.refColName[c] === refCol) as string;

  /**
   * the columns the clear rule would empty, or null if it would leave every column non-empty
   */
  const columnsToEmpty = (input: OverlappingFkInput): string[] | null => {
    const toEmpty = input.colNames.filter((c) => {
      if (isFixed(c)) return false;
      const keptByOther = map.inputs.some((other) => (
        other.index !== input.index && other.colNames.includes(c) && hasSelection(other.index) && !determines(other, input)
      ));
      return !keptByOther;
    });
    const leavesAllNonEmpty = input.colNames.every((c) => (toEmpty.includes(c) ? false : current(c) !== null));
    return leavesAllNonEmpty ? null : toEmpty;
  };

  /**
   * fill the input with a row, fixing all its columns. returns false if a value conflicts with a fixed one.
   */
  const fillWith = (input: OverlappingFkInput, row: FkRow): boolean => {
    for (const c of input.colNames) {
      const v = valueFromRow(input, row.data, c);
      if (isFixed(c) && !sameValue(fixed[c], v)) return false;
      fixed[c] = v;
    }
    changes.push({
      index: input.index, kind: 'fill', before: ctx.getDisplay(input.index), after: row.display, row: row.data
    });
    selections[input.index] = row.data;
    return true;
  };

  const lookupBy = (input: OverlappingFkInput, filters: { [refColName: string]: any }) => (
    ctx.lookup(input.index, filters, { ...fixed }, { ...selections })
  );

  // ----------------- the source -----------------
  if (sourceRow) {
    src.colNames.forEach((c) => { fixed[c] = valueFromRow(src, sourceRow.data, c); });
    selections[src.index] = sourceRow.data;
  } else {
    const toEmpty = columnsToEmpty(src);
    // the source of a clear empties all its columns if the rule would keep every one of them
    (toEmpty === null ? src.colNames : toEmpty).forEach((c) => { fixed[c] = null; });
    selections[src.index] = null;
  }

  // ----------------- propagate -----------------
  for (;;) {
    const candidates = map.inputs.filter((input) => !done.has(input.index) && input.colNames.some((c) => isFixed(c)));

    let next: OverlappingFkInput | undefined;
    let step: 'identified' | 'clear' | 'full' | undefined;
    let key: string[] | null = null;

    // 1. identified inputs (selected or empty), if they don't already fit
    for (const input of candidates) {
      if (hasSelection(input.index) && fits(input)) continue;
      key = identifyingKey(input);
      if (key) { next = input; step = 'identified'; break; }
    }
    // 2. selected inputs that no longer fit
    if (!next) {
      next = candidates.find((input) => hasSelection(input.index) && !fits(input));
      if (next) step = 'clear';
    }
    // 3. empty inputs whose columns are all set (the real fk check)
    if (!next) {
      next = candidates.find((input) => !hasSelection(input.index) && input.colNames.every((c) => current(c) !== null));
      if (next) step = 'full';
    }
    if (!next || !step) break;

    const input = next;
    done.add(input.index);

    if (ctx.isLocked(input.index)) {
      return result('refuse', { reason: 'locked', index: input.index });
    }

    if (step === 'identified' && key) {
      const filters: { [refColName: string]: any } = {};
      key.forEach((refCol) => { filters[refCol] = fixed[localColFor(input, refCol)]; });
      const row = await lookupBy(input, filters);
      if (!row) return result('refuse', { reason: 'no-row', index: input.index });
      if (!fillWith(input, row)) return result('refuse', { reason: 'conflict', index: input.index });
      continue;
    }

    if (step === 'clear') {
      const toEmpty = columnsToEmpty(input);
      if (toEmpty === null) {
        // every column would stay set: if that combination exists, it's a fill, otherwise empty them all
        const filters: { [refColName: string]: any } = {};
        input.colNames.forEach((c) => { filters[input.refColName[c]] = current(c); });
        const row = await lookupBy(input, filters);
        if (row) {
          if (!fillWith(input, row)) return result('refuse', { reason: 'conflict', index: input.index });
          continue;
        }
        input.colNames.forEach((c) => { if (!isFixed(c)) fixed[c] = null; });
      } else {
        toEmpty.forEach((c) => { fixed[c] = null; });
      }
      changes.push({
        index: input.index, kind: 'clear', before: ctx.getDisplay(input.index), after: null, row: null
      });
      selections[input.index] = null;
      continue;
    }

    // step === 'full'
    const filters: { [refColName: string]: any } = {};
    input.colNames.forEach((c) => { filters[input.refColName[c]] = current(c); });
    const row = await lookupBy(input, filters);
    if (row) {
      if (!fillWith(input, row)) return result('refuse', { reason: 'conflict', index: input.index });
    } else {
      // the combination doesn't exist: empty the columns that weren't decided, so the inputs that supplied them get checked
      input.colNames.forEach((c) => { if (!isFixed(c)) fixed[c] = null; });
    }
  }

  return result(changes.length === 0 ? 'none' : 'review');
};
