import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { BookOpenCheck, Clock, HelpCircle, Map as MapIcon, Sparkles, Users, X } from 'lucide-react';
import rawData from './data/gathering-data.json';
import rawFishingData from './data/fishing-data.json';
import rawMapsData from './data/maps-data.json';
import type {
  ActiveTab,
  CopyChannel,
  FilterState,
  FishingDataset,
  FishRecord,
  FriendProgress,
  GatheringDataset,
  GatheringJob,
  MapModalRequest,
  MapsDataset,
} from './types';
import { getEorzeaTime, getNodeWindowState } from './utils/eorzeaTime';
import { createEmptyState, loadProgress, saveProgress } from './utils/storage';
import {
  createInitialHistoryState,
  fullStatesEqual,
  progressHistoryReducer,
} from './utils/progressHistory';
import { decodeShareCode } from './utils/shareCodec';
import { getRegionForSpot } from './data/fishingRegions';
import { playAlarmChime } from './utils/audio';
import { HeaderDashboard } from './components/HeaderDashboard';
import { FilterBar } from './components/FilterBar';
import { NotebookView } from './components/NotebookView';
import { ZoneSweepView } from './components/ZoneSweepView';
import { TimedRadarView } from './components/TimedRadarView';
import { FastPathView } from './components/FastPathView';
import { FolkloreModal } from './components/FolkloreModal';
import { BackupModal } from './components/BackupModal';
import { FriendCompareModal } from './components/FriendCompareModal';
import { HelpModal } from './components/HelpModal';
import { GameMapModal } from './components/GameMapModal';
import { Toast, type ToastAction, type ToastState } from './components/Toast';

const dataset = rawData as unknown as GatheringDataset;
const fishingDataset = rawFishingData as unknown as FishingDataset;
const mapsDataset = rawMapsData as unknown as MapsDataset;
const allFolkloreBooks = [...dataset.folkloreBooks, ...fishingDataset.folkloreBooks];
const allTrackableIds = [
  ...new Set([
    ...dataset.items.map((it) => it.id),
    ...fishingDataset.fishes.map((f) => f.id),
  ]),
].sort((a, b) => a - b);

const TABS: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
  { id: 'notebook', label: '筆記對照', icon: <BookOpenCheck className="h-4 w-4" /> },
  { id: 'zones', label: '掃圖路線', icon: <MapIcon className="h-4 w-4" /> },
  { id: 'radar', label: '限時雷達', icon: <Clock className="h-4 w-4" /> },
  { id: 'fastpath', label: '快速達標推薦', icon: <Sparkles className="h-4 w-4" /> },
];

