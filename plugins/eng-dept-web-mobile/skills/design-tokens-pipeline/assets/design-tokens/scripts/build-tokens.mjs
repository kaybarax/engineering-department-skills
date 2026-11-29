#!/usr/bin/env node
// Builds one Style Dictionary instance per theme, so light and dark may define the same
// token paths without colliding. Nothing is written until every theme has validated.
// Usage: build-tokens.mjs [--root <dir>] [--validate-only | --check]
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import StyleDictionary from 'style-dictionary';

const THEMES = ['light', 'dark']; // the first one is the default
const PREFIX = 'ds';
const TYPES = new Set(['color', 'dimension', 'fontFamily', 'fontWeight', 'number']);

const { values: args } = parseArgs({
  options: {
    root: { type: 'string' },
    'validate-only': { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
  },
});
const root = path.resolve(args.root ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));

// --- 1. Read and validate the sources -------------------------------------------------
const errors = [];

function* leaves(node, trail = [], type) {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return;
  const inherited = node.$type ?? type;
  if ('$value' in node) {
    yield { path: trail.join('.'), type: inherited, value: node.$value };
    return;
  }
  for (const [key, child] of Object.entries(node)) {
    if (!key.startsWith('$')) yield* leaves(child, [...trail, key], inherited);
  }
}

const isAlias = (value) => typeof value === 'string' && /^\{[^{}]+\}$/.test(value);

function checkValue({ path: name, type, value }, file) {
  const fail = (message) => errors.push(`${file}: ${name}: ${message}`);
  if (!TYPES.has(type)) return fail(`unsupported or missing $type ${JSON.stringify(type)}`);
  if (isAlias(value)) return;
  if (type === 'color') {
    const ok =
      value?.colorSpace === 'srgb' &&
      Array.isArray(value.components) &&
      value.components.length === 3 &&
      value.components.every((c) => typeof c === 'number' && c >= 0 && c <= 1) &&
      (value.alpha === undefined || (value.alpha >= 0 && value.alpha <= 1));
    if (!ok) return fail('color must be { colorSpace: "srgb", components: [0..1 x3] }');
    if (value.hex !== undefined && value.hex.toLowerCase() !== `#${value.components.map(byte).join('')}`)
      fail(`hex ${value.hex} does not match components`);
  }
  if (type === 'dimension' && !(Number.isFinite(value?.value) && ['px', 'rem'].includes(value.unit)))
    fail('dimension must be { value: number, unit: "px" | "rem" }');
  if (type === 'fontWeight' && !(Number.isInteger(value) && value >= 100 && value <= 900 && value % 100 === 0))
    fail('fontWeight must be 100, 200 ... 900');
  if (type === 'number' && !Number.isFinite(value)) fail('must be a number');
  if (type === 'fontFamily' && !(Array.isArray(value) && value.length > 0 && value.every((f) => typeof f === 'string')))
    fail('fontFamily must be a non-empty array of strings');
}

function byte(component) {
  return Math.round(component * 255).toString(16).padStart(2, '0');
}

const readJson = async (file) => {
  try {
    return JSON.parse(await readFile(path.join(root, file), 'utf8'));
  } catch (error) {
    throw new Error(`${file}: ${error.message}`);
  }
};

const coreFiles = (await readdir(path.join(root, 'tokens/core')))
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => `tokens/core/${f}`);
if (coreFiles.length === 0) throw new Error('no files in tokens/core');

const coreOwner = new Map();
for (const file of coreFiles) {
  for (const token of leaves(await readJson(file))) {
    checkValue(token, file);
    if (!token.path.startsWith('core.')) errors.push(`${file}: ${token.path}: core tokens live under "core"`);
    if (coreOwner.has(token.path)) errors.push(`${file}: ${token.path}: already defined in ${coreOwner.get(token.path)}`);
    coreOwner.set(token.path, file);
  }
}

const semanticPaths = {};
for (const theme of THEMES) {
  const file = `tokens/semantic/${theme}.json`;
  const tokens = [...leaves(await readJson(file))];
  for (const token of tokens) {
    checkValue(token, file);
    if (!isAlias(token.value)) errors.push(`${file}: ${token.path}: semantic tokens must alias a core token`);
    if (token.path.startsWith('core.')) errors.push(`${file}: ${token.path}: a theme may not redefine core tokens`);
  }
  semanticPaths[theme] = new Set(tokens.map((t) => t.path));
}
for (const theme of THEMES) {
  for (const other of THEMES) {
    for (const name of semanticPaths[other]) {
      if (!semanticPaths[theme].has(name)) errors.push(`tokens/semantic/${theme}.json: missing ${name} (present in ${other})`);
    }
  }
}
failIfErrors();

