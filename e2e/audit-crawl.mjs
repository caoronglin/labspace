// 全平台可复核巡检（门户学生/管理端 + 生信 + Primer 入口 + SC-BP 逐模块/逐页签）
// 用法:
//   cd /opt/labspace/e2e
//   set -a && . /etc/labspace/e2e-accounts.env && set +a
//   export PATH="/usr/local/lib/node/current/bin:$PATH"
//   node audit-crawl.mjs
// 产物: shots/ux-audit/audit-crawl.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, loginContext, BASE } from './_auth.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots', 'ux-audit');
fs.mkdirSync(OUT, { recursive: true });
const portalRoutes = ['/', '/workbench', '/latex', '/agent', '/ssh', '/files', '/seeds', '/shared', '/research', '/meetings', '/lab', '/databases', '/drawio', '/plot', '/primer', '/bio-tools', '/genome-browser', '/bio-nav', '/genomes', '/translate', '/literature', '/pdf', '/snapotter', '/commands', '/search', '/help', '/weather', '/start'];
const adminRoutes = ['/admin', '/admin/users', '/admin/announcements', '/admin/agent', '/admin/tasks', '/admin/backups', '/admin/settings'];
const scbpRoutes = Array.from({ length: 10 }, (_, i) => `/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=${i + 1}`);
const bioRoutes = ['/apps/bioinfo/dashboard', '/apps/bioinfo/courses', '/apps/bioinfo/courses/code/3123214', ...scbpRoutes, '/apps/bioinfo/labs', '/apps/bioinfo/workspace', '/apps/bioinfo/datasets', '/apps/bioinfo/records', '/apps/bioinfo/submissions', '/apps/bioinfo/profile'];
const primerRoutes = ['/apps/primer/'];
const viewports = [[1440, 900], [390, 844]];
const rows = [];
const courseTabs = [];
const issues = [];

