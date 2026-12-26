import type { UserProgressState } from '../types';

export const MAX_HISTORY_STEPS = 50;

export interface ProgressSnapshot {
  checkedIds: number[];
  ownedFolkloreIds: number[];
  alarmNodeKeys: string[];
  sharedItemCredit: Record<string, 'MIN' | 'BTN'>;
}

export interface HistoryEntry {
  snapshot: ProgressSnapshot;
  label: string;
}

export interface ProgressHistoryState {
  present: UserProgressState;
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export type ProgressHistoryAction =
  | {
      type: 'COMMIT';
      label: string;
      updater: (prev: UserProgressState) => UserProgressState;
    }
  | {
      type: 'UPDATE_SILENT';
      updater: (prev: UserProgressState) => UserProgressState;
    }
  | { type: 'UNDO' }
  | { type: 'REDO' };

export function extractSnapshot(state: UserProgressState): ProgressSnapshot {
  return {
    checkedIds: [...state.checkedIds],
    ownedFolkloreIds: [...state.ownedFolkloreIds],
    alarmNodeKeys: [...state.alarmNodeKeys],
    sharedItemCredit: { ...(state.sharedItemCredit ?? {}) },
  };
}

export function applySnapshot(current: UserProgressState, snapshot: ProgressSnapshot): UserProgressState {
  return {
    ...current,
    checkedIds: [...snapshot.checkedIds],
    ownedFolkloreIds: [...snapshot.ownedFolkloreIds],
    alarmNodeKeys: [...snapshot.alarmNodeKeys],
    sharedItemCredit: { ...snapshot.sharedItemCredit },
    updatedAt: new Date().toISOString(),
  };
}

function sameNumberSet(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  for (const val of b) {
    if (!setA.has(val)) return false;
  }
  return true;
}

function sameStringSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  for (const val of b) {
    if (!setA.has(val)) return false;
  }
  return true;
}

function sameCreditMap(a: Record<string, 'MIN' | 'BTN'>, b: Record<string, 'MIN' | 'BTN'>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

export function snapshotsEqual(a: ProgressSnapshot, b: ProgressSnapshot): boolean {
  return (
    sameNumberSet(a.checkedIds, b.checkedIds) &&
    sameNumberSet(a.ownedFolkloreIds, b.ownedFolkloreIds) &&
    sameStringSet(a.alarmNodeKeys, b.alarmNodeKeys) &&
    sameCreditMap(a.sharedItemCredit, b.sharedItemCredit)
  );
}

export function createInitialHistoryState(initial: UserProgressState): ProgressHistoryState {
  return {
    present: initial,
    past: [],
    future: [],
  };
}

function pushCapped(stack: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const next = [...stack, entry];
  return next.length > MAX_HISTORY_STEPS ? next.slice(next.length - MAX_HISTORY_STEPS) : next;
}

export function progressHistoryReducer(
  state: ProgressHistoryState,
  action: ProgressHistoryAction
): ProgressHistoryState {
  switch (action.type) {
    case 'COMMIT': {
      const nextPresent = action.updater(state.present);
      const prevSnap = extractSnapshot(state.present);
      const nextSnap = extractSnapshot(nextPresent);
      if (snapshotsEqual(prevSnap, nextSnap)) {
        return nextPresent === state.present ? state : { ...state, present: nextPresent };
      }
      return {
        present: nextPresent,
        past: pushCapped(state.past, { snapshot: prevSnap, label: action.label }),
        future: [],
      };
    }

    case 'UPDATE_SILENT': {
      const nextPresent = action.updater(state.present);
      return nextPresent === state.present ? state : { ...state, present: nextPresent };
    }

    case 'UNDO': {
      if (state.past.length === 0) return state;
      const entry = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const currentSnap = extractSnapshot(state.present);
      return {
        present: applySnapshot(state.present, entry.snapshot),
        past: nextPast,
        future: pushCapped(state.future, { snapshot: currentSnap, label: entry.label }),
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const entry = state.future[state.future.length - 1];
      const nextFuture = state.future.slice(0, -1);
      const currentSnap = extractSnapshot(state.present);
      return {
        present: applySnapshot(state.present, entry.snapshot),
        past: pushCapped(state.past, { snapshot: currentSnap, label: entry.label }),
        future: nextFuture,
      };
    }
  }
}
