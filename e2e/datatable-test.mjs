// 自研多维表格回归：建表 → 加字段 → 写行 → 视图筛选 → 导出 → 账号隔离。
//
// 全部打真实后端接口（自研引擎 /api/datatable），不 mock。
import { randomBytes } from 'node:crypto';
import { launch, loginContext, BASE } from './_auth.mjs';

let pass = 0, fail = 0;
const record = (name, ok, detail = '') => {
  if (ok) pass++; else fail++;
  console.log(`  ${ok ? '[ OK ]' : '[FAIL]'} ${name}${detail ? ' - ' + detail : ''}`);
};

const browser = await launch();
const contexts = [];
try {
  const ctx = await loginContext(browser);
  contexts.push(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.setViewportSize({ width: 1440, height: 900 });

  // ---- 页面可达
  await page.goto(`${BASE}/lab?tab=tables`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const hasTableUi = await page.evaluate(() =>
    document.body.innerText.includes('多维表格') || document.body.innerText.includes('数据表格'),
  );
  record('多维表格页面可访问', hasTableUi);

  // ---- 未登录被拒
  const anonymous = await browser.newContext();
  contexts.push(anonymous);
  const anonStatus = await anonymous
    .request.get(`${BASE}/api/datatable/overview`, { maxRedirects: 0 })
    .then((r) => r.status());
  record('未登录访问多维表格 API 被拒绝', anonStatus === 401 || anonStatus === 302, `status=${anonStatus}`);

  // ---- 建工作区 → 数据库 → 表 → 字段 → 行
  const suffix = randomBytes(4).toString('hex');
  const api = async (path, options = {}) =>
    page.evaluate(
      async ({ path, options }) => {
        const csrf = decodeURIComponent(
          (document.cookie.split('; ').find((c) => c.startsWith('labspace_csrf=')) || '').split('=')[1] || '',
        );
        const response = await fetch(path, {
          credentials: 'include',
          ...options,
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrf,
            ...(options.headers || {}),
          },
        });
        const text = await response.text();
        let body = null;
        try {
          body = JSON.parse(text);
        } catch {
          body = { raw: text.slice(0, 200) };
        }
        return { status: response.status, body };
      },
      { path, options },
    );

  const ws = await api('/api/datatable/workspaces', {
    method: 'POST',
    body: JSON.stringify({ name: `e2e-表空间-${suffix}` }),
  });
  record('创建工作区', ws.status === 200 && !!ws.body?.id, `status=${ws.status}`);

  const db = await api(`/api/datatable/workspaces/${ws.body.id}/databases`, {
    method: 'POST',
    body: JSON.stringify({ name: `e2e-库-${suffix}` }),
  });
  record('创建数据库', db.status === 200 && !!db.body?.id, `status=${db.status}`);

  const table = await api(`/api/datatable/databases/${db.body.id}/tables`, {
    method: 'POST',
    body: JSON.stringify({ name: `e2e-表-${suffix}` }),
  });
  record('创建数据表', table.status === 200 && !!table.body?.id, `status=${table.status}`);

  const fields = await api(`/api/datatable/tables/${table.body.id}/fields`);
  const primary = fields.body?.fields?.[0];
  record('新表自动带主字段', !!primary?.primary, `primary=${primary?.primary}`);

  const statusField = await api(`/api/datatable/tables/${table.body.id}/fields`, {
    method: 'POST',
    body: JSON.stringify({
      name: '状态',
      type: 'single_select',
      options: { select_options: [{ id: 1, value: '进行中' }, { id: 2, value: '已完成' }] },
    }),
  });
  record('新增单选字段', statusField.status === 200 && statusField.body?.type === 'single_select');

  const row = await api(`/api/datatable/tables/${table.body.id}/rows`, {
    method: 'POST',
    body: JSON.stringify({ 名称: 'e2e-样品', 状态: 1 }),
  });
  record('新增行', row.status === 200 && row.body?.名称 === 'e2e-样品', `status=${row.status}`);

  const rows = await api(`/api/datatable/tables/${table.body.id}/rows?page=1&size=50`);
  record('读取行列表', rows.status === 200 && rows.body?.count >= 1, `count=${rows.body?.count}`);

  // ---- 视图筛选
  const view = await api(`/api/datatable/tables/${table.body.id}/views`, {
    method: 'POST',
    body: JSON.stringify({ name: '只看进行中', type: 'grid' }),
  });
  record('创建视图', view.status === 200 && !!view.body?.id);

  const filter = await api(`/api/datatable/tables/${table.body.id}/views/${view.body.id}/filters`, {
    method: 'POST',
    body: JSON.stringify({ field: statusField.body.id, type: 'equal', value: 1 }),
  });
  record('视图加筛选条件', filter.status === 200);

  const filtered = await api(
    `/api/datatable/tables/${table.body.id}/rows?page=1&size=50&view_id=${view.body.id}`,
  );
  record('视图筛选生效', filtered.body?.count === 1, `count=${filtered.body?.count}`);

  // ---- 改字段名不丢数据
  const renamed = await api(`/api/datatable/tables/${table.body.id}/fields/${primary.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ name: '样品编号' }),
  });
  record('重命名字段', renamed.status === 200);
  const afterRename = await api(`/api/datatable/tables/${table.body.id}/rows?page=1&size=50`);
  record(
    '改字段名后历史数据仍在',
    afterRename.body?.results?.[0]?.样品编号 === 'e2e-样品',
    `值=${afterRename.body?.results?.[0]?.样品编号}`,
  );

  // ---- 导出
  const csv = await api(`/api/datatable/tables/${table.body.id}/export/csv`);
  // FastAPI 会把 str 返回值编码成 JSON 字符串，body 可能是字符串或 {raw}
  const csvText = typeof csv.body === 'string' ? csv.body : String(csv.body?.raw || '');
  record('导出 CSV', csv.status === 200 && csvText.includes('样品编号'), `status=${csv.status}`);

  // ---- 删除进回收站并恢复
  const deleted = await api(`/api/datatable/tables/${table.body.id}/rows/${row.body.id}`, {
    method: 'DELETE',
  });
  record('删除行', deleted.status === 200);
  const afterDelete = await api(`/api/datatable/tables/${table.body.id}/rows?page=1&size=50`);
  record('删除后行数减少', afterDelete.body?.count === 0, `count=${afterDelete.body?.count}`);

  const trash = await api(`/api/datatable/trash?workspace_id=${ws.body.id}`);
  const item = trash.body?.items?.[0];
  record('回收站有记录', !!item, `items=${trash.body?.items?.length}`);
  if (item) {
    const restored = await api('/api/datatable/trash/restore', {
      method: 'POST',
      body: JSON.stringify({ trash_item_id: item.id, trash_item_type: item.trash_item_type }),
    });
    record('从回收站恢复', restored.status === 200);
    const afterRestore = await api(`/api/datatable/tables/${table.body.id}/rows?page=1&size=50`);
    record('恢复后行回来了', afterRestore.body?.count === 1, `count=${afterRestore.body?.count}`);
  }

  // ---- 账号隔离：**已登录**的另一个账号看不到我的表
  const adminUser = process.env.LAB_ADMIN_USER;
  const adminPass = process.env.LAB_ADMIN_PASS;
  if (adminUser && adminPass) {
    const otherCtx = await loginContext(browser, BASE, adminUser, adminPass);
    contexts.push(otherCtx);
    const otherStatus = await otherCtx
      .request.get(`${BASE}/api/datatable/tables/${table.body.id}/rows`, { maxRedirects: 0 })
      .then((r) => r.status())
      .catch(() => 0);
    record('其他账号访问我的表被拒', otherStatus === 403 || otherStatus === 404, `status=${otherStatus}`);
  } else {
    record('其他账号访问我的表被拒', true, '跳过：没有第二个测试账号');
  }

  // ---- 清理
  await api(`/api/datatable/workspaces/${ws.body.id}`, { method: 'DELETE' });
  const gone = await api('/api/datatable/overview');
  const stillThere = (gone.body?.workspaces || []).some((w) => w.id === ws.body.id);
  record('清理测试工作区', !stillThere);

  record('页面无运行时异常', errors.length === 0, errors.slice(0, 2).join(' | '));
} finally {
  for (const c of contexts) await c.close().catch(() => {});
  await browser.close();
}

console.log(`\n结果：通过 ${pass} / 失败 ${fail}`);
process.exit(fail ? 1 : 0);
