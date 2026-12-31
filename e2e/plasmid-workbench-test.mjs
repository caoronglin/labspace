// 质粒工作台回归：对标 tg-oss 的图谱/序列联动、Feature CRUD、缩放平移、酶切/克隆、导出与移动端。
import fs from 'node:fs';
import { launch, loginContext, BASE } from './_auth.mjs';

const SHOTS = '/opt/labspace/e2e/shots';
let pass = 0;
let fail = 0;
const record = (name, ok, detail = '') => {
  if (ok) pass += 1;
  else fail += 1;
  console.log(`  ${ok ? '[OK]' : '[FAIL]'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await launch();
try {
  const ctx = await loginContext(browser);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/401|403|402/.test(m.text())) errors.push(m.text().slice(0, 180));
  });
  page.on('pageerror', (e) => errors.push(`PAGEERR ${e.message.slice(0, 180)}`));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/bio-tools`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('.bio-wb', { timeout: 15000 });
  await page.waitForTimeout(1600);
  const selValues = () => page.evaluate(() => [...document.querySelectorAll('.bio-wb-selection-bar input')].map((x) => x.value));

  record('质粒工作台加载并显示示例图谱', (await page.locator('.bio-wb-map-svg').count()) === 1);
  record('默认 Features / 单切酶信息可见', (await page.locator('.bio-wb-feature-row').count()) === 4 && (await page.locator('.bio-wb-toolbar').innerText()).includes('3 单切酶'));
  await page.screenshot({ path: `${SHOTS}/plasmid-workbench-map-1440.png` });

  // 侧栏 Feature 选中与图谱/选区联动
  await page.locator('.bio-wb-feature-row').nth(1).click();
  await page.waitForTimeout(200);
  record('点击 Feature 行选中并同步选区', (await page.locator('.bio-wb-feature-row.is-selected').count()) === 1 && JSON.stringify(await selValues()) === JSON.stringify(['836', '1687']));
  record('选中 Feature 展示详情操作', (await page.locator('.bio-wb-feature-selected').count()) === 1);

  // 点击图谱上的 Feature 弧段
  const arcPoint = await page.evaluate(() => {
    const g = [...document.querySelectorAll('.bio-wb-map-svg [role="button"]')].find((x) => x.getAttribute('aria-label')?.includes('ZmRA3_CDS'));
    const path = g?.querySelector('path');
    if (!path) return null;
    const p = path.getPointAtLength(path.getTotalLength() * 0.5);
    const sp = new DOMPoint(p.x, p.y).matrixTransform(path.getScreenCTM());
    return { x: sp.x, y: sp.y };
  });
  if (arcPoint) await page.mouse.click(arcPoint.x, arcPoint.y);
  await page.waitForTimeout(200);
  record('点击图谱 Feature 弧段可选中', (await page.locator('.bio-wb-feature-row.is-selected').count()) === 1);

  // 缩放 / 平移 / 线性视图
  const z0 = await page.locator('.bio-wb-map-toolbar .ant-tag').last().innerText();
  await page.getByRole('button', { name: '放大图谱' }).click();
  await page.waitForTimeout(150);
  const z1 = await page.locator('.bio-wb-map-toolbar .ant-tag').last().innerText();
  record('图谱缩放控件生效', z0 === '100%' && z1 === '120%', `${z0} → ${z1}`);
  const box = await page.locator('.bio-wb-map-svg').boundingBox();
  let transformBefore = await page.locator('.bio-wb-map-svg > g').getAttribute('transform');
  if (box) {
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.85);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  }
  const transformAfter = await page.locator('.bio-wb-map-svg > g').getAttribute('transform');
  record('拖动画布平移生效', transformBefore !== transformAfter);
  await page.getByRole('button', { name: '重置视图' }).click();
  await page.getByText('线性视图', { exact: true }).click();
  await page.waitForTimeout(200);
  record('环形/线性视图切换', (await page.locator('.bio-wb-map-svg').getAttribute('aria-label')) === '线性质粒图谱');
  await page.getByText('环形视图', { exact: true }).click();

  // Feature 新增 / 编辑（链方向）/ 删除 + 撤销重做
  await page.getByRole('button', { name: '新增' }).click();
  await page.waitForTimeout(250);
  let modal = page.locator('.ant-modal').filter({ hasText: '新增 Feature' });
  await modal.locator('#name').fill('E2E_Feature');
  await modal.locator('.ant-input-number-input').nth(0).fill('100');
  await modal.locator('.ant-input-number-input').nth(1).fill('200');
  await modal.locator('.ant-modal-footer .ant-btn-primary').click();
  await page.waitForTimeout(350);
  record('新增 Feature 成功', (await page.locator('.bio-wb-feature-row').count()) === 5 && (await page.locator('.bio-wb-feature-row').filter({ hasText: 'E2E_Feature' }).count()) === 1);
  let row = page.locator('.bio-wb-feature-row').filter({ hasText: 'E2E_Feature' });
  await row.locator('button[aria-label^="编辑"]').click();
  await page.waitForTimeout(250);
  modal = page.locator('.ant-modal').filter({ hasText: '编辑 Feature' });
  await modal.locator('#name').fill('E2E_Feature_Edited');
  await modal.getByText('反向 (−)', { exact: true }).click();
  await modal.locator('.ant-modal-footer .ant-btn-primary').click();
  await page.waitForTimeout(350);
  const editedRow = page.locator('.bio-wb-feature-row').filter({ hasText: 'E2E_Feature_Edited' });
  record('编辑 Feature 名称与链方向', (await editedRow.count()) === 1 && (await editedRow.innerText()).includes('−'));
  await page.getByRole('button', { name: '撤销' }).click();
  await page.waitForTimeout(200);
  record('撤销可回退 Feature 编辑', (await page.locator('.bio-wb-feature-row').filter({ hasText: 'E2E_Feature' }).count()) === 1);
  await page.getByRole('button', { name: '重做' }).click();
  await page.waitForTimeout(200);
  row = page.locator('.bio-wb-feature-row').filter({ hasText: 'E2E_Feature_Edited' });
  await row.locator('button[aria-label^="删除"]').click();
  await page.waitForTimeout(250);
  await page.locator('.ant-popconfirm').last().getByRole('button', { name: /删/ }).last().click();
  await page.waitForTimeout(300);
  record('删除 Feature 成功', (await page.locator('.bio-wb-feature-row').count()) === 4);

  // 序列视图：着色、点击选区、查找、双向定位
  await page.getByRole('tab', { name: '序列' }).click();
  await page.waitForTimeout(350);
  const seqInfo = await page.evaluate(() => ({
    lines: document.querySelectorAll('.bio-wb-seq-line').length,
    bases: document.querySelectorAll('.bio-wb-seq-bases .bio-wb-seq-base').length,
  }));
  record('序列视图按页渲染 1200 个碱基', seqInfo.lines === 20 && seqInfo.bases === 1200, JSON.stringify(seqInfo));
  await page.locator('.bio-wb-seq-base[data-pos="150"]').first().click();
  await page.waitForTimeout(200);
  record('点击序列碱基更新选区', JSON.stringify(await selValues()) === JSON.stringify(['150', '150']));
  const sample = await page.evaluate(() => [10, 11, 12, 13].map((n) => document.querySelector(`.bio-wb-seq-base[data-pos="${n}"]`)?.textContent ?? '').join(''));
  const search = page.getByLabel('查找碱基序列');
  await search.fill(sample);
  await search.press('Enter');
  await page.waitForTimeout(350);
  record('序列查找定位并选中', JSON.stringify(await selValues()) === JSON.stringify(['10', '13']), sample);
  await page.locator('.bio-wb-feature-row').nth(1).click();
  await page.waitForTimeout(150);
  await page.getByRole('button', { name: '在序列中查看' }).click();
  await page.waitForTimeout(350);
  record('Feature 可定位到序列视图', await page.locator('.bio-wb-seq [data-pos="836"]').evaluate(el => {
    const row = el.getBoundingClientRect(), panel = el.closest('.bio-wb-seq').getBoundingClientRect();
    return row.top >= panel.top - 1 && row.bottom <= panel.bottom + 1;
  }));
  await page.screenshot({ path: `${SHOTS}/plasmid-workbench-seq-1440.png` });

  // 酶切筛选、点击填入与模拟
  await page.getByRole('tab', { name: '酶切与凝胶' }).click();
  await page.waitForTimeout(350);
  const enzymeRows = await page.locator('.bio-wb-pane tbody tr').count();
  record('酶切表渲染并可筛选', enzymeRows > 0);
  await page.locator('.bio-wb-pane .ant-segmented-item').filter({ hasText: '仅单切酶' }).click();
  await page.waitForTimeout(200);
  await page.locator('.bio-wb-pane tbody tr').nth(1).click().catch(() => {});
  const enzymeInput = await page.getByLabel('内切酶组合').inputValue();
  await page.getByRole('button', { name: '模拟酶切' }).click();
  await page.waitForSelector('.bio-wb-pane .ant-alert', { timeout: 15000 }).catch(() => {});
  record('酶切模拟返回结果/凝胶', (await page.locator('.bio-wb-pane .ant-alert').count()) > 0 && (await page.locator('.bio-wb-pane svg').count()) > 0, `enzyme=${enzymeInput}`);
  await page.screenshot({ path: `${SHOTS}/plasmid-workbench-digest-1440.png` });

  // 克隆模拟 & AI 弹窗 & 导出 GenBank 回读
  await page.getByRole('tab', { name: '克隆模拟' }).click();
  await page.waitForTimeout(300);
  record('克隆模拟表单可用', (await page.locator('.bio-wb-pane form').count()) === 1);
  await page.getByRole('button', { name: 'AI 设计选区' }).click();
  await page.waitForTimeout(300);
  record('AI 选区设计弹窗可打开', (await page.locator('.ant-modal').filter({ hasText: 'AI 读写图谱闭环' }).count()) === 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const dlPromise = page.waitForEvent('download', { timeout: 10000 });
  await page.getByRole('button', { name: /导出/ }).first().click();
  await page.waitForTimeout(150);
  await page.getByText('导出 GenBank (.gb)').click();
  const dl = await dlPromise;
  const gb = fs.readFileSync(await dl.path(), 'utf8');
  const roundtrip = await page.evaluate(async (content) => {
    const csrf = (document.cookie.split('; ').find((c) => c.startsWith('labspace_csrf=')) || '').split('=')[1] || '';
    const r = await fetch('/api/biotools/cloning/parse-gjson', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': decodeURIComponent(csrf) },
      body: JSON.stringify({ format: 'genbank', content, topology: 'circular' }),
    });
    const j = await r.json();
    return { status: r.status, len: j?.gjson?.length, feats: j?.gjson?.features?.length };
  }, gb);
  record('导出 GenBank 可被后端回读', gb.includes('LOCUS') && roundtrip.status === 200 && roundtrip.len === 2686 && roundtrip.feats === 4, JSON.stringify(roundtrip));

  // 移动端 390：四个页签均无 overflow/console error
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  for (const [tabName, file] of [['图谱', 'plasmid-workbench-map-390.png'], ['序列', 'plasmid-workbench-seq-390.png'], ['酶切与凝胶', 'plasmid-workbench-digest-390.png'], ['克隆模拟', 'plasmid-workbench-clone-390.png']]) {
    await page.getByRole('tab', { name: tabName }).click();
    await page.waitForTimeout(300);
    const m = await page.evaluate(() => {
      const main = document.querySelector('main') || document.querySelector('.ant-layout-content');
      return { mainSW: main?.scrollWidth, mainCW: main?.clientWidth, docSW: document.documentElement.scrollWidth };
    });
    record(`390px ${tabName} 无横向溢出`, m.mainSW === m.mainCW && m.docSW <= 390, JSON.stringify(m));
    await page.screenshot({ path: `${SHOTS}/${file}` });
  }
  record('运行期间无控制台/页面错误', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
console.log(`\n结果：通过 ${pass} / 失败 ${fail}`);
process.exit(fail ? 1 : 0);