// --- 2. Resolve each theme with Style Dictionary --------------------------------------
StyleDictionary.registerTransform({ name: 'name/ds', type: 'name', transform: (t) => [PREFIX, ...t.path].join('-') });

const resolved = {};
const css = {};
for (const theme of THEMES) {
  const sd = new StyleDictionary(
    {
      source: [...coreFiles, `tokens/semantic/${theme}.json`].map((f) => path.join(root, f)),
      usesDtcg: true,
      log: { verbosity: 'silent', warnings: 'error', errors: { brokenReferences: 'throw' } },
      platforms: {
        raw: { transforms: ['name/ds'] },
        css: {
          transforms: ['name/ds', 'ds/css'],
          options: { showFileHeader: false, outputReferences: true },
          files: [{ format: 'css/variables', destination: 'all.css' }],
        },
      },
    },
    { init: false },
  );
  sd.registerTransform({ name: 'ds/css', type: 'value', transitive: true, transform: (t) => cssValue(t.$type, t.$value) });
  await sd.init();
  resolved[theme] = (await sd.getPlatformTokens('raw')).allTokens;
  for (const token of resolved[theme]) {
    checkValue({ path: token.path.join('.'), type: token.$type, value: token.$value }, `${theme} (resolved)`);
  }
  const [{ output }] = await sd.formatPlatform('css');
  const lines = declarations(output);
  const inCore = (line) => line.startsWith(`--${PREFIX}-core-`);
  css[`${theme}/core.css`] = lines.filter(inCore);
  css[`${theme}/semantic.css`] = lines.filter((line) => !inCore(line));
}

function colorHex(value) {
  const alpha = value.alpha ?? 1;
  return `#${value.components.map(byte).join('')}${alpha < 1 ? byte(alpha) : ''}`;
}
function cssValue(type, value) {
  if (typeof value !== 'object') return value;
  if (type === 'color') return colorHex(value);
  if (type === 'dimension') return `${value.value}${value.unit}`;
  if (type === 'fontFamily') return value.map((f) => (/\s/.test(f) ? `'${f}'` : f)).join(', ');
  return value;
}
// Keep only the declarations, so themes can be placed under any selector.
function declarations(output) {
  const lines = output.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('--'));
  if (lines.length === 0) throw new Error('css/variables produced no declarations');
  return lines;
}

failIfErrors();

// --- 3. Contrast ----------------------------------------------------------------------
const luminance = ({ components }) => {
  const [r, g, b] = components.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const { pairs: declaredPairs } = await readJson('contrast.json');
const pairs = [...declaredPairs];
for (const name of semanticPaths[THEMES[0]]) {
  const match = /^color\.on-(.+)$/.exec(name);
  if (match) pairs.push({ foreground: name, background: `color.${match[1]}`, min: 4.5 });
}
if (pairs.length === 0) errors.push('contrast.json: no pairs to check');
let checked = 0;
for (const theme of THEMES) {
  const byPath = new Map(resolved[theme].map((t) => [t.path.join('.'), t.$value]));
  for (const { foreground, background, min } of pairs) {
    const [fg, bg] = [byPath.get(foreground), byPath.get(background)];
    const label = `${theme}: ${foreground} on ${background}`;
    if (!fg || !bg) errors.push(`${label}: token does not exist`);
    else if ((fg.alpha ?? 1) < 1 || (bg.alpha ?? 1) < 1) errors.push(`${label}: translucent colors cannot be checked`);
    else if (!(min >= 3)) errors.push(`${label}: min must be 3 or more`);
    else {
      const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio < min) errors.push(`${label}: contrast ${ratio.toFixed(2)} is below ${min}`);
      checked += 1;
    }
  }
}
failIfErrors();
console.log(`valid: ${resolved[THEMES[0]].length} tokens per theme, ${checked} contrast checks passed`);
if (args['validate-only']) process.exit(0);

// --- 4. Outputs -----------------------------------------------------------------------
const HEADER = 'Generated by scripts/build-tokens.mjs. Do not edit.';
const isCore = (t) => t.path[0] === 'core';
const core = resolved[THEMES[0]].filter(isCore);
const semantic = (theme) => resolved[theme].filter((t) => !isCore(t));
const camel = (parts) =>
  parts.join('-').replace(/[^a-zA-Z0-9]+(.)/g, (_, c) => c.toUpperCase()).replace(/^[A-Z]/, (c) => c.toLowerCase());
