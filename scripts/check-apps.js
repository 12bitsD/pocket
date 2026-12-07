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

function checkDesignStandard(rootDir) {
  const dsDir = path.join(rootDir, 'packages', 'design-system');
  const css = fs.readFileSync(path.join(dsDir, 'terminal.css'), 'utf8');
  if (!css.includes('@import "./tokens.css";')) {
    throw new Error('terminal.css must import ./tokens.css');
  }
  if (css.includes('transition: all')) {
    throw new Error('terminal.css must not use transition: all');
  }
  if (!/\.toast\s*\{[^}]*max-inline-size:\s*320px/.test(css)) {
    throw new Error('.toast must be capped at 320px centered pill');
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
  console.log('design-standard OK (tokens, motion, toast, Chinese labels)');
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
    path.join(rootDir, 'apps', 'notes', 'src', 'styles', 'notes.css')
  ];
  for (const file of cssFiles) {
    const raw = fs.readFileSync(file, 'utf8').toLowerCase();
    if (raw.includes('transition: all')) {
      throw new Error(`${path.basename(file)} must not use transition: all`);
    }
    for (const hex of BANNED_NOTES_HEX) {
      if (raw.includes(hex)) {
        throw new Error(`${path.basename(file)} uses banned purple hue ${hex}`);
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

main();
