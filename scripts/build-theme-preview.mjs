// Offline copy for comparing the three themes. This entry is never part of
// npm run build or Pages. Run from the project root, specifying a NEW HTML file.
import { build } from 'vite';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, extname } from 'node:path';

const output = process.argv[2];
if (!output || extname(output) !== '.html') {
  throw new Error('Usage: node scripts/build-theme-preview.mjs /path/to/new-preview.html');
}

// Reuse the real CSV readers, question components, scoring and diagrams.
const fixtures = {};
for (const name of ['compounds', 'reactions', 'inorganic', 'experiment']) {
  const file = name === 'experiment' ? 'experiments' : name;
  const rows = JSON.parse(readFileSync('learning/' + file + '.json', 'utf8'));
  const columns = name === 'experiment'
    ? ['question','1','2','3','4','answer','explanation','question_id','category','unit']
    : Object.keys(rows[0]);
  const csv = [columns, ...rows.map(row => columns.map(key => row[key] ?? ''))]
    .map(row => row.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(',')).join('\r\n');
  fixtures[name === 'inorganic' ? 'inorganic-new' : name] = JSON.stringify({ csv });
}
const clips = {};
for (const name of readdirSync('public/sound')) {
  if (!/\.(mp3|wav)$/.test(name)) continue;
  const mime = name.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
  clips[name] = 'data:' + mime + ';base64,' + readFileSync('public/sound/' + name).toString('base64');
}

// These replacements apply to the in-memory Vite build only. Refuse to emit
// a file if an expected integration changes or a real endpoint remains.
const replacements = new Map([
  ['config/gasUrls.ts', () => `
    export const PROBLEM_BASE_URL = 'https://preview.invalid/';
    export const REC_BASE_URL = PROBLEM_BASE_URL;
    export const STATS_BASE_URL = PROBLEM_BASE_URL;`],
  ['config/aiTutor.ts', () => "export const AI_TUTOR_GAS_URL = '';"],
  ['components/GasHealthCheck.tsx', () => 'export function GasHealthCheck() { return null; }'],
  ['utils/gasRead.ts', () => `
    const fixture = ${JSON.stringify(fixtures)};
    export async function readGasText(url) {
      const q = new URL(url).searchParams;
      if (['rec', 'userStats'].includes(q.get('action'))) return '[]';
      const key = q.get('type');
      if (!Object.hasOwn(fixture, key)) throw new Error('試用版の教材が見つかりません。');
      return fixture[key];
    }`],
  ['utils/sessionLogger.ts', code => code.replace(
    /export const pushRecRowToSheetRec =[\s\S]*?(?=export const fetchLatestRecRow)/,
    'export const pushRecRowToSheetRec = async () => false;\n'
  )],
  ['utils/aiTutorMock.ts', code => code.replace(
    /export function isTutorPreview\(\)[\s\S]*?(?=export function mockTutorReply)/,
    'export function isTutorPreview() { return true; }\n'
  )],
  ['utils/soundManager.ts', code => 'const offlineClips = ' + JSON.stringify(clips) + ';\n' +
    code.replace('new Audio(path)', "new Audio(offlineClips[path.split('/').pop()])")],
  ['components/UserManager.tsx', code => code
    .replace('出席番号やPINなど', '試用のための仮の番号')
    .replace('ユーザーを選択または作成してください', '試用版です。実名や出席番号は入力しないでください。')
    .replace('公開（ランキングに表示）', '公開（試用版では送信されません）')],
  // Recreate the app on logout. Keep the temporary guest list in this page only.
  ...['CategorySelector', 'ModeSelector'].map(name => [
    'components/' + name + '.tsx',
    code => code.replace('window.location.reload();', "window.dispatchEvent(new Event('preview-switch'));")
  ]),
  ['main.tsx', code => code.replace('<App />', '<OfflinePreview />') + `
    function OfflinePreview() {
      const [session, setSession] = React.useState(0);
      React.useEffect(() => {
        const onSwitch = () => setSession(n => n + 1);
        window.addEventListener('preview-switch', onSwitch);
        return () => window.removeEventListener('preview-switch', onSwitch);
      }, []);
      return <App key={session} />;
    }`],
]);

const seen = new Set();
const root = resolve('src') + '/';
const bundle = await build({
  configFile: false, envFile: false, publicDir: false, base: './', logLevel: 'error',
  esbuild: { jsx: 'automatic' },
  plugins: [{
    name: 'theme-preview', enforce: 'pre',
    transform(code, id) {
      if (!id.startsWith(root)) return;
      const name = id.slice(root.length);
      const transform = replacements.get(name);
      if (!transform) return;
      const next = transform(code);
      if (next === code) throw new Error('Preview source changed: ' + name);
      seen.add(name);
      return { code: next, map: null };
    },
  }],
  build: {
    target: 'es2020', write: false, assetsInlineLimit: () => true,
    cssCodeSplit: false, modulePreload: false, sourcemap: false,
    rollupOptions: {
      input: resolve('src/main.tsx'),
      output: { format: 'iife', inlineDynamicImports: true },
    },
  },
});
for (const file of replacements.keys()) if (!seen.has(file)) throw new Error('Missing ' + file);
const js = bundle.output.find(x => x.type === 'chunk')?.code;
const css = bundle.output.find(x => x.type === 'asset' && x.fileName.endsWith('.css'))?.source;
if (!js || !css || bundle.output.length !== 2 || /script\.google|googleapis\.com|AKfycb|data:\s*text\/html/.test(js)
    || /url\((?!["']?data:)/.test(css)) throw new Error('Preview cannot be verified as self-contained');

// Isolate users, answers and scores even if a preview is served under the
// same origin as a live app. Only the two display preferences survive a reload.
const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>Chemistry Drill · 3テーマ試用版</title>
<style>${css}
.preview-note{font:500 14px/1.6 system-ui,sans-serif;text-align:center;padding:12px 16px 22px;color:var(--muted,#d6c5b7)}
#root:has(.category-selector,.user-manager)>.App{min-height:0}
</style>
</head>
<body>
<div id="root"></div>
<footer class="preview-note">試用版　成績や質問は送信されません。</footer>
<script>
(() => {
  const display = new Set(['chem.theme.v1', 'chem.textSize.v2']);
  const saved = new Map([
    ['chem.users', JSON.stringify([{userKey:'preview', displayName:'体験用', isPublic:false, createdAt:1}])],
    ['chem.activeUser', 'preview'],
  ]);
  for (const key of display) {
    try {
      const value = window.localStorage.getItem('preview.' + key);
      if (value !== null) saved.set(key, value);
    } catch {}
  }
  const localStorage = {
    getItem: key => saved.get(key) ?? null,
    setItem(key, value) {
      saved.set(key, String(value));
      if (display.has(key)) try { window.localStorage.setItem('preview.' + key, String(value)); } catch {}
    },
    removeItem: key => saved.delete(key),
    get length() { return saved.size; },
    key: i => [...saved.keys()][i] ?? null,
  };
  ${js.replace(/<\/script/gi, '<\\/script')}
})();
</script>
</body></html>\n`;
writeFileSync(output, html, { flag: 'wx' });
console.log('Preview created:', output, Buffer.byteLength(html), 'bytes');
