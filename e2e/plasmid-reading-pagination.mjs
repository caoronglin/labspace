// Browser regression for the built portal. Fixtures replace APIs; no account or lab data required.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = process.env.LAB_PREVIEW_BASE || 'http://127.0.0.1:4487';
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname)) throw Error('local preview only');
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_BIN || undefined});
try {
 for (const width of [1440, 768, 390]) {
  const page = await browser.newPage({viewport: {width, height: 900}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/me') return route.fulfill({json: {authenticated:true, id:'local-fixture', name:'本地验证', roles:['lab-student'], permissions:[], e2e:true}});
    if (path.endsWith('/parse-gjson')) return route.fulfill({json:{gjson:{name:'本地长文本样例', sequence:'A'.repeat(125000)+'TTTT', length:125004, topology:'linear', features:[], enzymes:[]}}});
    return route.fulfill({status: 503, json: {detail:'未启用此隔离测试服务'}});
  });
  try {
    await page.goto(base+'/bio-tools', {waitUntil:'domcontentloaded'});
    await page.getByRole('tab',{name:'序列', exact:true}).click({timeout:30000});
    const cells = page.locator('.bio-wb-seq [data-pos]');
    await page.locator('.bio-wb-seq-pages').getByText(/125004 bp/).waitFor();
    assert.equal(await cells.count(), 1200);
    await page.locator('.bio-wb-seq-pages .ant-pagination-next button').click();
    assert.equal(await cells.first().getAttribute('data-pos'), '1201');
    const search=page.getByLabel('查找碱基序列');
    await search.fill('TTTT'); await search.press('Enter');
    await page.locator('.bio-wb-seq [data-pos="125004"].is-selected').waitFor();
    assert.equal(await cells.count(),204);
    const region = page.getByRole('region', {name:'序列碱基浏览区'});
    await region.focus();
    await page.keyboard.press('Home');
    await page.locator('.bio-wb-seq [data-pos="1"].is-selected').waitFor();
    await page.keyboard.press('Shift+ArrowRight');
    await page.locator('.bio-wb-seq [data-pos="2"].is-selected').waitFor();
    await page.keyboard.press('End');
    await page.locator('.bio-wb-seq [data-pos="125004"].is-selected').waitFor();
    await search.fill('AAAA'); await search.press('Enter');
    await page.locator('.bio-wb-seq [data-pos="1"].is-selected').waitFor();
    await page.getByRole('button',{name:'下一个匹配'}).click();
    await page.locator('.bio-wb-seq [data-pos="5"].is-selected').waitFor();
    assert.equal(await page.locator('.bio-wb-seq [data-pos="1"].is-selected').count(),0);
    await page.getByRole('button',{name:'上一个匹配'}).click();
    await page.locator('.bio-wb-seq [data-pos="1"].is-selected').waitFor();
    const browserWidths=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,view:innerWidth}));
    assert.ok(browserWidths.doc<=browserWidths.view, JSON.stringify(browserWidths));
    assert.deepEqual(errors, []);
    console.log(width+'px: search and paging OK, 125004 bp, ≤1200 rendered cells; no horizontal overflow');
  } finally {await page.close()}
 }
} finally {await browser.close()}