export default function App() {
  const [history, dispatchHistory] = useReducer(
    progressHistoryReducer,
    undefined,
    () => createInitialHistoryState(loadProgress())
  );
  const progress = history.present;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;
  const nextUndoEntry = canUndo ? history.past[history.past.length - 1] : null;
  const nextRedoEntry = canRedo ? history.future[history.future.length - 1] : null;

  const [activeTab, setActiveTab] = useState<ActiveTab>('notebook');
  const [notebookSubType, setNotebookSubType] = useState<number>(0);
  const [filters, setFilters] = useState<FilterState>({
    search: '',
    job: 'ALL',
    status: 'ALL',
    expansions: [],
    kinds: [],
    fishKinds: [],
    fishConds: [],
    achievementOnly: true,
  });

  const [folkloreOpen, setFolkloreOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [friendOpen, setFriendOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [mapModalReq, setMapModalReq] = useState<MapModalRequest | null>(null);
  const [friend, setFriend] = useState<FriendProgress | null>(null);
  const [coopBothUncheckedOnly, setCoopBothUncheckedOnly] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const toastIdRef = useRef(0);
  const historyRef = useRef(history);
  historyRef.current = history;
  const isModalOpen = folkloreOpen || backupOpen || friendOpen || helpOpen || mapModalReq !== null;
  const isModalOpenRef = useRef(isModalOpen);
  isModalOpenRef.current = isModalOpen;
  const undoRef = useRef<() => void>(() => {});
  const redoRef = useRef<() => void>(() => {});
  const firedAlarmKeysRef = useRef<Set<string>>(new Set());
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Persist to localStorage
  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

  // 1-second Eorzea Time tick
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const showToast = useCallback(
    (
      message: string,
      kind: 'success' | 'info' = 'success',
      options?: { action?: ToastAction; durationMs?: number }
    ) => {
      toastIdRef.current += 1;
      setToast({
        id: toastIdRef.current,
        message,
        kind,
        action: options?.action,
        durationMs: options?.durationMs,
      });
    },
    []
  );

  const dismissToast = useCallback(() => setToast(null), []);

  const handleUndo = useCallback(() => {
    const entry = historyRef.current.past[historyRef.current.past.length - 1];
    if (!entry) return;
    dispatchHistory({ type: 'UNDO' });
    if (!isModalOpenRef.current) {
      showToast(`已復原：${entry.label}`, 'info', {
        action: { label: '重做', onClick: () => redoRef.current() },
        durationMs: 5000,
      });
    }
  }, [showToast]);

  const handleRedo = useCallback(() => {
    const entry = historyRef.current.future[historyRef.current.future.length - 1];
    if (!entry) return;
    dispatchHistory({ type: 'REDO' });
    if (!isModalOpenRef.current) {
      showToast(`已重做：${entry.label}`, 'info', {
        action: { label: '復原', onClick: () => undoRef.current() },
        durationMs: 5000,
      });
    }
  }, [showToast]);

  undoRef.current = handleUndo;
  redoRef.current = handleRedo;

  // Global keyboard shortcuts: Ctrl/Cmd+Z (Undo), Ctrl/Cmd+Shift+Z or Ctrl+Y (Redo)
  useEffect(() => {
    const isTextEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      if (target.isContentEditable) return true;
      if (target instanceof HTMLTextAreaElement) return true;
      if (target instanceof HTMLInputElement) {
        const nonTextTypes = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file']);
        return !nonTextTypes.has(target.type);
      }
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.altKey) return;
      if (isTextEditableTarget(e.target)) return;
      const hasPrimaryMod = (e.ctrlKey || e.metaKey) && e.ctrlKey !== e.metaKey;
      if (!hasPrimaryMod) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (historyRef.current.past.length === 0) return;
        e.preventDefault();
        undoRef.current();
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.metaKey && !e.shiftKey)) {
        if (historyRef.current.future.length === 0) return;
        e.preventDefault();
        redoRef.current();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Load friend share code from URL hash (#share=...) on mount and hash changes
  useEffect(() => {
    const readHashShare = () => {
      const hash = window.location.hash;
      if (!hash.includes('share=')) return;
      const decoded = decodeShareCode(hash, allTrackableIds);
      if (decoded) {
        setFriend({
          name: decoded.name,
          checkedSet: new Set(decoded.checkedIds),
          rawCode: decoded.rawCode,
        });
        showToast(`已載入好友「${decoded.name}」的進度可供對比！`, 'info');
      }
    };
    readHashShare();
    window.addEventListener('hashchange', readHashShare);
    return () => window.removeEventListener('hashchange', readHashShare);
  }, [showToast]);

  const itemById = useMemo(() => new Map(dataset.items.map((it) => [it.id, it])), []);
  const fishById = useMemo(() => new Map(fishingDataset.fishes.map((f) => [f.id, f])), []);
  const spotById = useMemo(() => new Map(fishingDataset.spots.map((s) => [s.id, s])), []);
  const folkloreBookById = useMemo(() => new Map(allFolkloreBooks.map((b) => [b.id, b])), []);
  const sharedCountableItems = useMemo(
    () => dataset.items.filter((it) => it.isShared && it.countsForAchievement),
    []
  );
  const checkedSet = useMemo(() => new Set(progress.checkedIds), [progress.checkedIds]);
  const sharedItemCredit = useMemo(() => progress.sharedItemCredit ?? {}, [progress.sharedItemCredit]);
  const unassignedSharedItems = useMemo(
    () => sharedCountableItems.filter((it) => checkedSet.has(it.id) && !sharedItemCredit[String(it.id)]),
    [sharedCountableItems, checkedSet, sharedItemCredit]
  );
  const ownedFolkloreSet = useMemo(() => new Set(progress.ownedFolkloreIds), [progress.ownedFolkloreIds]);
  const alarmNodeSet = useMemo(() => new Set(progress.alarmNodeKeys), [progress.alarmNodeKeys]);

  const et = useMemo(() => getEorzeaTime(nowMs), [nowMs]);

  // Fire alarm chimes when alarmed gathering nodes or fish windows are 60s before spawn or just spawned (deduped per cycle)
  useEffect(() => {
    if (progress.alarmNodeKeys.length === 0) return;

    const dayBucket = Math.floor(nowMs / (175 * 24 * 1000));

    for (const key of progress.alarmNodeKeys) {
      if (key.startsWith('fish:')) {
        const [, fishIdStr, spotIdStr] = key.split(':');
        const fish = fishById.get(Number(fishIdStr));
        const spotId = Number(spotIdStr);
        const src = fish?.sources.find((s) => s.spotId === spotId && s.spawn !== undefined && s.durationHours);
        const spot = spotById.get(spotId);
        if (!fish || !src || src.spawn === undefined || !src.durationHours || !spot || checkedSet.has(fish.id)) continue;

        const win = getNodeWindowState([src.spawn], src.durationHours * 60, nowMs);
        if (!win.isActive && win.secondsUntilNext <= 60 && win.secondsUntilNext > 50) {
          const dedup = `soon:${key}:${win.nextSpawnHour}:${dayBucket}`;
          if (!firedAlarmKeysRef.current.has(dedup)) {
            firedAlarmKeysRef.current.add(dedup);
            if (progress.soundEnabled) playAlarmChime('soon');
            showToast(`提醒：${fish.nameTw} 將於 1 分鐘後於 ${spot.zoneNameTw}・${spot.nameTw} 開放！`, 'info');
          }
        } else if (win.isActive && win.progressPct < 5) {
          const dedup = `spawn:${key}:${win.activeSpawnHour}:${dayBucket}`;
          if (!firedAlarmKeysRef.current.has(dedup)) {
            firedAlarmKeysRef.current.add(dedup);
            if (progress.soundEnabled) playAlarmChime('spawn');
            showToast(`開放中：${fish.nameTw}（${spot.zoneNameTw}・${spot.nameTw} ${spot.x}, ${spot.y}）`, 'info');
          }
        }
        continue;
      }

      const [itemIdStr, nodeId] = key.split(':');
      const item = itemById.get(Number(itemIdStr));
      const node = item?.nodes.find((n) => n.nodeId === nodeId);
      if (!item || !node || !node.spawns.length || checkedSet.has(item.id)) continue;

      const win = getNodeWindowState(node.spawns, node.duration, nowMs);

      if (!win.isActive && win.secondsUntilNext <= 60 && win.secondsUntilNext > 50) {
        const dedup = `soon:${key}:${win.nextSpawnHour}:${dayBucket}`;
        if (!firedAlarmKeysRef.current.has(dedup)) {
          firedAlarmKeysRef.current.add(dedup);
          if (progress.soundEnabled) playAlarmChime('soon');
          showToast(`提醒：${item.nameTw} 將於 1 分鐘後於 ${node.zoneNameTw} 刷新！`, 'info');
        }
      } else if (win.isActive && win.progressPct < 5) {
        const dedup = `spawn:${key}:${win.activeSpawnHour}:${dayBucket}`;
        if (!firedAlarmKeysRef.current.has(dedup)) {
          firedAlarmKeysRef.current.add(dedup);
          if (progress.soundEnabled) playAlarmChime('spawn');
          showToast(`刷新中：${item.nameTw}（${node.zoneNameTw} ${node.x}, ${node.y}）`, 'info');
        }
      }
    }
  }, [nowMs, progress.alarmNodeKeys, progress.soundEnabled, itemById, fishById, spotById, checkedSet, showToast]);

  // Achievement counters (official client markable rules; dual-job items count only toward first-gather job)
  const stats = useMemo(() => {
    let minAvailable = 0;
    let btnAvailable = 0;
    let minCount = 0;
    let btnCount = 0;
    for (const it of dataset.items) {
      if (!it.countsForAchievement) continue;
      if (it.isShared) {
        const isChecked = checkedSet.has(it.id);
        const credit = sharedItemCredit[String(it.id)];
        if (it.jobs.includes('MIN')) {
          if (!(isChecked && credit === 'BTN')) minAvailable++;
          if (isChecked && credit === 'MIN') minCount++;
        }
        if (it.jobs.includes('BTN')) {
          if (!(isChecked && credit === 'MIN')) btnAvailable++;
          if (isChecked && credit === 'BTN') btnCount++;
        }
        continue;
      }
      if (it.jobs.includes('MIN')) {
        minAvailable++;
        if (checkedSet.has(it.id)) minCount++;
      }
      if (it.jobs.includes('BTN')) {
        btnAvailable++;
        if (checkedSet.has(it.id)) btnCount++;
      }
    }
    let fshCount = 0;
    for (const f of fishingDataset.fishes) {
      if (checkedSet.has(f.id)) fshCount++;
    }
    return {
      minAvailable,
      btnAvailable,
      fshAvailable: fishingDataset.fishes.length,
      minCount,
      btnCount,
      fshCount,
    };
  }, [checkedSet, sharedItemCredit]);

  const friendUncheckedOnlySet = coopBothUncheckedOnly && friend ? friend.checkedSet : null;
  const showFishConds =
    (activeTab === 'notebook' && notebookSubType === 4) ||
    (activeTab === 'zones' && filters.job === 'FSH');

  // Global filtered items (used by ZoneSweep & TimedRadar)
  const filteredItems = useMemo(() => {
    if (filters.job === 'FSH') return [];
    const q = filters.search.trim().toLowerCase();
    return dataset.items.filter((it) => {
      if (filters.achievementOnly && !it.countsForAchievement) return false;
      if (coopBothUncheckedOnly && friend && (checkedSet.has(it.id) || friend.checkedSet.has(it.id))) return false;
      if (filters.job !== 'ALL' && !it.jobs.includes(filters.job)) return false;
      if (activeTab !== 'radar') {
        if (filters.status === 'CHECKED' && !checkedSet.has(it.id)) return false;
        if (filters.status === 'UNCHECKED' && checkedSet.has(it.id)) return false;
      }
      if (filters.expansions.length > 0 && !filters.expansions.includes(it.expansion)) return false;
      if (activeTab !== 'radar' && filters.kinds.length > 0) {
        const matchesKind = filters.kinds.some((k) => {
          if (k === 'NORMAL') return it.tier === 1;
          if (k === 'HIDDEN') return it.isHidden;
          if (k === 'TIMED') return it.isTimed || it.isEphemeral || it.isFolklore;
          if (k === 'FOLKLORE') return it.isFolklore;
          if (k === 'EPHEMERAL') return it.isEphemeral;
          return false;
        });
        if (!matchesKind) return false;
      }
      if (q) {
        const hay = `${it.nameTw} ${it.nameEn} ${it.nameJa} ${it.folkloreBookNameTw ?? ''} ${it.nodes
          .map((n) => `${n.zoneNameTw} ${n.subAreaNameTw ?? ''} ${n.aetheryteTw ?? ''}`)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [filters, activeTab, checkedSet, coopBothUncheckedOnly, friend]);

  const fishMatchesFilters = useCallback(
    (f: FishRecord): boolean => {
      if (friendUncheckedOnlySet && (checkedSet.has(f.id) || friendUncheckedOnlySet.has(f.id))) return false;
      if (filters.fishKinds.length > 0) {
        const ok = filters.fishKinds.some((k) => {
          if (k === 'spear') return f.kind === 'spear';
          if (k === 'ocean') return f.isOcean;
          return f.kind === 'rod' && !f.isOcean;
        });
        if (!ok) return false;
      }
      if (filters.expansions.length > 0 && !filters.expansions.includes(f.expansion)) return false;
      if (activeTab !== 'radar') {
        if (filters.status === 'CHECKED' && !checkedSet.has(f.id)) return false;
        if (filters.status === 'UNCHECKED' && checkedSet.has(f.id)) return false;
      }
      if (showFishConds && filters.fishConds.length > 0) {
        const ok = filters.fishConds.some((c) => {
          if (c === 'CONSTANT') return f.tier === 1;
          if (c === 'TIMED') return f.isTimed;
          if (c === 'WEATHER') return f.hasWeather;
          if (c === 'FOLKLORE') return f.isFolklore;
          return false;
        });
        if (!ok) return false;
      }
      const q = filters.search.trim().toLowerCase();
      if (q) {
        const baitsText = f.sources
          .map((s) => (s.baitId ? fishingDataset.baits[s.baitId]?.nameTw ?? '' : ''))
          .join(' ');
        const spotsText = f.spotIds
          .map((sid) => {
            const sp = spotById.get(sid);
            if (!sp) return '';
            return `${getRegionForSpot(sp).regionName} ${sp.zoneNameTw} ${sp.nameTw} ${sp.aetheryteTw ?? ''}`;
          })
          .join(' ');
        const hay = `${f.nameTw} ${f.nameEn} ${f.nameJa} ${f.folkloreBookNameTw ?? ''} ${baitsText} ${spotsText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    },
    [
      friendUncheckedOnlySet,
      checkedSet,
      filters.fishKinds,
      filters.expansions,
      filters.status,
      filters.fishConds,
      filters.search,
      activeTab,
      showFishConds,
      spotById,
    ]
  );

  const notebookFishCount = useMemo(
    () => fishingDataset.fishes.filter(fishMatchesFilters).length,
    [fishMatchesFilters]
  );

  const filteredFishes = useMemo(() => {
    if (filters.job === 'MIN' || filters.job === 'BTN') return [];
    return fishingDataset.fishes.filter(fishMatchesFilters);
  }, [filters.job, fishMatchesFilters]);

  const handleToggleItem = useCallback(
    (id: number, sourceJob?: 'MIN' | 'BTN') => {
      const item = itemById.get(id);
      const name = item?.nameTw ?? fishById.get(id)?.nameTw ?? String(id);
      const wasChecked = historyRef.current.present.checkedIds.includes(id);
      const label = wasChecked ? `取消勾選「${name}」` : `勾選「${name}」`;
      dispatchHistory({
        type: 'COMMIT',
        label,
        updater: (prev) => {
          const set = new Set(prev.checkedIds);
          const nextCredit = { ...(prev.sharedItemCredit ?? {}) };
          if (set.has(id)) {
            set.delete(id);
            delete nextCredit[String(id)];
          } else {
            set.add(id);
            if (item?.isShared && item.countsForAchievement && sourceJob) {
              nextCredit[String(id)] = sourceJob;
            }
          }
          return {
            ...prev,
            checkedIds: [...set],
            sharedItemCredit: nextCredit,
            updatedAt: new Date().toISOString(),
          };
        },
      });
    },
    [itemById, fishById]
  );

  const handleBulkSetItems = useCallback(
    (ids: number[], checked: boolean, sourceJob?: 'MIN' | 'BTN') => {
      if (ids.length === 0) return;
      const cur = historyRef.current.present;
      const curSet = new Set(cur.checkedIds);
      const curCredit = cur.sharedItemCredit ?? {};
      let changedCount = 0;
      let creditChanged = false;
      for (const id of ids) {
        if (checked) {
          if (!curSet.has(id)) changedCount++;
          const item = itemById.get(id);
          if (item?.isShared && item.countsForAchievement && sourceJob && !curCredit[String(id)]) {
            creditChanged = true;
          }
        } else if (curSet.has(id)) {
          changedCount++;
        }
      }
      if (changedCount === 0 && !creditChanged) return;

      const countLabel = changedCount || ids.length;
      const label = checked ? `批量標記 ${countLabel} 項` : `取消勾選 ${countLabel} 項`;
      dispatchHistory({
        type: 'COMMIT',
        label,
        updater: (prev) => {
          const set = new Set(prev.checkedIds);
          const nextCredit = { ...(prev.sharedItemCredit ?? {}) };
          for (const id of ids) {
            if (checked) {
              set.add(id);
              const item = itemById.get(id);
              if (item?.isShared && item.countsForAchievement && sourceJob && !nextCredit[String(id)]) {
                nextCredit[String(id)] = sourceJob;
              }
            } else {
              set.delete(id);
              delete nextCredit[String(id)];
            }
          }
          return {
            ...prev,
            checkedIds: [...set],
            sharedItemCredit: nextCredit,
            updatedAt: new Date().toISOString(),
          };
        },
      });
      showToast(
        checked ? `已批量標記 ${countLabel} 項為已採集` : `已取消 ${countLabel} 項勾選`,
        'success',
        { action: { label: '復原', onClick: () => undoRef.current() }, durationMs: 6000 }
      );
    },
    [itemById, showToast]
  );

  const handleSetSharedItemCredit = useCallback(
    (id: number, job: 'MIN' | 'BTN') => {
      const cur = historyRef.current.present;
      if (cur.checkedIds.includes(id) && cur.sharedItemCredit?.[String(id)] === job) return;
      const item = itemById.get(id);
      const jobLabel = job === 'MIN' ? '採掘師' : '園藝師';
      const label = `設定「${item?.nameTw ?? id}」歸屬為${jobLabel}`;
      dispatchHistory({
        type: 'COMMIT',
        label,
        updater: (prev) => {
          const set = new Set(prev.checkedIds);
          set.add(id);
          return {
            ...prev,
            checkedIds: [...set],
            sharedItemCredit: {
              ...(prev.sharedItemCredit ?? {}),
              [String(id)]: job,
            },
            updatedAt: new Date().toISOString(),
          };
        },
      });
      showToast(`已將「${item?.nameTw ?? id}」成就歸屬設為${jobLabel}`, 'info', {
        action: { label: '復原', onClick: () => undoRef.current() },
        durationMs: 6000,
      });
    },
    [itemById, showToast]
  );

  const handleToggleFolkloreBook = useCallback(
    (bookId: number) => {
      const book = folkloreBookById.get(bookId);
      const wasOwned = historyRef.current.present.ownedFolkloreIds.includes(bookId);
      const label = wasOwned
        ? `取消傳承錄「${book?.nameTw ?? bookId}」`
        : `勾選傳承錄「${book?.nameTw ?? bookId}」`;
      dispatchHistory({
        type: 'COMMIT',
        label,
        updater: (prev) => {
          const set = new Set(prev.ownedFolkloreIds);
          if (set.has(bookId)) set.delete(bookId);
          else set.add(bookId);
          return { ...prev, ownedFolkloreIds: [...set], updatedAt: new Date().toISOString() };
        },
      });
    },
    [folkloreBookById]
  );

  const handleSetJobFolkloreBooks = useCallback((job: GatheringJob, owned: boolean) => {
    const jobBookIds = allFolkloreBooks.filter((b) => b.job === job).map((b) => b.id);
    const jobLabel = job === 'MIN' ? '採掘師' : job === 'BTN' ? '園藝師' : '漁師';
    const label = `批量${owned ? '勾選' : '取消'}${jobLabel}傳承錄`;
    dispatchHistory({
      type: 'COMMIT',
      label,
      updater: (prev) => {
        const set = new Set(prev.ownedFolkloreIds);
        for (const id of jobBookIds) {
          if (owned) set.add(id);
          else set.delete(id);
        }
        return { ...prev, ownedFolkloreIds: [...set], updatedAt: new Date().toISOString() };
      },
    });
  }, []);

  const handleToggleAlarm = useCallback(
    (nodeKey: string) => {
      const cur = historyRef.current.present;
      const wasAlarmed = cur.alarmNodeKeys.includes(nodeKey);
      let targetName: string | undefined;
      if (nodeKey.startsWith('fish:')) {
        targetName = fishById.get(Number(nodeKey.split(':')[1]))?.nameTw;
      } else {
        targetName = itemById.get(Number(nodeKey.split(':')[0]))?.nameTw;
      }
      const label = `${wasAlarmed ? '關閉' : '開啟'}${targetName ? `「${targetName}」` : ''}鬧鐘`;
      if (!wasAlarmed && cur.soundEnabled) {
        playAlarmChime('soon');
      }
      dispatchHistory({
        type: 'COMMIT',
        label,
        updater: (prev) => {
          const set = new Set(prev.alarmNodeKeys);
          if (set.has(nodeKey)) set.delete(nodeKey);
          else set.add(nodeKey);
          return { ...prev, alarmNodeKeys: [...set], updatedAt: new Date().toISOString() };
        },
      });
    },
    [fishById, itemById]
  );

  const handleCopyText = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(`已複製 ${label}`);
      } catch {
        showToast(`複製失敗，請手動複製`, 'info');
      }
    },
    [showToast]
  );

  // Keep NotebookView subtype synchronized whenever filters.job changes from any control
  useEffect(() => {
    if (filters.job === 'MIN') setNotebookSubType((cur) => (cur === 0 || cur === 1 ? cur : 0));
    else if (filters.job === 'BTN') setNotebookSubType((cur) => (cur === 2 || cur === 3 ? cur : 2));
    else if (filters.job === 'FSH') setNotebookSubType(4);
  }, [filters.job]);

  const handleSelectJobCard = useCallback((job: GatheringJob) => {
    setFilters((prev) => ({
      ...prev,
      job: prev.job === job ? 'ALL' : job,
    }));
  }, []);

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;
    else return;
    e.preventDefault();
    const nextTab = TABS[nextIdx].id;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  const notebookMatchCount = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return dataset.items.filter((it) => {
      if (filters.achievementOnly && !it.countsForAchievement) return false;
      if (friendUncheckedOnlySet && (checkedSet.has(it.id) || friendUncheckedOnlySet.has(it.id))) return false;
      if (filters.expansions.length > 0 && !filters.expansions.includes(it.expansion)) return false;
      if (q) {
        const hay = `${it.nameTw} ${it.nameEn} ${it.nameJa} ${it.folkloreBookNameTw ?? ''} ${it.nodes
          .map((n) => `${n.zoneNameTw} ${n.subAreaNameTw ?? ''} ${n.aetheryteTw ?? ''}`)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).length;
  }, [filters.achievementOnly, filters.expansions, filters.search, checkedSet, friendUncheckedOnlySet]);

  const copyChannel: CopyChannel = progress.copyChannel ?? '/e';
  const needsBackupReminder = useMemo(() => {
    if (progress.checkedIds.length < 10) return false;
    if (!progress.lastBackupAt) return true;
    const elapsedMs = nowMs - Date.parse(progress.lastBackupAt);
    return Number.isNaN(elapsedMs) || elapsedMs > 7 * 24 * 60 * 60 * 1000;
  }, [progress.checkedIds.length, progress.lastBackupAt, nowMs]);

  const handleClearFriend = useCallback(() => {
    setFriend(null);
    setCoopBothUncheckedOnly(false);
    if (window.location.hash.includes('share=')) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
    showToast('已退出好友對比模式', 'info');
  }, [showToast]);

  const forcedJob: GatheringJob | null = filters.job === 'ALL' ? null : filters.job;
  const focusedJobForHeader: 'ALL' | GatheringJob = filters.job;
  const radarMatchCount = useMemo(() => {
    const gatherTimed = filteredItems.filter((it) => it.nodes.some((n) => n.spawns.length > 0)).length;
    const fishTimed = filteredFishes.filter((f) => f.isTimed).length;
    return gatherTimed + fishTimed;
  }, [filteredItems, filteredFishes]);

  return (
    <div className="min-h-screen pb-14">
      <HeaderDashboard
        et={et}
        minCount={stats.minCount}
        btnCount={stats.btnCount}
        fshCount={stats.fshCount}
        minAvailable={stats.minAvailable}
        btnAvailable={stats.btnAvailable}
        fshAvailable={stats.fshAvailable}
        targets={dataset.meta.targets}
        fshTarget={fishingDataset.meta.targets}
        ownedFolkloreCount={progress.ownedFolkloreIds.length}
        totalFolkloreCount={allFolkloreBooks.length}
        soundEnabled={progress.soundEnabled}
        copyChannel={copyChannel}
        friendLoadedName={friend?.name ?? null}
        needsBackupReminder={needsBackupReminder}
        focusedJob={focusedJobForHeader}
        canUndo={canUndo}
        canRedo={canRedo}
        undoCount={history.past.length}
        nextUndoLabel={nextUndoEntry?.label ?? null}
        nextRedoLabel={nextRedoEntry?.label ?? null}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleSound={() =>
          dispatchHistory({
            type: 'UPDATE_SILENT',
            updater: (prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }),
          })
        }
        onChangeCopyChannel={(ch) => {
          dispatchHistory({
            type: 'UPDATE_SILENT',
            updater: (prev) => ({ ...prev, copyChannel: ch }),
          });
          showToast(`複製巨集頻道已切換為 ${ch}`, 'info');
        }}
        onOpenFolklore={() => setFolkloreOpen(true)}
        onOpenFriendCompare={() => setFriendOpen(true)}
        onOpenHelp={() => setHelpOpen(true)}
        onOpenBackup={() => setBackupOpen(true)}
        onSelectJobCard={handleSelectJobCard}
      />

      <main className="mx-auto max-w-7xl px-4 pt-3">
        {/* First-visit Welcome Banner */}
        {progress.checkedIds.length === 0 && !progress.welcomeDismissed && (
          <div
            className="ff-card mb-3 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
            style={{
              borderColor: 'rgba(229, 184, 75, 0.35)',
              backgroundColor: 'rgba(229, 184, 75, 0.08)',
              color: 'var(--text-secondary)',
            }}
          >
            <div className="flex items-center gap-2">
              <HelpCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-gold)' }} />
              <span>
                <strong style={{ color: 'var(--text-primary)' }}>第一次使用？</strong>
                所有進度只保存在你自己嘅瀏覽器，建議先用「筆記對照 → 整頁全選」快速同步舊進度！
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-surface btn-gold px-2.5 py-1 text-xs" onClick={() => setHelpOpen(true)}>
                使用說明
              </button>
              <button
                type="button"
                aria-label="關閉提示"
                className="cursor-pointer rounded p-1 hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
                onClick={() =>
                  dispatchHistory({
                    type: 'UPDATE_SILENT',
                    updater: (prev) => ({ ...prev, welcomeDismissed: true }),
                  })
                }
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Active Friend Co-op Banner */}
        {friend && (
          <div
            className="ff-card mb-3 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
            style={{
              borderColor: coopBothUncheckedOnly ? 'var(--accent-emerald)' : 'rgba(56, 189, 248, 0.45)',
              backgroundColor: coopBothUncheckedOnly ? 'var(--accent-emerald-dim)' : 'var(--accent-sky-dim)',
            }}
          >
            <div className="flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <Users className="h-4 w-4 shrink-0" style={{ color: coopBothUncheckedOnly ? 'var(--accent-emerald)' : 'var(--accent-sky)' }} />
              <span>
                正在對比好友：<strong>{friend.name}</strong>
                {coopBothUncheckedOnly && (
                  <span className="ml-2 font-semibold" style={{ color: 'var(--accent-emerald)' }}>
                    ● 只顯示兩人共同未採／未釣
                  </span>
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={coopBothUncheckedOnly}
                className="btn-surface px-2.5 py-1 text-xs font-semibold"
                style={{
                  borderColor: coopBothUncheckedOnly ? 'var(--accent-emerald)' : 'var(--border-strong)',
                  backgroundColor: coopBothUncheckedOnly ? 'var(--bg-canvas)' : 'var(--bg-elevated)',
                  color: coopBothUncheckedOnly ? 'var(--accent-emerald)' : 'var(--text-primary)',
                }}
                onClick={() => setCoopBothUncheckedOnly((v) => !v)}
              >
                {coopBothUncheckedOnly ? '取消共同篩選' : '只看共同未採／未釣'}
              </button>
              <button
                type="button"
                className="btn-surface px-2.5 py-1 text-xs"
                onClick={() => setFriendOpen(true)}
              >
                對比詳情
              </button>
              <button
                type="button"
                className="btn-surface px-2 py-1 text-xs"
                onClick={handleClearFriend}
                title="退出好友對比"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        {/* Unassigned Dual-Job Shared Item Credit Banner */}
        {unassignedSharedItems.length > 0 && (
          <div
            className="ff-card mb-3 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
            style={{
              borderColor: 'rgba(245, 158, 11, 0.5)',
              backgroundColor: 'var(--accent-amber-dim)',
              color: 'var(--text-primary)',
            }}
          >
            <span className="font-medium">
              雙職共用項目歸屬未設定（遊戲內只會計入首次採集該項的職業）：
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              {unassignedSharedItems.map((it) => (
                <span
                  key={it.id}
                  className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'rgba(245, 158, 11, 0.4)' }}
                >
                  <strong style={{ color: 'var(--text-primary)' }}>{it.nameTw}</strong>
                  <button
                    type="button"
                    className="cursor-pointer rounded border px-1.5 py-0.5 font-semibold transition-colors hover:brightness-110"
                    style={{
                      borderColor: 'rgba(229, 184, 75, 0.45)',
                      backgroundColor: 'var(--accent-gold-dim)',
                      color: 'var(--accent-gold)',
                    }}
                    onClick={() => handleSetSharedItemCredit(it.id, 'MIN')}
                  >
                    採掘師
                  </button>
                  <button
                    type="button"
                    className="cursor-pointer rounded border px-1.5 py-0.5 font-semibold transition-colors hover:brightness-110"
                    style={{
                      borderColor: 'rgba(52, 211, 153, 0.45)',
                      backgroundColor: 'var(--accent-emerald-dim)',
                      color: 'var(--accent-emerald)',
                    }}
                    onClick={() => handleSetSharedItemCredit(it.id, 'BTN')}
                  >
                    園藝師
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
        {/* Accessible Tablist */}
        <div role="tablist" aria-label="檢視模式" className="ff-tablist mb-4">
          {TABS.map((tab, idx) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className="ff-tab"
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* FilterBar (tailored per tab) */}
        {activeTab !== 'fastpath' && (
          <FilterBar
            filters={filters}
            onChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
            resultCount={
              activeTab === 'notebook'
                ? notebookSubType === 4
                  ? notebookFishCount
                  : notebookMatchCount
                : activeTab === 'radar'
                  ? radarMatchCount
                  : filteredItems.length + filteredFishes.length
            }
            isFishingMode={
              (activeTab === 'notebook' && notebookSubType === 4) ||
              ((activeTab === 'zones' || activeTab === 'radar') && filters.job === 'FSH')
            }
            hideJob={activeTab === 'notebook'}
            hideKind={activeTab === 'notebook' || activeTab === 'radar' || filters.job === 'FSH'}
            hideStatus={(activeTab === 'notebook' && notebookSubType !== 4) || activeTab === 'radar'}
            showFishFilters={
              (activeTab === 'notebook' && notebookSubType === 4) ||
              ((activeTab === 'zones' || activeTab === 'radar') && (filters.job === 'FSH' || filters.job === 'ALL'))
            }
            showFishConds={showFishConds}
          />
        )}

        {/* Active TabPanel */}
        <div role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
          {activeTab === 'notebook' && (
            <NotebookView
              pages={dataset.pages}
              itemById={itemById}
              fishingDataset={fishingDataset}
              fishById={fishById}
              spotById={spotById}
              nowMs={nowMs}
              subType={notebookSubType}
              onChangeSubType={setNotebookSubType}
              checkedSet={checkedSet}
              ownedFolkloreIds={ownedFolkloreSet}
              achievementOnly={filters.achievementOnly}
              expansions={filters.expansions}
              search={filters.search}
              fishKindFilters={filters.fishKinds}
              fishMatchesFilters={fishMatchesFilters}
              copyChannel={copyChannel}
              friendUncheckedOnlySet={friendUncheckedOnlySet}
              sharedItemCredit={sharedItemCredit}
              forcedJob={forcedJob}
              onSelectJob={(job) => setFilters((prev) => ({ ...prev, job }))}
              onToggleItem={handleToggleItem}
              onBulkSetItems={handleBulkSetItems}
              onSetSharedItemCredit={handleSetSharedItemCredit}
              onCopyText={handleCopyText}
              onOpenMap={setMapModalReq}
            />
          )}

          {activeTab === 'zones' && (
            <ZoneSweepView
              items={filteredItems}
              filteredFishes={filteredFishes}
              fishingDataset={fishingDataset}
              spotById={spotById}
              jobFilter={filters.job}
              nowMs={nowMs}
              checkedSet={checkedSet}
              ownedFolkloreIds={ownedFolkloreSet}
              sharedItemCredit={sharedItemCredit}
              copyChannel={copyChannel}
              onToggleItem={handleToggleItem}
              onBulkSetItems={handleBulkSetItems}
              onSetSharedItemCredit={handleSetSharedItemCredit}
              onCopyText={handleCopyText}
              onOpenMap={setMapModalReq}
            />
          )}

          {activeTab === 'radar' && (
            <TimedRadarView
              items={filteredItems}
              filteredFishes={filteredFishes}
              fishingDataset={fishingDataset}
              spotById={spotById}
              nowMs={nowMs}
              checkedSet={checkedSet}
              ownedFolkloreIds={ownedFolkloreSet}
              alarmNodeKeys={alarmNodeSet}
              jobFilter={filters.job}
              sharedItemCredit={sharedItemCredit}
              copyChannel={copyChannel}
              onToggleItem={handleToggleItem}
              onToggleAlarm={handleToggleAlarm}
              onSetSharedItemCredit={handleSetSharedItemCredit}
              onCopyText={handleCopyText}
              onOpenMap={setMapModalReq}
            />
          )}

          {activeTab === 'fastpath' && (
            <FastPathView
              items={dataset.items}
              folkloreBooks={dataset.folkloreBooks}
              targets={dataset.meta.targets}
              fishingDataset={fishingDataset}
              spotById={spotById}
              nowMs={nowMs}
              fshCount={stats.fshCount}
              checkedSet={checkedSet}
              ownedFolkloreIds={ownedFolkloreSet}
              copyChannel={copyChannel}
              friendUncheckedOnlySet={friendUncheckedOnlySet}
              sharedItemCredit={sharedItemCredit}
              forcedJob={forcedJob}
              onSelectJob={(job) => setFilters((prev) => ({ ...prev, job }))}
              onToggleItem={handleToggleItem}
              onToggleFolkloreBook={handleToggleFolkloreBook}
              onSetSharedItemCredit={handleSetSharedItemCredit}
              onCopyText={handleCopyText}
              onOpenMap={setMapModalReq}
            />
          )}
        </div>
      </main>

      <footer className="mx-auto mt-10 max-w-7xl px-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
        資料涵蓋版本：{dataset.meta.patchRange}（截斷於 {dataset.meta.maxPatchVersion}）・
        採掘師可計分 {dataset.meta.counts.minExclusive} 種・園藝師可計分 {dataset.meta.counts.btnExclusive} 種・
        漁師可計分 {fishingDataset.meta.counts.total} 種（釣魚 {fishingDataset.meta.counts.rod}／刺魚 {fishingDataset.meta.counts.spear}）・
        進度自動儲存於本機 localStorage
      </footer>

      <FolkloreModal
        open={folkloreOpen}
        books={allFolkloreBooks}
        ownedFolkloreIds={ownedFolkloreSet}
        checkedSet={checkedSet}
        canUndo={canUndo}
        nextUndoLabel={nextUndoEntry?.label ?? null}
        onUndo={handleUndo}
        onClose={() => setFolkloreOpen(false)}
        onToggleBook={handleToggleFolkloreBook}
        onSetJobBooks={handleSetJobFolkloreBooks}
      />

      <BackupModal
        open={backupOpen}
        state={progress}
        onClose={() => setBackupOpen(false)}
        onImport={(next) => {
          const changed = !fullStatesEqual(historyRef.current.present, next);
          dispatchHistory({
            type: 'COMMIT',
            label: '匯入進度備份',
            mode: 'full',
            updater: () => next,
          });
          showToast(
            `成功匯入 ${next.checkedIds.length} 項進度與 ${next.ownedFolkloreIds.length} 本傳承錄`,
            'success',
            changed
              ? { action: { label: '復原', onClick: () => undoRef.current() }, durationMs: 6000 }
              : undefined
          );
        }}
        onMarkBackedUp={() =>
          dispatchHistory({
            type: 'UPDATE_SILENT',
            updater: (prev) => ({ ...prev, lastBackupAt: new Date().toISOString() }),
          })
        }
        onReset={() => {
          const empty = createEmptyState();
          const changed = !fullStatesEqual(historyRef.current.present, empty);
          dispatchHistory({
            type: 'COMMIT',
            label: '重置全部進度',
            mode: 'full',
            updater: () => empty,
          });
          showToast(
            '已重置全部進度',
            'info',
            changed
              ? { action: { label: '復原', onClick: () => undoRef.current() }, durationMs: 6000 }
              : undefined
          );
        }}
        onCopyText={handleCopyText}
      />

      <FriendCompareModal
        open={friendOpen}
        profileName={progress.profileName ?? ''}
        checkedIds={progress.checkedIds}
        checkedSet={checkedSet}
        sharedItemCredit={sharedItemCredit}
        allTrackableIds={allTrackableIds}
        gatheringDataset={dataset}
        fishingDataset={fishingDataset}
        friend={friend}
        coopBothUncheckedOnly={coopBothUncheckedOnly}
        onClose={() => setFriendOpen(false)}
        onChangeProfileName={(name) =>
          dispatchHistory({
            type: 'UPDATE_SILENT',
            updater: (prev) => ({ ...prev, profileName: name }),
          })
        }
        onLoadFriend={(nextFriend) => {
          setFriend(nextFriend);
          showToast(`已載入好友「${nextFriend.name}」的進度！`);
        }}
        onClearFriend={handleClearFriend}
        onToggleCoopOnly={setCoopBothUncheckedOnly}
        onCopyText={handleCopyText}
      />

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />

      <GameMapModal
        request={mapModalReq}
        mapsById={mapsDataset.maps}
        checkedSet={checkedSet}
        onClose={() => setMapModalReq(null)}
        onToggleItem={handleToggleItem}
        onCopyText={handleCopyText}
      />

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
