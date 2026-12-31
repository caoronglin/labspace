// 全平台布局/一致性扫描（可复核产物）
//
// 用法：
//   cd /opt/labspace/e2e
//   set -a && . /etc/labspace/e2e-accounts.env && set +a
//   export PATH="/usr/local/lib/node/current/bin:$PATH"
//   node consistency-scan.mjs
//
// 产物（本地 gitignore，便于审计复核）：
//   shots/ux-audit/consistency-scan.json     每页每视口的 overflow/高度/h1/控制台错误
//   shots/ux-audit/scan-<page>-<width>.png    全部截图（含管理端 1024）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, loginContext, BASE } from './_auth.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots', 'ux-audit');
fs.mkdirSync(OUT, { recursive: true });

// 学生可见的门户 / 生信 / Primer 页面（含工具页）
const PAGES = [
  ['home', '/'],
  ['workbench', '/workbench'],
  ['files', '/files'],
  ['seeds', '/seeds'],
  ['shared', '/shared'],
  ['research', '/research'],
  ['meetings', '/meetings'],
  ['lab', '/lab'],
  ['latex', '/latex'],
  ['translate', '/translate'],
  ['literature', '/literature'],
  ['pdf', '/pdf'],
  ['drawio', '/drawio'],
  ['plot', '/plot'],
  ['databases', '/databases'],
  ['genome-browser', '/genome-browser'],
  ['genomes', '/genomes'],
  ['bio-nav', '/bio-nav'],
  ['bio-tools', '/bio-tools'],
  ['agent', '/agent'],
  ['ssh', '/ssh'],
  ['snapotter', '/snapotter'],
  ['commands', '/commands'],
  ['search', '/search'],
  ['help', '/help'],
  ['weather', '/weather'],
  ['start', '/start'],
  ['bionav', '/bio-nav'],
  ['bio-courses', '/apps/bioinfo/courses'],
  ['bio-course', '/apps/bioinfo/courses/code/3123214'],
  ['bio-course-scbp-m1', '/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=1'],
  ['bio-course-scbp-m2', '/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=2'],
  ['bio-course-scbp-m3', '/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=3'],
  ['bio-course-scbp-m4', '/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=4'],
  ['bio-course-scbp-m5', '/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=5'],
  ['bio-course-scbp-m6', '/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=6'],
  ['bio-course-scbp-m7', '/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=7'],
  ['bio-course-scbp-m8', '/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=8'],
  ['bio-course-scbp-m9', '/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=9'],
  ['bio-course-scbp-m10', '/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=10'],
  ['bio-labs', '/apps/bioinfo/labs'],
  ['bio-workspace', '/apps/bioinfo/workspace'],
  ['bio-datasets', '/apps/bioinfo/datasets'],
  ['bio-records', '/apps/bioinfo/records'],
  ['bio-submissions', '/apps/bioinfo/submissions'],
  ['bio-profile', '/apps/bioinfo/profile'],
  ['primer', '/apps/primer/'],
];
// 管理端单独登录后扫描
const ADMIN_PAGES = [
  ['admin', '/admin'],
  ['admin-users', '/admin/users'],
  ['admin-announcements', '/admin/announcements'],
  ['admin-agent', '/admin/agent'],
  ['admin-tasks', '/admin/tasks'],
  ['admin-backups', '/admin/backups'],
  ['admin-settings', '/admin/settings'],
];
const VIEWPORTS = [
  [1440, 900],
  [1024, 768],
  [390, 844],
];

const rows = [];
const consoleErrors = [];

