import { useState, type FormEvent } from 'react';
import { KeyRound, Lock, Mail, X } from 'lucide-react';
import type { ProfileInfo, RouteView } from '../types/portfolio';
import { normalizeExternalUrl } from '../utils/assets';
import { getSocialIcon } from './FooterSocial';

export { getSocialIcon };

interface FooterProps {
  profile: ProfileInfo;
  onNavigate: (route: RouteView) => void;
  studioEnabled?: boolean;
  studioUnlocked?: boolean;
  onUnlockStudio?: (password: string) => Promise<boolean>;
  onOpenStudio?: () => void;
  onLockStudio?: () => void;
}

export function Footer({
  profile,
  onNavigate,
  studioEnabled = true,
  studioUnlocked = false,
  onUnlockStudio,
  onOpenStudio,
  onLockStudio,
}: FooterProps) {
  const year = new Date().getFullYear();
  const [showPrompt, setShowPrompt] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!onUnlockStudio || checking) return;
    if (!password.trim()) {
      setError('Vui lòng nhập mật khẩu');
      return;
    }
    setChecking(true);
    setError('');
    try {
      const ok = await onUnlockStudio(password);
      if (ok) {
        setPassword('');
        setError('');
        setShowPrompt(false);
      } else {
        setError('Mật khẩu chưa đúng');
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <footer className="no-print relative z-10 mt-16 border-t border-token py-8">
      <div className="mx-auto max-w-5xl px-4 text-xs ink-muted sm:px-6">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <p>
            © {year} <span className="font-medium ink-secondary">{profile.fullName}</span>
            {profile.role ? ` • ${profile.role}` : ''}
          </p>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="cursor-pointer transition hover:ink-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              Giới thiệu &amp; Portfolio
            </button>
            <button
              type="button"
              onClick={() => onNavigate('cv')}
              className="cursor-pointer transition hover:ink-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              CV
            </button>

            {profile.email && (
              <a
                href={`mailto:${profile.email}`}
                className="inline-flex items-center transition hover:ink-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                aria-label="Gửi email"
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}

            {profile.socials.map((soc) => {
              const href = normalizeExternalUrl(soc.url);
              if (!href) return null;
              const Icon = getSocialIcon(soc.platform);
              return (
                <a
                  key={soc.id}
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  title={soc.label}
                  aria-label={soc.label}
                  className="transition hover:ink-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              );
            })}

            {studioEnabled &&
              (studioUnlocked ? (
                <span className="inline-flex items-center gap-1.5 border-l border-token pl-3">
                  <button
                    type="button"
                    onClick={onOpenStudio}
                    className="surface-glass cursor-pointer rounded-full border border-token px-2.5 py-0.5 text-[11px] font-semibold ink-primary transition hover:border-token-strong"
                  >
                    Mở Studio
                  </button>
                  <button
                    type="button"
                    onClick={onLockStudio}
                    className="cursor-pointer rounded-full px-1.5 py-0.5 text-[11px] ink-muted transition hover:ink-primary"
                    title="Khóa phiên Studio"
                  >
                    Khóa
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowPrompt((prev) => !prev)}
                  aria-label="Mở khóa quản trị Studio"
                  aria-expanded={showPrompt}
                  title="Quản trị Studio"
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-transparent opacity-50 transition hover:border-token hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ))}
          </div>
        </div>

        {/* Discreet expandable Studio password gate (hidden by default for recruiters/visitors) */}
        {studioEnabled && !studioUnlocked && showPrompt && (
          <form
            onSubmit={handleSubmit}
            className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-token pt-4"
          >
            <span className="mr-auto text-[11px] ink-muted">
              Quản trị nội dung &amp; giao diện (Studio)
            </span>
            <div className="relative">
              <KeyRound
                className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 ink-muted opacity-70"
                aria-hidden="true"
              />
              <input
                type="password"
                autoFocus
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Mật khẩu Studio…"
                aria-label="Nhập mật khẩu để vào Studio"
                autoComplete="current-password"
                className="w-44 rounded-full border border-token bg-[var(--bg-surface)] py-1 pr-3 pl-7 text-[11px] ink-primary outline-none transition placeholder:text-[var(--ink-muted)]/60 focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]"
              />
            </div>
            <button
              type="submit"
              disabled={checking}
              className="surface-glass cursor-pointer rounded-full border border-token px-3 py-1 text-[11px] font-semibold ink-primary transition hover:border-token-strong disabled:opacity-50"
            >
              {checking ? 'Đang kiểm tra…' : 'Vào Studio'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPrompt(false);
                setError('');
                setPassword('');
              }}
              aria-label="Đóng ô mật khẩu"
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full ink-muted hover:ink-primary"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            {error && (
              <span role="alert" className="w-full text-right text-[11px] font-medium text-rose-500">
                {error}
              </span>
            )}
          </form>
        )}
      </div>
    </footer>
  );
}
