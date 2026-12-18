import { useContext } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import {
  FkChangeContext,
  type FkChangeState,
} from '@isrd-isi-edu/chaise/src/providers/fk-change';

/**
 * used when there's no FkChangeProvider (for example outside the fullscreen recordedit layout),
 * so foreign key inputs fall back to their default behavior.
 */
const EMPTY_FK_CHANGE_STORE = createStore<FkChangeState>(() => ({
  overlapIndexes: {},
  pending: null,
  resolving: false,
  requestFkChange: () => { /* no provider */ },
  proceed: () => { /* no provider */ },
  undo: () => { /* no provider */ },
}));

/**
 * useFkChangeStore hook to be used for accessing the foreign key change store (see FkChangeProvider).
 *
 * Components re-render only when their selected slice changes:
 *
 *   const pending = useFkChangeStore((state) => state.pending);
 *
 * Unlike most store hooks, this one doesn't throw without a provider. It reads an empty store instead,
 * where no input overlaps, so callers keep the default foreign key behavior.
 */
function useFkChangeStore<T>(selector: (state: FkChangeState) => T): T {
  const store = useContext(FkChangeContext);
  return useStore(store || EMPTY_FK_CHANGE_STORE, selector);
}

export default useFkChangeStore;
