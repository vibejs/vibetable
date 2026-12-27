import { getCurrentScope, onScopeDispose, toValue, unref, watch } from '@usevibejs/ui';
import type { MaybeRef, MaybeRefOrGetter } from '@usevibejs/ui';
import { constructTable } from '@tanstack/table-core';
import type { RowData, Table, TableFeatures, TableOptions, TableState } from '@tanstack/table-core';
import { vibeReactivity } from './reactivity.ts';

/** Each controlled slice can independently be a ref, computed value, or getter. */
export type ReactiveTableState<TFeatures extends TableFeatures> = {
  readonly [K in keyof TableState<TFeatures>]?: MaybeRefOrGetter<TableState<TFeatures>[K]>;
};

type StaticOption = 'features' | 'atoms' | 'initialState';
type SourceOption = 'data' | 'columns' | 'state';

/** Callbacks remain callbacks. Use a whole-options getter for reactive scalar options. */
export type UseTableOptions<TFeatures extends TableFeatures, TData extends RowData> = {
  readonly [K in keyof Omit<TableOptions<TFeatures, TData>, StaticOption | SourceOption>]: MaybeRef<
    TableOptions<TFeatures, TData>[K]
  >;
} & Pick<TableOptions<TFeatures, TData>, StaticOption> & {
    readonly data: MaybeRefOrGetter<ReadonlyArray<TData>>;
    readonly columns: MaybeRefOrGetter<TableOptions<TFeatures, TData>['columns']>;
    readonly state?: MaybeRefOrGetter<ReactiveTableState<TFeatures>>;
  };

function resolveOptions<TFeatures extends TableFeatures, TData extends RowData>(
  source: MaybeRefOrGetter<UseTableOptions<TFeatures, TData>>,
): TableOptions<TFeatures, TData> {
  const options = toValue(source);
  const resolved = Object.fromEntries(
    Object.entries(options).map(([key, value]) => [key, unref(value)]),
  );
  resolved.data = toValue(options.data);
  resolved.columns = toValue(options.columns);
  const state = options.state === undefined ? undefined : toValue(options.state);
  resolved.state =
    state === undefined
      ? undefined
      : Object.fromEntries(Object.entries(state).map(([key, value]) => [key, toValue(value)]));
  // A fresh map prevents Core's external-atom wrappers from mutating caller-owned configuration.
  resolved.atoms = options.atoms === undefined ? undefined : { ...options.atoms };
  return resolved as TableOptions<TFeatures, TData>;
}

/** Without getRowId the id of a row is its index, so new data puts a selection on another row. */
function selectsByIndex(options: {
  readonly features: TableFeatures;
  readonly enableRowSelection?: unknown;
  readonly getRowId?: unknown;
}): boolean {
  return (
    !!options.features.rowSelectionFeature &&
    options.enableRowSelection !== false &&
    !options.getRowId
  );
}

/**
 * Constructs one stable headless table, owned by the current component/effect scope.
 * Read table/row/column methods inside templates, computed values, or watchers to track them.
 * Data and columns use reference replacement, following TanStack's memoization contract.
 */
export function useTable<TFeatures extends TableFeatures, TData extends RowData>(
  options: MaybeRefOrGetter<UseTableOptions<TFeatures, TData>>,
): Table<TFeatures, TData> {
  if (!getCurrentScope()?.active)
    throw new Error('useTable() requires an active component or effect scope.');
  const reactivity = vibeReactivity();
  try {
    let warned = false;
    const checkRowId = (next: TableOptions<TFeatures, TData>) => {
      if (warned || !selectsByIndex(next)) return;
      warned = true;
      console.warn(
        'useTable(): rows can be selected, but they have no id. Their index is used instead, so new data puts a selection on other rows. Set getRowId, such as (row) => row.id, or enableRowSelection: false.',
      );
    };
    const initial = resolveOptions(options);
    checkRowId(initial);
    const table = constructTable({
      ...initial,
      features: { ...initial.features, coreReactivityFeature: reactivity },
    });
    onScopeDispose(() => reactivity.unmount?.());
    // Watch's callback runs untracked; Core reads cannot become option-source dependencies.
    watch(
      () => resolveOptions(options),
      (next) => {
        checkRowId(next);
        table.setOptions(next);
      },
      { flush: 'sync' },
    );
    return table;
  } catch (error) {
    reactivity.unmount?.();
    throw error;
  }
}