const px = (v) => (v.unit === 'rem' ? v.value * 16 : v.value);
const block = (selector, lines, indent = '') =>
  `${indent}${selector} {\n${lines.map((l) => `${indent}  ${l}`).join('\n')}\n${indent}}\n`;

const [defaultTheme, ...otherThemes] = THEMES;
const variablesCss = [
  `/* ${HEADER} */`,
  block(':root', css[`${defaultTheme}/core.css`]),
  block(`:root, [data-theme='${defaultTheme}']`, [`color-scheme: ${defaultTheme};`, ...css[`${defaultTheme}/semantic.css`]]),
  ...otherThemes.map((t) => block(`[data-theme='${t}']`, [`color-scheme: ${t};`, ...css[`${t}/semantic.css`]])),
  THEMES.includes('dark')
    ? `@media (prefers-color-scheme: dark) {\n${block(':root:not([data-theme])', ['color-scheme: dark;', ...css['dark/semantic.css']], '  ')}}\n`
    : '',
].join('\n');

// Tailwind CSS 4: @theme inline keeps utilities pointing at the runtime variables.
const tailwindNames = {
  'core.font.family': 'font', 'core.font.weight': 'font-weight', 'core.font.size': 'text',
  'core.font.line-height': 'leading', 'core.radius': 'radius', 'core.space': 'spacing',
};
const tailwindLines = [];
for (const t of [...semantic(defaultTheme), ...core]) {
  const group = t.path.slice(0, -1).join('.');
  if (t.path[0] === 'color') tailwindLines.push(`--${t.path.join('-')}: var(--${t.name});`);
  else if (tailwindNames[group]) tailwindLines.push(`--${tailwindNames[group]}-${t.path.at(-1)}: var(--${t.name});`);
}
const tailwindCss = `/* ${HEADER} */\n${block('@theme inline', tailwindLines)}`;

// daisyUI 5: one @plugin "daisyui/theme" block per theme.
const DAISY = { 'base-100': 'canvas', 'base-200': 'surface', 'base-300': 'surface-raised', 'base-content': 'content' };
for (const role of ['primary', 'secondary', 'accent', 'neutral', 'info', 'success', 'warning', 'error']) {
  DAISY[role] = role;
  DAISY[`${role}-content`] = `on-${role}`;
}
const daisyCss = [`/* ${HEADER} */`];
for (const theme of THEMES) {
  const byPath = new Map(semantic(theme).map((t) => [t.path.join('.'), t]));
  const lines = [
    `name: "${theme}";`, `default: ${theme === defaultTheme};`, `prefersdark: ${theme === 'dark'};`,
    `color-scheme: ${theme === 'dark' ? 'dark' : 'light'};`,
  ];
  for (const [daisy, name] of Object.entries(DAISY)) {
    const token = byPath.get(`color.${name}`);
    if (!token) throw new Error(`daisyUI needs color.${name}`);
    lines.push(`--color-${daisy}: ${colorHex(token.$value)};`);
  }
  const radius = (size) => `${px(core.find((t) => t.path.join('.') === `core.radius.${size}`).$value)}px`;
  lines.push(
    `--radius-selector: ${radius('sm')};`, `--radius-field: ${radius('md')};`, `--radius-box: ${radius('lg')};`,
    '--size-selector: 0.25rem;', '--size-field: 0.25rem;', '--border: 1px;', '--depth: 0;', '--noise: 0;',
  );
  daisyCss.push(block('@plugin "daisyui/theme"', lines));
}

const toObject = (tokens, value) => Object.fromEntries(tokens.map((t) => [camel(t.path.filter((p) => p !== 'core')), value(t)]));
const nativeValue = (t) => {
  if (t.$type === 'color') return colorHex(t.$value);
  if (t.$type === 'dimension') return px(t.$value);
  if (t.$type === 'fontFamily') return t.$value[0];
  if (t.$type === 'fontWeight') return String(t.$value);
  return t.$value;
};
const jsModule = (value) => {
  const themes = Object.fromEntries(THEMES.map((t) => [t, toObject(semantic(t), value)]));
  const base = toObject(core, value);
  const fields = (o) => Object.entries(o).map(([k, v]) => `  readonly ${k}: ${typeof v};`).join('\n');
  return {
    js: `// ${HEADER}\nexport const core = ${JSON.stringify(base, null, 2)};\nexport const themes = ${JSON.stringify(themes, null, 2)};\n`,
    dts:
      `// ${HEADER}\nexport interface CoreTokens {\n${fields(base)}\n}\nexport interface ThemeTokens {\n${fields(themes[defaultTheme])}\n}\n` +
      `export type ThemeName = ${THEMES.map((t) => `'${t}'`).join(' | ')};\n` +
      'export declare const core: CoreTokens;\nexport declare const themes: Readonly<Record<ThemeName, ThemeTokens>>;\n',
  };
};
const web = jsModule((t) => cssValue(t.$type, t.$value));
const native = jsModule(nativeValue);

