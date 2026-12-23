import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  setDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import type { PortfolioData } from '../types/portfolio';
import { createId, hasPreviewAsset, registerPreviewAsset } from './assets';
import { normalizePortfolioData } from './normalize';

const MAX_FIRESTORE_ASSET_LENGTH = 850000;
const FIREBASE_ASSET_PREFIX = 'fb-asset://';
const MAX_CLOUD_REVISIONS = 5;

function getEnv(key: string): string {
  if (typeof import.meta === 'undefined') return '';
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return typeof env?.[key] === 'string' ? env[key]!.trim() : '';
}

const projectId = getEnv('VITE_FIREBASE_PROJECT_ID');

const FIREBASE_CONFIG = {
  apiKey: getEnv('VITE_FIREBASE_API_KEY'),
  authDomain:
    getEnv('VITE_FIREBASE_AUTH_DOMAIN') || (projectId ? `${projectId}.firebaseapp.com` : ''),
  projectId,
  storageBucket:
    getEnv('VITE_FIREBASE_STORAGE_BUCKET') || (projectId ? `${projectId}.firebasestorage.app` : ''),
  messagingSenderId: getEnv('VITE_FIREBASE_MESSAGING_SENDER_ID'),
  appId: getEnv('VITE_FIREBASE_APP_ID'),
};

export const IS_FIREBASE_CONFIGURED = Boolean(
  FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId && FIREBASE_CONFIG.appId,
);

export function getStudioAuthEmail(): string {
  return getEnv('VITE_FIREBASE_STUDIO_EMAIL') || 'studio@portfolio.app';
}

export function getFirebaseProjectId(): string {
  return FIREBASE_CONFIG.projectId;
}

let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;

function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);
  return cachedApp;
}

function getFirestoreDb(): Firestore {
  if (cachedDb) return cachedDb;
  cachedDb = getFirestore(getFirebaseApp());
  return cachedDb;
}

// Lazily load firebase/auth so public visitors on #/home don't pay auth SDK cost upfront
async function getLazyAuth() {
  const mod = await import('firebase/auth');
  return { mod, auth: mod.getAuth(getFirebaseApp()) };
}

