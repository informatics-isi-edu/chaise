import { useCallback, useRef, useState, SetStateAction, Dispatch } from 'react';

type ReadOnlyRefObject<T> = {
  readonly current: T;
};

type UseStateRef = {
  <S>(initialState: S | (() => S)): [S, Dispatch<SetStateAction<S>>, ReadOnlyRefObject<S>];
  <S = undefined>(): [S | undefined, Dispatch<SetStateAction<S | undefined>>, ReadOnlyRefObject<S | undefined>];
};

/**
 * This hook can be used in place of useState when we also want to have a
 * reference to the state variable.
 * This is useful for places that we want to use the state variable outside of
 * React lifecycle and want to ensure using the latest value. For example
 * in async calls that are outside of React (flow-control for example).
 *
 * The reference is updated by the setter itself, so it holds the latest value right away,
 * and might be ahead of the state variable until React re-renders. Use the state variable
 * while rendering, and the reference in callbacks.
 *
 * NOTE: functions passed to the setter are called right away (with the reference value). So
 * - errors that they throw are thrown to the caller (and not during render).
 * - they shouldn't call the same setter, as that update would be lost.
 */
const useStateRef: UseStateRef = <S>(initialState?: S | (() => S)) => {
  const [state, setState] = useState(initialState);
  const ref = useRef(state);

  // must be stable just like React's setter, since setters are used in dependency arrays
  const setStateAndRef = useCallback((value: SetStateAction<S | undefined>) => {
    const next =
      typeof value === 'function'
        ? (value as (prev: S | undefined) => S | undefined)(ref.current)
        : value;
    ref.current = next;
    // wrapped so React stores the value as is, even if the value itself is a function
    setState(() => next);
  }, []);

  return [state, setStateAndRef, ref];
};

export default useStateRef;