// The built-in flutter/class.dart emits a plain class with one flat set of constants, so
// themes are written here as a class with one const instance per theme.
const dartColor = (v) => `Color(0x${byte(v.alpha ?? 1)}${v.components.map(byte).join('')})`.replace(/0x[0-9a-f]+/, (h) => `0x${h.slice(2).toUpperCase()}`);
const dartDouble = (n) => (Number.isInteger(n) ? `${n}.0` : String(n));
const dartConst = {
  color: (v) => ['Color', dartColor(v)], dimension: (v) => ['double', dartDouble(px(v))],
  fontFamily: (v) => ['String', `'${v[0].replaceAll("'", "\\'")}'`], fontWeight: (v) => ['FontWeight', `FontWeight.w${v}`],
  number: (v) => ['double', dartDouble(v)],
};
const themeColors = (theme) => semantic(theme).filter((t) => t.$type === 'color');
const pascal = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dartName = (t) => camel(t.path.slice(1));
const dart =
  `// ${HEADER}\nimport 'dart:ui' show Color, FontWeight;\n\nabstract final class CoreTokens {\n` +
  core.map((t) => { const [type, v] = dartConst[t.$type](t.$value); return `  static const ${type} ${dartName(t)} = ${v};`; }).join('\n') +
  '\n}\n\nfinal class SemanticColors {\n  const SemanticColors({\n' +
  themeColors(defaultTheme).map((t) => `    required this.${dartName(t)},`).join('\n') + '\n  });\n\n' +
  themeColors(defaultTheme).map((t) => `  final Color ${dartName(t)};`).join('\n') + '\n}\n\n' +
  'abstract final class DesignTokens {\n' +
  THEMES.map((theme) => `  static const SemanticColors ${theme} = SemanticColors(\n${themeColors(theme).map((t) => `    ${dartName(t)}: ${dartColor(t.$value)},`).join('\n')}\n  );`).join('\n') +
  '\n}\n';
const { version } = await readJson('package.json');
const pubspec = `# ${HEADER}\nname: design_tokens\ndescription: Generated design tokens.\nversion: ${version}\npublish_to: none\nenvironment:\n  sdk: ^3.0.0\n  flutter: ">=3.10.0"\ndependencies:\n  flutter:\n    sdk: flutter\n`;

const outputs = {
  'dist/tokens/variables.css': variablesCss,
  'dist/tokens/tailwind-theme.css': tailwindCss,
  'dist/tokens/daisyui-themes.css': daisyCss.join('\n'),
  'dist/tokens/tokens.js': web.js,
  'dist/tokens/tokens.d.ts': web.dts,
  'dist/tokens/react-native/tokens.js': native.js,
  'dist/tokens/react-native/tokens.d.ts': native.dts,
  // A small Dart package. Commit it: Flutter apps depend on it by path or Git tag.
  'flutter/pubspec.yaml': pubspec,
  'flutter/lib/design_tokens.dart': dart,
};

if (args.check) {
  for (const [file, content] of Object.entries(outputs)) {
    const target = path.join(root, file);
    // dist/ is normally ignored by Git, so only compare it when it was built.
    const exists = await access(target).then(() => true, () => false);
    if (!exists && file.startsWith('dist/')) continue;
    if (!exists || (await readFile(target, 'utf8')) !== content) errors.push(`${file} is stale: run tokens:build`);
  }
  failIfErrors();
  console.log('outputs are up to date');
} else {
  for (const [file, content] of Object.entries(outputs)) {
    const target = path.join(root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
    console.log(`wrote ${file}`);
  }
}

function failIfErrors() {
  if (errors.length === 0) return;
  for (const error of errors) console.error(`ERROR ${error}`);
  process.exit(1);
}
