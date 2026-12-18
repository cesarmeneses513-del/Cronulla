import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { Header } from './components/Header';
import { FilterBar, ViewMode } from './components/FilterBar';
import { DefectRowCard } from './components/DefectRowCard';
import { RoleSelectScreen, AppRole, AccessLevel, getStoredUserName, storeUserName } from './components/RoleSelectScreen';
import { Profile, isUsable, roleOf, fetchMyProfile, signOut } from './lib/auth';
import { joinPresence } from './lib/presence';
import { Permission, PermissionsContext, RoleKey, ROLES, defaultTable, fetchPermissionTable, jobTitleOf } from './lib/permissions';
import { DEFECT_TYPES, DefectTypesContext, fetchDefectTypes, missingMeasure } from './lib/defectTypes';
import { diffForHistory, logHistory } from './lib/history';
import { useI18n, PHASE_LABEL } from './i18n';
import { SortBar, SortState, sortDefects, parseStoredSort } from './components/SortBar';
import { Pagination } from './components/Pagination';
import { DefectItem, FilterState, DragPhotoPayload, DefectStatus, UrgencyLevel, PhotoPhase, DefectPhoto, WORK_FIELD, WorkStep } from './types/inspection';
import { sortPhotosByPhase } from './lib/photoOrder';
import { canonicalPerson } from './lib/people';
import { useNewVersion } from './lib/useNewVersion';
import { usePullToRefresh, PULL_TRIGGER } from './lib/usePullToRefresh';
import { WhatsNew } from './components/WhatsNew';
import { lazyRetry } from './lib/lazyRetry';
import { DeleteClientCommentContext } from './components/ClientComment';
import { NotificationsBell } from './components/NotificationsBell';
import { ReportBuilder } from './components/ReportBuilder';
import { setUploadedStageImages } from './data/stageImages';
import { setProjectGrid } from './lib/projectGrid';
import { ProjectsScreen } from './components/ProjectsScreen';
import { Project, fetchProjects, CURRENT_PROJECT, CHOSEN_PROJECT, DEFAULT_PROJECT, PICKING_PROJECT, openProject } from './lib/projects';
import {
  supabase,
  fetchDefectsFull,
  fetchDefectsDelta,
  liveStamps,
  mergeStamps,
  Stamps,
  fetchDefectsByIds,
  syncDefects,
  subscribeToDefects,
  sameData,
  mergeItem,
  withoutModified,
  RENUMBER_CLIENT,
  renumberDefects,
  uploadPhoto,
} from './lib/supabase';
import { Plus, Check, Info, AlertTriangle, Cloud, CloudOff, Loader2, Undo2, CheckSquare, Trash2, X, RefreshCw, Eye } from 'lucide-react';

// Views and dialogs load the first time they're shown, so the app opens faster on phones.
const PhotoMosaicView = lazyRetry(() => import('./components/PhotoMosaicView').then(m => ({ default: m.PhotoMosaicView })));
const ElevationMatrixView = lazyRetry(() => import('./components/ElevationMatrixView').then(m => ({ default: m.ElevationMatrixView })));
const TableView = lazyRetry(() => import('./components/TableView').then(m => ({ default: m.TableView })));
const PhotoLightbox = lazyRetry(() => import('./components/PhotoLightbox').then(m => ({ default: m.PhotoLightbox })));
const EditDefectModal = lazyRetry(() => import('./components/EditDefectModal').then(m => ({ default: m.EditDefectModal })));
const ImportCsvModal = lazyRetry(() => import('./components/ImportCsvModal').then(m => ({ default: m.ImportCsvModal })));
const UsersPanel = lazyRetry(() => import('./components/UsersPanel').then(m => ({ default: m.UsersPanel })));
const ExportCsvModal = lazyRetry(() => import('./components/ExportCsvModal').then(m => ({ default: m.ExportCsvModal })));
const HistoryPanel = lazyRetry(() => import('./components/HistoryPanel').then(m => ({ default: m.HistoryPanel })));

const STORAGE_KEY = 'inspection_gallery_defects_v2';
// The database's defects as last synced on this device, and when (see fetchDefectsDelta). One
// copy per project (Cronulla keeps the name it always had).
const SNAPSHOT_KEY = 'cronulla_snapshot_v1' + (CURRENT_PROJECT === DEFAULT_PROJECT ? '' : `:${CURRENT_PROJECT}`);
const readSnapshot = (): { savedAt: number; stamps: Stamps; items: DefectItem[] } | null => {
  try {
    const s = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || 'null');
    const ok = s && typeof s.savedAt === 'number' && s.stamps && Array.isArray(s.items);
    // Versions were text in the first release of this: those copies are downloaded again once.
    return ok && Object.values(s.stamps).every(v => typeof v === 'number') ? s : null;
  } catch {
    return null;
  }
};
const SNAPSHOT_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const ROLE_KEY = 'cronulla_role';
const ACCESS_KEY = 'cronulla_access';
// 'account' when the editor signed in with an account, 'pin' with the temporary PIN.
const AUTH_KEY = 'cronulla_auth';
const VIEW_AS_KEY = 'cronulla_view_as';
const SORT_KEY = 'cronulla_sort';

type SyncStatus = 'local' | 'loading' | 'synced' | 'saving' | 'error';

// What can still be done in a project that is only for viewing.
const VIEW_ONLY_PERMISSIONS = new Set<Permission>(['csv.export', 'history.view', 'team.view', 'users.invite', 'users.manage']);

type RemoteChange = { type: 'upsert'; item: DefectItem; position: number } | { type: 'delete'; id: string };

const applyRemoteChange = (list: DefectItem[], change: RemoteChange): DefectItem[] => {
  if (change.type === 'delete') return list.filter(i => i.id !== change.id);
  const idx = list.findIndex(i => i.id === change.item.id);
  if (idx >= 0) return list.map((i, n) => (n === idx ? change.item : i));
  const next = [...list];
  next.splice(Math.min(change.position, next.length), 0, change.item);
  return next;
};

// One undoable editor action: the list right before and right after it.
type HistoryEntry = { label: string; before: DefectItem[]; after: DefectItem[] };
const MAX_HISTORY = 30;

// Reverts only the rows the action touched, so changes made since (e.g. by other users) survive.
const revertEntry = (current: DefectItem[], { before, after }: HistoryEntry): DefectItem[] => {
  const beforeIds = new Set(before.map(i => i.id));
  const afterById = new Map(after.map(i => [i.id, i]));
  // Drop rows the action created.
  const result = current.filter(i => beforeIds.has(i.id) || !afterById.has(i.id));
  before.forEach((item, idx) => {
    if (afterById.get(item.id) === item) return; // untouched by the action
    const pos = result.findIndex(i => i.id === item.id);
    if (pos >= 0) result[pos] = item;
    else result.splice(Math.min(idx, result.length), 0, item);
  });
  return result;
};

// Technician / date / time fields of each photo phase: Before → start, During → during, After → completed.
const PHASE_STAMP_FIELDS = {
  BEFORE: ['technicianStart', 'date1stPhoto', 'time1stPhoto'],
  'IN PROGRESS': ['technicianDuring', 'dateDuring', 'timeDuring'],
  COMPLETED: ['technicianCompleted', 'dateCompleted', 'timeCompleted'],
} as const satisfies Record<PhotoPhase, readonly (keyof DefectItem)[]>;

type Stamp = { by: string; date: string; time: string };

