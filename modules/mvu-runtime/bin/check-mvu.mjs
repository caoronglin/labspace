#!/usr/bin/env node
/**
 * Standalone MVU Architectural Isolation Linter CLI.
 * Usage: node bin/check-mvu.mjs --pure <dir-or-file> [--view <dir-or-file>]
 */
import fs from 'node:fs';
import path from 'node:path';

const PURE_RULES = [
  [/\bfetch\s*\(/, 'Pure MVU layer must not call fetch()'],
  [/\bdocument\.cookie\b/, 'Pure MVU layer must not access document.cookie'],
  [/\bsessionStorage\b/, 'Pure MVU layer must not access sessionStorage'],
  [/\blocalStorage\b/, 'Pure MVU layer must not access localStorage'],
];

const VIEW_RULES = [
  [/\bfetch\s*\(/, 'View layer must not call fetch() directly (use Gateway)'],
  [/\bdocument\.cookie\b/, 'View layer must not access document.cookie directly'],
  [/\bsessionStorage\b/, 'View layer must not access sessionStorage directly'],
];

function collectFiles(target) {
  const abs = path.resolve(target);
  if (!fs.existsSync(abs)) return [];
  const stat = fs.statSync(abs);
  if (stat.isFile()) return [abs];
  const out = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const full = path.join(abs, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function scan(files, rules, label) {
  const violations = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const codeOnly = text
      .split('\n')
      .filter((ln) => !ln.trimStart().startsWith('//') && !ln.trimStart().startsWith('*') && !ln.trimStart().startsWith('/*'))
      .join('\n');
    for (const [re, msg] of rules) {
      if (re.test(codeOnly)) violations.push(`[${label}] ${file}: ${msg}`);
    }
  }
  return violations;
}

const args = process.argv.slice(2);
const pureTargets = [];
const viewTargets = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--pure' && args[i + 1]) pureTargets.push(args[++i]);
  else if (args[i] === '--view' && args[i + 1]) viewTargets.push(args[++i]);
}
if (pureTargets.length === 0 && viewTargets.length === 0) {
  console.error('Usage: mvu-check --pure <path> [--view <path>]');
  process.exit(2);
}

const pureFiles = pureTargets.flatMap(collectFiles);
const viewFiles = viewTargets.flatMap(collectFiles);
const violations = [
  ...scan(pureFiles, PURE_RULES, 'MVU Pure'),
  ...scan(viewFiles, VIEW_RULES, 'MVU View'),
];

if (violations.length > 0) {
  console.error('MVU isolation check failed:');
  for (const v of violations) console.error('  -', v);
  process.exit(1);
}
console.log(`MVU isolation OK: scanned ${pureFiles.length + viewFiles.length} file(s), 0 violations.`);
