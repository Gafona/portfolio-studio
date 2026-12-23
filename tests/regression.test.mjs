import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import os from 'node:os';
import fs from 'node:fs';
import { build } from 'esbuild';

const ROOT = process.cwd();
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-regression-'));

const firebaseStubPlugin = {
  name: 'firebase-stub',
  setup(buildApi) {
    buildApi.onResolve({ filter: /^firebase\// }, (args) => ({
      path: args.path,
      namespace: 'firebase-stub',
    }));
    buildApi.onLoad({ filter: /.*/, namespace: 'firebase-stub' }, () => ({
      contents: `
        export const getApp = () => ({});
        export const getApps = () => [{}];
        export const initializeApp = () => ({});
        export const collection = () => ({});
        export const deleteDoc = async () => {};
        export const doc = () => ({});
        export const getDoc = async () => ({ exists: () => false });
        export const getDocs = async () => ({ docs: [] });
        export const getFirestore = () => ({});
        export const query = () => ({});
        export const setDoc = async () => {};
        export const where = () => ({});
      `,
      loader: 'js',
    }));
  },
};

async function loadTsModule(relPath) {
  const outFile = path.join(TMP_DIR, relPath.replace(/[\\/]/g, '_') + '.mjs');
  await build({
    entryPoints: [path.join(ROOT, relPath)],
    outfile: outFile,
    bundle: true,
    packages: 'external',
    plugins: [firebaseStubPlugin],
    format: 'esm',
    platform: 'node',
    target: 'node20',
    logLevel: 'silent',
    define: {
      'import.meta.env': JSON.stringify({ BASE_URL: '/' }),
    },
  });
  return import(pathToFileURL(outFile).href);
}

let assetsMod;
let normalizeMod;
let studioAuthMod;
let firebaseMod;
let themeMod;
let blankPortfolio;

test.before(async () => {
  [assetsMod, normalizeMod, studioAuthMod, firebaseMod, themeMod] = await Promise.all([
    loadTsModule('src/utils/assets.ts'),
    loadTsModule('src/utils/normalize.ts'),
    loadTsModule('src/utils/studioAuth.ts'),
    loadTsModule('src/utils/firebaseService.ts'),
    loadTsModule('src/utils/theme.ts'),
  ]);
  blankPortfolio = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/portfolio.json'), 'utf8'));
});

