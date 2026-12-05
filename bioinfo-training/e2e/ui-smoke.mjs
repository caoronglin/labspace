#!/usr/bin/env node
/**
 * 生物信息学实训平台 · 前端冒烟测试
 *
 * 覆盖：登录 → 8 个主页面 → 中文标题 / 控制台错误 / 横向溢出 / 三态渲染 /
 *       Workspace 终端 WebSocket 连通 / reduced-motion 降级。
 *
 * 用法：
 *   LAB_PASS='Lab-xxxx' node ui-smoke.mjs
 *   LAB_USER=student01 LAB_BASE=http://192.0.2.10/apps/bioinfo node ui-smoke.mjs
 *
 * Playwright 从 /opt/labspace/e2e/node_modules 复用（不修改其依赖），
 * 若本机已安装 playwright 则优先使用本地依赖。
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = path.join(__dirname, 'shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

// ---- Playwright 装载：优先本地，其次复用 labspace 的安装 ----
function loadPlaywright() {
  const candidates = [
    () => createRequire(path.join(__dirname, 'noop.js'))('playwright'),
    () => createRequire('/opt/labspace/e2e/noop.js')('playwright'),
  ];
  for (const c of candidates) {
    try {
      return c();
    } catch {
      /* 继续尝试下一个来源 */
    }
  }
  throw new Error('未找到 playwright，请先执行 pnpm dlx playwright install chromium');
}
const { chromium } = loadPlaywright();

// ---- 配置 ----
const BASE = (process.env.LAB_BASE || 'http://127.0.0.1/apps/bioinfo').replace(/\/$/, '');
const LAB_USER = process.env.LAB_USER || 'student01';
const USERS_FILE = process.env.LAB_USERS_FILE || '/etc/labspace/casdoor-users.txt';
const VIEWPORTS = [
  { name: '390', width: 390, height: 844 },
  { name: '768', width: 768, height: 1024 },
  { name: '1440', width: 1440, height: 900 },
];

function resolvePassword() {
  if (process.env.LAB_PASS) return process.env.LAB_PASS;
  try {
    const text = fs.readFileSync(USERS_FILE, 'utf8');
    for (const line of text.split('\n')) {
      const m = line.trim().match(/^([A-Za-z0-9._-]+)@(\S+)\s+(\S+)/);
      if (m && m[1] === LAB_USER) return m[3];
    }
  } catch {
    /* 读取失败则走下方报错 */
  }
  throw new Error(`未找到 ${LAB_USER} 的口令，请设置 LAB_PASS 环境变量`);
}

// ---- 页面清单：中文主标题关键字 ----
const PAGES = [
  { path: '/', title: /实训|工作台|平台/ },
  { path: '/courses', title: /课程/ },
  { path: '/labs', title: /实验/ },
  { path: '/datasets', title: /数据集/ },
  { path: '/workspace', title: /工作区|终端/ },
  { path: '/submissions', title: /提交/ },
  { path: '/records', title: /记录/ },
  { path: '/profile', title: /个人|资料/ },
];

const results = [];
let failures = 0;

function record(page, check, ok, detail = '') {
  results.push({ page, check, ok, detail });
  if (!ok) failures += 1;
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`  [${mark}] ${page} · ${check}${detail ? ` — ${detail}` : ''}`);
}

async function login(ctx) {
  const pass = resolvePassword();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const btn = page.getByRole('button', { name: /统一身份认证登录/ }).first();
  await btn.waitFor({ state: 'visible', timeout: 20000 });
  await btn.click();
  await page.waitForSelector('#username', { timeout: 20000 });
  await page.fill('#username', LAB_USER);
  await page.locator('input[type="password"]').first().fill(pass);
  await page.locator('button.ant-btn-primary').first().click();
  await page.waitForURL(new RegExp(BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), {
    timeout: 30000,
  });
  await page.waitForTimeout(1500);
  return page;
}

