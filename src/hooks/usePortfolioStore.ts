import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import bundledData from '../data/portfolio.json';
import type { PortfolioData, ThemeMode } from '../types/portfolio';
import {
  IS_FIREBASE_CONFIGURED,
  extractFirebaseAssetIds,
  getFirebaseProjectId,
  hydrateFirebaseAssets,
  loadPortfolioFromFirestore,
  savePortfolioToFirestore,
} from '../utils/firebaseService';
import {
  clearGitHubSyncConfig,
  isGitHubPublishConfigured,
  loadGitHubSyncConfig,
  publishPortfolioToGitHub,
  saveGitHubSyncConfig,
  type GitHubSyncConfig,
} from '../utils/githubPublish';
import { createBlankPortfolioData, normalizePortfolioData } from '../utils/normalize';
import { IS_STUDIO_ENABLED } from './useHashRoute';

const DRAFT_STORAGE_KEY = 'portfolio_studio_draft_v5';
const VISITOR_THEME_KEY = 'portfolio_visitor_theme_v2';
const FLASH_STORAGE_KEY = 'portfolio_studio_flash_v1';
const MAX_HISTORY_STEPS = 30;
const UNDO_COALESCE_MS = 450;

const initialBundledData = bundledData as unknown as PortfolioData;

function getCloudCacheKey(): string {
  const pid = getFirebaseProjectId() || 'default';
  return `portfolio_cloud_cache_v1_${pid}`;
}

function clonePortfolioData(input: PortfolioData): PortfolioData {
  return JSON.parse(JSON.stringify(input)) as PortfolioData;
}

function getNormalizedBundled(): PortfolioData {
  return normalizePortfolioData(initialBundledData, initialBundledData);
}

