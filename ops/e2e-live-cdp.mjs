#!/usr/bin/env node
/**
 * LabSpace 全栈实时无头 Chromium CDP E2E 回归套件（repo-native）。
 *
 * 启动真实 LabGo（23 模块零 JVM 引擎 + 有界优先级性能队列）+ 真实 FastAPI 门户后端 +
 * 已构建的 frontend/dist，执行：
 * - 3 视口主题矩阵（桌面浅色 / 桌面暗紫 #7C3AED / 移动 390x844），断言零报错、零横向溢出；
 * - 11 项实时交互点击 E2E（Circos / KaKs / 三轨基因结构 / NJ 树 / GJSON 质粒+AI 写入闭环 /
 *   OpenCloning+虚拟电泳 / FASTQ 流式翻页 / Sanger 峰图 / 实时工具检索 / 收藏快捷栏 /
 *   性能队列异步提交→抽屉完成→一键载入结果渲染 SVG）；
 * - 实时安全响应头校验与跨用户防 IDOR 403 越权拦截实测。
 *
 * 用法：node ops/e2e-live-cdp.mjs [--report /path/to/report.json]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

const REPO = path.resolve(import.meta.dirname, '..');
const DIST = path.join(REPO, 'frontend/dist');
const LABGO_BIN = process.env.LABGO_BIN || '/tmp/labgo-e2e-bin';
const CHROMIUM_BIN = process.env.CHROMIUM_BIN || '/usr/bin/chromium';
const SECRET = process.env.LABSPACE_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SVC_TOKEN = process.env.LABSPACE_SERVICE_TOKEN || `live-${crypto.randomBytes(16).toString('hex')}`;

const args = process.argv.slice(2);
let reportPath = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--report' && args[i + 1]) reportPath = args[++i];
}

const GO_PORT = Number(process.env.E2E_GO_PORT || 18190);
const PY_PORT = Number(process.env.E2E_PY_PORT || 18191);
const GW_PORT = Number(process.env.E2E_GW_PORT || 18192);
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 19322);

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error(`Missing frontend/dist/index.html; run 'pnpm --filter labspace-frontend build' first.`);
  process.exit(2);
}

if (!fs.existsSync(LABGO_BIN)) {
  console.log(`[e2e] Building LabGo binary -> ${LABGO_BIN}`);
  const b = spawnSync('go', ['build', '-o', LABGO_BIN, './cmd/labgo'], {
    cwd: path.join(REPO, 'go-core'),
    env: { ...process.env, CGO_ENABLED: '0' },
    stdio: 'inherit',
  });
  if (b.status !== 0) process.exit(b.status || 1);
}

function signJWT(payload, secret) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64(payload);
  const sig = crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}

const sessionJwt = signJWT(
  {
    sub: 'e2e-u1',
    email: 'stu01@labspace.local',
    name: 'E2E 科研员',
    roles: ['lab-student', 'lab-admin'],
    exp: Math.floor(Date.now() / 1000) + 7200,
  },
  SECRET,
);
const csrfToken = 'e2e-csrf-2026';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitHTTP(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return true;
    } catch {}
    await sleep(200);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

const labgo = spawn(LABGO_BIN, [], {
  env: {
    ...process.env,
    LABGO_ADDR: `127.0.0.1:${GO_PORT}`,
    LABSPACE_SESSION_SECRET: SECRET,
    LABSPACE_SERVICE_TOKEN: SVC_TOKEN,
    LABSPACE_ALLOWED_ORIGINS: `http://labspace.local:${GW_PORT}`,
  },
  stdio: 'pipe',
});

const fastapi = spawn(
  'python3',
  ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(PY_PORT), '--log-level', 'warning'],
  {
    cwd: path.join(REPO, 'backend'),
    env: {
      ...process.env,
      PYTHONPATH: `/usr/local/lib/python3.11/site-packages:${process.env.HOME}/.local/lib/python3.11/site-packages:${path.join(REPO, 'backend')}`,
      LABSPACE_SESSION_SECRET: SECRET,
      LABSPACE_SERVICE_TOKEN: SVC_TOKEN,
      LABSPACE_LABGO_BASE: `http://127.0.0.1:${GO_PORT}`,
      LABSPACE_ALLOWED_HOSTS: '127.0.0.1,localhost,labspace.local',
      LABSPACE_PUBLIC_URL: `http://labspace.local:${GW_PORT}`,
      LABSPACE_ALLOWED_ORIGINS: `http://labspace.local:${GW_PORT}`,
    },
    stdio: 'pipe',
  },
);

const gw = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://labspace.local:${GW_PORT}`);
  const p = urlObj.pathname;

  if (p === '/api/me') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Set-Cookie': [
        `labspace_csrf=${csrfToken}; Path=/; SameSite=Lax`,
        `labspace_session=${sessionJwt}; Path=/; HttpOnly; SameSite=Lax`,
      ],
    });
    res.end(
      JSON.stringify({
        authenticated: true,
        id: 'e2e-u1',
        sub: 'e2e-u1',
        username: 'stu01',
        email: 'stu01@labspace.local',
        name: 'E2E 科研员',
        displayName: 'E2E 科研员',
        roles: ['lab-student', 'lab-admin'],
        permissions: ['*'],
        isAdmin: true,
        isTeacher: false,
        isSuperAdmin: true,
        mustChangePassword: false,
        e2e: true,
        csrf: csrfToken,
      }),
    );
    return;
  }

  if (p.startsWith('/api/biotools')) {
    const chunks = [];
    for await (const ch of req) chunks.push(ch);
    const body = Buffer.concat(chunks);
    const upHeaders = {
      Authorization: `Bearer ${sessionJwt}`,
      'X-CSRF-Token': req.headers['x-csrf-token'] || csrfToken,
      Cookie: `labspace_csrf=${csrfToken}; labspace_session=${sessionJwt}`,
      Host: `labspace.local:${GW_PORT}`,
      Origin: `http://labspace.local:${GW_PORT}`,
    };
    if (req.headers['content-type']) upHeaders['Content-Type'] = req.headers['content-type'];
    const up = await fetch(`http://127.0.0.1:${PY_PORT}${req.url}`, {
      method: req.method,
      headers: upHeaders,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });
    const outBuf = Buffer.from(await up.arrayBuffer());
    const respHeaders = {
      'Content-Type': up.headers.get('content-type') || 'application/json',
    };
    for (const h of ['x-biotools-engine', 'x-content-type-options', 'cache-control', 'retry-after']) {
      if (up.headers.get(h)) respHeaders[h] = up.headers.get(h);
    }
    res.writeHead(up.status, respHeaders);
    res.end(outBuf);
    return;
  }

  if (p.startsWith('/api/')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ items: [], services: [], ok: true }));
    return;
  }

  let filePath = path.join(DIST, p === '/' ? 'index.html' : p);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST, 'index.html');
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    };
  }
  async ready() {
    if (this.ws.readyState === 1) return;
    await new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = rej;
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(`Eval exception: ${r.exceptionDetails.text || JSON.stringify(r.exceptionDetails)}`);
    }
    return r.result?.value;
  }
  close() {
    this.ws.close();
  }
}

const report = {
  started_at: new Date().toISOString(),
  engine: null,
  matrix: [],
  e2e: [],
  security: null,
  passed: false,
};

let chrome;
try {
  await new Promise((r) => gw.listen(GW_PORT, '127.0.0.1', r));
  await waitHTTP(`http://127.0.0.1:${GO_PORT}/healthz`);
  await waitHTTP(`http://127.0.0.1:${PY_PORT}/api/biotools/engine`);

  const engCheck = await (await fetch(`http://127.0.0.1:${GW_PORT}/api/biotools/engine`)).json();
  report.engine = {
    engine: engCheck.engine,
    golang_online: engCheck.golang_online,
    cap_count: engCheck.info?.capabilities?.length,
    go_version: engCheck.info?.go_version,
  };
  console.log('LIVE_ENGINE_CHECK:', JSON.stringify(report.engine));
  if (!engCheck.golang_online || engCheck.info?.capabilities?.length !== 23) {
    throw new Error(`Expected 23 Go capabilities online, got: ${JSON.stringify(engCheck)}`);
  }

  chrome = spawn(
    CHROMIUM_BIN,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      `--remote-debugging-port=${CDP_PORT}`,
      '--host-resolver-rules=MAP labspace.local 127.0.0.1',
      'about:blank',
    ],
    { stdio: 'pipe' },
  );
  await waitHTTP(`http://127.0.0.1:${CDP_PORT}/json/list`);

  const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  const cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
  await cdp.ready();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Console.enable');
  await cdp.send('Network.enable');

  async function runViewportCheck(label, width, height, themeMode, primary) {
    cdp.events = [];
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 500,
    });
    await cdp.send('Page.navigate', { url: `http://labspace.local:${GW_PORT}/bio-tools` });
    await sleep(1400);
    await cdp.eval(`(() => {
      localStorage.setItem('labspace.theme', ${JSON.stringify(themeMode)});
      localStorage.setItem('labspace.primary', ${JSON.stringify(primary)});
      document.cookie = 'labspace_csrf=${csrfToken}; Path=/';
    })()`);
    await cdp.send('Page.reload', { ignoreCache: true });
    await sleep(1800);

    const diag = await cdp.eval(`(() => {
      const text = document.body.innerText || '';
      return {
        hasEngineBadge: text.includes('23 模块') && text.includes('零 JVM'),
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        bgColor: getComputedStyle(document.body).backgroundColor,
      };
    })()`);

    const errors = cdp.events.filter(
      (e) =>
        e.method === 'Runtime.exceptionThrown' ||
        (e.method === 'Console.messageAdded' && e.params?.message?.level === 'error'),
    );
    const entry = { label, width, height, themeMode, primary, ...diag, errorCount: errors.length };
    report.matrix.push(entry);
    console.log(`MATRIX [${label}]:`, JSON.stringify(entry));
    if (!diag.hasEngineBadge || diag.overflow || errors.length > 0) {
      throw new Error(`Matrix check failed for ${label}: ${JSON.stringify({ diag, errors })}`);
    }
  }

  await runViewportCheck('desktop_light', 1440, 900, 'light', '#2563EB');
  await runViewportCheck('desktop_dark_purple', 1440, 900, 'dark', '#7C3AED');
  await runViewportCheck('mobile_light_390x844', 390, 844, 'light', '#2563EB');

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp.eval(`(() => {
    localStorage.setItem('labspace.theme', 'dark');
    localStorage.setItem('labspace.primary', '#7C3AED');
  })()`);
  await cdp.send('Page.navigate', { url: `http://labspace.local:${GW_PORT}/bio-tools` });
  await sleep(1600);

  async function selectToolAndRun(groupName, toolName) {
    const picked = await cdp.eval(`(async () => {
      const segs = Array.from(document.querySelectorAll('.ant-segmented-item'));
      const seg = segs.find((el) => (el.textContent || '').includes(${JSON.stringify(groupName)}));
      if (seg) seg.click();
      await new Promise((r) => setTimeout(r, 200));
      const items = Array.from(document.querySelectorAll('.ant-menu-item'));
      const item = items.find((el) => (el.textContent || '').includes(${JSON.stringify(toolName)}));
      if (!item) return { ok: false, reason: 'menu item not found: ' + ${JSON.stringify(toolName)} };
      item.click();
      await new Promise((r) => setTimeout(r, 250));
      const sampleBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('载入示例'));
      if (sampleBtn) sampleBtn.click();
      await new Promise((r) => setTimeout(r, 200));
      const runBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '运行');
      if (!runBtn) return { ok: false, reason: 'run button not found' };
      runBtn.click();
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 150));
        if ((document.body.innerText || '').includes('Golang 原生引擎')) return { ok: true };
      }
      return { ok: false, reason: 'timeout waiting for Golang result' };
    })()`);
    if (!picked.ok) throw new Error(`Failed [${toolName}]: ${picked.reason}`);
  }

  const recordE2E = (name, ok) => {
    report.e2e.push({ name, ok });
    if (!ok) throw new Error(`E2E failed: ${name}`);
    console.log(`E2E PASS: ${name}`);
  };

  await selectToolAndRun('TBtools 基因组', 'MCScanX 共线性');
  recordE2E('MCScanX Circos SVG', await cdp.eval(`Boolean(document.querySelector('svg[aria-label="MCScanX Circos 共线性环图"]'))`));

  await selectToolAndRun('TBtools 基因组', 'Ka/Ks 进化速率');
  recordE2E('Ka/Ks Nei-Gojobori', await cdp.eval(`document.body.innerText.includes('purifying') && document.body.innerText.includes('ZmRA3_B73')`));

  await selectToolAndRun('TBtools 基因组', '三轨基因结构');
  recordE2E('Gene Structure 3-Track SVG', await cdp.eval(`Boolean(document.querySelector('svg[aria-label="三轨基因结构可视化图谱"]'))`));

  await selectToolAndRun('TBtools 基因组', '快速 NJ / UPGMA');
  recordE2E('Phylo Tree NJ Newick', await cdp.eval(`document.body.innerText.includes('"newick"') && document.body.innerText.includes('送去 PlotStudio 绘图')`));

  await selectToolAndRun('分子克隆与图谱', 'GJSON 质粒编辑器');
  const e5 = await cdp.eval(`(async () => {
    const hasCirc = Boolean(document.querySelector('svg[aria-label="环形 GJSON 质粒图谱"]'));
    const before4 = document.body.innerText.includes('4 Features');
    const aiBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('运行 AI 设计'));
    if (!aiBtn) return false;
    aiBtn.click();
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 150));
      if (document.body.innerText.includes('应用到图谱')) break;
    }
    const applyBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('应用到图谱'));
    if (!applyBtn) return false;
    applyBtn.click();
    await new Promise((r) => setTimeout(r, 250));
    const after5 = document.body.innerText.includes('5 Features') && document.body.innerText.includes('已写入图谱');
    const linOpt = Array.from(document.querySelectorAll('.ant-segmented-item')).find((el) => (el.textContent || '').includes('线性视图'));
    if (linOpt) linOpt.click();
    await new Promise((r) => setTimeout(r, 250));
    return hasCirc && before4 && after5 && Boolean(document.querySelector('svg[aria-label="线性 GJSON 质粒图谱"]'));
  })()`);
  recordE2E('GJSON Dual Vector Map + AI sgRNA Apply Closed Loop', e5);

  await selectToolAndRun('分子克隆与图谱', 'OpenCloning 分子克隆模拟');
  recordE2E(
    'OpenCloning Golden Gate + Virtual Gel SVG',
    await cdp.eval(`Boolean(document.querySelector('svg[aria-label="虚拟琼脂糖凝胶电泳模拟图"]')) && Boolean(document.querySelector('svg[aria-label="环形 GJSON 质粒图谱"]'))`),
  );

  await selectToolAndRun('测序与批处理', 'NGS FASTQ(.gz)');
  const e7 = await cdp.eval(`(async () => {
    const hasCurve = Boolean(document.querySelector('svg[aria-label="FASTQ Per-Base Phred Quality 曲线"]'));
    const nextBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('下一页'));
    if (!nextBtn || nextBtn.disabled) return false;
    nextBtn.click();
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 150));
      if (document.body.innerText.includes('LH001:1:1101:1005')) return hasCurve;
    }
    return false;
  })()`);
  recordE2E('NGS FASTQ QC Curve SVG + Streaming Cursor Pagination', e7);

  await selectToolAndRun('测序与批处理', 'Sanger 四通道峰图');
  recordE2E(
    'Sanger 4-Channel Trace SVG + Mismatches',
    await cdp.eval(`Boolean(document.querySelector('svg[aria-label="Sanger 四通道荧光峰图"]')) && document.body.innerText.includes('错配位点：2 处')`),
  );

  const e9 = await cdp.eval(`(async () => {
    const inp = document.querySelector('input[placeholder*="检索工具"]');
    if (!inp) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(inp, 'MCScanX');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    const ok = document.body.innerText.includes('匹配 1 /');
    setter.call(inp, '');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    return ok;
  })()`);
  recordE2E('Instant Tool Search Filter', e9);

  const e10 = await cdp.eval(`(async () => {
    const favBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '收藏');
    if (!favBtn) return false;
    favBtn.click();
    await new Promise((r) => setTimeout(r, 200));
    return document.body.innerText.includes('已收藏') && document.body.innerText.includes('常用：');
  })()`);
  recordE2E('Favorites Toggle & Quick-Launch Strip', e10);

  const e11 = await cdp.eval(`(async () => {
    const gSeg = Array.from(document.querySelectorAll('.ant-segmented-item')).find((el) => (el.textContent || '').includes('TBtools 基因组'));
    if (gSeg) gSeg.click();
    await new Promise((r) => setTimeout(r, 200));
    const item = Array.from(document.querySelectorAll('.ant-menu-item')).find((el) => (el.textContent || '').includes('MCScanX 共线性'));
    if (!item) return false;
    item.click();
    await new Promise((r) => setTimeout(r, 200));
    const sampleBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('载入示例'));
    if (sampleBtn) sampleBtn.click();
    await new Promise((r) => setTimeout(r, 200));
    const qSeg = Array.from(document.querySelectorAll('.ant-segmented-item')).find((el) => (el.textContent || '').trim() === '性能队列');
    if (!qSeg) return false;
    qSeg.click();
    await new Promise((r) => setTimeout(r, 200));
    const subBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('提交队列'));
    if (!subBtn) return false;
    subBtn.click();
    let loadBtn = null;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 200));
      loadBtn = Array.from(document.querySelectorAll('.ant-drawer button')).find((b) => (b.textContent || '').includes('载入结果'));
      if (loadBtn) break;
    }
    if (!loadBtn) return false;
    loadBtn.click();
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 200));
      if (document.querySelector('svg[aria-label="MCScanX Circos 共线性环图"]')) return true;
    }
    return false;
  })()`);
  recordE2E('Performance Queue Async Submit -> Drawer -> Load Result -> Circos SVG', e11);

  // Live Security Headers + Anti-IDOR 403 verification
  const secProxy = await fetch(`http://127.0.0.1:${GW_PORT}/api/biotools/jobs/metrics`);
  const secDirect = await fetch(`http://127.0.0.1:${GO_PORT}/v1/biotools/meta`, {
    headers: { 'X-Lab-Service-Token': SVC_TOKEN },
  });
  const jobsResp = await (
    await fetch(`http://127.0.0.1:${GO_PORT}/v1/biotools/jobs`, {
      headers: { 'X-Lab-Service-Token': SVC_TOKEN, 'X-Lab-Actor-ID': 'e2e-u1' },
    })
  ).json();
  const aliceJobId = jobsResp.jobs?.[0]?.id;
  let idorStatus = 0;
  if (aliceJobId) {
    const idorResp = await fetch(`http://127.0.0.1:${GO_PORT}/v1/biotools/jobs/${aliceJobId}`, {
      headers: { 'X-Lab-Service-Token': SVC_TOKEN, 'X-Lab-Actor-ID': 'eve-intruder' },
    });
    idorStatus = idorResp.status;
  }

  report.security = {
    proxy_nosniff: secProxy.headers.get('x-content-type-options'),
    proxy_cache: secProxy.headers.get('cache-control'),
    go_xfo: secDirect.headers.get('x-frame-options'),
    go_ref: secDirect.headers.get('referrer-policy'),
    anti_idor_status: idorStatus,
  };
  console.log('LIVE_SECURITY_CHECK:', JSON.stringify(report.security));
  recordE2E(
    'Live Security Headers + Anti-IDOR 403',
    report.security.proxy_nosniff === 'nosniff' &&
      report.security.proxy_cache === 'no-store' &&
      report.security.go_xfo === 'DENY' &&
      report.security.go_ref === 'strict-origin-when-cross-origin' &&
      report.security.anti_idor_status === 403,
  );

  cdp.close();
  report.passed = true;
  report.finished_at = new Date().toISOString();
  if (reportPath) {
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }
  console.log('ALL_LIVE_CDP_CHECKS_PASSED');
} finally {
  gw.close();
  chrome?.kill('SIGTERM');
  fastapi?.kill('SIGTERM');
  labgo?.kill('SIGTERM');
}