test.after(() => {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

function parseHex(hex) {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  const num = Number.parseInt(cleaned, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function relativeLuminance({ r, g, b }) {
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(fgHex, bgHex) {
  const fg = parseHex(fgHex);
  const bg = parseHex(bgHex);
  assert.ok(fg && bg, `Invalid hex colors: ${fgHex}, ${bgHex}`);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('normalizeExternalUrl blocks dangerous schemes and studio self-links', () => {
  const { normalizeExternalUrl } = assetsMod;
  assert.equal(normalizeExternalUrl('javascript:alert(1)'), '');
  assert.equal(normalizeExternalUrl('JAVASCRIPT:void(0)'), '');
  assert.equal(normalizeExternalUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(normalizeExternalUrl('vbscript:msgbox(1)'), '');
  assert.equal(normalizeExternalUrl('https://example.com/#/studio'), '');
  assert.equal(normalizeExternalUrl('https://example.com/#studio'), '');
  assert.equal(normalizeExternalUrl('HTTPS://Example.COM/path'), 'https://Example.COM/path');
  assert.equal(normalizeExternalUrl('HTTP://example.com'), 'http://example.com');
  assert.equal(normalizeExternalUrl('user@example.com'), 'mailto:user@example.com');
  assert.equal(normalizeExternalUrl('example.com/cv'), 'https://example.com/cv');
  assert.equal(normalizeExternalUrl('tel:+84901234567'), 'tel:+84901234567');
  assert.equal(normalizeExternalUrl('   '), '');
});

test('resolveAssetUrl allows raster data URIs and blocks SVG / HTML data URIs', () => {
  const { resolveAssetUrl, registerPreviewAsset } = assetsMod;
  const pngUri = 'data:image/png;base64,iVBORw0KGgo=';
  const jpegUri = 'data:image/jpeg;base64,/9j/4AAQ=';
  const webpUri = 'data:image/webp;base64,UklGRg==';
  const gifUri = 'data:image/gif;base64,R0lGODlh';
  const svgUri = 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+';
  const htmlUri = 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==';

  assert.equal(resolveAssetUrl(pngUri), pngUri);
  assert.equal(resolveAssetUrl(jpegUri), jpegUri);
  assert.equal(resolveAssetUrl(webpUri), webpUri);
  assert.equal(resolveAssetUrl(gifUri), gifUri);
  assert.equal(resolveAssetUrl(svgUri), '');
  assert.equal(resolveAssetUrl(htmlUri), '');
  assert.equal(resolveAssetUrl('fb-asset://missing-id'), '');

  registerPreviewAsset('fb-asset://known-id', pngUri);
  assert.equal(resolveAssetUrl('fb-asset://known-id'), pngUri);
});

test('normalizePortfolioData survives [null] / non-object entries and preserves ownerUid', () => {
  const { normalizePortfolioData } = normalizeMod;
  const result = normalizePortfolioData(
    {
      ownerUid: 'uid-owner-123',
      profile: {
        fullName: 'Test Owner',
        socials: [null, 'bad', { id: 's1', label: 'GitHub', url: 'github.com/test' }],
        highlights: [null, 42, { id: 'h1', value: '5+', label: 'Dự án' }],
      },
      experiences: [null, undefined, { id: 'e1', role: 'Dev', company: 'Acme' }],
      projects: [null, { id: 'p1', title: 'Alpha' }],
      achievements: [null, { id: 'a1', title: 'Award' }],
      education: [null, { id: 'ed1', school: 'Uni' }],
      skills: [null, { id: 'sk1', category: 'Core', skills: ['JS', null, 'TS'] }],
    },
    blankPortfolio,
  );

  assert.equal(result.ownerUid, 'uid-owner-123');
  assert.equal(result.profile.fullName, 'Test Owner');
  assert.equal(result.profile.socials.length, 1);
  assert.equal(result.profile.highlights.length, 1);
  assert.equal(result.experiences.length, 1);
  assert.equal(result.projects.length, 1);
  assert.equal(result.achievements.length, 1);
  assert.equal(result.education.length, 1);
  assert.equal(result.skills.length, 1);
  assert.deepEqual(result.skills[0].skills, ['JS', 'TS']);
});

test('studioAuth default password hash and pure-JS SHA-256 fallback match Web Crypto', async () => {
  const {
    DEFAULT_STUDIO_PASSWORD_HASH,
    hashStudioPassword,
    sha256HexFallback,
    verifyStudioPassword,
  } = studioAuthMod;

  const computedDefault = await hashStudioPassword('00000000');
  assert.equal(computedDefault, DEFAULT_STUDIO_PASSWORD_HASH);

  const fallbackBytes = new TextEncoder().encode('portfolio-studio-v1:00000000');
  assert.equal(sha256HexFallback(fallbackBytes), DEFAULT_STUDIO_PASSWORD_HASH);

  const customPlain = 'my-strong-pass-2026';
  const webCryptoHash = await hashStudioPassword(customPlain);
  const pureJsHash = sha256HexFallback(new TextEncoder().encode(`portfolio-studio-v1:${customPlain}`));
  assert.equal(webCryptoHash, pureJsHash);

  assert.equal(await verifyStudioPassword('00000000'), true);
  assert.equal(await verifyStudioPassword('wrongpass'), false);
  assert.equal(await verifyStudioPassword('   '), false);
});

test('firebaseService helpers strip undefined deeply and extract valid asset IDs', () => {
  const { stripUndefinedDeep, extractFirebaseAssetIds } = firebaseMod;

  const stripped = stripUndefinedDeep({
    a: 1,
    b: undefined,
    c: null,
    d: { nested: 'ok', drop: undefined },
    e: [1, undefined, { x: undefined, y: 'yes' }],
  });
  assert.deepEqual(stripped, {
    a: 1,
    c: null,
    d: { nested: 'ok' },
    e: [1, { y: 'yes' }],
  });

  const ids = extractFirebaseAssetIds({
    profile: { avatar: 'fb-asset://ast-abc_1' },
    projects: [
      { image: 'fb-asset://ast-xyz-2' },
      { image: 'fb-asset://ast-abc_1' },
      { image: 'fb-asset://bad/path/../hack' },
      { image: 'https://example.com/pic.jpg' },
    ],
    appearance: {
      customBackground: { lightImageUrl: 'fb-asset://ast-bg-3' },
      stickers: [{ imageUrl: 'fb-asset://ast-stk-4' }],
    },
  });
  assert.deepEqual(ids.sort(), ['ast-abc_1', 'ast-bg-3', 'ast-stk-4', 'ast-xyz-2']);
});

test('WCAG AA contrast >= 4.5:1 holds across presets, modes, and accent colors', () => {
  const { STYLE_PRESETS, ACCENT_PRESETS, getThemeStyle } = themeMod;
  let checked = 0;

  for (const preset of Object.values(STYLE_PRESETS)) {
    for (const mode of ['light', 'dark']) {
      const tokens = preset[mode];
      // Check core ink pairs on canvas, surface, and subtle
      for (const inkKey of ['inkPrimary', 'inkSecondary', 'inkMuted']) {
        for (const bgKey of ['canvas', 'surface', 'subtle']) {
          const ratio = contrastRatio(tokens[inkKey], tokens[bgKey]);
          assert.ok(
            ratio >= 4.5,
            `${preset.id}/${mode}: ${inkKey}(${tokens[inkKey]}) on ${bgKey}(${tokens[bgKey]}) = ${ratio.toFixed(2)} < 4.5`,
          );
          checked += 1;
        }
      }

      // Check every accent preset's computed --accent-text on subtle & surface
      for (const accent of ACCENT_PRESETS) {
        const vars = getThemeStyle(
          {
            ...blankPortfolio.appearance,
            stylePreset: preset.id,
            mode,
            accentColor: accent.value,
          },
          mode,
        );
        const accentText = vars['--accent-text'];
        const onSubtle = contrastRatio(accentText, tokens.subtle);
        const onSurface = contrastRatio(accentText, tokens.surface);
        assert.ok(
          onSubtle >= 4.5,
          `${preset.id}/${mode}/${accent.name}: --accent-text(${accentText}) on subtle(${tokens.subtle}) = ${onSubtle.toFixed(2)} < 4.5`,
        );
        assert.ok(
          onSurface >= 4.5,
          `${preset.id}/${mode}/${accent.name}: --accent-text(${accentText}) on surface(${tokens.surface}) = ${onSurface.toFixed(2)} < 4.5`,
        );
        checked += 2;
      }
    }
  }

  assert.ok(checked >= 66, `Expected at least 66 contrast assertions, got ${checked}`);
});