export function consumeStudioFlashMessage(): string | null {
  if (!IS_STUDIO_ENABLED || typeof window === 'undefined') return null;
  try {
    const msg = window.sessionStorage.getItem(FLASH_STORAGE_KEY);
    if (msg) {
      window.sessionStorage.removeItem(FLASH_STORAGE_KEY);
      return msg;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function isValidPortfolioShape(value: unknown): value is Partial<PortfolioData> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Partial<PortfolioData>;
  return (
    typeof candidate.profile === 'object' &&
    candidate.profile !== null &&
    typeof candidate.appearance === 'object' &&
    candidate.appearance !== null &&
    Array.isArray(candidate.projects) &&
    Array.isArray(candidate.experiences) &&
    Array.isArray(candidate.achievements) &&
    Array.isArray(candidate.education) &&
    Array.isArray(candidate.skills)
  );
}

function readCloudCache(fallback: PortfolioData): PortfolioData | null {
  if (!IS_FIREBASE_CONFIGURED || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getCloudCacheKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidPortfolioShape(parsed)) return null;
    return normalizePortfolioData(parsed, fallback);
  } catch {
    return null;
  }
}

function writeCloudCache(next: PortfolioData): void {
  if (!IS_FIREBASE_CONFIGURED || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getCloudCacheKey(), JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
}

function readLocalDraft(fallback: PortfolioData): PortfolioData | null {
  if (!IS_STUDIO_ENABLED || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidPortfolioShape(parsed)) return null;
    return normalizePortfolioData(parsed, fallback);
  } catch {
    return null;
  }
}

export interface SaveResult {
  ok: boolean;
  destination: 'firebase' | 'project' | 'github' | 'local' | 'error';
  message: string;
}

export function usePortfolioStore(studioUnlocked = false) {
  const baseBundled = useMemo(() => getNormalizedBundled(), []);
  const initialCache = useMemo(() => readCloudCache(baseBundled), [baseBundled]);

  // Strict separation: publishedData drives public #/home & #/cv (never polluted by local drafts)
  const [publishedData, setPublishedData] = useState<PortfolioData>(
    () => initialCache ?? baseBundled,
  );
  const [draftData, setDraftData] = useState<PortfolioData>(
    () => initialCache ?? baseBundled,
  );
  const [savedSnapshot, setSavedSnapshot] = useState<PortfolioData>(
    () => clonePortfolioData(initialCache ?? baseBundled),
  );
  const [isLoadingCloud, setIsLoadingCloud] = useState<boolean>(
    () => IS_FIREBASE_CONFIGURED && !initialCache,
  );
  const [hasCloudConflict, setHasCloudConflict] = useState<boolean>(false);

  const [past, setPast] = useState<PortfolioData[]>([]);
  const [future, setFuture] = useState<PortfolioData[]>([]);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [canSaveLocally, setCanSaveLocally] = useState<boolean>(false);
  const [assetRevision, setAssetRevision] = useState<number>(0);
  const [githubConfig, setGithubConfig] = useState<GitHubSyncConfig>(loadGitHubSyncConfig);
  const canPublishToGitHub = isGitHubPublishConfigured(githubConfig);

  const draftRef = useRef<PortfolioData>(draftData);
  const savedSnapshotRef = useRef<PortfolioData>(savedSnapshot);
  const lastUndoPushRef = useRef<number>(0);
  const draftHydratedRef = useRef<boolean>(false);

  useEffect(() => {
    draftRef.current = draftData;
  }, [draftData]);

  useEffect(() => {
    savedSnapshotRef.current = savedSnapshot;
  }, [savedSnapshot]);

  const [visitorThemeOverride, setVisitorThemeOverride] = useState<ThemeMode | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const saved = window.localStorage.getItem(VISITOR_THEME_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // Ignore storage access errors
    }
    return null;
  });

  // Check local Vite dev server write API when not using Firebase
  useEffect(() => {
    if (!IS_STUDIO_ENABLED || IS_FIREBASE_CONFIGURED) return;
    let active = true;

    fetch('/__studio/health')
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as { ok?: boolean };
        if (active && json.ok) {
          setCanSaveLocally(true);
        }
      })
      .catch(() => {
        if (active) setCanSaveLocally(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Load latest published document from Firestore (and update public cache)
  useEffect(() => {
    if (!IS_FIREBASE_CONFIGURED) return;
    let active = true;

    loadPortfolioFromFirestore(baseBundled)
      .then((cloudData) => {
        if (!active || !cloudData) return;
        writeCloudCache(cloudData);
        setPublishedData(cloudData);
        setSavedSnapshot(clonePortfolioData(cloudData));

        const localDraft = readLocalDraft(cloudData);
        if (studioUnlocked && localDraft) {
          const draftTs = Date.parse(localDraft.updatedAt || '');
          const cloudTs = Date.parse(cloudData.updatedAt || '');
          if (!Number.isNaN(cloudTs) && !Number.isNaN(draftTs) && cloudTs > draftTs) {
            setHasCloudConflict(true);
            return;
          }
          if (JSON.stringify(localDraft) !== JSON.stringify(cloudData)) {
            setDraftData(localDraft);
            setIsDirty(true);
            return;
          }
        }
        setDraftData(cloudData);
        setIsDirty(false);
        setHasCloudConflict(false);
      })
      .finally(() => {
        if (active) setIsLoadingCloud(false);
      });

    return () => {
      active = false;
    };
  }, [baseBundled, studioUnlocked]);

  // Load local draft ONLY once Studio is unlocked (never leaks onto public routes)
  useEffect(() => {
    if (!studioUnlocked) {
      draftHydratedRef.current = false;
      setHasCloudConflict(false);
      setDraftData(publishedData);
      setIsDirty(false);
      setPast([]);
      setFuture([]);
      return;
    }
    if (draftHydratedRef.current) return;
    draftHydratedRef.current = true;

    const localDraft = readLocalDraft(publishedData);
    if (!localDraft) {
      setDraftData(publishedData);
      setIsDirty(false);
      return;
    }

    const dirty = JSON.stringify(localDraft) !== JSON.stringify(publishedData);
    if (!dirty) {
      try {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // Ignore storage error
      }
      setDraftData(publishedData);
      setIsDirty(false);
      return;
    }

    const draftTs = Date.parse(localDraft.updatedAt || '');
    const cloudTs = Date.parse(publishedData.updatedAt || '');
    if (
      IS_FIREBASE_CONFIGURED &&
      !Number.isNaN(cloudTs) &&
      !Number.isNaN(draftTs) &&
      cloudTs > draftTs
    ) {
      setHasCloudConflict(true);
    }
    setDraftData(localDraft);
    setIsDirty(true);
  }, [publishedData, studioUnlocked]);

  // Memoize fb-asset:// ID key so typing never triggers Firestore reads
  const activeAssetKey = useMemo(() => {
    const ids = new Set<string>([
      ...extractFirebaseAssetIds(publishedData),
      ...(studioUnlocked ? extractFirebaseAssetIds(draftData) : []),
    ]);
    return Array.from(ids).sort().join(',');
  }, [draftData, publishedData, studioUnlocked]);

  useEffect(() => {
    if (!IS_FIREBASE_CONFIGURED || !activeAssetKey) return;
    let active = true;
    const payload = studioUnlocked ? draftRef.current : publishedData;
    hydrateFirebaseAssets(payload).then((loadedCount) => {
      if (active && loadedCount > 0) {
        setAssetRevision((rev) => rev + 1);
      }
    });
    return () => {
      active = false;
    };
  }, [activeAssetKey, publishedData, studioUnlocked]);

  useEffect(() => {
    if (!IS_STUDIO_ENABLED || !studioUnlocked || !isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty, studioUnlocked]);

  const persistDraft = useCallback((nextData: PortfolioData, snapshot: PortfolioData) => {
    if (!IS_STUDIO_ENABLED) return;
    const dirty = JSON.stringify(nextData) !== JSON.stringify(snapshot);
    setIsDirty(dirty);
    try {
      if (dirty) {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(nextData));
      } else {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      }
    } catch {
      // Ignore localStorage quota issues
    }
  }, []);

  const commitChange = useCallback(
    (next: PortfolioData, forceUndoPoint = false) => {
      const prev = draftRef.current;
      const now = Date.now();
      if (forceUndoPoint || now - lastUndoPushRef.current > UNDO_COALESCE_MS) {
        setPast((prevPast) => [...prevPast.slice(-(MAX_HISTORY_STEPS - 1)), prev]);
      }
      lastUndoPushRef.current = now;
      setFuture([]);
      draftRef.current = next;
      setDraftData(next);
      persistDraft(next, savedSnapshotRef.current);
    },
    [persistDraft],
  );

  const acceptCloudVersion = useCallback(() => {
    const cloud = clonePortfolioData(publishedData);
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
    draftRef.current = cloud;
    setDraftData(cloud);
    setSavedSnapshot(clonePortfolioData(cloud));
    setIsDirty(false);
    setHasCloudConflict(false);
    setPast([]);
    setFuture([]);
  }, [publishedData]);

  const keepLocalDraft = useCallback(() => {
    setHasCloudConflict(false);
    const stamped: PortfolioData = {
      ...draftRef.current,
      updatedAt: new Date().toISOString(),
    };
    commitChange(stamped, true);
  }, [commitChange]);

  const updateData = useCallback(
    (updater: (prev: PortfolioData) => PortfolioData) => {
      const prev = draftRef.current;
      const next = updater(prev);
      if (next === prev) return;
      if (next.appearance.mode !== prev.appearance.mode) {
        setVisitorThemeOverride(null);
        try {
          window.localStorage.removeItem(VISITOR_THEME_KEY);
        } catch {
          // Ignore storage errors
        }
      }
      commitChange(next);
    },
    [commitChange],
  );

  const undo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      const current = draftRef.current;
      setFuture((prevFuture) => [current, ...prevFuture.slice(0, MAX_HISTORY_STEPS - 1)]);
      draftRef.current = previous;
      setDraftData(previous);
      persistDraft(previous, savedSnapshotRef.current);
      lastUndoPushRef.current = 0;
      return prevPast.slice(0, -1);
    });
  }, [persistDraft]);

  const redo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const [next, ...rest] = prevFuture;
      const current = draftRef.current;
      setPast((prevPast) => [...prevPast.slice(-(MAX_HISTORY_STEPS - 1)), current]);
      draftRef.current = next;
      setDraftData(next);
      persistDraft(next, savedSnapshotRef.current);
      lastUndoPushRef.current = 0;
      return rest;
    });
  }, [persistDraft]);

  const updateGitHubConfig = useCallback((next: GitHubSyncConfig) => {
    saveGitHubSyncConfig(next);
    setGithubConfig(loadGitHubSyncConfig());
  }, []);

  const disconnectGitHub = useCallback(() => {
    clearGitHubSyncConfig();
    setGithubConfig(loadGitHubSyncConfig());
  }, []);

  const finalizeCommit = useCallback((committed: PortfolioData) => {
    const cloned = clonePortfolioData(committed);
    draftRef.current = cloned;
    setPublishedData(cloned);
    setDraftData(cloned);
    setSavedSnapshot(clonePortfolioData(cloned));
    setIsDirty(false);
    setHasCloudConflict(false);
    writeCloudCache(cloned);
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const saveToProject = useCallback(async (): Promise<SaveResult> => {
    if (!IS_STUDIO_ENABLED) {
      return {
        ok: false,
        destination: 'error',
        message: 'Studio không hoạt động ở chế độ công khai.',
      };
    }

    const current = draftRef.current;

    if (IS_FIREBASE_CONFIGURED) {
      setIsSaving(true);
      try {
        const fbRes = await savePortfolioToFirestore(current, savedSnapshotRef.current);
        if (!fbRes.ok) {
          return {
            ok: false,
            destination: 'error',
            message: fbRes.message,
          };
        }
        finalizeCommit({
          ...current,
          ownerUid: fbRes.ownerUid ?? current.ownerUid,
          updatedAt: fbRes.updatedAt ?? new Date().toISOString(),
        });
        return {
          ok: true,
          destination: 'firebase',
          message: fbRes.message,
        };
      } finally {
        setIsSaving(false);
      }
    }

    if (!canSaveLocally) {
      if (canPublishToGitHub) {
        setIsSaving(true);
        try {
          const pubRes = await publishPortfolioToGitHub(githubConfig, current);
          if (!pubRes.ok) {
            return {
              ok: false,
              destination: 'error',
              message: pubRes.message,
            };
          }
          finalizeCommit({
            ...current,
            updatedAt: pubRes.updatedAt ?? new Date().toISOString(),
          });
          return {
            ok: true,
            destination: 'github',
            message: pubRes.message,
          };
        } finally {
          setIsSaving(false);
        }
      }

      try {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(current));
      } catch {
        // Ignore storage error
      }
      return {
        ok: true,
        destination: 'local',
        message:
          'Đã lưu nháp trên trình duyệt. Hãy vào mục "Dữ liệu → Kết nối đăng web trực tiếp" để bấm 1 chạm tự cập nhật lên web, hoặc Export JSON.',
      };
    }

    setIsSaving(true);
    let previousDraft: string | null = null;
    try {
      previousDraft = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      window.sessionStorage.setItem(
        FLASH_STORAGE_KEY,
        'Đã lưu thẳng vào src/data/portfolio.json trong dự án!',
      );
    } catch {
      // Ignore storage errors
    }

    const restoreDraftAndClearFlash = () => {
      try {
        window.sessionStorage.removeItem(FLASH_STORAGE_KEY);
        if (previousDraft !== null) {
          window.localStorage.setItem(DRAFT_STORAGE_KEY, previousDraft);
        }
      } catch {
        // Ignore storage errors
      }
    };

    try {
      const response = await fetch('/__studio/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(current),
      });
      const result = (await response.json()) as {
        ok?: boolean;
        updatedAt?: string;
        error?: string;
      };

      if (!response.ok || !result.ok) {
        restoreDraftAndClearFlash();
        return {
          ok: false,
          destination: 'error',
          message: result.error ?? 'Không thể ghi file src/data/portfolio.json.',
        };
      }

      finalizeCommit({
        ...current,
        updatedAt: result.updatedAt ?? new Date().toISOString(),
      });
      try {
        window.sessionStorage.removeItem(FLASH_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }

      return {
        ok: true,
        destination: 'project',
        message: 'Đã lưu thẳng vào src/data/portfolio.json trong dự án!',
      };
    } catch {
      restoreDraftAndClearFlash();
      return {
        ok: false,
        destination: 'error',
        message: 'Lỗi kết nối tới dev server khi lưu dữ liệu.',
      };
    } finally {
      setIsSaving(false);
    }
  }, [canPublishToGitHub, canSaveLocally, finalizeCommit, githubConfig]);

  const exportJson = useCallback(() => {
    const blob = new Blob([`${JSON.stringify(draftRef.current, null, 2)}\n`], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'portfolio.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, []);

  const importJson = useCallback(
    async (file: File): Promise<{ ok: boolean; message: string }> => {
      if (file.size > 5 * 1024 * 1024) {
        return {
          ok: false,
          message: 'Tệp JSON vượt quá giới hạn 5MB.',
        };
      }
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as unknown;
        if (!isValidPortfolioShape(parsed)) {
          return {
            ok: false,
            message: 'Tệp JSON không đúng cấu trúc portfolio.json của dự án.',
          };
        }
        const normalized = normalizePortfolioData(parsed, savedSnapshotRef.current);
        commitChange(normalized, true);
        return {
          ok: true,
          message: 'Đã nhập dữ liệu từ tệp JSON. Bấm "Lưu lên Web" hoặc "Lưu" để ghi cố định.',
        };
      } catch {
        return {
          ok: false,
          message: 'Không thể đọc tệp JSON này. Vui lòng kiểm tra lại định dạng.',
        };
      }
    },
    [commitChange],
  );

  const loadBlankProfile = useCallback(() => {
    commitChange(createBlankPortfolioData(draftRef.current.studioAccess), true);
  }, [commitChange]);

  const restoreSampleData = useCallback(() => {
    const sample = getNormalizedBundled();
    commitChange(
      {
        ...sample,
        ownerUid: draftRef.current.ownerUid,
        studioAccess: draftRef.current.studioAccess ?? sample.studioAccess,
      },
      true,
    );
  }, [commitChange]);

  const restoreRevision = useCallback(
    (snapshot: PortfolioData) => {
      const normalized = normalizePortfolioData(snapshot, savedSnapshotRef.current);
      commitChange(
        {
          ...normalized,
          ownerUid: draftRef.current.ownerUid ?? normalized.ownerUid,
        },
        true,
      );
    },
    [commitChange],
  );

  const activeData = studioUnlocked ? draftData : publishedData;
  const effectiveMode: ThemeMode = visitorThemeOverride ?? activeData.appearance.mode;

  const toggleVisitorTheme = useCallback(() => {
    setVisitorThemeOverride((prev) => {
      const current = prev ?? activeData.appearance.mode;
      const next: ThemeMode = current === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(VISITOR_THEME_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, [activeData.appearance.mode]);

  return {
    data: activeData,
    publishedData,
    effectiveMode,
    isDirty,
    isSaving,
    isLoadingCloud,
    hasCloudConflict,
    acceptCloudVersion,
    keepLocalDraft,
    assetRevision,
    isFirebaseEnabled: IS_FIREBASE_CONFIGURED,
    canSaveLocally,
    canPublishToGitHub,
    githubConfig,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undo,
    redo,
    updateData,
    updateGitHubConfig,
    disconnectGitHub,
    saveToProject,
    exportJson,
    importJson,
    loadBlankProfile,
    restoreSampleData,
    restoreRevision,
    toggleVisitorTheme,
  };
}