async function makePage(ctx, withBioSSO) {
  const p = await ctx.newPage();
  if (withBioSSO) {
    await p.goto(`${BASE}/apps/bioinfo/api/v1/auth/login?redirect=${encodeURIComponent('/apps/bioinfo/dashboard')}`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await p.waitForTimeout(1400);
  }
  return p;
}

async function inspect(page) {
  return page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
    const nm = (el) => {
      const own = (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
      if (own) return own;
      const inner = (el.innerText || '').trim();
      if (inner) return inner.slice(0, 60);
      const kids = [...el.querySelectorAll('[aria-label]')].map((x) => (x.getAttribute('aria-label') || '').trim()).filter(Boolean);
      if (kids.length) return kids.join(' ');
      const img = el.querySelector('img[alt]');
      if (img && img.getAttribute('alt').trim()) return img.getAttribute('alt').trim();
      return '';
    };
    const controls = [...document.querySelectorAll('button,a[href],[role="button"],[role="switch"]')].filter(vis).filter((e) => !nm(e)).slice(0, 8).map((e) => ({ tag: e.tagName, role: e.getAttribute('role'), cls: String(e.className).slice(0, 60), html: e.outerHTML.slice(0, 180) }));
    const txt = document.body.innerText || '';
    const bad = [];
    for (const line of txt.split('\n').map((s) => s.trim()).filter(Boolean)) {
      if (/\b(undefined|NaN|\[object Object\])\b/.test(line)) { bad.push(line.slice(0, 110)); if (bad.length >= 3) break; }
    }
    const rawMarkup = [];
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
          const alwaysBad = /```|^:::|{(?:image|figure|admonition|tip|note|warning|math|code-cell)}/.test(t);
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
            rawMarkup.push(t.slice(0, 140));
            if (rawMarkup.length >= 5) break;
          }
        }
      }
      if (rawMarkup.length >= 5) break;
      node = walker.nextNode();
    }
    const enumParts = [];
    const enumWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let enumNode = enumWalker.nextNode();
    while (enumNode) {
      const ep = enumNode.parentElement;
      const et = (enumNode.nodeValue || '').trim();
      if (ep && et && (!ep.checkVisibility || ep.checkVisibility()) && !ep.closest('pre, code')) enumParts.push(et);
      enumNode = enumWalker.nextNode();
    }
    const enumText = enumParts.join('\n');
    const rawEnumMatch = enumText.match(/\b(?:terminal_session|user\.profile\.update|terminal\.start|terminal\.stop|submission\.create|submission\.autograde|admin\.user\.status)\b/);
    const keywordLine = enumText.split('\n').map((line) => line.trim()).find((line) => line.length >= 8 && /^[a-z][a-z0-9_-]*(?:\s*[·/|,]\s*[a-z][a-z0-9_-]*)+$/.test(line));
    const rawEnum = rawEnumMatch ? rawEnumMatch[0] : (keywordLine ?? '');
    const brokenImgs = [...document.querySelectorAll('img')].filter(vis).filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute('src')).map((i) => i.getAttribute('src')).slice(0, 3);
    const main = document.querySelector('main') || document.querySelector('.ant-layout-content');
    return {
      controls,
      bad,
      brokenImgs,
      rawMarkup,
      rawEnum,
      overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      mainOverflow: main ? Math.max(0, main.scrollWidth - main.clientWidth) : 0,
      h1: [...document.querySelectorAll('h1')].filter(vis).map((x) => x.innerText.trim()),
      h2: document.querySelector('.bio-course-main h2')?.innerText?.trim() || '',
      labTitle: document.querySelector('.bio-rnaseq-pane .ant-card-head-title')?.innerText?.trim() || '',
      animTitle: document.querySelector('.bio-anim-card .ant-card-head-title')?.innerText?.trim() || '',
      height: document.documentElement.scrollHeight,
      url: location.pathname + location.search,
    };
  });
}

async function scan(page, route, w, h, kind) {
  const errs = [];
  const cm = (m) => { const t = m.text(); if (m.type() === 'error' && !/401|403|402/.test(t)) errs.push('console:' + t.slice(0, 160)); };
  const pe = (e) => errs.push('pageerror:' + e.message.slice(0, 160));
  const re = (r) => { if (r.status() >= 400 && ![401, 403, 402].includes(r.status())) errs.push(`http ${r.status()} ${r.url().replace(BASE, '').slice(0, 90)}`); };
  page.on('console', cm); page.on('pageerror', pe); page.on('response', re);
  await page.setViewportSize({ width: w, height: h });
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((e) => errs.push('nav:' + e.message.slice(0, 100)));
  await page.waitForSelector('h1', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
  const m = await inspect(page);
  page.off('console', cm); page.off('pageerror', pe); page.off('response', re);
  const problems = [];
  if (m.overflow > 0) problems.push(`overflow ${m.overflow}`);
  if (m.mainOverflow > 0) problems.push(`mainOverflow ${m.mainOverflow}`);
  if (m.h1.length === 0) problems.push('no h1');
  if (m.controls.length) problems.push(`unlabeled ${m.controls.length} ${m.controls[0].tag}:${m.controls[0].html.slice(0, 80)}`);
  if (m.bad.length) problems.push(`rawText ${m.bad[0]}`);
  if (m.rawMarkup.length) problems.push(`rawMarkup ${m.rawMarkup[0]}`);
  if (m.rawEnum) problems.push(`rawEnum ${m.rawEnum}`);
  if (m.brokenImgs.length) problems.push(`brokenImg ${m.brokenImgs[0]}`);
  if (errs.length) problems.push(`errors ${errs[0]}`);
  rows.push({ route, w, h, kind, problems, errors: errs, controls: m.controls, h1: m.h1, overflow: m.overflow, mainOverflow: m.mainOverflow, rawMarkup: m.rawMarkup, rawEnum: m.rawEnum, height: m.height });
  if (problems.length) issues.push({ route, w, kind, problems, errs, controls: m.controls });
  console.log(`${w} ${kind.padEnd(7)} ${route.padEnd(55)} ${problems.length ? '⚠ ' + problems.join(' | ') : 'ok'}`);
}

async function scanScbpTabs(page) {
  const tabDefs = [
    { key: 'lessons', label: '课时内容' },
    { key: 'quiz', label: '随堂自测' },
    { key: 'lab', label: '互动演算', expect: ['AnnData', '单细胞 QC', '聚类粒度', 'RNA velocity', '伪重复', '调控关系', 'scATAC', '空间 spot', 'CITE-seq', 'TCR/BCR'] },
    { key: 'animation', label: '动画讲解', expect: ['单细胞数据对象', '单细胞质量控制', '降维、聚类', 'RNA velocity', '条件比较', '基因调控网络', 'scATAC-seq', '空间组学', 'CITE-seq', 'AIR 免疫受体库'] },
  ];
  await page.setViewportSize({ width: 1440, height: 900 });
  for (let module = 1; module <= 10; module += 1) {
    const errs = [];
    const cm = (m) => { const t = m.text(); if (m.type() === 'error' && !/401|403|402/.test(t)) errs.push('console:' + t.slice(0, 160)); };
    const pe = (e) => errs.push('pageerror:' + e.message.slice(0, 160));
    page.on('console', cm); page.on('pageerror', pe);
    await page.goto(`${BASE}/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=${module}`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((e) => errs.push('nav:' + e.message.slice(0, 100)));
    await page.waitForTimeout(1300);
    for (const tab of tabDefs) {
      const btn = page.locator('.bio-rnaseq-tabs button', { hasText: tab.label }).first();
      const btnCount = await btn.count();
      if (btnCount) await btn.click();
      await page.waitForTimeout(260);
      const m = await inspect(page);
      const problems = [];
      if (!btnCount) problems.push(`missing tab ${tab.label}`);
      if (m.overflow > 0) problems.push(`overflow ${m.overflow}`);
      if (m.mainOverflow > 0) problems.push(`mainOverflow ${m.mainOverflow}`);
      if (m.rawMarkup.length) problems.push(`rawMarkup ${m.rawMarkup[0]}`);
      if (m.rawEnum) problems.push(`rawEnum ${m.rawEnum}`);
      if (tab.key === 'lab') {
        const expect = tab.expect?.[module - 1] ?? '';
        if (!m.labTitle.includes(expect)) problems.push(`labTitle mismatch: ${m.labTitle || '(empty)'} 期望含 ${expect}`);
        if (/(Phred|fastp 过滤|CIGAR 与 FLAG|差异表达阈值演算|富集分析方法选择|1-based 闭区间)/.test(m.labTitle)) problems.push(`unrelated lab: ${m.labTitle}`);
      }
      if (tab.key === 'animation') {
        const expect = tab.expect?.[module - 1] ?? '';
        if (!m.animTitle.includes(expect)) problems.push(`animTitle mismatch: ${m.animTitle || '(empty)'} 期望含 ${expect}`);
        if (/(Phred|BLAST|Profile HMM|CIGAR|动态规划|测序深度与覆盖度)/.test(m.animTitle)) problems.push(`unrelated animation: ${m.animTitle}`);
      }
      const row = { module, tab: tab.key, title: m.h2, labTitle: m.labTitle, animTitle: m.animTitle, problems, rawMarkup: m.rawMarkup, overflow: m.overflow, mainOverflow: m.mainOverflow };
      courseTabs.push(row);
      if (problems.length || errs.length) {
        const all = errs.length ? [...problems, `errors ${errs[0]}`] : problems;
        issues.push({ route: `/apps/bioinfo/courses/code/SC-BEST-PRACTICES?module=${module}#${tab.key}`, w: 1440, kind: 'scbp-tab', problems: all });
        console.log(`SCBP m${module} ${tab.key.padEnd(9)} ⚠ ${all.join(' | ')}`);
      } else {
        console.log(`SCBP m${module} ${tab.key.padEnd(9)} ok ${tab.key === 'lab' ? m.labTitle : tab.key === 'animation' ? m.animTitle : m.h2}`);
      }
    }
    page.off('console', cm); page.off('pageerror', pe);
  }
}

