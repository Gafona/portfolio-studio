import { Suspense, lazy, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, Lock } from 'lucide-react';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { Toast, type ToastMessage } from './components/Toast';
import { IS_STUDIO_ENABLED, useHashRoute } from './hooks/useHashRoute';
import { consumeStudioFlashMessage, usePortfolioStore } from './hooks/usePortfolioStore';
import { HomePage } from './pages/HomePage';
import {
  IS_FIREBASE_CONFIGURED,
  signInStudioWithFirebase,
  signOutStudioFirebase,
  subscribeFirebaseStudioAuth,
} from './utils/firebaseService';
import {
  isStudioSessionUnlocked,
  setStudioSessionUnlocked,
  verifyStudioPassword,
} from './utils/studioAuth';
import { STYLE_PRESETS, getSkyBackdropAsset, getThemeStyle } from './utils/theme';

const LazyStudioPage = lazy(() => import('./studio/StudioPage'));
const LazyCvPage = lazy(() => import('./pages/CvPage').then((m) => ({ default: m.CvPage })));

const DYNAMIC_FONT_URLS: Record<'editorial' | 'tech', string> = {
  editorial:
    'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
  tech:
    'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&display=swap',
};

export function App() {
  const { route, navigate } = useHashRoute();
  const [studioUnlocked, setStudioUnlocked] = useState<boolean>(
    () => IS_STUDIO_ENABLED && isStudioSessionUnlocked(),
  );

  const {
    data,
    effectiveMode,
    isDirty,
    isSaving,
    isLoadingCloud,
    hasCloudConflict,
    acceptCloudVersion,
    keepLocalDraft,
    assetRevision,
    isFirebaseEnabled,
    canSaveLocally,
    canPublishToGitHub,
    githubConfig,
    canUndo,
    canRedo,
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
  } = usePortfolioStore(studioUnlocked);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback(
    (
      type: ToastMessage['type'],
      text: string,
      action?: { label: string; onClick: () => void },
    ) => {
      setToast({
        id: Date.now(),
        type,
        text,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, action ? 5200 : 3600);
    },
    [],
  );

  useEffect(() => {
    if (!IS_FIREBASE_CONFIGURED) return;
    return subscribeFirebaseStudioAuth((signedIn) => {
      setStudioUnlocked(signedIn);
      setStudioSessionUnlocked(signedIn);
    });
  }, []);

  const handleUnlockStudio = useCallback(
    async (password: string): Promise<boolean> => {
      if (!IS_STUDIO_ENABLED) return false;
      if (IS_FIREBASE_CONFIGURED) {
        const res = await signInStudioWithFirebase(password);
        if (!res.ok) {
          if (res.message && !res.message.includes('chưa đúng')) {
            notify('error', res.message);
          }
          return false;
        }
        setStudioSessionUnlocked(true);
        setStudioUnlocked(true);
        navigate('studio');
        notify('success', 'Đã mở khóa Studio (Firebase)');
        return true;
      }

      const ok = await verifyStudioPassword(password, data.studioAccess?.passwordHash);
      if (!ok) return false;
      setStudioSessionUnlocked(true);
      setStudioUnlocked(true);
      navigate('studio');
      notify('success', 'Đã mở khóa Studio');
      return true;
    },
    [data.studioAccess?.passwordHash, navigate, notify],
  );

  const handleLockStudio = useCallback(() => {
    if (IS_FIREBASE_CONFIGURED) {
      void signOutStudioFirebase();
    }
    setStudioSessionUnlocked(false);
    setStudioUnlocked(false);
    navigate('home');
    notify('info', 'Đã khóa phiên Studio');
  }, [navigate, notify]);

  useEffect(() => {
    const flash = consumeStudioFlashMessage();
    if (flash) {
      notify('success', flash);
    }
  }, [notify]);

  useEffect(() => {
    if (isLoadingCloud) return;
    document.title = `${data.profile.fullName} — ${data.profile.role}`;
  }, [data.profile.fullName, data.profile.role, isLoadingCloud]);

  // Lazy-load optional Google Fonts only when user switches away from default 'modern'
  useEffect(() => {
    const preset = data.appearance.fontPreset;
    if (preset === 'modern') return;
    const url = DYNAMIC_FONT_URLS[preset];
    if (!url) return;
    const id = `dynamic-font-${preset}`;
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = url;
    document.head.appendChild(link);
  }, [data.appearance.fontPreset]);

  useEffect(() => {
    const root = document.documentElement;
    const isStudioRoute = IS_STUDIO_ENABLED && route === 'studio' && studioUnlocked;
    if (!isStudioRoute && effectiveMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.colorScheme = isStudioRoute ? 'light' : effectiveMode;

    const themeVars = getThemeStyle(data.appearance, effectiveMode) as Record<string, string>;
    Object.entries(themeVars).forEach(([key, value]) => {
      root.style.setProperty(key, value);
    });

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      const preset = STYLE_PRESETS[data.appearance.stylePreset] ?? STYLE_PRESETS.sky;
      const canvasColor = isStudioRoute
        ? '#FAFAFA'
        : effectiveMode === 'dark'
          ? preset.dark.canvas
          : preset.light.canvas;
      themeMeta.setAttribute('content', canvasColor);
    }
  }, [effectiveMode, data.appearance, route, studioUnlocked]);

  if (IS_STUDIO_ENABLED && route === 'studio') {
    if (!studioUnlocked) {
      return (
        <>
          <StudioLockScreen
            profileName={isLoadingCloud ? 'chủ sở hữu' : data.profile.fullName}
            onUnlock={handleUnlockStudio}
            onBack={() => navigate('home')}
          />
          <Toast toast={toast} onClose={() => setToast(null)} />
        </>
      );
    }

    return (
      <>
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-zinc-50 text-sm text-zinc-600">
              Đang tải Studio…
            </div>
          }
        >
          <LazyStudioPage
            data={data}
            isDirty={isDirty}
            isSaving={isSaving}
            hasCloudConflict={hasCloudConflict}
            onAcceptCloudVersion={() => {
              acceptCloudVersion();
              notify('info', 'Đã tải bản mới nhất từ Firebase.');
            }}
            onKeepLocalDraft={() => {
              keepLocalDraft();
              notify('info', 'Đã giữ bản nháp cục bộ — bấm "Lưu lên Web" để cập nhật.');
            }}
            assetRevision={assetRevision}
            isFirebaseEnabled={isFirebaseEnabled}
            canSaveLocally={canSaveLocally}
            canPublishToGitHub={canPublishToGitHub}
            githubConfig={githubConfig}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={undo}
            onRedo={redo}
            onUpdateData={updateData}
            onUpdateGitHubConfig={updateGitHubConfig}
            onDisconnectGitHub={disconnectGitHub}
            onSaveToProject={saveToProject}
            onExportJson={exportJson}
            onImportJson={importJson}
            onLoadBlankProfile={loadBlankProfile}
            onRestoreSampleData={restoreSampleData}
            onRestoreRevision={(snapshot) => {
              restoreRevision(snapshot);
              notify('success', 'Đã khôi phục phiên bản cũ vào bản nháp — bấm "Lưu lên Web" để áp dụng.');
            }}
            onLockStudio={handleLockStudio}
            onNavigate={navigate}
            onNotify={notify}
          />
        </Suspense>
        <Toast toast={toast} onClose={() => setToast(null)} />
      </>
    );
  }

  // Avoid flashing placeholder "Tên Của Bạn" or wrong backdrop before first Firestore read completes
  if (isLoadingCloud) {
    return (
      <div
        className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 text-slate-600"
        aria-busy="true"
        aria-live="polite"
      >
        <div className="w-full max-w-2xl space-y-6">
          <div className="mx-auto h-10 w-64 animate-pulse rounded-full bg-slate-200/80" />
          <div className="flex flex-col items-center gap-6 sm:flex-row sm:justify-between">
            <div className="w-full max-w-md space-y-3">
              <div className="h-10 w-3/4 animate-pulse rounded-xl bg-slate-200/80" />
              <div className="h-5 w-1/2 animate-pulse rounded-lg bg-slate-200/70" />
              <div className="h-4 w-full animate-pulse rounded-lg bg-slate-200/60" />
            </div>
            <div className="h-32 w-32 shrink-0 animate-pulse rounded-full bg-slate-200/80" />
          </div>
          <div className="h-28 w-full animate-pulse rounded-2xl bg-slate-200/60" />
        </div>
        <p className="mt-8 text-xs font-medium text-slate-400">Đang tải hồ sơ…</p>
      </div>
    );
  }

  const skyAsset = getSkyBackdropAsset(data.appearance, effectiveMode);
  const overDarkSky = Boolean(skyAsset?.isDarkHero);

  return (
    <div
      data-asset-rev={assetRevision}
      className="font-body sky-page-canvas flex min-h-screen flex-col transition-colors"
    >
      <Navbar
        profile={data.profile}
        route={route}
        mode={effectiveMode}
        overDarkSky={overDarkSky}
        onNavigate={navigate}
        onToggleTheme={toggleVisitorTheme}
      />

      <main className="flex-1">
        {route === 'home' && (
          <HomePage
            data={data}
            activeMode={effectiveMode}
            onNavigate={navigate}
            onNotify={notify}
          />
        )}
        {route === 'cv' && (
          <Suspense
            fallback={
              <div className="flex min-h-[60vh] items-center justify-center text-sm ink-muted">
                Đang tải CV chuẩn A4…
              </div>
            }
          >
            <LazyCvPage data={data} activeMode={effectiveMode} />
          </Suspense>
        )}
      </main>

      <Footer
        profile={data.profile}
        onNavigate={navigate}
        studioEnabled={IS_STUDIO_ENABLED}
        studioUnlocked={studioUnlocked}
        onUnlockStudio={handleUnlockStudio}
        onOpenStudio={() => navigate('studio')}
        onLockStudio={handleLockStudio}
      />
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

function StudioLockScreen({
  profileName,
  onUnlock,
  onBack,
}: {
  profileName: string;
  onUnlock: (password: string) => Promise<boolean>;
  onBack: () => void;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (checking) return;
    if (!password.trim()) {
      setError('Vui lòng nhập mật khẩu Studio');
      return;
    }
    setChecking(true);
    setError('');
    try {
      const ok = await onUnlock(password);
      if (!ok) {
        setError('Mật khẩu chưa đúng. Vui lòng thử lại.');
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="font-body sky-page-canvas flex min-h-screen items-center justify-center p-4">
      <div className="surface-glass radius-card w-full max-w-sm space-y-5 border border-token p-6 shadow-xl">
        <div className="space-y-2 text-center">
          <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-token bg-[var(--accent-soft)] text-accent-safe">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="font-heading text-lg font-bold ink-primary">
            Mở khóa Studio
          </h1>
          <p className="text-xs leading-relaxed ink-muted">
            Khu vực chỉnh sửa hồ sơ &amp; giao diện của{' '}
            <span className="font-medium ink-secondary">{profileName}</span> được bảo vệ bằng mật
            khẩu.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="relative">
            <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 ink-muted opacity-70" />
            <input
              type="password"
              autoFocus
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError('');
              }}
              placeholder="Nhập mật khẩu Studio…"
              aria-label="Mật khẩu Studio"
              autoComplete="current-password"
              className="w-full rounded-xl border border-token bg-[var(--bg-surface)] py-2.5 pr-3 pl-9 text-sm ink-primary outline-none transition focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-rose-500">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={checking}
            className="radius-btn sky-btn-primary w-full cursor-pointer py-2.5 text-sm font-semibold disabled:opacity-60"
          >
            {checking ? 'Đang xác thực…' : 'Vào Studio'}
          </button>
        </form>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 text-xs font-medium ink-muted transition hover:ink-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Quay lại trang công khai</span>
        </button>
      </div>
    </div>
  );
}

export default App;