// The signed-in editor (the name given when signing in) and the current date and time.
const currentStamp = (): Stamp | null => {
  const user = getStoredUserName();
  if (!user) return null;
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    by: user,
    date: `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
  };
};

// Administrators only sort photos out (move them, change their phase): the photo keeps the name
// and time of whoever took it, instead of taking the administrator's. Set from the signed-in role.
const stampPolicy = { keepUploader: false };

// Who a defect records for a phase (its technician/date/time fields), or null when nobody.
const phaseStampOf = (item: DefectItem | undefined, phase: PhotoPhase): Stamp | null => {
  if (!item) return null;
  const [tech, date, time] = PHASE_STAMP_FIELDS[phase];
  return item[tech] ? { by: item[tech] || '', date: item[date] || '', time: item[time] || '' } : null;
};

const setPhaseStamp = (item: DefectItem, phase: PhotoPhase, s: Stamp): DefectItem => {
  const [tech, date, time] = PHASE_STAMP_FIELDS[phase];
  return { ...item, [tech]: s.by, [date]: s.date, [time]: s.time };
};

// A new defect without photos stamps the phase of its status.
const stampTechnician = (item: DefectItem, phases: PhotoPhase[]): DefectItem => {
  const s = currentStamp();
  return s ? phases.reduce((next, phase) => setPhaseStamp(next, phase, s), item) : item;
};

// A photo about to leave `source`: it carries who put it in its phase. Older photos don't
// know, so they take the source defect's technician/date/time for that phase.
const withPhotoStamp = <T extends DefectPhoto | string>(photo: T, source: DefectItem): T => {
  if (typeof photo === 'string') return photo;
  const p = photo as DefectPhoto;
  if (p.by) return photo;
  const [tech, date, time] = PHASE_STAMP_FIELDS[p.phase];
  const by = source[tech] || '';
  return (by ? { ...p, by, date: source[date] || '', time: source[time] || '' } : p) as T;
};

/**
 * Keeps each phase's technician/date/time in line with the photos, after any photo change:
 * - a photo added (or put into another phase) now stamps the editor and the current time;
 * - a photo moved in from another defect stamps whoever put it in that phase, and when;
 * - administrators changing a photo's phase keep whoever took it (stampPolicy), not themselves;
 * - when the last photo of a phase is deleted or moved away, that phase's fields are emptied;
 * - the status follows the photos: After → COMPLETED, else During → IN PROGRESS, else BEFORE.
 * Reordering, and photos that didn't change, leave the fields and the status as they are.
 */
const reconcilePhotoStamps = (before: DefectItem | undefined, after: DefectItem): DefectItem => {
  const urlOf = (p: DefectPhoto | string) => (typeof p === 'string' ? p : p.url);
  const phaseOf = (p: DefectPhoto | string, i: number): PhotoPhase =>
    typeof p === 'string' ? (i >= 6 ? 'COMPLETED' : i >= 3 ? 'IN PROGRESS' : 'BEFORE') : p.phase;
  const oldPhase = new Map((before?.photos || []).map((p, i) => [urlOf(p), phaseOf(p, i)] as const));
  const now = currentStamp();
  let next = after;
  let photos = after.photos;
  let changed = false;

  after.photos.forEach((p, i) => {
    const phase = phaseOf(p, i);
    const was = oldPhase.get(urlOf(p));
    if (was === phase) return;
    changed = true;
    const own = typeof p === 'object' && p.by ? { by: p.by, date: p.date || '', time: p.time || '' } : null;
    const carried = was === undefined ? own : null;
    // An administrator re-sorting a photo already here: its own stamp, or (older photos) the one
    // the defect has for the phase it was in. Never the administrator's name.
    const resorting = was !== undefined && stampPolicy.keepUploader;
    const kept = resorting ? own || phaseStampOf(before, was) : null;
    const s = carried || kept || (resorting ? null : now);
    if (!s) return;
    next = setPhaseStamp(next, phase, s);
    if (!carried) {
      if (photos === after.photos) photos = [...photos];
      photos[i] = { ...(typeof p === 'object' ? p : { url: p, phase, slot: i + 1 }), by: s.by, date: s.date, time: s.time };
    }
  });

  (Object.keys(PHASE_STAMP_FIELDS) as PhotoPhase[]).forEach(phase => {
    const had = (before?.photos || []).some((p, i) => phaseOf(p, i) === phase);
    const has = after.photos.some((p, i) => phaseOf(p, i) === phase);
    if (had && !has) next = setPhaseStamp(next, phase, { by: '', date: '', time: '' });
  });

  const present = new Set(after.photos.map(urlOf));
  if (changed || (before?.photos || []).some(p => !present.has(urlOf(p)))) {
    const phases = new Set(after.photos.map(phaseOf));
    const status: DefectStatus | null = phases.has('COMPLETED')
      ? 'COMPLETED'
      : phases.has('IN PROGRESS')
      ? 'IN PROGRESS'
      : phases.has('BEFORE')
      ? 'BEFORE'
      : null;
    if (status && status !== next.status) next = { ...next, status };
  }

  return photos === after.photos ? next : { ...next, photos };
};

const normalizeItems = (rawItems: DefectItem[]): DefectItem[] => {
  return rawItems.map(item => ({
    ...item,
    photos: sortPhotosByPhase(item.photos).map((p: any, idx: number) => {
      if (typeof p === 'string') {
        const phase: PhotoPhase = idx >= 6 ? 'COMPLETED' : idx >= 3 ? 'IN PROGRESS' : 'BEFORE';
        return {
          url: p,
          phase,
          slot: idx + 1,
        };
      }
      return p;
    }),
  }));
};

export default function App() {
  const { t } = useI18n();
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  // Chosen on the start screen; kept for the browser session so a reload doesn't ask again.
  const [role, setRole] = useState<AppRole | null>(() => {
    try {
      const stored = sessionStorage.getItem(ROLE_KEY);
      return stored === 'editor' || stored === 'client' ? stored : null;
    } catch {
      return null;
    }
  });
  // Clients with an account may still save their comments (see canSave below).
  // Editors signed in with the administrator PIN can delete; the other editor PIN can't.
  const [access, setAccess] = useState<AccessLevel>(() => {
    try {
      return sessionStorage.getItem(ACCESS_KEY) === 'admin' ? 'admin' : 'user';
    } catch {
      return 'user';
    }
  });

  // Signed in with an account: its profile (role, name). Null with the PIN or as a guest client.
  const [account, setAccount] = useState<Profile | null>(null);

  // Projects this person can see (undefined while loading; null: the database has no projects
  // yet, so only Cronulla, as before). Only editable projects (Cronulla) can be changed.
  const [projects, setProjects] = useState<Project[] | null | undefined>(undefined);
  useEffect(() => {
    if (account) fetchProjects().then(setProjects);
  }, [account]);
  const project = projects ? projects.find(p => p.id === CURRENT_PROJECT) : undefined;
  // Its facade drawings uploaded from the web (Projects → edit).
  setUploadedStageImages(project?.stage_images);
  setProjectGrid(project?.grid);
  // A client with a single project goes straight into it.
  useEffect(() => {
    if (projects && projects.length === 1 && projects[0].id !== CURRENT_PROJECT) openProject(projects[0].id);
  }, [projects]);
  const projectEditable = projects ? !!project?.editable : true;

  // What the person may do: their account's role in the permissions table (Data → Users →
  // Permissions). Guests (no account) only view.
  const [permTable, setPermTable] = useState(defaultTable);
  useEffect(() => {
    fetchPermissionTable().then(setPermTable);
  }, [account]);
  const realRole: RoleKey | null = account
    ? roleOf(account)
    : role === 'editor'
    ? access === 'admin'
      ? 'admin'
      : 'team_leader'
    : null;
  // Administrators can look at the app as another role sees it (Profile → View as): the buttons
  // and permissions of that role, until they go back. Only on this device and this tab; the
  // database still knows who they are.
  const [viewAs, setViewAsState] = useState<RoleKey | null>(() => {
    try {
      const v = sessionStorage.getItem(VIEW_AS_KEY) as RoleKey | null;
      return v && v !== 'admin' && ROLES.some(r => r.role === v) ? v : null;
    } catch {
      return null;
    }
  });
  const setViewAs = useCallback((next: RoleKey | null) => {
    const v = next && next !== 'admin' ? next : null;
    setViewAsState(v);
    try {
      if (v) sessionStorage.setItem(VIEW_AS_KEY, v);
      else sessionStorage.removeItem(VIEW_AS_KEY);
    } catch {}
  }, []);
  const viewing = realRole === 'admin' && viewAs ? viewAs : null;
  const effectiveRole: RoleKey | null = viewing || realRole;
  const readOnly = role !== 'editor' || !projectEditable || viewing === 'client';
  // In a project for viewing only the team's own tools stay (export, history, users).
  const can = useCallback(
    (p: Permission) =>
      !!effectiveRole && !!permTable[effectiveRole]?.has(p) && (projectEditable || VIEW_ONLY_PERMISSIONS.has(p)),
    [effectiveRole, permTable, projectEditable]
  );
  const canDelete = can('defects.delete');
  // Who may write to the database: editors, and client accounts allowed to comment.
  const canSave = !readOnly || can('comments.client');

  // Defect types catalogue (Edit defect → Manage types).
  const [defectTypes, setDefectTypes] = useState(DEFECT_TYPES);
  const reloadDefectTypes = useCallback(() => {
    fetchDefectTypes().then(setDefectTypes);
  }, []);
  useEffect(reloadDefectTypes, [reloadDefectTypes]);
  const defectTypesValue = useMemo(() => ({ types: defectTypes, reload: reloadDefectTypes }), [defectTypes, reloadDefectTypes]);
  const isAccountAdmin = !!account && can('users.manage');
  stampPolicy.keepUploader = effectiveRole === 'admin';
  // Data → Users: managing accounts, or just sending invitations.
  const canOpenUsers = !!account && (can('users.manage') || can('users.invite') || can('team.view'));
  // Signed in: shows as connected to the people who can see the team.
  useEffect(() => (account ? joinPresence(account) : undefined), [account]);
  const [isUsersOpen, setIsUsersOpen] = useState(false);

  // `fresh`: just signed in on the start screen. The page reloads so the defects load with the
  // new session (without one the database shows none).
  const handleSelectRole = useCallback((next: AppRole | null, level: AccessLevel = 'user', profile?: Profile, fresh = false) => {
    setRole(next);
    setAccess(level);
    setAccount(profile || null);
    try {
      if (next) sessionStorage.setItem(ROLE_KEY, next);
      else sessionStorage.removeItem(ROLE_KEY);
      if (next === 'editor') sessionStorage.setItem(ACCESS_KEY, level);
      else sessionStorage.removeItem(ACCESS_KEY);
      if (next && profile) sessionStorage.setItem(AUTH_KEY, 'account');
      else sessionStorage.removeItem(AUTH_KEY);
    } catch {}
    if (fresh && profile) window.location.reload();
  }, []);

  // The sign out must finish first: the sign-in screen enters straight back in while the
  // session is still there (it took two taps to leave).
  const handleLogout = useCallback(async () => {
    if (account) await signOut().catch(e => console.warn('Sign out failed', e));
    setViewAs(null);
    handleSelectRole(null);
  }, [account, handleSelectRole, setViewAs]);

  // Signed in with an account: its current level on every load (an administrator may have
  // changed it or removed the access meanwhile). `profileChecked`: that check is over (offline it
  // fails, and the app opens with what this device has).
  const [profileChecked, setProfileChecked] = useState(false);
  useEffect(() => {
    let authed = false;
    try {
      authed = sessionStorage.getItem(AUTH_KEY) === 'account';
    } catch {}
    if (!supabase) return;
    if (!authed) {
      // An editor session from the old PIN, or a guest client: accounts only now.
      if (role) handleSelectRole(null);
      return;
    }
    fetchMyProfile()
      .then(profile => {
        if (profile && isUsable(profile)) {
          storeUserName(profile.name);
          const r = roleOf(profile);
          handleSelectRole(r === 'client' ? 'client' : 'editor', r === 'admin' ? 'admin' : 'user', profile);
        } else {
          signOut();
          handleSelectRole(null);
        }
      })
      .catch(() => {})
      .finally(() => setProfileChecked(true));
  }, [handleSelectRole]);

  // Load initial data from this device's copy if present
  const [items, setItems] = useState<DefectItem[]>(() => {
    const snap = supabase ? readSnapshot() : null;
    if (snap && snap.items.length > 0) return normalizeItems(snap.items);
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return normalizeItems(parsed);
        }
      }
    } catch (e) {
      console.warn('Failed to load stored defects', e);
    }
    // Without Supabase (local use only) the sample data is loaded below.
    return [];
  });
  useEffect(() => {
    if (supabase || items.length > 0) return;
    import('./data/initialData').then(m => setItems(prev => (prev.length > 0 ? prev : m.INITIAL_DEFECTS)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep this device's copy: with Supabase, the last synced database state and its time (the
  // next load only downloads what changed since); without it, the list itself.
  const stampsRef = useRef<Stamps>(readSnapshot()?.stamps || {});
  useEffect(() => {
    try {
      if (supabase) {
        if (!syncedRef.current) return;
        const stamps = mergeStamps(stampsRef.current, liveStamps);
        localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ savedAt: Date.now(), stamps, items: syncedRef.current }));
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      }
    } catch (e) {
      console.warn('Failed to persist to localStorage', e);
    }
  }, [items]);

  // From the database: only what changed since this device's copy when it's recent, otherwise
  // everything. Saves most of Supabase's download traffic (opening and coming back to the app).
  const loadFromServer = useCallback(async (base: DefectItem[] | null, savedAt = Date.now()) => {
    const stamps = mergeStamps(stampsRef.current, liveStamps);
    const fresh = Date.now() - savedAt < SNAPSHOT_MAX_AGE && Object.keys(stamps).length > 0;
    const result = base && base.length > 0 && fresh ? await fetchDefectsDelta(base, stamps) : await fetchDefectsFull();
    stampsRef.current = result.stamps;
    return result.items;
  }, []);

  // Supabase sync. `syncedRef` is the last snapshot known to match the database;
  // null until the first load succeeds, so a failed load never overwrites remote data.
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(supabase ? 'loading' : 'local');
  const syncedRef = useRef<DefectItem[] | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = readSnapshot();
        const remote = await loadFromServer(snap ? normalizeItems(snap.items) : null, snap?.savedAt);
        if (cancelled) return;
        if (remote.length === 0) {
          // Empty answer: show it as empty. This browser's saved copy is never uploaded in its
          // place (it could be old, or the answer empty because of a permissions problem).
          syncedRef.current = [];
          itemsRef.current = [];
          setItems([]);
          setSyncStatus('synced');
        } else {
          const normalized = normalizeItems(remote);
          syncedRef.current = normalized;
          setItems(normalized);
          setSyncStatus('synced');
        }
      } catch (e) {
        console.error('Failed to load defects from Supabase', e);
        if (!cancelled) setSyncStatus('error');
      }
    })();

    const unsubscribe = subscribeToDefects(
      (item, position, clientId) => {
        // A renumbering only changed the "No". Its copy of the rest can be older than what this
        // device has (it may arrive late, after a photo was deleted here), so only the number is taken.
        if (clientId === RENUMBER_CLIENT && itemsRef.current.some(i => i.id === item.id)) {
          const withNo = (i: DefectItem) => (i.id === item.id && i.rowNo !== item.rowNo ? { ...i, rowNo: item.rowNo } : i);
          // A row that isn't waiting to be saved is the same object in both lists and must stay
          // so: two separate copies would look like an edit made here, and the next save would
          // write every renumbered row again.
          const inSync = itemsRef.current === syncedRef.current;
          const oldSynced = syncedRef.current?.find(i => i.id === item.id);
          const newSynced = oldSynced && withNo(oldSynced);
          if (syncedRef.current && oldSynced !== newSynced) {
            syncedRef.current = syncedRef.current.map(i => (i === oldSynced ? newSynced! : i));
          }
          itemsRef.current =
            inSync && syncedRef.current
              ? syncedRef.current
              : itemsRef.current.map(i => (i.id !== item.id ? i : i === oldSynced ? newSynced! : withNo(i)));
          setItems(itemsRef.current);
          return;
        }
        const remote = normalizeItems([item])[0];
        const synced = syncedRef.current?.find(i => i.id === remote.id);
        const local = itemsRef.current.find(i => i.id === remote.id);
        const meta = { modifiedAt: remote.modifiedAt, modifiedBy: remote.modifiedBy };
        let forSynced = remote;
        let forItems = remote;
        if (synced && sameData(synced, remote)) {
          // Only the change time / person moved: keep our copy (it may hold changes not saved yet).
          forSynced = { ...synced, ...meta };
          forItems = local && local !== synced ? { ...local, ...meta } : forSynced;
        } else if (local && synced && local !== synced) {
          // Someone else changed a row we're changing too: keep both sets of changes.
          forItems = {
            ...mergeItem(withoutModified(synced), withoutModified(local), withoutModified(remote)),
            modifiedAt: local.modifiedAt,
            modifiedBy: local.modifiedBy,
          };
        }
        if (syncedRef.current) syncedRef.current = applyRemoteChange(syncedRef.current, { type: 'upsert', item: forSynced, position });
        itemsRef.current = applyRemoteChange(itemsRef.current, { type: 'upsert', item: forItems, position });
        setItems(itemsRef.current);
      },
      id => {
        const change: RemoteChange = { type: 'delete', id };
        if (syncedRef.current) syncedRef.current = applyRemoteChange(syncedRef.current, change);
        // itemsRef too, right away: another live update arriving before the next render starts
        // from itemsRef, and would otherwise bring the deleted defect back (and save it again).
        itemsRef.current = applyRemoteChange(itemsRef.current, change);
        setItems(itemsRef.current);
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Push local changes to Supabase (debounced, one save at a time).
  useEffect(() => {
    if (!supabase || !canSave || syncedRef.current === null || items === syncedRef.current) return;
    const timer = setTimeout(() => {
      const prev = syncedRef.current;
      if (!prev) return;
      syncedRef.current = items;
      setSyncStatus('saving');
      saveQueueRef.current = saveQueueRef.current
        .then(() => syncDefects(prev, items, normalizeItems))
        .then(changed => {
          if (changed.length > 0) {
            // Rows someone else had changed meanwhile were merged: show the merged version,
            // unless this device edited them again since.
            const savedById = new Map(items.map(i => [i.id, i]));
            const mergedById = new Map(normalizeItems(changed).map(i => [i.id, i]));
            const withMerged = (list: DefectItem[]) =>
              list.map(i => (mergedById.has(i.id) && savedById.get(i.id) === i ? mergedById.get(i.id)! : i));
            const upToDate = itemsRef.current === items;
            if (syncedRef.current) syncedRef.current = withMerged(syncedRef.current);
            if (upToDate && syncedRef.current) {
              itemsRef.current = syncedRef.current;
              setItems(syncedRef.current);
            } else {
              itemsRef.current = withMerged(itemsRef.current);
              setItems(itemsRef.current);
            }
            if (upToDate) setSyncStatus('synced');
            return;
          }
          if (syncedRef.current === items) setSyncStatus('synced');
        })
        .catch(e => {
          console.error('Failed to save defects to Supabase', e);
          syncedRef.current = prev;
          setSyncStatus('error');
        });
    }, 600);
    return () => clearTimeout(timer);
  }, [items, canSave]);

  // View Mode
  const [viewMode, setViewMode] = useState<ViewMode>('rows');

  // Filter State
  const [filters, setFilters] = useState<FilterState>({
    searchQuery: '',
    orientations: [],
    defects: [],
    urgencies: [],
    statuses: [],
    drops: [],
    levels: [],
    technicians: [],
    hasPhotosOnly: false,
    noPhotosOnly: false,
    clientCommentOnly: false,
  });

  // Toast notification state
  const [toast, setToast] = useState<{ message: string; undoable: boolean } | null>(null);

  const showToast = useCallback((message: string, undoable = false) => {
    const next = { message, undoable };
    setToast(next);
    setTimeout(() => {
      setToast(prev => (prev === next ? null : prev));
    }, undoable ? 6000 : 3000);
  }, []);

  // Undo history for editor actions. `itemsRef` lets consecutive actions build on each other
  // without waiting for a re-render.
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  // Undone actions, for Redo (Ctrl + Y). Each holds the undo itself: redoing reverts it.
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([]);

  // Reload everything from the database. Pending local edits are saved first so none are lost.
  // `quiet`: automatic refresh (e.g. when the phone comes back to the app), without a toast.
  const [reloading, setReloading] = useState(false);
  const reloadingRef = useRef(false);
  const refreshFromServer = useCallback(
    async (quiet: boolean) => {
      if (!supabase || reloadingRef.current || syncedRef.current === null) return;
      reloadingRef.current = true;
      if (!quiet) setReloading(true);
      try {
        await saveQueueRef.current;
        const synced = syncedRef.current;
        if (canSave && synced && itemsRef.current !== synced) {
          await syncDefects(synced, itemsRef.current, normalizeItems);
        }
        const started = itemsRef.current;
        const normalized = normalizeItems(await loadFromServer(syncedRef.current));
        // Anything edited on this device while loading is kept (and saved by the next sync).
        // Live updates that arrived meanwhile (other people's changes, the new numbers of a
        // renumbering) are not edits made here: those rows are the same object in the saved
        // copy, and counting them made this device write hundreds of rows again.
        const current = itemsRef.current;
        const startedById = new Map(started.map(i => [i.id, i]));
        const savedById = new Map((syncedRef.current || []).map(i => [i.id, i]));
        const editedById = new Map(
          current.filter(i => startedById.get(i.id) !== i && savedById.get(i.id) !== i).map(i => [i.id, i])
        );
        // A defect created here while loading isn't in the server's answer yet: it stays at the end.
        const loadedIds = new Set(normalized.map(i => i.id));
        const createdHere = current.filter(i => editedById.has(i.id) && !startedById.has(i.id) && !loadedIds.has(i.id));
        const next =
          editedById.size > 0 ? [...normalized.map(i => editedById.get(i.id) || i), ...createdHere] : normalized;
        syncedRef.current = normalized;
        itemsRef.current = next;
        setItems(next);
        setSyncStatus(next === normalized ? 'synced' : 'saving');
        if (!quiet) showToast(t('Datos actualizados: {n} defectos', { n: normalized.length }));
      } catch (e) {
        console.error('Failed to reload defects', e);
        if (!quiet) setSyncStatus('error');
      } finally {
        reloadingRef.current = false;
        if (!quiet) setReloading(false);
      }
    },
    [canSave, showToast, t, loadFromServer]
  );
  const handleReload = useCallback(() => refreshFromServer(false), [refreshFromServer]);

  // Administrators: sort and renumber every defect (Stage, Drop, Level), same order as the sheet.
  const handleRenumber = useCallback(async () => {
    if (!window.confirm(t('¿Ordenar y renumerar todos los defectos por Stage, Drop y Level? Los números (Nº) cambiarán.'))) return;
    try {
      await saveQueueRef.current;
      await renumberDefects();
      await refreshFromServer(true);
      showToast(t('Defectos ordenados y renumerados'));
    } catch (e) {
      console.error('Failed to renumber defects', e);
      showToast(t('No se pudo renumerar. Inténtalo de nuevo.'));
    }
  }, [refreshFromServer, showToast, t]);

  // Phones drop the live connection while the screen is off or the app is in the background, and
  // changes made by others meanwhile never arrive. Catch up whenever the app is shown again.
  useEffect(() => {
    if (!supabase) return;
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 15000) refreshFromServer(true);
    };
    const onOnline = () => refreshFromServer(true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, [refreshFromServer]);

  const updateItems = useCallback((updater: (prev: DefectItem[]) => DefectItem[], label: string) => {
    const before = itemsRef.current;
    const beforeById = new Map(before.map(i => [i.id, i]));
    // Rows touched by the action get their photos back in Before → During → After order, and
    // the time of the change (for the "Recent changes" sort; the database keeps its own copy).
    const now = new Date().toISOString();
    const user = getStoredUserName();
    const after = updater(before).map(i => {
      if (beforeById.get(i.id) === i) return i;
      return { ...i, photos: sortPhotosByPhase(i.photos), modifiedAt: now, modifiedBy: user ? canonicalPerson(user) : i.modifiedBy };
    });
    if (after.every((i, n) => before[n] === i) && after.length === before.length) return;
    itemsRef.current = after;
    setItems(after);
    setHistory(h => [...h.slice(-(MAX_HISTORY - 1)), { label, before, after }]);
    setRedoStack([]); // a new action ends what could be redone
    logHistory(getStoredUserName(), diffForHistory(before, after, label));
  }, []);

  const handleUndo = useCallback(() => {
    const entry = history[history.length - 1];
    if (!entry || readOnly) return;
    setHistory(history.slice(0, -1));
    const current = itemsRef.current;
    const next = revertEntry(current, entry);
    itemsRef.current = next;
    setItems(next);
    setRedoStack(r => [...r.slice(-(MAX_HISTORY - 1)), { label: entry.label, before: current, after: next }]);
    logHistory(getStoredUserName(), [
      { action: 'undo', defect_id: null, row_no: null, details: { label: entry.label } },
      ...diffForHistory(current, next, entry.label).filter(r => r.action !== 'bulk'),
    ]);
    showToast(t('Deshecho: {label}', { label: entry.label }));
  }, [history, readOnly, showToast, t]);

  // Redo: does again the last action that was undone (and it can be undone once more).
  const handleRedo = useCallback(() => {
    const undo = redoStack[redoStack.length - 1];
    if (!undo || readOnly) return;
    setRedoStack(redoStack.slice(0, -1));
    const current = itemsRef.current;
    const next = revertEntry(current, undo);
    itemsRef.current = next;
    setItems(next);
    setHistory(h => [...h.slice(-(MAX_HISTORY - 1)), { label: undo.label, before: current, after: next }]);
    logHistory(getStoredUserName(), [
      { action: 'undo', defect_id: null, row_no: null, details: { label: t('Rehacer: {label}', { label: undo.label }) } },
      ...diffForHistory(current, next, undo.label).filter(r => r.action !== 'bulk'),
    ]);
    showToast(t('Rehecho: {label}', { label: undo.label }));
  }, [redoStack, readOnly, showToast, t]);

  // Outside text fields: Cmd/Ctrl + Z undoes; Ctrl + Y (or Cmd/Ctrl + Shift + Z) redoes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      const redo = key === 'y' || (key === 'z' && e.shiftKey);
      if (!redo && key !== 'z') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      e.preventDefault();
      if (redo) handleRedo();
      else handleUndo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  // Modal States
  const [editingItem, setEditingItem] = useState<DefectItem | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Lightbox State
  const [lightboxItem, setLightboxItem] = useState<DefectItem | null>(null);
  const [lightboxPhotoIndex, setLightboxPhotoIndex] = useState<number>(0);
  const lightboxRef = useRef<{ itemId?: string; index: number }>({ index: 0 });
  lightboxRef.current = { itemId: lightboxItem?.id, index: lightboxPhotoIndex };

  // Filter items
  const applyFilters = useCallback((f: FilterState) => {
    return items.filter(item => {
      // Search query
      if (f.searchQuery) {
        const q = f.searchQuery.toLowerCase().trim();
        const matches =
          item.rowNo.toLowerCase().includes(q) ||
          item.defect.toLowerCase().includes(q) ||
          item.orientation.toLowerCase().includes(q) ||
          item.drop.toLowerCase().includes(q) ||
          item.level.toLowerCase().includes(q) ||
          item.comment.toLowerCase().includes(q) ||
          item.technicianStart.toLowerCase().includes(q) ||
          item.technicianCompleted.toLowerCase().includes(q) ||
          (item.modifiedBy || '').toLowerCase().includes(q) ||
          item.projectName.toLowerCase().includes(q) ||
          (item.customTags || []).some(t => t.toLowerCase().includes(q));

        if (!matches) return false;
      }

      // Orientations
      if (f.orientations.length > 0 && !f.orientations.includes(item.orientation)) {
        return false;
      }

      // Defects
      if (f.defects.length > 0 && !f.defects.includes(item.defect)) {
        return false;
      }

      // Urgencies
      if (f.urgencies.length > 0 && !f.urgencies.includes(item.urgency)) {
        return false;
      }

      // Statuses
      if (f.statuses.length > 0 && !f.statuses.includes(item.status)) {
        return false;
      }

      // Drops
      if (f.drops.length > 0 && !f.drops.includes(item.drop)) {
        return false;
      }

      // Levels
      if (f.levels.length > 0 && !f.levels.includes(item.level)) {
        return false;
      }

      // Technicians
      if (
        f.technicians.length > 0 &&
        !f.technicians.includes(canonicalPerson(item.modifiedBy || ''))
      ) {
        return false;
      }

      // Has photos only
      if (f.hasPhotosOnly && item.photos.length === 0) {
        return false;
      }
      if (f.noPhotosOnly && item.photos.length > 0) {
        return false;
      }
      if (f.noMeasuresOnly && !missingMeasure(item, defectTypes)) {
        return false;
      }
      if (f.clientCommentOnly && !item.clientComment?.trim()) {
        return false;
      }
      if (f.myWork && item[WORK_FIELD[f.myWork.step]] !== f.myWork.person) {
        return false;
      }

      return true;
    });
  }, [items, defectTypes]);
  const filteredItems = useMemo(() => applyFilters(filters), [applyFilters, filters]);
  // The elevation grid always shows every drop and level; the selected ones are highlighted.
  const elevationItems = useMemo(
    () => applyFilters({ ...filters, drops: [], levels: [] }),
    [applyFilters, filters]
  );

  // Display-only ordering; the stored order (and the Google Sheet) are untouched.
  const [sort, setSort] = useState<SortState>(() => {
    try {
      const stored = parseStoredSort(JSON.parse(localStorage.getItem(SORT_KEY) || 'null'));
      if (stored) return stored;
    } catch {}
    // Default: by row number, the same order as the Google Sheet.
    return { keys: ['number'], direction: 'asc' };
  });

  const handleSortChange = useCallback((next: SortState) => {
    setSort(next);
    try {
      localStorage.setItem(SORT_KEY, JSON.stringify(next));
    } catch {}
  }, []);

  const sortedItems = useMemo(
    () => sortDefects(filteredItems, sort),
    [filteredItems, sort]
  );

  // The list is shown a page at a time: rendering ~1,500 rows with their photos at once is slow.
  const pageSize = viewMode === 'rows' || viewMode === 'matrix' ? 25 : viewMode === 'photos' ? 20 : 50;
  const pageCount = Math.max(1, Math.ceil(sortedItems.length / pageSize));
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [filters, sort, viewMode]);
  const currentPage = Math.min(page, pageCount);
  const pagedItems = useMemo(
    () => sortedItems.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [sortedItems, currentPage, pageSize]
  );
  const mainRef = useRef<HTMLElement>(null);
  const goToPage = useCallback((next: number) => {
    setPage(next);
    const top = (mainRef.current?.getBoundingClientRect().top ?? 0) + window.scrollY - 120;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, []);
  // Previous / next defect inside the photo viewer, following the list as filtered and sorted.
  const lightboxNav = useMemo(() => {
    if (!lightboxItem) return undefined;
    const inList = sortedItems.some(i => i.id === lightboxItem.id);
    const list = inList ? sortedItems : items;
    const idx = list.findIndex(i => i.id === lightboxItem.id);
    if (idx < 0) return undefined;
    const open = (n: number) => () => {
      setLightboxItem(list[n]);
      setLightboxPhotoIndex(0);
      // Keep the list on the page of the defect being viewed, for when the viewer closes.
      if (inList) setPage(Math.floor(n / pageSize) + 1);
    };
    return {
      index: idx,
      total: list.length,
      onPrev: idx > 0 ? open(idx - 1) : undefined,
      onNext: idx < list.length - 1 ? open(idx + 1) : undefined,
    };
  }, [lightboxItem, sortedItems, items, pageSize]);

  const pager = (
    <Pagination page={currentPage} pageCount={pageCount} total={sortedItems.length} pageSize={pageSize} onChange={goToPage} />
  );

  // Multi-select for bulk delete (editor only).
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const lastSelectedRef = useRef<string | null>(null);
  // Selecting is for deleting several defects at once: administrators only.
  const selectionActive = selecting && canDelete;

  // Only what is visible counts, so hidden (filtered-out) selections are never deleted.
  const visibleSelected = useMemo(
    () => (selectionActive ? sortedItems.filter(i => selectedIds.has(i.id)) : []),
    [selectionActive, sortedItems, selectedIds]
  );

  const handleToggleSelect = useCallback(
    (id: string, shiftKey: boolean) => {
      const anchor = lastSelectedRef.current;
      lastSelectedRef.current = id;
      setSelectedIds(prev => {
        const next = new Set(prev);
        const select = !prev.has(id);
        if (shiftKey && anchor && anchor !== id) {
          // Shift + click: apply to the whole range between the last click and this one.
          const ids = sortedItems.map(i => i.id);
          const a = ids.indexOf(anchor);
          const b = ids.indexOf(id);
          if (a >= 0 && b >= 0) {
            ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => (select ? next.add(x) : next.delete(x)));
            return next;
          }
        }
        if (select) next.add(id);
        else next.delete(id);
        return next;
      });
    },
    [sortedItems]
  );

  const exitSelection = useCallback(() => {
    setSelecting(false);
    setSelectedIds(new Set());
    lastSelectedRef.current = null;
  }, []);

  // Top of the list: compact sort button and page numbers on one row. The select button is only
  // shown on larger screens; on phones selection starts by long-pressing a defect.
  const handleLongPressSelect = useCallback(
    (id: string) => {
      if (!canDelete) return;
      setSelecting(true);
      setSelectedIds(prev => new Set(prev).add(id));
      lastSelectedRef.current = id;
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(30);
    },
    [canDelete]
  );
  const topBar = (
    <Pagination
      page={currentPage}
      pageCount={pageCount}
      total={sortedItems.length}
      pageSize={pageSize}
      onChange={goToPage}
      leading={
        <>
          <SortBar sort={sort} onChange={handleSortChange} compact />
          {canDelete && viewMode !== 'photos' && (
            <button
              onClick={() => (selecting ? exitSelection() : setSelecting(true))}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                selecting
                  ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {selecting ? <X className="w-3.5 h-3.5" /> : <CheckSquare className="w-3.5 h-3.5" />}
              {selecting ? t('Cancelar selección') : t('Seleccionar')}
            </button>
          )}
        </>
      }
    />
  );

  const stageCounts = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach(i => {
      if (i.orientation) counts.set(i.orientation, (counts.get(i.orientation) || 0) + 1);
    });
    return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true })
    );
  }, [items]);

  const totalPhotos = useMemo(() => {
    return items.reduce((acc, curr) => acc + curr.photos.length, 0);
  }, [items]);

  // Handler: Move photo between rows or within same row
  const handleMovePhoto = useCallback(
    (payload: DragPhotoPayload, targetItemId: string, targetPhotoIndex?: number) => {
      updateItems(prevItems => {
        const sourceItem = prevItems.find(i => i.id === payload.sourceItemId);
        const targetItem = prevItems.find(i => i.id === targetItemId);

        if (!sourceItem || !targetItem) return prevItems;

        // Moving within the same row (reordering)
        if (sourceItem.id === targetItem.id) {
          if (targetPhotoIndex === undefined || targetPhotoIndex === payload.photoIndex) {
            return prevItems;
          }
          const photos = [...sourceItem.photos];
          const [movedPhoto] = photos.splice(payload.photoIndex, 1);
          photos.splice(targetPhotoIndex, 0, movedPhoto);

          showToast(t('Foto reordenada en la fila #{row}', { row: sourceItem.rowNo }), true);
          return prevItems.map(i => (i.id === sourceItem.id ? { ...i, photos } : i));
        }

        // Moving between different rows
        const originalPhoto = withPhotoStamp(sourceItem.photos[payload.photoIndex], sourceItem);
        const resolvedPhase: PhotoPhase = payload.phase || (typeof originalPhoto === 'object' ? originalPhoto.phase : 'BEFORE');
        const movedPhoto: DefectPhoto = {
          ...(typeof originalPhoto === 'object' ? originalPhoto : {}),
          url: payload.photoUrl,
          phase: resolvedPhase,
          slot: (targetPhotoIndex ?? targetItem.photos.length) + 1,
        };

        const sourcePhotos = sourceItem.photos.filter((_, idx) => idx !== payload.photoIndex);
        const targetPhotos = [...targetItem.photos];

        if (targetPhotoIndex !== undefined && targetPhotoIndex >= 0) {
          targetPhotos.splice(targetPhotoIndex, 0, movedPhoto);
        } else {
          targetPhotos.push(movedPhoto);
        }

        showToast(
          t('Foto trasladada de Fila #{a} ({da}) a Fila #{b} ({db})', {
            a: sourceItem.rowNo,
            da: sourceItem.defect,
            b: targetItem.rowNo,
            db: targetItem.defect,
          }),
          true
        );

        return prevItems.map(i => {
          if (i.id === sourceItem.id) return reconcilePhotoStamps(i, { ...i, photos: sourcePhotos });
          if (i.id === targetItem.id) return reconcilePhotoStamps(i, { ...i, photos: targetPhotos });
          return i;
        });
      }, t('mover foto'));
    },
    [showToast, updateItems, t]
  );

  // Handler: move several photos of one defect to another (photos uploaded to the wrong defect).
  // One undoable step; the viewer then shows the target defect on the first moved photo.
  const handleMovePhotos = useCallback(
    (sourceId: string, photoUrls: string[], targetId: string) => {
      const urlOf = (p: DefectPhoto | string) => (typeof p === 'string' ? p : p.url);
      const source = itemsRef.current.find(i => i.id === sourceId);
      const target = itemsRef.current.find(i => i.id === targetId);
      if (!source || !target || source.id === target.id || photoUrls.length === 0) return;
      const moving = new Set(photoUrls);
      const already = new Set(target.photos.map(urlOf));
      const moved = source.photos.filter(p => moving.has(urlOf(p))).map(p => withPhotoStamp(p, source));
      updateItems(
        prev =>
          prev.map(i => {
            if (i.id === source.id) return reconcilePhotoStamps(i, { ...i, photos: i.photos.filter(p => !moving.has(urlOf(p))) });
            if (i.id === target.id)
              return reconcilePhotoStamps(i, { ...i, photos: [...i.photos, ...moved.filter(p => !already.has(urlOf(p)))] });
            return i;
          }),
        t('mover fotos')
      );
      showToast(t('{n} foto(s) movida(s) de #{a} a #{b}', { n: moved.length, a: source.rowNo, b: target.rowNo }), true);
      const updated = itemsRef.current.find(i => i.id === target.id);
      if (updated) {
        setLightboxItem(updated);
        setLightboxPhotoIndex(Math.max(0, updated.photos.findIndex(p => moving.has(urlOf(p)))));
      }
    },
    [showToast, updateItems, t]
  );

  // Handler: Add photo to row
  const handleAddPhoto = useCallback(
    (itemId: string, photoUrl: string, phase: PhotoPhase = 'BEFORE') => {
      updateItems(
        prev =>
          prev.map(i => {
            if (i.id !== itemId) return i;
            const newPhoto: DefectPhoto = {
              url: photoUrl,
              phase,
              slot: i.photos.length + 1,
            };
            return reconcilePhotoStamps(i, { ...i, photos: [...i.photos, newPhoto] });
          }),
        t('añadir foto')
      );
      showToast(t('Fotografía añadida a {phase}', { phase: t(PHASE_LABEL[phase]) }), true);
    },
    [showToast, updateItems, t]
  );

  // Handler: Update photo phase directly
  const handleUpdatePhotoPhase = useCallback(
    (itemId: string, photoIndex: number, newPhase: PhotoPhase) => {
      const old = itemsRef.current.find(i => i.id === itemId)?.photos[photoIndex];
      const url = old === undefined ? undefined : typeof old === 'string' ? old : old.url;
      updateItems(prev =>
        prev.map(item => {
          if (item.id !== itemId) return item;
          const photos = [...item.photos];
          const cur = photos[photoIndex];
          const url = typeof cur === 'string' ? cur : cur.url;
          photos[photoIndex] = {
            ...(typeof cur === 'object' ? cur : {}),
            url,
            phase: newPhase,
            slot: typeof cur === 'object' ? cur.slot : photoIndex + 1,
          };
          return reconcilePhotoStamps(item, { ...item, photos });
        }),
        t('cambiar fase de foto')
      );
      // The photo moves to its new phase group: keep the viewer on it.
      const cur = itemsRef.current.find(i => i.id === itemId);
      const view = lightboxRef.current;
      if (cur && url && view.itemId === itemId && view.index === photoIndex) {
        const idx = cur.photos.findIndex(p => (typeof p === 'string' ? p : p.url) === url);
        if (idx >= 0) setLightboxPhotoIndex(idx);
      }
      showToast(t('Foto cambiada a {phase}', { phase: t(PHASE_LABEL[newPhase]) }), true);
    },
    [showToast, updateItems, t]
  );

  // Handler: Delete photo
  const handleDeletePhoto = useCallback(
    (itemId: string, photoIndex: number) => {
      if (!can('photos.delete')) return;
      updateItems(
        prev =>
          prev.map(i => {
            if (i.id !== itemId) return i;
            return reconcilePhotoStamps(i, {
              ...i,
              photos: i.photos.filter((_, idx) => idx !== photoIndex),
            });
          }),
        t('eliminar foto')
      );
      showToast(t('Fotografía eliminada'), true);
    },
    [showToast, updateItems, t, can]
  );

  // Handler: Quick update status
  const handleQuickUpdateStatus = useCallback(
    (itemId: string, status: DefectStatus) => {
      updateItems(prev => prev.map(i => (i.id === itemId ? { ...i, status } : i)), t('cambiar estado'));
    },
    [updateItems, t]
  );

  // Handler: Quick update urgency
  const handleQuickUpdateUrgency = useCallback(
    (itemId: string, urgency: UrgencyLevel) => {
      updateItems(prev => prev.map(i => (i.id === itemId ? { ...i, urgency } : i)), t('cambiar urgencia'));
    },
    [updateItems, t]
  );

  // Handler: the client's comment (client accounts, or any role with that permission)
  const handleSaveClientComment = useCallback(
    (itemId: string, text: string) => {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const date = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
      const by = account?.name || getStoredUserName();
      updateItems(
        prev =>
          prev.map(i =>
            i.id === itemId ? { ...i, clientComment: text, clientCommentBy: text ? by : '', clientCommentDate: text ? date : '' } : i
          ),
        t('comentario del cliente')
      );
      showToast(t(text ? 'Comentario guardado' : 'Comentario borrado'));
    },
    [account, updateItems, showToast, t]
  );

  // Administrators: delete a client's comment (from the defect or the bell).
  const handleDeleteClientComment = useCallback(
    (itemId: string) => {
      const item = itemsRef.current.find(i => i.id === itemId);
      if (!item?.clientComment?.trim()) return;
      if (!window.confirm(t('¿Borrar el comentario del cliente en #{no}?', { no: item.rowNo }))) return;
      updateItems(
        prev => prev.map(i => (i.id === itemId ? { ...i, clientComment: '', clientCommentBy: '', clientCommentDate: '' } : i)),
        t('comentario del cliente')
      );
      showToast(t('Comentario borrado'));
    },
    [updateItems, showToast, t]
  );

  // Handler: Open Edit Modal
  const handleOpenEdit = useCallback((item: DefectItem) => {
    setEditingItem(item);
    setIsEditModalOpen(true);
  }, []);

  // Handler: Save from Edit Modal
  const handleSaveDefect = useCallback(
    (editedInForm: DefectItem, openedAs?: DefectItem) => {
      // Photos added, re-phased or removed update each phase's technician/date/time;
      // a new defect without photos stamps by its status.
      const previous = itemsRef.current.find(i => i.id === editedInForm.id);
      // The edit form works on a copy taken when it opened. Photos added meanwhile (an upload
      // that finished after opening it) or changes by others are kept: only what was changed
      // in the form is applied.
      const edited =
        openedAs && previous && previous !== openedAs
          ? {
              ...mergeItem(withoutModified(openedAs), withoutModified(editedInForm), withoutModified(previous)),
              modifiedAt: previous.modifiedAt,
              modifiedBy: previous.modifiedBy,
            }
          : editedInForm;
      const stamped =
        !previous && edited.photos.length === 0
          ? stampTechnician(edited, [edited.status])
          : reconcilePhotoStamps(previous, edited);
      // A status chosen in the form wins over the one the photos suggest.
      const updated = previous && edited.status !== previous.status ? { ...stamped, status: edited.status } : stamped;
      updateItems(prev => {
        const exists = prev.some(i => i.id === updated.id);
        if (exists) {
          return prev.map(i => (i.id === updated.id ? updated : i));
        }
        // At the end: a new defect doesn't take the number of the ones already there.
        return [...prev, updated];
      }, t('guardar registro #{row}', { row: updated.rowNo }));
      showToast(t('Registro #{row} guardado', { row: updated.rowNo }), true);
    },
    [showToast, updateItems, t]
  );

  // Handler: Duplicate defect
  const handleDuplicateDefect = useCallback(
    (original: DefectItem) => {
      const duplicate: DefectItem = {
        ...original,
        id: `defect-${Date.now()}`,
        rowNo: `${original.rowNo}-copia`,
        photos: [...original.photos],
        customTags: [...(original.customTags || [])],
      };
      // Right after the original, so the copy gets the next number and the original keeps its own.
      updateItems(prev => {
        const at = prev.findIndex(i => i.id === original.id);
        return at < 0 ? [...prev, duplicate] : [...prev.slice(0, at + 1), duplicate, ...prev.slice(at + 1)];
      }, t('duplicar registro #{row}', { row: original.rowNo }));
      showToast(t('Registro #{row} duplicado', { row: original.rowNo }), true);
    },
    [showToast, updateItems, t]
  );

  // Handler: Delete defect
  const handleDeleteDefect = useCallback(
    (id: string) => {
      if (!canDelete) return;
      const target = items.find(i => i.id === id);
      if (window.confirm(t('¿Estás seguro de eliminar el registro #{row} ({defect})?', { row: target?.rowNo || '', defect: target?.defect || '' }))) {
        updateItems(prev => prev.filter(i => i.id !== id), t('eliminar registro #{row}', { row: target?.rowNo || '' }));
        showToast(t('Registro eliminado'), true);
      }
    },
    [items, showToast, updateItems, t, canDelete]
  );

  // Handler: Delete all selected (visible) defects
  const handleDeleteSelected = useCallback(() => {
    if (!canDelete) return;
    const ids = new Set(visibleSelected.map(i => i.id));
    if (ids.size === 0) return;
    if (!window.confirm(t('¿Eliminar {n} registros seleccionados?\n\nPuedes recuperarlos con el botón "Deshacer".', { n: ids.size }))) return;
    updateItems(prev => prev.filter(i => !ids.has(i.id)), t('eliminar {n} registros', { n: ids.size }));
    setSelectedIds(new Set());
    lastSelectedRef.current = null;
    showToast(t('{n} registros eliminados', { n: ids.size }), true);
  }, [visibleSelected, updateItems, showToast, t, canDelete]);

  // Handler: New Defect
  const handleNewDefect = useCallback(() => {
    const newItem: DefectItem = {
      id: `defect-new-${Date.now()}`,
      // Next free number; the administrator's "Sort and renumber" puts it in place later.
      rowNo: `${items.reduce((max, i) => Math.max(max, parseInt(i.rowNo, 10) || 0), 0) + 1}`,
      projectName: project && project.id !== DEFAULT_PROJECT ? `${project.name.toUpperCase()} JOB` : 'CRONULLA JOB',
      // Blank: the form asks for them, so nothing is saved by mistake with made-up values.
      orientation: '',
      defect: '',
      urgency: 'LOW',
      drop: '',
      level: '',
      photos: [],
      status: 'BEFORE',
      technicianStart: '',
      date1stPhoto: '', // filled in on save (who created it / added photos, and when)
      time1stPhoto: '',
      technicianCompleted: '',
      dateCompleted: '',
      timeCompleted: '',
      mapping: '',
      comment: '',
      baseM: '',
      heightM: '',
      linearMeters: '',
      quantity: '',
      customTags: ['Nuevo'],
    };
    setEditingItem(newItem);
    setIsEditModalOpen(true);
  }, [items, project]);

  // Handler: Open Photo Lightbox
  const handleOpenPhotoLightbox = useCallback((item: DefectItem, photoIndex: number) => {
    setLightboxItem(item);
    setLightboxPhotoIndex(photoIndex);
  }, []);

  // From the History panel: open the changed defect in the photo viewer (at the photo that
  // changed, when there is one). Returns false if the defect no longer exists.
  const handleOpenDefectFromHistory = useCallback(
    (defectId: string, photoUrl?: string) => {
      const item = itemsRef.current.find(i => i.id === defectId);
      if (!item) return false;
      const indexOf = (it: DefectItem) =>
        photoUrl ? it.photos.findIndex(p => (typeof p === 'string' ? p : p.url) === photoUrl) : -1;
      setIsHistoryOpen(false);
      setLightboxItem(item);
      setLightboxPhotoIndex(Math.max(0, indexOf(item)));
      // This copy may be older than the history entry: bring the row from the database, and
      // jump to the photo once it's there.
      fetchDefectsByIds([defectId])
        .then(found => {
          const raw = found.get(defectId);
          const local = itemsRef.current.find(i => i.id === defectId);
          const synced = syncedRef.current?.find(i => i.id === defectId);
          if (!raw || !local || local !== synced) return; // unsaved edits here: leave them
          const fresh = normalizeItems([raw])[0];
          if (JSON.stringify(fresh) === JSON.stringify(local)) return;
          const change: RemoteChange = { type: 'upsert', item: fresh, position: 0 };
          if (syncedRef.current) syncedRef.current = applyRemoteChange(syncedRef.current, change);
          itemsRef.current = applyRemoteChange(itemsRef.current, change);
          setItems(itemsRef.current);
          const idx = indexOf(fresh);
          if (idx >= 0) setLightboxPhotoIndex(idx);
        })
        .catch(e => console.warn('Could not refresh defect', e));
      return true;
    },
    []
  );

  // Handler: Navigate Photo in Lightbox
  const handleNavigatePhoto = useCallback((item: DefectItem, newIndex: number) => {
    setLightboxItem(item);
    setLightboxPhotoIndex(newIndex);
  }, []);

  // Handler: Prompt to Move Photo from Mosaic View
  // Handler: Select Cell from Elevation Matrix (applies Drop & Level filter)
  const handleSelectElevationCell = useCallback((drop: string, level: string) => {
    setFilters(prev => ({
      ...prev,
      drops: [drop],
      levels: [level],
    }));
    // Stay on the elevation tab; the defects of that cell appear under the grid.
    window.setTimeout(() => document.getElementById('elevation-selection')?.scrollIntoView({ behavior: 'smooth' }), 150);
  }, []);

  // Export CSV
  // Export CSV: the dialog chooses the columns and whether only the filtered defects go.
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const handleExportCsv = useCallback(() => setIsExportOpen(true), []);
  const handleDownloadCsv = useCallback((columns: string[], onlyFiltered: boolean) => {
    setIsExportOpen(false);
    // In the order shown on screen.
    const list = onlyFiltered ? sortedItems : sortDefects(items, sort);
    import('./utils/csvParser').then(({ exportCsvColumns }) => {
    const csvData = exportCsvColumns(list, columns);
    const blob = new Blob([csvData], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inspeccion-cronulla-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(t('Archivo CSV exportado exitosamente'));
    });
  }, [items, sortedItems, sort, showToast, t]);

  // Import CSV handler
  const handleImportCsv = useCallback(
    (importedItems: DefectItem[], replace: boolean) => {
      updateItems(prev => {
        if (replace) return importedItems;
        // Append mode: rows whose ID already exists update in place, the rest go on top.
        const byId = new Map(importedItems.map(i => [i.id, i]));
        const updated = prev.map(i => byId.get(i.id) || i);
        const prevIds = new Set(prev.map(i => i.id));
        return [...importedItems.filter(i => !prevIds.has(i.id)), ...updated];
      }, t('importar CSV'));
      showToast(t('{n} registros importados correctamente', { n: importedItems.length }), true);
    },
    [showToast, updateItems, t]
  );


  // A newer version of the app was published. Old tabs (phones keep them open for days) caused
  // lost changes, so the page reloads itself when it is shown again and nothing is waiting to be
  // saved or being edited; otherwise a banner asks to update.
  const newVersion = useNewVersion();

  // Photos kept inside a defect (an upload that failed before uploads reported their errors):
  // an administrator's device moves them to the photo storage, and the defect keeps the link.
  const movingInlineRef = useRef(false);
  useEffect(() => {
    if (!supabase || !isAccountAdmin || movingInlineRef.current) return;
    const inline = (p: DefectPhoto) => p.url.startsWith('data:image');
    const target = items.find(i => i.photos.some(inline));
    if (!target) return;
    movingInlineRef.current = true;
    (async () => {
      try {
        for (const photo of target.photos.filter(inline)) {
          const [head, body] = photo.url.split(',');
          const type = head.match(/data:(.*?);/)?.[1] || 'image/jpeg';
          const bytes = Uint8Array.from(atob(body), c => c.charCodeAt(0));
          const url = await uploadPhoto(new File([bytes], `photo.${type.split('/')[1] || 'jpg'}`, { type }));
          itemsRef.current = itemsRef.current.map(i =>
            i.id === target.id ? { ...i, photos: i.photos.map(x => (x.url === photo.url ? { ...x, url } : x)) } : i
          );
          setItems(itemsRef.current);
        }
        movingInlineRef.current = false;
      } catch (e) {
        console.warn('Could not move an inline photo to the storage', e); // tried again on the next visit
      }
    })();
  }, [items, isAccountAdmin]);
  const safeToReloadRef = useRef(false);
  safeToReloadRef.current =
    itemsRef.current === syncedRef.current && !isEditModalOpen && !isImportModalOpen && !lightboxItem;
  useEffect(() => {
    if (!newVersion) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && safeToReloadRef.current) window.location.reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [newVersion]);

  // Phones: pull the list down from the top to reload the data (or load the new version, if there is one).
  const pull = usePullToRefresh(
    () => (newVersion && safeToReloadRef.current ? window.location.reload() : handleReload()),
    !!role && !!supabase && !isEditModalOpen && !isImportModalOpen && !lightboxItem && !isHistoryOpen && !isUsersOpen && !isExportOpen && !isReportOpen
  );

  if (!role) {
    return <RoleSelectScreen onSelect={handleSelectRole} />;
  }

  // Projects: the list when this one isn't visible to the person (or a client with several
  // hasn't chosen yet). Loading the list: a moment of blank screen rather than the wrong project.
  // Signed in: until the account and its projects are known, a loading screen (not the default
  // project, which a client may not even have).
  const accountPending = (() => {
    try {
      return sessionStorage.getItem(AUTH_KEY) === 'account';
    } catch {
      return false;
    }
  })();
  if (supabase && ((accountPending && !account && !profileChecked) || (account && projects === undefined) || (projects && projects.length === 1 && projects[0].id !== CURRENT_PROJECT))) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-slate-400" />
      </div>
    );
  }
  if (projects && (PICKING_PROJECT || !project || (role === 'client' && !CHOSEN_PROJECT && projects.length > 1))) {
    return (
      <>
        <ProjectsScreen
          projects={projects}
          onOpen={openProject}
          onLogout={handleLogout}
          profile={{
            name: account?.name || getStoredUserName(),
            roleLabel: t(effectiveRole ? ROLES.find(r => r.role === effectiveRole)?.label || '' : 'Cliente'),
            email: account?.email,
            jobTitle: jobTitleOf(account?.job_title) || undefined,
            readOnly: role !== 'editor',
          }}
          onOpenUsers={canOpenUsers ? () => setIsUsersOpen(true) : undefined}
          canEdit={effectiveRole === 'admin'}
          onChanged={() => fetchProjects().then(setProjects)}
        />
        <Suspense fallback={null}>
      {isUsersOpen && canOpenUsers && account && (
            <UsersPanel
              me={account}
              canManage={isAccountAdmin}
              canInvite={isAccountAdmin || can('users.invite')}
              canSeeTeam={can('team.view')}
              onClose={() => setIsUsersOpen(false)}
            />
          )}
        </Suspense>
      </>
    );
  }

  // Defect cards with sort and pages: the Rows view, and under the elevation grid for a selection.
  const rowsList = (
          <div className="space-y-4">
            {topBar}
            {pagedItems.map((item, idx) => (
              <DefectRowCard
                key={item.id}
                item={item}
                index={idx}
                onEdit={handleOpenEdit}
                onDuplicate={handleDuplicateDefect}
                onDelete={handleDeleteDefect}
                onOpenPhotoLightbox={handleOpenPhotoLightbox}
                onMovePhoto={handleMovePhoto}
                onAddPhoto={handleAddPhoto}
                onDeletePhoto={handleDeletePhoto}
                onQuickUpdateStatus={handleQuickUpdateStatus}
                onQuickUpdateUrgency={handleQuickUpdateUrgency}
                onSaveItem={handleSaveDefect}
                onSaveClientComment={can('comments.client') ? handleSaveClientComment : undefined}
                onUpdatePhotoPhase={readOnly ? undefined : handleUpdatePhotoPhase}
                readOnly={readOnly}
                selectable={selectionActive}
                selected={selectionActive && selectedIds.has(item.id)}
                onToggleSelect={handleToggleSelect}
                onLongPress={canDelete ? handleLongPressSelect : undefined}
                canDelete={canDelete}
              />
            ))}
            {pager}
          </div>
  );

  // Shown when no defect matches; the elevation view keeps its Stage / Drop / Level pickers above it.
  const emptyState = (
    <div className="bg-white rounded-xl border border-slate-200 p-12 text-center space-y-3">
      <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
        <Info className="w-6 h-6" />
      </div>
      <h3 className="text-base font-bold text-slate-800">{t('No se encontraron defectos coincidentes')}</h3>
      <p className="text-xs text-slate-500 max-w-md mx-auto">
        {t('Intenta cambiar los filtros seleccionados o el término de búsqueda para ver los registros de inspección.')}
      </p>
      <button
        onClick={() =>
          setFilters({
            searchQuery: '',
            orientations: [],
            defects: [],
            urgencies: [],
            statuses: [],
            drops: [],
            levels: [],
            technicians: [],
            hasPhotosOnly: false,
            noPhotosOnly: false,
            clientCommentOnly: false,
          })
        }
        className="inline-flex items-center gap-1 px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 transition-colors"
      >
        {t('Restablecer Filtros')}
      </button>
    </div>
  );

  return (
    <PermissionsContext.Provider value={can}>
    <DeleteClientCommentContext.Provider value={effectiveRole === 'admin' && !readOnly ? handleDeleteClientComment : null}>
    <DefectTypesContext.Provider value={defectTypesValue}>
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col font-sans antialiased overflow-x-clip">
      {/* What changed in the last update: once per device, for the team (not clients) */}
      {!readOnly && <WhatsNew isAdmin={effectiveRole === 'admin'} />}

      {/* Pull to refresh (phones): follows the finger, spins while reloading */}
      {(pull > 0 || reloading) && (
        <div
          className="fixed top-2 left-1/2 -translate-x-1/2 z-[60] w-10 h-10 rounded-full bg-white border border-slate-200 shadow-lg flex items-center justify-center pointer-events-none"
          style={{ transform: `translate(-50%, ${reloading ? 24 : pull * 0.6}px)`, opacity: reloading ? 1 : Math.min(pull / PULL_TRIGGER, 1) }}
        >
          <RefreshCw
            className={`w-5 h-5 ${pull >= PULL_TRIGGER || reloading ? 'text-slate-900' : 'text-slate-400'} ${reloading ? 'animate-spin' : ''}`}
            style={reloading ? undefined : { transform: `rotate(${pull * 3}deg)` }}
          />
        </div>
      )}

      {/* A newer version was published: offer to load it */}
      {newVersion && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] sm:w-auto flex items-center justify-center gap-3 bg-sky-600 text-white text-xs font-medium px-4 py-2.5 rounded-xl shadow-2xl">
          <span>{t('Hay una versión nueva de la app.')}</span>
          <button
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 px-3 py-1 bg-white text-sky-700 rounded-lg font-bold hover:bg-sky-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t('Actualizar')}
          </button>
        </div>
      )}

      {/* Toast notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-xl flex items-center gap-2 border border-slate-700 animate-in slide-in-from-bottom-3 duration-200">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{toast.message}</span>
          {toast.undoable && !readOnly && history.length > 0 && (
            <button
              onClick={() => {
                setToast(null);
                handleUndo();
              }}
              className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-amber-300 font-semibold transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
              {t('Deshacer')}
            </button>
          )}
        </div>
      )}

      {/* Sync status */}
      <div
        className={`fixed bottom-5 left-5 z-40 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium shadow-md border ${
          syncStatus === 'error'
            ? 'bg-red-50 text-red-700 border-red-200'
            : syncStatus === 'local'
            ? 'bg-amber-50 text-amber-700 border-amber-200'
            : 'bg-white text-slate-600 border-slate-200'
        }`}
        title={syncStatus === 'error' ? t('Revisa la consola del navegador para más detalles') : undefined}
      >
        {syncStatus === 'loading' || syncStatus === 'saving' ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : syncStatus === 'synced' ? (
          <Cloud className="w-3.5 h-3.5 text-emerald-500" />
        ) : (
          <CloudOff className="w-3.5 h-3.5" />
        )}
        {t(
          {
            loading: 'Cargando desde la nube…',
            saving: 'Guardando…',
            synced: 'Sincronizado',
            error: 'Error de sincronización',
            local: 'Solo en este navegador',
          }[syncStatus]
        )}
      </div>

      {/* Administrator looking at the app as another role */}
      {viewing && (
        <div className="flex items-center justify-center gap-2 sm:gap-3 px-3 py-1.5 bg-violet-600 text-white text-xs font-semibold">
          <Eye className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{t('Estás viendo la app como: {role}', { role: t(ROLES.find(r => r.role === viewing)?.label || '') })}</span>
          <button onClick={() => setViewAs(null)} className="shrink-0 px-2.5 py-0.5 rounded-full bg-white text-violet-700 hover:bg-violet-50 font-bold">
            {t('Volver a mi vista')}
          </button>
        </div>
      )}

      {/* Header */}
      <Header
        items={items}
        filteredCount={filteredItems.length}
        totalPhotos={totalPhotos}
        onNewDefect={can('defects.create') ? handleNewDefect : undefined}
        onExportCsv={can('csv.export') ? handleExportCsv : undefined}
        onNewReport={effectiveRole === 'admin' || effectiveRole === 'project_manager' ? () => setIsReportOpen(true) : undefined}
        onOpenImportModal={can('csv.import') ? () => setIsImportModalOpen(true) : undefined}
        onRenumber={supabase && can('renumber') && CURRENT_PROJECT === DEFAULT_PROJECT ? handleRenumber : undefined}
        onOpenHistoryAllowed={can('history.view')}
        showSheetLink={can('sheet.open') && CURRENT_PROJECT === DEFAULT_PROJECT}
        roleLabel={effectiveRole ? ROLES.find(r => r.role === effectiveRole)?.label : undefined}
        readOnly={readOnly}
        isAdmin={effectiveRole === 'admin'}
        onLogout={handleLogout}
        onOpenUsers={canOpenUsers ? () => setIsUsersOpen(true) : undefined}
        userName={account?.name || getStoredUserName()}
        userEmail={account?.email}
        jobTitle={jobTitleOf(account?.job_title) || undefined}
        viaPin={!readOnly && !account && (() => {
          try {
            return sessionStorage.getItem(AUTH_KEY) !== 'account';
          } catch {
            return true;
          }
        })()}
        onUndo={handleUndo}
        undoLabel={history.length > 0 ? history[history.length - 1].label : null}
        onOpenHistory={() => setIsHistoryOpen(true)}
        viewAs={realRole === 'admin' ? { current: viewing, onChange: setViewAs } : undefined}
        onReload={supabase ? handleReload : undefined}
        reloading={reloading}
        projectName={project && project.id !== DEFAULT_PROJECT ? project.name : undefined}
        onOpenProjects={projects && projects.length > 1 ? () => openProject(null) : undefined}
        bell={
          effectiveRole && effectiveRole !== 'client' ? (
            <NotificationsBell
              items={items}
              me={account?.name || getStoredUserName()}
              userId={account?.id || null}
              isAdmin={effectiveRole === 'admin'}
              onOpenDefect={handleOpenDefectFromHistory}
              onDeleteClientComment={effectiveRole === 'admin' && !readOnly ? handleDeleteClientComment : undefined}
            />
          ) : undefined
        }
        onShowMyWork={(step: WorkStep) => {
          // Only those defects: the other filters are cleared so the count matches the profile.
          setFilters({
            searchQuery: '',
            orientations: [],
            defects: [],
            urgencies: [],
            statuses: [],
            drops: [],
            levels: [],
            technicians: [],
            hasPhotosOnly: false,
            noPhotosOnly: false,
            clientCommentOnly: false,
            myWork: { person: account?.name || getStoredUserName(), step },
          });
          window.scrollTo({ top: 0 });
        }}
      />

      {/* Filter and View Mode Controller */}
      <FilterBar
        items={items}
        filters={filters}
        onFilterChange={setFilters}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        filteredCount={filteredItems.length}
        readOnly={readOnly}
      />

      {/* Main View Area */}
      <main
        ref={mainRef}
        className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 ${
          // On computers the table uses the whole width, so every column fits without scrolling.
          viewMode === 'table' ? 'lg:max-w-none lg:px-4' : ''
        }`}
      >
        <Suspense fallback={<div className="flex justify-center py-16 text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>}>
        {filteredItems.length === 0 && viewMode !== 'matrix' ? (
          emptyState
        ) : viewMode === 'rows' ? (
          /* View Mode 1: Detailed Rows with Drag and Drop Photo Reordering */
          rowsList
        ) : viewMode === 'photos' ? (
          /* View Mode 2: Photo Mosaic Grid */
          <>
          {topBar}
          <PhotoMosaicView
            items={pagedItems}
            onOpenPhotoLightbox={handleOpenPhotoLightbox}
            onDeletePhoto={handleDeletePhoto}
            onUpdatePhotoPhase={readOnly ? undefined : handleUpdatePhotoPhase}
            readOnly={readOnly}
            canDelete={can('photos.delete')}
          />
          {pager}
          </>
        ) : viewMode === 'matrix' ? (
          /* View Mode 3: Elevation Matrix (Drop vs Level) */
          <>
          <ElevationMatrixView
            items={filteredItems}
            allItems={elevationItems}
            selectedLevels={filters.levels}
            selectedDrops={filters.drops}
            onSelectLevel={level => setFilters(prev => ({ ...prev, levels: level ? [level] : [] }))}
            onSelectDrop={drop => setFilters(prev => ({ ...prev, drops: drop ? [drop] : [] }))}
            stages={stageCounts}
            selectedStages={filters.orientations}
            onSelectStage={stage => setFilters(prev => ({ ...prev, orientations: stage ? [stage] : [] }))}
            onSelectCell={handleSelectElevationCell}
            onOpenPhotoLightbox={handleOpenPhotoLightbox}
          />
          {/* The defects of the selected drop / level, right here */}
          {(filters.drops.length > 0 || filters.levels.length > 0) && (
            <div id="elevation-selection" className="mt-6 scroll-mt-24">
              {filteredItems.length === 0 ? emptyState : rowsList}
            </div>
          )}
          </>
        ) : (
          /* View Mode 4: Table View */
          <>
          {topBar}
          <TableView
            items={pagedItems}
            onEdit={handleOpenEdit}
            onDelete={handleDeleteDefect}
            onOpenPhotoLightbox={handleOpenPhotoLightbox}
            onQuickUpdateStatus={handleQuickUpdateStatus}
            readOnly={readOnly}
            canDelete={canDelete}
            selectable={selectionActive}
            selectedIds={selectedIds}
            onToggleSelect={handleToggleSelect}
          />
          {pager}
          </>
        )}
        </Suspense>
      </main>

      {/* Bulk selection bar */}
      {selectionActive && (viewMode === 'rows' || viewMode === 'table') && (
        <div className="fixed bottom-16 sm:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] sm:w-auto flex flex-wrap items-center justify-center gap-2 bg-slate-900 text-white text-xs px-4 py-2.5 rounded-xl shadow-2xl border border-slate-700">
          <span className="font-semibold tabular-nums">
            {t('{n} seleccionados', { n: visibleSelected.length })}
          </span>
          <span className="text-slate-500 hidden sm:inline">·</span>
          <button
            onClick={() => setSelectedIds(new Set(sortedItems.map(i => i.id)))}
            className="px-2 py-1 rounded-md hover:bg-white/10 text-slate-200"
          >
            {t('Seleccionar todos ({n})', { n: sortedItems.length })}
          </button>
          {visibleSelected.length > 0 && (
            <button
              onClick={() => setSelectedIds(new Set())}
              className="px-2 py-1 rounded-md hover:bg-white/10 text-slate-200"
            >
              {t('Quitar selección')}
            </button>
          )}
          <button
            onClick={handleDeleteSelected}
            disabled={visibleSelected.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed font-semibold"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {t('Eliminar ({n})', { n: visibleSelected.length })}
          </button>
          <button onClick={exitSelection} title={t('Salir de la selección')} className="p-1.5 rounded-md hover:bg-white/10">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <Suspense fallback={null}>
      {/* Lightbox Modal */}
      {lightboxItem && (
        <PhotoLightbox
          item={items.find(i => i.id === lightboxItem.id) || lightboxItem}
          photoIndex={lightboxPhotoIndex}
          allItems={items}
          onClose={() => setLightboxItem(null)}
          onNavigatePhoto={handleNavigatePhoto}
          onDeletePhoto={handleDeletePhoto}
          onUpdatePhotoPhase={readOnly ? undefined : handleUpdatePhotoPhase}
          onMovePhotos={can('photos.move') ? handleMovePhotos : undefined}
          onSaveItem={readOnly ? undefined : handleSaveDefect}
          onSaveClientComment={can('comments.client') ? handleSaveClientComment : undefined}
          defectNav={lightboxNav}
          readOnly={readOnly}
          canDelete={can('photos.delete')}
        />
      )}

      {/* Edit Defect Modal */}
      {isEditModalOpen && (
        <EditDefectModal
          item={editingItem}
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          onSave={edited => handleSaveDefect(edited, editingItem || undefined)}
          canDelete={can('photos.delete')}
          allItems={items}
          canManageTypes={!!account && can('types.manage')}
        />
      )}

      {/* Import CSV Modal */}
      {isImportModalOpen && can('csv.import') && (
        <ImportCsvModal
          isOpen
          onClose={() => setIsImportModalOpen(false)}
          onImport={handleImportCsv}
          existingItems={items}
          allowReplace={can('csv.import')}
        />
      )}

      {/* Change history */}
      {isHistoryOpen && can('history.view') && (
        <HistoryPanel
          onClose={() => setIsHistoryOpen(false)}
          onOpenDefect={handleOpenDefectFromHistory}
          canClear={can('users.manage')}
          items={items}
        />
      )}

      {isExportOpen && (
        <ExportCsvModal
          totalCount={items.length}
          filteredCount={filteredItems.length}
          items={items}
          filters={filters}
          onFilterChange={setFilters}
          onClose={() => setIsExportOpen(false)}
          onExport={handleDownloadCsv}
        />
      )}

      {isReportOpen && (
        <ReportBuilder
          items={items}
          projectId={CURRENT_PROJECT}
          projectName={project?.name || 'Cronulla'}
          address={project?.address || ''}
          coverUrl={project?.cover_url || ''}
          preparedBy={account?.name || getStoredUserName() || ''}
          canDelete={effectiveRole === 'admin'}
          onClose={() => setIsReportOpen(false)}
        />
      )}

      {isUsersOpen && canOpenUsers && account && (
        <UsersPanel
          me={account}
          canManage={isAccountAdmin}
          canInvite={isAccountAdmin || can('users.invite')}
          canSeeTeam={can('team.view')}
          projectName={project?.name || 'Cronulla'}
          onClose={() => setIsUsersOpen(false)}
        />
      )}
      </Suspense>

      {/* Quiet footer */}
      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>{t('Cronulla Job · Sistema de Control de Inspección en Altura & Defectos de Fachada')}</span>
          <span className="font-mono text-[11px] text-slate-400">
            {t('{n} filas registradas', { n: items.length })} · {readOnly ? t('Solo lectura') : t('Drag & Drop habilitado')}
          </span>
        </div>
        <p className="max-w-7xl mx-auto px-4 mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-400">
          {t('Creado por')} <span className="font-semibold text-slate-600">CIMA &amp; Daniel Vidal</span> · CPR 2026
        </p>
      </footer>
    </div>
    </DefectTypesContext.Provider>
    </DeleteClientCommentContext.Provider>
    </PermissionsContext.Provider>
  );
}