const browser = await launch();
const student = await loginContext(browser);
const sp = await makePage(student, true);
for (const [w, h] of viewports) for (const r of portalRoutes) await scan(sp, r, w, h, 'portal');
for (const [w, h] of viewports) for (const r of bioRoutes) await scan(sp, r, w, h, 'bio');
await scanScbpTabs(sp);
for (const [w, h] of viewports) for (const r of primerRoutes) await scan(sp, r, w, h, 'primer');
await sp.close();
const admin = await loginContext(browser, BASE, process.env.LAB_ADMIN_USER, process.env.LAB_ADMIN_PASS);
const ap = await makePage(admin, false);
for (const [w, h] of viewports) for (const r of adminRoutes) await scan(ap, r, w, h, 'admin');
await ap.close();
await browser.close();

const summary = {
  generatedAt: new Date().toISOString(),
  base: BASE,
  pages: { portal: portalRoutes.length, bio: bioRoutes.length, primer: primerRoutes.length, admin: adminRoutes.length },
  viewports,
  loads: rows.length,
  scbpTabsChecked: courseTabs.length,
  issueCount: issues.length,
  overflowCount: rows.filter((r) => r.overflow > 0).length,
  mainOverflowCount: rows.filter((r) => r.mainOverflow > 0).length,
  missingH1Count: rows.filter((r) => r.h1.length === 0).length,
  rawMarkupRows: rows.filter((r) => r.rawMarkup?.length).length,
  rawEnumRows: rows.filter((r) => r.rawEnum).length,
  unlabeledRows: rows.filter((r) => r.controls?.length).length,
  issues,
  rows,
  courseTabs,
};
fs.writeFileSync(path.join(OUT, 'audit-crawl.json'), JSON.stringify(summary, null, 1));
console.log('\nSUMMARY', JSON.stringify({ loads: summary.loads, scbpTabsChecked: summary.scbpTabsChecked, issues: summary.issueCount, overflow: summary.overflowCount, mainOverflow: summary.mainOverflowCount, missingH1: summary.missingH1Count, rawMarkupRows: summary.rawMarkupRows, rawEnumRows: summary.rawEnumRows, unlabeledRows: summary.unlabeledRows }));
process.exit(issues.length ? 1 : 0);
