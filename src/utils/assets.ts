const previewAssetOverrides = new Map<string, string>();

export function registerPreviewAsset(relativePath: string, previewDataUrl: string): void {
  const trimmed = relativePath.trim();
  const normalized = trimmed.replace(/^\/+/, '');
  if (!normalized || !previewDataUrl) return;
  previewAssetOverrides.set(trimmed, previewDataUrl);
  previewAssetOverrides.set(normalized, previewDataUrl);
}

export function hasPreviewAsset(src?: string): boolean {
  const trimmed = src?.trim() ?? '';
  if (!trimmed) return false;
  const normalizedSrc = trimmed.replace(/^\/+/, '');
  return previewAssetOverrides.has(trimmed) || previewAssetOverrides.has(normalizedSrc);
}

export function resolveAssetUrl(src?: string): string {
  const trimmed = src?.trim() ?? '';
  if (!trimmed) return '';

  const exactPreview = previewAssetOverrides.get(trimmed);
  if (exactPreview) {
    return exactPreview;
  }

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }

  if (trimmed.startsWith('data:')) {
    return '';
  }

  const normalizedSrc = trimmed.replace(/^\/+/, '');
  const immediatePreview = previewAssetOverrides.get(normalizedSrc);
  if (immediatePreview) {
    return immediatePreview;
  }

  if (trimmed.startsWith('fb-asset://')) {
    return '';
  }

  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${normalizedSrc}`;
}

export function normalizeExternalUrl(url?: string): string {
  const trimmed = url?.trim() ?? '';
  if (!trimmed) return '';
  if (/^(?:javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/#\/?studio(?:$|[/?])/i.test(trimmed)) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^https?:\/\//i, (m) => m.toLowerCase());
  }
  if (/^(?:mailto|tel):/i.test(trimmed)) {
    return trimmed.replace(/^(?:mailto|tel):/i, (m) => m.toLowerCase());
  }
  if (/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(trimmed)) {
    return `mailto:${trimmed}`;
  }
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return null;
  }
  const num = Number.parseInt(cleaned, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function getContrastColor(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#ffffff';
  const yiq = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
  return yiq >= 155 ? '#111827' : '#ffffff';
}

export function moveItem<T>(list: T[], index: number, direction: -1 | 1): T[] {
  const targetIndex = index + direction;
  if (index < 0 || index >= list.length || targetIndex < 0 || targetIndex >= list.length) {
    return list;
  }
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(targetIndex, 0, item);
  return next;
}
