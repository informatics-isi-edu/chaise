// hooks
import { createContext, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import { createStore, type StoreApi } from 'zustand/vanilla';
import useAlert from '@isrd-isi-edu/chaise/src/hooks/alerts';
import useRecordedit from '@isrd-isi-edu/chaise/src/hooks/recordedit';

// models
import { RecordeditColumnModel } from '@isrd-isi-edu/chaise/src/models/recordedit';
import { LogActions } from '@isrd-isi-edu/chaise/src/models/log';
import { SelectedRow } from '@isrd-isi-edu/chaise/src/models/recordset';

// providers
import { ChaiseAlertType } from '@isrd-isi-edu/chaise/src/providers/alerts';

// services
import $log from '@isrd-isi-edu/chaise/src/services/logger';

// utils
import {
  computeFkOverlapMap, FkChangePlan, FkOverlapMap, FkPlannerContext, FkRow, planFkChange
} from '@isrd-isi-edu/chaise/src/utils/fk-overlap-utils';
import { createForeignKeyReference } from '@isrd-isi-edu/chaise/src/utils/recordedit-utils';

/**
 * A change that changes other inputs (needs the user's review before it's applied), or a refused change.
 */
export type FkPendingChange = {
  formNumber: number;
  plan: FkChangePlan;
  /**
   * the displayed value of the source input before the change
   */
  sourceBefore: string;
};

/**
 * State for resolving picks and clears of foreign key inputs that share columns with other foreign key inputs.
 */
export type FkChangeState = {
  /**
   * the column model indexes of the foreign key inputs that share columns with another foreign key input
   */
  overlapIndexes: { [columnModelIndex: number]: boolean };
  /**
   * the change waiting for the user's review (plan.type is review), or the refused change waiting to be dismissed
   * (plan.type is refuse). the form is locked while it's set.
   */
  pending: FkPendingChange | null;
  /**
   * whether a change is being resolved (rows are being looked up)
   */
  resolving: boolean;
  /**
   * ask to pick a row (or clear, when selectedRow is null) in an overlapping foreign key input.
   * the store decides what happens to the other inputs and writes the values.
   */
  requestFkChange: (formNumber: number, columnModelIndex: number, selectedRow: SelectedRow | null) => void;
  /**
   * apply the pending change (only for a review)
   */
  proceed: () => void;
  /**
   * drop the pending change. nothing was written, so there's nothing to revert.
   */
  undo: () => void;
};

/**
 * What the store needs from recordedit and react-hook-form. The provider refreshes it on every render,
 * so the store's actions (which have stable identities) always read the latest values.
 */
type FkChangeDeps = {
  columnModels: RecordeditColumnModel[];
  reference: any;
  foreignKeyData: any;
  canUpdateValues: { [key: string]: boolean };
  waitingForForeignKeyData: boolean;
  getRecordeditLogAction: (actionPath: LogActions | true, childStackPath?: any) => string;
  getRecordeditLogStack: (childStackElement?: any, extraInfo?: any) => any;
  getValues: (name?: any) => any;
  setValue: (name: string, value: any, options?: any) => void;
  addAlert: (message: string, type: ChaiseAlertType) => void;
  overlapMap: FkOverlapMap;
};

type FkChangeStore = StoreApi<FkChangeState>;

const inputName = (deps: FkChangeDeps, formNumber: number, index: number) => `c_${formNumber}-${deps.columnModels[index].column.RID}`;
const rawName = (formNumber: number, col: any) => `c_${formNumber}-${col.RID}`;
const columnByName = (deps: FkChangeDeps, colName: string) => (
  deps.overlapMap.inputs.map((i) => i.colsByName[colName]).find((c) => !!c)
);

/**
 * Creates the store for one recordedit instance (zustand scoped-store pattern).
 * @param depsRef the latest recordedit and react-hook-form values, refreshed by the provider
 */
const createFkChangeStore = (depsRef: { current: FkChangeDeps }): FkChangeStore => {
  const plannerContext = (deps: FkChangeDeps, formNumber: number): FkPlannerContext => ({
    map: deps.overlapMap,
    getSelection: (index) => deps.foreignKeyData.current[inputName(deps, formNumber, index)],
    getDisplay: (index) => deps.getValues(inputName(deps, formNumber, index)) || '',
    isLocked: (index) => {
      const name = inputName(deps, formNumber, index);
      return deps.columnModels[index].isDisabled || (!!deps.canUpdateValues && deps.canUpdateValues[name] === false);
    },
    getRawValue: (colName) => {
      const col = columnByName(deps, colName);
      return col ? deps.getValues(rawName(formNumber, col)) : null;
    },
    lookup: async (index, filters, fixed, selections) => {
      const column = deps.overlapMap.byIndex[index].column;

      // let the domain_filter of the looked-up input see the values decided so far
      const values = { ...deps.getValues() };
      Object.keys(fixed).forEach((colName) => {
        const col = columnByName(deps, colName);
        if (col) values[rawName(formNumber, col)] = fixed[colName] === null ? '' : fixed[colName];
      });
      const linkedData = { ...deps.foreignKeyData.current };
      Object.keys(selections).forEach((i) => {
        linkedData[inputName(deps, formNumber, Number(i))] = selections[Number(i)] || {};
      });

      const facets = Object.keys(filters).map((refCol) => ({ source: refCol, choices: [filters[refCol]], hidden: true }));
      const ref = createForeignKeyReference(column, deps.reference, formNumber, { current: linkedData }, () => values).addFacets(facets);

      const cm = deps.columnModels[index];
      const logObj = {
        action: deps.getRecordeditLogAction(LogActions.FOREIGN_KEY_PRESELECT, cm.logStackPathChild),
        stack: deps.getRecordeditLogStack(cm.logStackNode)
      };
      const page = await ref.contextualize.compactSelectForeignKey.read(1, logObj, false, true);
      if (!page.tuples || page.tuples.length === 0) return null;
      return { data: page.tuples[0].data, display: page.tuples[0].displayname.value };
    }
  });

  /**
   * write the plan to the form: raw values, foreignKeyData and displayed values.
   */
  const applyPlan = (deps: FkChangeDeps, formNumber: number, plan: FkChangePlan) => {
    Object.keys(plan.columns).forEach((colName) => {
      const col = columnByName(deps, colName);
      if (!col) return;
      const v = plan.columns[colName];
      deps.setValue(rawName(formNumber, col), v === null ? '' : v);
    });

    const sourceName = inputName(deps, formNumber, plan.sourceIndex);
    deps.foreignKeyData.current[sourceName] = plan.sourceRow ? plan.sourceRow.data : {};
    deps.setValue(sourceName, plan.sourceRow ? plan.sourceRow.display : '', { shouldValidate: true });

    plan.changes.forEach((change) => {
      const name = inputName(deps, formNumber, change.index);
      if (change.kind === 'fill') {
        deps.foreignKeyData.current[name] = change.row;
        deps.setValue(name, change.after || '', { shouldValidate: true });
      } else {
        deps.foreignKeyData.current[name] = {};
        deps.setValue(name, '', { shouldValidate: true });
      }
    });
  };

  return createStore<FkChangeState>((set, get) => ({
    overlapIndexes: {},
    pending: null,
    resolving: false,

    requestFkChange: (formNumber, columnModelIndex, selectedRow) => {
      /**
       * - the form is blocked while a change is resolving or waiting for review
       * - prefilled and default rows are still loading, so the change can't be worked out yet
       *   (the inputs show a spinner meanwhile, this is just a safety net)
       */
      if (get().resolving || get().pending || depsRef.current.waitingForForeignKeyData) return;
      set({ resolving: true });

      const deps = depsRef.current;
      const sourceRow: FkRow | null = selectedRow ? { data: selectedRow.data, display: selectedRow.displayname.value || '' } : null;
      const sourceBefore = deps.getValues(inputName(deps, formNumber, columnModelIndex)) || '';

      planFkChange(plannerContext(deps, formNumber), columnModelIndex, sourceRow).then((plan) => {
        $log.debug('fk change plan:', plan);
        // nothing else changes, so there's nothing to review
        if (plan.type === 'none') {
          applyPlan(depsRef.current, formNumber, plan);
          set({ resolving: false });
          return;
        }
        set({ resolving: false, pending: { formNumber, plan, sourceBefore } });
      }).catch((err: any) => {
        $log.error(err);
        deps.addAlert('Unable to apply this change.', ChaiseAlertType.ERROR);
        set({ resolving: false });
      });
    },

    proceed: () => {
      const pending = get().pending;
      if (!pending || pending.plan.type !== 'review') return;
      applyPlan(depsRef.current, pending.formNumber, pending.plan);
      set({ pending: null });
    },

    undo: () => set({ pending: null })
  }));
};

/**
 * The context distributes the store reference (stable), not the state values,
 * so the provider never re-renders consumers when the state changes. Access it
 * through the useFkChangeStore hook, not directly.
 */
export const FkChangeContext = createContext<FkChangeStore | null>(null);

/**
 * Provides the foreign key change store to one recordedit instance.
 * Must be inside both the RecordeditProvider and the react-hook-form FormProvider.
 */
export default function FkChangeProvider({ children }: { children: ReactNode }): JSX.Element {
  const {
    columnModels, reference, foreignKeyData, canUpdateValues, waitingForForeignKeyData,
    getRecordeditLogAction, getRecordeditLogStack
  } = useRecordedit();
  const { getValues, setValue } = useFormContext();
  const { addAlert } = useAlert();

  const overlapMap = useMemo(() => computeFkOverlapMap(columnModels), [columnModels]);

  const depsRef = useRef<FkChangeDeps>({
    columnModels, reference, foreignKeyData, canUpdateValues, waitingForForeignKeyData,
    getRecordeditLogAction, getRecordeditLogStack, getValues, setValue, addAlert, overlapMap
  });
  depsRef.current = {
    columnModels, reference, foreignKeyData, canUpdateValues, waitingForForeignKeyData,
    getRecordeditLogAction, getRecordeditLogStack, getValues, setValue, addAlert, overlapMap
  };

  // lazy initializer: the store is created once per recordedit instance and never replaced
  const [store] = useState(() => createFkChangeStore(depsRef));

  useEffect(() => {
    const overlapIndexes: { [columnModelIndex: number]: boolean } = {};
    overlapMap.inputs.forEach((input) => { overlapIndexes[input.index] = true; });
    store.setState({ overlapIndexes });
  }, [overlapMap]);

  return <FkChangeContext.Provider value={store}>{children}</FkChangeContext.Provider>;
}
