const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const APPS = Object.freeze(['calendar', 'notes']);
const INLINE_SCRIPT_RE = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
const MODULE_TAG = '<script type="module" src="./src/main.js"></script>';

function collectJsFiles(dirPath) {
  const found = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      found.push(...collectJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      found.push(fullPath);
    }
  }
  return found.sort();
}

function checkInlineScripts(appName, html) {
  const matches = [...html.matchAll(INLINE_SCRIPT_RE)];
  for (const [index, match] of matches.entries()) {
    try {
      new Function(match[1]);
    } catch (error) {
      const idx = index + 1;
      throw new Error(`${appName} inline script ${idx}: ${error.message}`);
    }
  }
  return matches.length;
}

function checkApp(rootDir, appName) {
  const appDir = path.join(rootDir, 'apps', appName);
  const htmlPath = path.join(appDir, 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  if (!html.includes(MODULE_TAG)) {
    throw new Error(`${appName}/index.html missing ${MODULE_TAG}`);
  }
  const inlineCount = checkInlineScripts(appName, html);
  const srcDir = path.join(appDir, 'src');
  if (!fs.existsSync(srcDir)) {
    throw new Error(`${appName}/src directory not found`);
  }
  const modules = collectJsFiles(srcDir);
  if (modules.length === 0) {
    throw new Error(`No ES modules found under ${appName}/src`);
  }
  for (const modPath of modules) {
    execFileSync(process.execPath, ['--check', modPath], { stdio: 'pipe' });
  }
  console.log(
    `${appName} syntax OK (${modules.length} modules, ${inlineCount} inline)`
  );
}

const FORBIDDEN_EN_LABELS = Object.freeze([
  'POCKET CLOUD LINK',
  'DEVICE ALARM PERMISSIONS',
  'BOUND AGENTS',
  'CLOUD URL',
  'SYSTEM ALARMCLOCK'
]);

function checkCssStructure(css, label = 'terminal.css') {
  let depth = 0;
  for (const ch of css) {
    if (ch === '{') {
      depth += 1;
    }
    if (ch === '}') {
      depth -= 1;
    }
    if (depth < 0) {
      throw new Error(`${label} has unbalanced braces`);
    }
  }
  if (depth !== 0) {
    throw new Error(`${label} has unclosed rule block`);
  }
  if (/@media[^{]+\{\s*\}/.test(css)) {
    throw new Error(`${label} contains an empty @media shell`);
  }
  if (/content:\s*["'][^"']*[▸▾▴✓✕›←→]/.test(css)) {
    throw new Error(`${label} must use SVG icons, not Unicode glyphs`);
  }
}

function checkForbiddenHsl(css) {
  const re = /hsla?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)%/g;
  for (const m of css.matchAll(re)) {
    const hue = Number(m[1]);
    const sat = Number(m[2]);
    if (hue >= 200 && hue <= 310 && sat > 25) {
      throw new Error(`Forbidden purple/blue hsl color: ${m[0]}`);
    }
  }
}

function relativeLuminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const chans = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * chans[0] + 0.7152 * chans[1] + 0.0722 * chans[2];
}

function contrastRatio(fgHex, bgHex) {
  const a = relativeLuminance(fgHex);
  const b = relativeLuminance(bgHex);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function parseThemeVars(block) {
  const vars = {};
  for (const m of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
    vars[m[1]] = m[2];
  }
  return vars;
}

function checkA11yContrast(tokens) {
  const darkIdx = tokens.indexOf('body[data-theme="black"]');
  const scopes = [
    ['light', tokens.slice(0, darkIdx)],
    ['dark', tokens.slice(darkIdx)]
  ];
  for (const [name, block] of scopes) {
    const vars = parseThemeVars(block);
    for (const key of ['ink', 'ink-2', 'ink-3']) {
      const ratio = contrastRatio(vars[key], vars.paper);
      if (ratio < 4.5) {
        throw new Error(
          `${name} --${key} contrast ${ratio.toFixed(2)}:1 below 4.5:1`
        );
      }
    }
  }
}

function checkDesignStandard(rootDir) {
  const dsDir = path.join(rootDir, 'packages', 'design-system');
  const css = fs.readFileSync(path.join(dsDir, 'terminal.css'), 'utf8');
  const tokens = fs.readFileSync(path.join(dsDir, 'tokens.css'), 'utf8');
  if (!css.includes('@import "./tokens.css";')) {
    throw new Error('terminal.css must import ./tokens.css');
  }
  if (css.includes('transition: all')) {
    throw new Error('terminal.css must not use transition: all');
  }
  if (!/\.toast\s*\{[^}]*max-inline-size:\s*320px/.test(css)) {
    throw new Error('.toast must be capped at 320px centered pill');
  }
  checkCssStructure(css);
  checkForbiddenHsl(`${css}\n${tokens}`);
  checkA11yContrast(tokens);
  const html = fs.readFileSync(
    path.join(rootDir, 'apps', 'calendar', 'index.html'), 'utf8'
  );
  if (!/id="content"[^>]*role="main"/.test(html) ||
      !/id="more-menu"[^>]*role="menu"/.test(html)) {
    throw new Error('index.html must keep main and menu ARIA landmarks');
  }
  const uiDir = path.join(rootDir, 'apps', 'calendar', 'src', 'ui');
  for (const file of collectJsFiles(uiDir)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const label of FORBIDDEN_EN_LABELS) {
      if (text.includes(label)) {
        throw new Error(`${path.basename(file)} leaks English label: ${label}`);
      }
    }
  }
  console.log('design-standard OK (tokens, motion, toast, a11y, color, icons)');
}

const BANNED_NOTES_HEX = Object.freeze([
  '#7c3aed',
  '#6366f1',
  '#8b5cf6',
  '#a855f7',
  '#4f46e5',
  '#9333ea'
]);

function checkNotesDesignStandard(rootDir) {
  const cssFiles = [
    path.join(rootDir, 'packages', 'design-system', 'notes-themes.css'),
    path.join(rootDir, 'apps', 'notes', 'src', 'styles', 'notes.css'),
    path.join(rootDir, 'apps', 'notes', 'src', 'styles', 'papers.css')
  ];
  for (const file of cssFiles) {
    const name = path.basename(file);
    const raw = fs.readFileSync(file, 'utf8');
    const lower = raw.toLowerCase();
    if (lower.includes('transition: all')) {
      throw new Error(`${name} must not use transition: all`);
    }
    checkCssStructure(raw, name);
    checkForbiddenHsl(raw);
    for (const hex of BANNED_NOTES_HEX) {
      if (lower.includes(hex)) {
        throw new Error(`${name} uses banned purple hue ${hex}`);
      }
    }
  }
  const notesSrc = path.join(rootDir, 'apps', 'notes', 'src');
  for (const file of collectJsFiles(notesSrc)) {
    const raw = fs.readFileSync(file, 'utf8');
    if (/\b(?:globalThis|window)\.(?:prompt|alert)\s*\??\(/.test(raw)) {
      throw new Error(`${path.basename(file)} uses banned native prompt/alert`);
    }
  }
}

function main() {
  const rootDir = path.resolve(__dirname, '..');
  for (const appName of APPS) {
    checkApp(rootDir, appName);
  }
  checkDesignStandard(rootDir);
  checkNotesDesignStandard(rootDir);
}

if (require.main === module) {
  main();
}

module.exports = {
  checkCssStructure,
  checkForbiddenHsl,
  checkA11yContrast,
  checkNotesDesignStandard
};