/**
 * Recursively strips `undefined` object values because Cloud Firestore rejects `undefined`.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => stripUndefinedDeep(item))
      .filter((item) => item !== undefined) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-email'
  ) {
    return 'Mật khẩu Studio chưa đúng.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Bạn thử sai quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Không thể kết nối mạng tới máy chủ Firebase.';
  }
  if (code === 'auth/weak-password') {
    return 'Mật khẩu Firebase cần tối thiểu 6 ký tự.';
  }
  return 'Xác thực Studio thất bại. Vui lòng thử lại.';
}

export async function signInStudioWithFirebase(
  password: string,
): Promise<{ ok: boolean; message?: string }> {
  if (!IS_FIREBASE_CONFIGURED) {
    return { ok: false, message: 'Firebase chưa được cấu hình.' };
  }
  const trimmed = password.trim();
  if (!trimmed) {
    return { ok: false, message: 'Vui lòng nhập mật khẩu.' };
  }
  try {
    const { mod, auth } = await getLazyAuth();
    await mod.signInWithEmailAndPassword(auth, getStudioAuthEmail(), trimmed);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: mapFirebaseAuthError(err) };
  }
}

export async function signOutStudioFirebase(): Promise<void> {
  if (!IS_FIREBASE_CONFIGURED) return;
  try {
    const { mod, auth } = await getLazyAuth();
    await mod.signOut(auth);
  } catch {
    // Ignore signout error
  }
}

export function subscribeFirebaseStudioAuth(onChange: (signedIn: boolean) => void): () => void {
  if (!IS_FIREBASE_CONFIGURED) {
    return () => {};
  }
  let cancelled = false;
  let unsubscribe: (() => void) | null = null;

  void getLazyAuth()
    .then(({ mod, auth }) => {
      if (cancelled) return;
      unsubscribe = mod.onAuthStateChanged(auth, (user) => {
        onChange(Boolean(user));
      });
    })
    .catch(() => {
      // Ignore auth bootstrap failure on public views
    });

  return () => {
    cancelled = true;
    unsubscribe?.();
  };
}

export async function changeFirebaseStudioPassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: boolean; message: string }> {
  if (!IS_FIREBASE_CONFIGURED) {
    return { ok: false, message: 'Firebase chưa được cấu hình.' };
  }
  const trimmedNext = newPassword.trim();
  if (trimmedNext.length < 6) {
    return { ok: false, message: 'Mật khẩu mới trên Firebase cần tối thiểu 6 ký tự.' };
  }
  try {
    const { mod, auth } = await getLazyAuth();
    const user = auth.currentUser;
    if (!user) {
      return { ok: false, message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' };
    }
    const cred = mod.EmailAuthProvider.credential(
      user.email || getStudioAuthEmail(),
      currentPassword.trim(),
    );
    await mod.reauthenticateWithCredential(user, cred);
    await mod.updatePassword(user, trimmedNext);
    return { ok: true, message: 'Đã đổi mật khẩu Studio trên Firebase thành công!' };
  } catch (err) {
    return { ok: false, message: mapFirebaseAuthError(err) };
  }
}

export async function loadPortfolioFromFirestore(
  fallback: PortfolioData,
): Promise<PortfolioData | null> {
  if (!IS_FIREBASE_CONFIGURED) return null;
  try {
    const db = getFirestoreDb();
    const snap = await getDoc(doc(db, 'site', 'portfolio'));
    if (!snap.exists()) return null;
    return normalizePortfolioData(snap.data(), fallback);
  } catch {
    return null;
  }
}

export interface CloudRevisionItem {
  id: string;
  createdAt: string;
  label: string;
  snapshot: PortfolioData;
}

async function recordCloudRevision(
  ownerUid: string,
  previousSnapshot: PortfolioData,
  fallback: PortfolioData,
): Promise<void> {
  const db = getFirestoreDb();
  const revId = `rev-${Date.now()}`;
  const cleanSnapshot = stripUndefinedDeep(previousSnapshot);
  await setDoc(doc(db, 'revisions', revId), {
    ownerUid,
    createdAt: new Date().toISOString(),
    label: (previousSnapshot.profile?.fullName || fallback.profile.fullName || 'Bản lưu').slice(
      0,
      120,
    ),
    snapshot: cleanSnapshot,
  });

  // Prune older revisions beyond MAX_CLOUD_REVISIONS (sorted client-side, no composite index needed)
  const snap = await getDocs(
    query(collection(db, 'revisions'), where('ownerUid', '==', ownerUid)),
  );
  const docs = snap.docs
    .map((d) => ({
      id: d.id,
      createdAt: String((d.data() as { createdAt?: unknown }).createdAt ?? ''),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (docs.length > MAX_CLOUD_REVISIONS) {
    await Promise.allSettled(
      docs.slice(MAX_CLOUD_REVISIONS).map((item) => deleteDoc(doc(db, 'revisions', item.id))),
    );
  }
}

export async function listCloudRevisions(fallback: PortfolioData): Promise<CloudRevisionItem[]> {
  if (!IS_FIREBASE_CONFIGURED) return [];
  try {
    const { auth } = await getLazyAuth();
    const user = auth.currentUser;
    if (!user) return [];
    const db = getFirestoreDb();
    const snap = await getDocs(
      query(collection(db, 'revisions'), where('ownerUid', '==', user.uid)),
    );
    return snap.docs
      .map((d) => {
        const raw = d.data() as { createdAt?: unknown; label?: unknown; snapshot?: unknown };
        return {
          id: d.id,
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
          label: typeof raw.label === 'string' ? raw.label : 'Bản sao lưu',
          snapshot: normalizePortfolioData(raw.snapshot, fallback),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

async function cleanupOrphanedAssets(
  previousSnapshot: PortfolioData,
  nextPayload: PortfolioData,
): Promise<number> {
  const prevIds = extractFirebaseAssetIds(previousSnapshot);
  const nextSet = new Set(extractFirebaseAssetIds(nextPayload));
  const orphaned = prevIds.filter((id) => !nextSet.has(id));
  if (orphaned.length === 0) return 0;

  const db = getFirestoreDb();
  const results = await Promise.allSettled(
    orphaned.map((id) => deleteDoc(doc(db, 'assets', id))),
  );
  orphaned.forEach((id) => missingOrFailedAssetIds.delete(id));
  return results.filter((r) => r.status === 'fulfilled').length;
}

export async function savePortfolioToFirestore(
  data: PortfolioData,
  previousSnapshot?: PortfolioData | null,
): Promise<{
  ok: boolean;
  updatedAt?: string;
  ownerUid?: string;
  cleanedAssets?: number;
  message: string;
}> {
  if (!IS_FIREBASE_CONFIGURED) {
    return { ok: false, message: 'Firebase chưa được cấu hình.' };
  }
  const { auth } = await getLazyAuth();
  const user = auth.currentUser;
  if (!user) {
    return {
      ok: false,
      message: 'Phiên chỉnh sửa đã hết hạn. Vui lòng đăng nhập lại bằng mật khẩu Studio.',
    };
  }

  const db = getFirestoreDb();
  const updatedAt = new Date().toISOString();
  const rawPayload: PortfolioData = {
    ...data,
    ownerUid: user.uid,
    version: Math.trunc(data.version || 7),
    updatedAt,
  };
  const cleanPayload = stripUndefinedDeep(rawPayload);

  try {
    // Save rolling backup revision before overwriting (best-effort)
    if (previousSnapshot && previousSnapshot.updatedAt) {
      await recordCloudRevision(user.uid, previousSnapshot, data).catch(() => {});
    }

    await setDoc(doc(db, 'site', 'portfolio'), cleanPayload);

    let cleanedAssets = 0;
    if (previousSnapshot) {
      cleanedAssets = await cleanupOrphanedAssets(previousSnapshot, cleanPayload).catch(() => 0);
    }

    return {
      ok: true,
      updatedAt,
      ownerUid: user.uid,
      cleanedAssets,
      message:
        cleanedAssets > 0
          ? `Đã lưu lên web & tự dọn ${cleanedAssets} ảnh cũ không còn dùng!`
          : 'Đã lưu & cập nhật trực tiếp lên trang web!',
    };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'permission-denied') {
      return {
        ok: false,
        message: 'Không có quyền ghi vào Firestore (kiểm tra tài khoản chủ sở hữu hoặc đăng nhập lại).',
      };
    }
    return {
      ok: false,
      message: 'Lỗi kết nối khi lưu dữ liệu lên Firebase. Vui lòng thử lại.',
    };
  }
}

function parseImageDataUrl(dataUrl: string): { contentType: string; base64Len: number } | null {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  return { contentType: match[1].toLowerCase(), base64Len: dataUrl.length };
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
    img.src = src;
  });
}

export async function compressImageForFirestore(
  dataUrl: string,
  maxDim = 1600,
): Promise<{ dataUrl: string; contentType: string; sizeBytes: number }> {
  const parsed = parseImageDataUrl(dataUrl);
  if (!parsed) {
    throw new Error('Định dạng ảnh không hợp lệ (chỉ hỗ trợ PNG, JPG, WEBP, GIF).');
  }

  if (dataUrl.length <= 450000) {
    return {
      dataUrl,
      contentType: parsed.contentType,
      sizeBytes: dataUrl.length,
    };
  }

  if (parsed.contentType === 'image/gif') {
    if (dataUrl.length <= MAX_FIRESTORE_ASSET_LENGTH) {
      return {
        dataUrl,
        contentType: parsed.contentType,
        sizeBytes: dataUrl.length,
      };
    }
    throw new Error('Ảnh GIF động quá lớn (> 850KB). Vui lòng chọn ảnh nhẹ hơn.');
  }

  const img = await loadHtmlImage(dataUrl);
  const attempts: Array<{ dim: number; quality: number; mime: string }> = [
    { dim: maxDim, quality: 0.86, mime: 'image/webp' },
    { dim: 1280, quality: 0.76, mime: 'image/webp' },
    { dim: 960, quality: 0.68, mime: 'image/webp' },
    { dim: 960, quality: 0.72, mime: 'image/jpeg' },
  ];

  for (const step of attempts) {
    const scale = Math.min(1, step.dim / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.drawImage(img, 0, 0, width, height);
    const candidate = canvas.toDataURL(step.mime, step.quality);
    if (candidate.startsWith('data:image/') && candidate.length <= MAX_FIRESTORE_ASSET_LENGTH) {
      const candidateParsed = parseImageDataUrl(candidate);
      if (candidateParsed) {
        return {
          dataUrl: candidate,
          contentType: candidateParsed.contentType,
          sizeBytes: candidate.length,
        };
      }
    }
  }

  throw new Error('Ảnh quá lớn không thể nén dưới ngưỡng 850KB của Firestore.');
}

export async function uploadAssetToFirestore(
  filename: string,
  dataUrl: string,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  if (!IS_FIREBASE_CONFIGURED) {
    return { ok: false, error: 'Firebase chưa được cấu hình.' };
  }
  const { auth } = await getLazyAuth();
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, error: 'Vui lòng mở khóa Studio trước khi tải ảnh lên.' };
  }

  try {
    const db = getFirestoreDb();
    const compressed = await compressImageForFirestore(dataUrl);
    const assetId = createId('ast');
    await setDoc(doc(db, 'assets', assetId), {
      ownerUid: user.uid,
      filename: filename.slice(0, 120) || 'image',
      contentType: compressed.contentType,
      sizeBytes: compressed.sizeBytes,
      dataUrl: compressed.dataUrl,
      updatedAt: new Date().toISOString(),
    });
    const refPath = `${FIREBASE_ASSET_PREFIX}${assetId}`;
    registerPreviewAsset(refPath, compressed.dataUrl);
    missingOrFailedAssetIds.delete(assetId);
    return { ok: true, path: refPath };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Không thể tải ảnh lên Firebase.',
    };
  }
}

export function extractFirebaseAssetIds(data: unknown): string[] {
  const found = new Set<string>();
  const walk = (node: unknown) => {
    if (typeof node === 'string') {
      const trimmed = node.trim();
      if (trimmed.startsWith(FIREBASE_ASSET_PREFIX)) {
        const id = trimmed.slice(FIREBASE_ASSET_PREFIX.length).trim();
        if (/^[a-zA-Z0-9_-]+$/.test(id)) {
          found.add(id);
        }
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node === 'object' && node !== null) {
      Object.values(node).forEach(walk);
    }
  };
  walk(data);
  return Array.from(found);
}

const missingOrFailedAssetIds = new Set<string>();
const inFlightAssets = new Map<string, Promise<boolean>>();

export async function hydrateFirebaseAssets(data: PortfolioData): Promise<number> {
  if (!IS_FIREBASE_CONFIGURED) return 0;
  const ids = extractFirebaseAssetIds(data).filter(
    (id) =>
      !hasPreviewAsset(`${FIREBASE_ASSET_PREFIX}${id}`) && !missingOrFailedAssetIds.has(id),
  );
  if (ids.length === 0) return 0;

  const db = getFirestoreDb();
  let hydrated = 0;

  await Promise.all(
    ids.map(async (id) => {
      let pending = inFlightAssets.get(id);
      if (!pending) {
        pending = (async () => {
          try {
            const snap = await getDoc(doc(db, 'assets', id));
            if (!snap.exists()) {
              missingOrFailedAssetIds.add(id);
              return false;
            }
            const payload = snap.data() as { dataUrl?: unknown };
            if (
              typeof payload.dataUrl === 'string' &&
              /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(payload.dataUrl)
            ) {
              registerPreviewAsset(`${FIREBASE_ASSET_PREFIX}${id}`, payload.dataUrl);
              return true;
            }
            missingOrFailedAssetIds.add(id);
            return false;
          } catch {
            missingOrFailedAssetIds.add(id);
            return false;
          } finally {
            inFlightAssets.delete(id);
          }
        })();
        inFlightAssets.set(id, pending);
      }
      if (await pending) hydrated += 1;
    }),
  );

  return hydrated;
}