async function scanOne(page, name, route, width, height) {
  const errors = [];
  const onConsole = (m) => {
    if (m.type() === 'error' && !/401|403|402/.test(m.text())) errors.push(m.text().slice(0, 160));
  };
  const onPageError = (e) => errors.push(`PAGEERR ${e.message.slice(0, 140)}`);
  page.on('console', onConsole);
  page.on('pageerror', onPageError);

  await page.setViewportSize({ width, height });
  await page
    .goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 45000 })
    .catch((e) => errors.push(`NAV ${e.message.slice(0, 100)}`));
  await page.waitForSelector('h1', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);

  const metrics = await page.evaluate(() => {
    const de = document.documentElement;
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
    };
    return {
      url: location.pathname + location.search,
      overflow: Math.max(0, de.scrollWidth - de.clientWidth),
      mainOverflow: (() => {
        const main = document.querySelector('main') || document.querySelector('.ant-layout-content');
        return main ? Math.max(0, main.scrollWidth - main.clientWidth) : 0;
      })(),
      height: de.scrollHeight,
      h1: [...document.querySelectorAll('h1')].filter(visible).map((h) => h.innerText.trim().slice(0, 40)),
      h2: [...document.querySelectorAll('h2')].filter(visible).length,
      rawMarkup: (() => {
        const hits = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          const parent = node.parentElement;
          const text = (node.nodeValue || '').trim();
          if (parent && text && (!parent.checkVisibility || parent.checkVisibility())) {
            const inCode = Boolean(parent.closest('pre, code'));
            for (const line of text.split('\n')) {
              const t = line.trim();
              if (!t) continue;
              const alwaysBad = /```|^:::|\{(?:image|figure|admonition|tip|note|warning|math|code-cell)\}/.test(t);
              const proseBad = !inCode && (
                /^#{1,6}\s/.test(t) ||
                /\$[^$\n]+\$/.test(t) ||
                /\\[A-Za-z]{2,}/.test(t) ||
                /(?<![\w/-])[A-Za-z]{1,20}:(?=[\p{L}\p{N}._/-]*\p{L})[\p{L}\p{N}][\p{L}\p{N}._/-]*/u.test(t) ||
                /<[A-Za-z][^<>\n]{1,80}>/.test(t) ||
            /(?<!\*)\*[A-Za-z][^*\s][^*\n]{0,80}\*(?!\*)/.test(t) ||
            /\(\s*[,;]\s*\)|\(\s*\)|\[\s*[,;]\s*\]|,{2,}|\(\s*,|,\s*\)|,\s*\.|\b\w+\.\.(?![.\w])|\s,\s/.test(t) ||
            /\b(?:div|span|figure|img|br)\s+(?:style|class|align|width|src|href)=|page-break|style=["'][^"']*["']/i.test(t)
              );
              if (alwaysBad || proseBad) {
                hits.push(t.slice(0, 120));
                if (hits.length >= 3) break;
              }
            }
          }
          if (hits.length >= 3) break;
          node = walker.nextNode();
        }
        return hits;
      })(),
      rawEnum: (() => {
        const parts = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          const parent = node.parentElement;
          const text = (node.nodeValue || '').trim();
          if (parent && text && (!parent.checkVisibility || parent.checkVisibility()) && !parent.closest('pre, code')) parts.push(text);
          node = walker.nextNode();
        }
        const enumText = parts.join('\n');
        const m = enumText.match(/\b(?:terminal_session|user\.profile\.update|terminal\.start|terminal\.stop|submission\.create|submission\.autograde|admin\.user\.status)\b/);
        if (m) return m[0];
        const keywordLine = enumText.split('\n').map((line) => line.trim()).find((line) => line.length >= 8 && /^[a-z][a-z0-9_-]*(?:\s*[·/|,]\s*[a-z][a-z0-9_-]*)+$/.test(line));
        return keywordLine ?? '';
      })(),
    };
  });

  page.off('console', onConsole);
  page.off('pageerror', onPageError);

  const file = `scan-${name}-${width}.png`;
  await page.screenshot({ path: path.join(OUT, file), fullPage: false });
  rows.push({ page: name, width, height, route, ...metrics, errors, screenshot: file });
  consoleErrors.push(...errors.map((e) => `${name}@${width}: ${e}`));
  const flag = [
    metrics.overflow ? `OV:${metrics.overflow}` : '',
    metrics.mainOverflow ? `MAIN_OV:${metrics.mainOverflow}` : '',
    metrics.h1.length ? '' : 'NO_H1',
    metrics.rawMarkup.length ? `RAW_MD:${metrics.rawMarkup.length}` : '',
    metrics.rawEnum ? `RAW_ENUM:${metrics.rawEnum}` : '',
    errors.length ? `ERR:${errors.length}` : '',
  ].filter(Boolean);
  console.log(
    `${name}@${width}`.padEnd(22),
    flag.length ? flag.join(' ') : 'ok',
    `h=${metrics.height} h1=${metrics.h1[0] ?? '-'}`,
  );
}

const browser = await launch();

// 学生：先建立生信平台的同源 SSO 会话，避免把登录页误当成课程页。
const studentCtx = await loginContext(browser);
const studentPage = await studentCtx.newPage();
await studentPage.goto(
  `${BASE}/apps/bioinfo/api/v1/auth/login?redirect=${encodeURIComponent('/apps/bioinfo/dashboard')}`,
  { waitUntil: 'domcontentloaded', timeout: 45000 },
);
await studentPage.waitForTimeout(1300);
for (const [width, height] of VIEWPORTS) {
  for (const [name, route] of PAGES) await scanOne(studentPage, name, route, width, height);
}

// 管理端：独立账号登录，覆盖目标要求的“管理端”三档视口。
const adminCtx = await loginContext(
  browser,
  BASE,
  process.env.LAB_ADMIN_USER,
  process.env.LAB_ADMIN_PASS,
);
const adminPage = await adminCtx.newPage();
for (const [width, height] of VIEWPORTS) {
  for (const [name, route] of ADMIN_PAGES) await scanOne(adminPage, name, route, width, height);
}

const summary = {
  generatedAt: new Date().toISOString(),
  base: BASE,
  studentPages: PAGES.length,
  adminPages: ADMIN_PAGES.length,
  viewports: VIEWPORTS.length,
  loads: rows.length,
  overflowCount: rows.filter((r) => r.overflow > 0).length,
  mainOverflowCount: rows.filter((r) => r.mainOverflow > 0).length,
  missingH1Count: rows.filter((r) => r.h1.length === 0).length,
  rawMarkupCount: rows.filter((r) => (r.rawMarkup?.length ?? 0) > 0).length,
  rawEnumCount: rows.filter((r) => r.rawEnum).length,
  consoleErrorCount: consoleErrors.length,
  consoleErrors,
  rows,
};
fs.writeFileSync(path.join(OUT, 'consistency-scan.json'), JSON.stringify(summary, null, 1));
console.log(
  '\nSUMMARY',
  JSON.stringify({
    loads: summary.loads,
    overflow: summary.overflowCount,
    mainOverflow: summary.mainOverflowCount,
    noH1: summary.missingH1Count,
    rawMarkup: summary.rawMarkupCount,
    rawEnum: summary.rawEnumCount,
    consoleErrors: summary.consoleErrorCount,
  }),
);
console.log('JSON', path.join(OUT, 'consistency-scan.json'));

await browser.close();
process.exit(summary.overflowCount || summary.mainOverflowCount || summary.missingH1Count || summary.rawMarkupCount || summary.rawEnumCount || summary.consoleErrorCount ? 1 : 0);