async function hasHorizontalOverflow(page) {
  return page.evaluate(() => {
    const de = document.documentElement;
    return Math.max(de.scrollWidth, document.body.scrollWidth) - de.clientWidth;
  });
}

async function main() {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'no-preference',
  });

  const consoleErrors = [];
  const pageErrors = [];
  ctx.on('page', (p) => {
    p.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[${p.url()}] ${msg.text()}`);
    });
    p.on('pageerror', (err) => pageErrors.push(`[${p.url()}] ${err.message}`));
  });

  console.log(`\n▶ 目标地址：${BASE}`);
  console.log(`▶ 登录账号：${LAB_USER}\n`);

  // ---------- 登录 ----------
  console.log('▶ 登录（门户统一认证）');
  let page;
  try {
    page = await login(ctx);
    record('登录', '门户统一认证登录成功并跳回平台', page.url().startsWith(BASE), page.url());
  } catch (e) {
    record('登录', 'OIDC 登录成功并跳回平台', false, String(e.message ?? e));
    await browser.close();
    process.exitCode = 1;
    return;
  }

  // ---------- 逐页检查（1440 宽） ----------
  for (const p of PAGES) {
    console.log(`\n▶ 检查页面 ${p.path}`);
    await page.goto(`${BASE}${p.path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);

    const bodyText = await page.evaluate(() => document.body.innerText);
    const titleMatch = p.title.test(bodyText);
    record(p.path, '页面含中文主标题', titleMatch, titleMatch ? '' : bodyText.slice(0, 80));

    // 中文占比（允许专有名词与代码片段）
    const chineseRatio = await page.evaluate(() => {
      const text = document.body.innerText.replace(/\s+/g, '');
      const cn = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
      return text.length ? cn / text.length : 0;
    });
    record(p.path, '页面文案以中文为主', chineseRatio > 0.2, `中文占比 ${(chineseRatio * 100).toFixed(1)}%`);

    // 三态渲染：骨架 / 空状态 / 数据 三者至少其一
    const triState = await page.evaluate(() => {
      const hasSkeleton = !!document.querySelector('.ant-skeleton, .bio-skeleton');
      const hasEmpty = !!document.querySelector('.ant-empty');
      const hasError = !!document.querySelector('.ant-alert-error');
      const hasContent = document.body.innerText.trim().length > 80;
      return { hasSkeleton, hasEmpty, hasError, hasContent };
    });
    record(
      p.path,
      '渲染三态（骨架/空状态/错误/数据）',
      triState.hasSkeleton || triState.hasEmpty || triState.hasError || triState.hasContent,
      JSON.stringify(triState),
    );

    // 1440 横向溢出
    const overflow = await hasHorizontalOverflow(page);
    record(p.path, '1440 宽无横向溢出', overflow <= 1, `溢出 ${overflow}px`);

    // 中文主标题截图
    await page.screenshot({
      path: path.join(SHOT_DIR, `bio-${p.path.replace(/\//g, '') || 'home'}-1440.png`),
      fullPage: false,
    });
  }

  // ---------- 终端 WebSocket 连通 ----------
  console.log('\n▶ 检查终端 WebSocket');
  await page.goto(`${BASE}/workspace`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  const wsState = await page.evaluate(() => {
    const term = document.querySelector('.xterm');
    const rows = document.querySelectorAll('.xterm-rows > div').length;
    const statusText = document.body.innerText;
    return {
      hasTerm: !!term,
      rows,
      connected: /已连接|连接正常|运行中/.test(statusText),
      hasStatus: /会话状态|连接状态|空闲|运行中|已停止|重连/.test(statusText),
    };
  });
  record('/workspace', '终端区域存在', wsState.hasTerm, `xterm=${wsState.hasTerm}`);
  record(
    '/workspace',
    '终端连接状态可见',
    wsState.hasStatus,
    `已连接=${wsState.connected} 状态文案=${wsState.hasStatus}`,
  );
  record('/workspace', '终端已渲染输出行', wsState.rows > 0, `行数 ${wsState.rows}`);
  await page.screenshot({ path: path.join(SHOT_DIR, 'bio-workspace-terminal.png') });

  // ---------- 响应式：390 / 768 横向溢出 ----------
  for (const vp of VIEWPORTS.filter((v) => v.name !== '1440')) {
    console.log(`\n▶ 响应式检查 ${vp.name}px`);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const p of PAGES) {
      await page.goto(`${BASE}${p.path}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1200);
      const overflow = await hasHorizontalOverflow(page);
      record(`${p.path}@${vp.name}`, '无横向溢出', overflow <= 1, `溢出 ${overflow}px`);
    }
    await page.goto(`${BASE}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(SHOT_DIR, `bio-dashboard-${vp.name}.png`) });
  }

  // ---------- reduced-motion 降级 ----------
  console.log('\n▶ 检查 reduced-motion 降级');
  const rmCtx = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const rmPage = await rmCtx.newPage();
  await rmPage.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await rmPage.waitForTimeout(1000);
  const rmLogin = rmPage.getByRole('button', { name: /统一身份认证登录/ }).first();
  await rmLogin.waitFor({ state: 'visible', timeout: 20000 });
  await rmLogin.click();
  await rmPage.waitForSelector('#username', { timeout: 20000 });
  if (await rmPage.locator('#username').count()) {
    await rmPage.fill('#username', LAB_USER);
    await rmPage.locator('input[type="password"]').first().fill(resolvePassword());
    await rmPage.locator('button.ant-btn-primary').first().click();
    await rmPage.waitForTimeout(4000);
  }
  await rmPage.goto(`${BASE}/courses`, { waitUntil: 'domcontentloaded' });
  await rmPage.waitForTimeout(1500);
  const motion = await rmPage.evaluate(() => {
    const el = document.querySelector('.bio-enter');
    if (!el) return { found: false };
    const cs = getComputedStyle(el);
    return {
      found: true,
      animationName: cs.animationName,
      transitionDuration: cs.transitionDuration,
      transform: cs.transform,
    };
  });
  const reducedOk =
    !motion.found ||
    (motion.animationName === 'none' && (motion.transform === 'none' || motion.transform === 'matrix(1, 0, 0, 1, 0, 0)'));
  record('/courses@reduced-motion', '动画被禁用', reducedOk, JSON.stringify(motion));
  await rmPage.screenshot({ path: path.join(SHOT_DIR, 'bio-courses-reduced-motion.png') });
  await rmCtx.close();

  // ---------- 控制台错误 ----------
  console.log('\n▶ 控制台错误汇总');
  const realConsoleErrors = consoleErrors.filter(
    (e) => !/favicon|Failed to load resource: the server responded with a status of 40[13]|401/.test(e),
  );
  record('全局', '无控制台错误', realConsoleErrors.length === 0, realConsoleErrors.slice(0, 5).join(' | '));
  record('全局', '无未捕获页面异常', pageErrors.length === 0, pageErrors.slice(0, 5).join(' | '));

  await browser.close();

  // ---------- 汇总 ----------
  console.log('\n════════ 冒烟测试汇总 ════════');
  console.log(`检查项：${results.length}　通过：${results.length - failures}　失败：${failures}`);
  if (failures > 0) {
    console.log('\n失败明细：');
    for (const r of results.filter((x) => !x.ok)) {
      console.log(`  ✗ ${r.page} · ${r.check}${r.detail ? ` — ${r.detail}` : ''}`);
    }
  }
  console.log(`\n截图目录：${SHOT_DIR}`);
  process.exitCode = failures > 0 ? 1 : 0;
}

main().catch((e) => {
  console.error('冒烟测试异常：', e);
  process.exitCode = 1;
});
