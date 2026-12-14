const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function load(file, globals = {}) {
  const context = vm.createContext({ self: {}, console, URL, atob, btoa, Uint8Array, Blob, FormData, ...globals });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  return context;
}

function client({ type = 'sheets', rows = [['key']], pages = [], rowCount = 10, failRead = false,
  headers = ['ID', '标题', '备注', '截图'], sheetMeta = null, block = null, chromeGlobal = null,
  fieldSchema = [] } = {}) {
  const requests = [], writes = [];
  // 记录同一时刻在途的请求数峰值，用来断言分块读取 / schema 与匹配查找确实是并发发出的
  let inFlight = 0, maxInFlight = 0;
  const context = load('shared/feishu.js', {
    ...(chromeGlobal ? { chrome: chromeGlobal } : {}),
    fetch: async (url, options = {}) => {
    const method = options.method || 'GET';
    const body = options.body && typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
    const request = { url, method, body };
    requests.push(request);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    let data;
    if (url.includes('/auth/')) data = { tenant_access_token: 'mock' };
    else if (url.includes('/sheets/query')) data = { sheets: [sheetMeta ||
      { sheet_id: 's1', grid_properties: { row_count: rowCount, column_count: headers.length } }] };
    else if (method === 'GET' && url.includes('/fields')) data = { items: fieldSchema, has_more: false };
    else if (method === 'GET' && url.includes('/values/')) {
      const range = decodeURIComponent(url.split('/values/')[1]);
      if (/!A1:[A-Z]+1$/.test(range)) data = { valueRange: { values: [headers] } };
      else {
        if (failRead) return { json: async () => { inFlight--; return { code: 1, msg: '读取失败' }; } };
        const start = Number(/!A(\d+)/.exec(range)[1]);
        data = { valueRange: { values: rows.slice(start - 2, start - 2 + 5000) } };
      }
    } else if (method === 'POST' && url.includes('/records/search')) {
      // 「查询记录」接口：按请求体里的结构化 filter 返回命中记录，分页游标也在请求体里
      if (failRead) return { json: async () => { inFlight--; return { code: 1, msg: '读取失败' }; } };
      const page = Number(body.page_token || 0);
      data = { items: pages[page] || [], has_more: page + 1 < pages.length, page_token: String(page + 1) };
    } else if (url.includes('/upload_all')) data = { file_token: 'image-token' };
    else if (url.includes('/metainfo')) data = { sheets: [{ sheetId: 's1', ...(block ? { blockInfo: block } : {}) }] };
    else {
      writes.push(request);
      data = url.includes('/records') ? { record: { record_id: 'rec1' } } : { updates: { updatedRange: 's1!A8:D8' } };
    }
    return { json: async () => { inFlight--; return { code: 0, data, tenant_access_token: 'mock' }; } };
    }
  });
  return { requests, writes, maxInFlight: () => maxInFlight, run: (record = { ID: 'key', 标题: '新标题' }, shots = {}, matchField = 'ID', options) =>
    context.appendToFeishu('mock', 'mock', `https://example.feishu.cn/${type}/token?sheet=s1&table=tbl1`, record, shots, matchField, options) };
}

test('sheet match updates only provided non-null cells in the existing row', async () => {
  const c = client({ rows: [['other'], ['key']] });
  const result = await c.run({ ID: 'key', 标题: '新标题', 备注: null });
  assert.equal(result.operation, 'updated');
  assert.equal(result.rowNumber, 3);
  assert.equal(c.writes.length, 1);
  assert.ok(c.writes[0].url.endsWith('/values_batch_update'));
  assert.deepEqual(c.writes[0].body.valueRanges, [
    { range: 's1!B3:B3', values: [['新标题']] }
  ]);
});

test('sheet no match appends a new row', async () => {
  const c = client({ rows: [['different']] });
  const result = await c.run();
  assert.equal(result.operation, 'created');
  assert.ok(c.writes[0].url.endsWith('/values_append'));
});

test('sheet scan continues beyond the first 5000 rows', async () => {
  const rows = Array.from({ length: 5001 }, () => []);
  rows[5000] = ['key'];
  const c = client({ rows, rowCount: 5002 });
  const result = await c.run();
  assert.equal(result.rowNumber, 5002);
  assert.equal(result.operation, 'updated');
});

test('sheet duplicates prevent all writes', async () => {
  const c = client({ rows: [['key'], ['key']] });
  await assert.rejects(c.run(), /多行|多条/);
  assert.equal(c.writes.length, 0);
});

test('ambiguous matching column names prevent all sheet writes', async () => {
  const c = client({ headers: ['ID', 'ID', '标题'] });
  await assert.rejects(c.run(), /匹配.*重复|匹配.*唯一/);
  assert.equal(c.writes.length, 0);
});

test('sheet match uses full trimmed values and supports rich text links', async () => {
  const c = client({ rows: [['key-extra'], [[{ type: 'url', text: '显示文字', link: ' key ' }]]] });
  const result = await c.run();
  assert.equal(result.rowNumber, 3);
});

test('rich text matching preserves spaces between fragments', async () => {
  const c = client({ rows: [[[{ text: 'hello ' }, { text: 'world' }]]] });
  assert.equal((await c.run({ ID: 'hello world', 标题: '新标题' })).operation, 'updated');
});

test('bitable email keys match either visible email text or the mailto URL', async () => {
  for (const value of ['a@b.com', 'mailto:a@b.com']) {
    const c = client({ type: 'base', pages: [[{ record_id: 'target', fields: {
      ID: [{ type: 'url', text: 'a@b.com', link: 'mailto:a@b.com' }]
    } }]] });
    assert.equal((await c.run({ ID: value, 标题: '新标题' })).operation, 'updated');
  }
});

test('bitable formula results can match without rewriting the computed key', async () => {
  const c = client({ type: 'base', pages: [[{ record_id: 'target', fields: {
    ID: { type: 1, ui_type: 'Text', value: [{ text: 'key' }] }
  } }]] });
  assert.equal((await c.run()).operation, 'updated');
});

test('unsupported existing key values cannot silently trigger insertion', async () => {
  const c = client({ type: 'base', pages: [[{ record_id: 'target', fields: { ID: { file_token: 'image' } } }]] });
  await assert.rejects(c.run(), /匹配.*类型|类型.*匹配/);
  assert.equal(c.writes.length, 0);
});

test('multi-select arrays cannot be concatenated into a match for the wrong row', async () => {
  const c = client({ type: 'base', pages: [[{ record_id: 'target', fields: { ID: ['foo', 'bar'] } }]] });
  await assert.rejects(c.run({ ID: 'foobar', 标题: '新标题' }), /匹配.*类型|类型.*匹配/);
  assert.equal(c.writes.length, 0);
});

test('matched key is never rewritten, including hyperlink and formula keys', async () => {
  for (const type of ['sheets', 'base']) {
    const c = client({ type, pages: [[{ record_id: 'target', fields: { ID: { link: 'key', text: '链接' } } }]] });
    await c.run();
    if (type === 'sheets') {
      assert.ok(c.writes[0].body.valueRanges.every(range => !range.range.includes('!A')));
    } else {
      assert.equal(Object.hasOwn(c.writes[0].body.fields, 'ID'), false);
    }
  }
});

test('a match with only the key field does not send an empty update', async () => {
  for (const type of ['sheets', 'base']) {
    const c = client({ type, pages: [[{ record_id: 'target', fields: { ID: 'key' } }]] });
    assert.equal((await c.run({ ID: 'key' })).operation, 'updated');
    assert.equal(c.writes.length, 0);
  }
});

test('screenshot uses the matched row without blanking any other column', async () => {
  const c = client();
  await c.run({ ID: 'key', 截图: null }, { 截图: 'data:image/png;base64,AA==' });
  assert.equal(c.writes.length, 1);
  assert.equal(c.writes[0].body.range, 's1!D2:D2');
});

for (const type of ['sheets', 'base']) {
  test(`${type}: empty or invalid match value rejects without writing`, async () => {
    for (const value of [null, undefined, '', ' ', {}, [], 'data:image/png;base64,AA==']) {
      const c = client({ type });
      await assert.rejects(c.run({ ID: value }), /匹配/);
      assert.equal(c.writes.length, 0);
    }
  });
  test(`${type}: read failure cannot fall back to append`, async () => {
    const c = client({ type, failRead: true });
    await assert.rejects(c.run(), /读取|查找|匹配/);
    assert.equal(c.writes.length, 0);
  });
  test(`${type}: no match field keeps direct append without lookup`, async () => {
    const c = client({ type });
    const result = await c.run(undefined, {}, '');
    assert.equal(result.operation, 'created');
    assert.equal(c.requests.filter(r => r.method === 'GET' && r.url.includes('/records')).length, 0);
    // sheets 会读一次工作表元数据以确定列数，但不得发起匹配列扫描；base 不读任何单元格
    const valueReads = c.requests
      .filter(r => r.url.includes('/values/'))
      .map(r => decodeURIComponent(r.url.split('/values/')[1]));
    assert.deepEqual(valueReads, type === 'sheets' ? ['s1!A1:D1'] : []);
  });
}

test('bitable finds a record on a later page and updates only extracted values', async () => {
  const c = client({ type: 'base', pages: [
    [{ record_id: 'other', fields: { ID: 'other' } }],
    [{ record_id: 'target', fields: { ID: [{ text: 'key' }], 备注: '保留' } }]
  ] });
  const result = await c.run({ ID: 'key', 标题: '新标题', 备注: null });
  assert.equal(result.operation, 'updated');
  assert.equal(c.writes[0].method, 'PUT');
  assert.ok(c.writes[0].url.endsWith('/records/target'));
  assert.deepEqual(c.writes[0].body.fields, { 标题: '新标题' });
});

test('bitable no match creates a record', async () => {
  const c = client({ type: 'base', pages: [[]] });
  const result = await c.run();
  assert.equal(result.operation, 'created');
  assert.equal(c.writes[0].method, 'POST');
});

test('bitable duplicate matches across pages refuse mutation', async () => {
  const c = client({ type: 'base', pages: [
    [{ record_id: 'one', fields: { ID: 'key' } }], [{ record_id: 'two', fields: { ID: 'key' } }]
  ] });
  await assert.rejects(c.run(), /多行|多条/);
  assert.equal(c.writes.length, 0);
});

test('match values zero and false are valid keys', async () => {
  for (const value of [0, false]) {
    const c = client({ rows: [[value]] });
    assert.equal((await c.run({ ID: value })).operation, 'updated');
  }
});

test('configuration import/export preserves match field and accepts old rules', () => {
  const c = load('shared/config-io.js');
  const rules = [{ name: '测试', url: 'example.com', matchField: 'ID', fields: [{ name: 'ID', type: 'current_url' }] }];
  const payload = c.buildConfigPayload({ rules });
  assert.equal(c.validateConfigPayload(payload).payload.rules[0].matchField, 'ID');
  assert.equal(c.validateConfigPayload({ rules: [{ ...rules[0], matchField: undefined }] }).ok, true);
});

test('configuration refuses invalid match fields instead of silently using append mode', () => {
  const c = load('shared/config-io.js');
  for (const matchField of ['不存在', 123]) {
    const result = c.validateConfigPayload({ rules: [{ url: 'example.com', matchField,
      fields: [{ name: 'ID', type: 'current_url' }] }] });
    assert.equal(result.ok, false);
  }
});

test('sheet headers beyond column Z are read and written', async () => {
  const headers = [...Array.from({ length: 26 }, (_, i) => `C${i + 1}`), '用户画像', '人群占比'];
  const c = client({ headers });
  const result = await c.run({ 用户画像: '一二线女性', 人群占比: '12%' }, {}, '');
  assert.equal(result.operation, 'created');
  assert.deepEqual(
    c.requests.filter(r => r.url.includes('/values/')).map(r => decodeURIComponent(r.url.split('/values/')[1])),
    ['s1!A1:AB1']
  );
  assert.equal(c.writes[0].body.valueRange.range, 's1!A:AB');
  const row = c.writes[0].body.valueRange.values[0];
  assert.equal(row.length, 28);
  assert.equal(row[26], '一二线女性');
  assert.equal(row[27], '12%');
});

test('embedded bitable sub-sheet writes through the bitable records api', async () => {
  const c = client({
    sheetMeta: { sheet_id: 's1', resource_type: 'bitable', bitable_app_token: 'app-token', bitable_table_id: 'tblEmbedded' },
    pages: [[]]
  });
  const result = await c.run({ ID: 'key', 标题: '新标题' });
  assert.equal(result.operation, 'created');
  assert.ok(c.writes[0].url.includes('/bitable/v1/apps/app-token/tables/tblEmbedded/records'));
  assert.equal(c.writes[0].method, 'POST');
});

test('embedded bitable app token is resolved from spreadsheet metainfo blockToken', async () => {
  const c = client({
    sheetMeta: { sheet_id: 's1', resource_type: 'bitable' },
    block: { blockType: 'BITABLE_BLOCK', blockToken: 'app-token_tblBlock' },
    pages: [[]]
  });
  const result = await c.run({ ID: 'key' });
  assert.equal(result.operation, 'created');
  assert.ok(c.writes[0].url.includes('/bitable/v1/apps/app-token/tables/tblBlock/records'));
});

test('non-grid sub-sheet without bitable info refuses to write', async () => {
  const c = client({ sheetMeta: { sheet_id: 's1', resource_type: 'bitable' } });
  await assert.rejects(c.run(), /未能解析出/);
  assert.equal(c.writes.length, 0);
});

test('unsupported embedded sub-sheet type is rejected', async () => {
  const c = client({ sheetMeta: { sheet_id: 's1', resource_type: '#UNSUPPORTED_TYPE' } });
  await assert.rejects(c.run(), /无法按单元格写入/);
  assert.equal(c.writes.length, 0);
});

test('missing column_count falls back to a wide header range', async () => {
  const c = client({ sheetMeta: { sheet_id: 's1', grid_properties: { row_count: 10 } } });
  const result = await c.run({ ID: 'key' }, {}, '');
  assert.equal(result.operation, 'created');
  assert.deepEqual(
    c.requests.filter(r => r.url.includes('/values/')).map(r => decodeURIComponent(r.url.split('/values/')[1])),
    ['s1!A1:AZ1']
  );
  assert.equal(c.writes[0].body.valueRange.range, 's1!A:D');
});

test('tenant token is reused across consecutive writes', async () => {
  const c = client();
  await c.run({ ID: 'key' }, {}, '');
  await c.run({ ID: 'key' }, {}, '');
  assert.equal(c.requests.filter(r => r.url.includes('/auth/')).length, 1);
});

test('sheet match reuses sub-sheet metadata instead of querying twice', async () => {
  const c = client({ rows: [['key']] });
  const result = await c.run({ ID: 'key', 标题: '新标题' });
  assert.equal(result.operation, 'updated');
  assert.equal(c.requests.filter(r => r.url.includes('/sheets/query')).length, 1);
});

test('sheet images only decode bytes on a base64 rejection', async () => {
  const bodies = [];
  const context = load('shared/feishu.js', {
    fetch: async (_, options) => {
      bodies.push(JSON.parse(options.body).image);
      return { json: async () => ({ code: bodies.length === 2 ? 1 : 0 }) };
    }
  });
  let decodes = 0;
  context.base64ToBytes = value => { decodes++; return Buffer.from(value, 'base64'); };
  const write = () => context.writeSheetImage('token', 'sheet', 's!A2:A2', { base64: 'AQI=', ext: 'png' }, '图');
  await write();
  assert.equal(decodes, 0);
  await write();
  assert.equal(decodes, 1);
  assert.deepEqual(bodies, ['AQI=', 'AQI=', [1, 2]]);
});

test('bitable overlaps schema read with upload but waits for both before writing', async () => {
  const c = client({ type: 'base', fieldSchema: [{ field_name: '链接', type: 15 }] });
  await c.run({ 链接: 'https://example.com' }, { 图: 'data:image/png;base64,AA==' }, '');
  assert.equal(c.maxInFlight(), 2);
  assert.equal(c.writes[0].body.fields.图[0].file_token, 'image-token');
  assert.ok(c.writes[0].body.fields.链接.link);
});

test('bitable uploads every screenshot and keeps all attachment fields', async () => {
  const c = client({ type: 'base', pages: [[]] });
  const shots = {
    图一: 'data:image/png;base64,AA==',
    图二: 'data:image/png;base64,AA==',
    图三: 'data:image/png;base64,AA=='
  };
  const result = await c.run({ ID: 'key' }, shots);
  assert.equal(result.operation, 'created');
  assert.equal(c.requests.filter(r => r.url.includes('/upload_all')).length, 3);
  const fields = c.writes[0].body.fields;
  assert.deepEqual(Object.keys(fields).filter(k => k.startsWith('图')).sort(),
    ['图一', '图二', '图三'].sort());
});

test('sheet writes every screenshot cell in the appended row', async () => {
  const c = client({ rows: [], headers: ['ID', '图一', '图二', '图三'] });
  const shots = {
    图一: 'data:image/png;base64,AA==',
    图二: 'data:image/png;base64,AA==',
    图三: 'data:image/png;base64,AA=='
  };
  const result = await c.run({ ID: 'key' }, shots, '');
  assert.equal(result.operation, 'created');
  const cells = c.writes.filter(w => w.url.includes('/values_image')).map(w => w.body.range).sort();
  assert.deepEqual(cells, ['s1!B8:B8', 's1!C8:C8', 's1!D8:D8']);
});

test('tenant token cache survives a service worker restart via storage', async () => {
  const store = {};
  const chromeGlobal = {
    storage: { local: {
      get(keys, cb) {
        const out = {};
        for (const key of keys) if (Object.hasOwn(store, key)) out[key] = store[key];
        cb(out);
      },
      set(values, cb) { Object.assign(store, values); if (cb) cb(); }
    } },
    runtime: { get lastError() { return undefined; } }
  };

  const first = client({ chromeGlobal });
  await first.run({ ID: 'key' }, {}, '');
  assert.equal(first.requests.filter(r => r.url.includes('/auth/')).length, 1);

  // 新上下文相当于 Service Worker 被重启，内存缓存丢失，应命中持久化缓存
  const second = client({ chromeGlobal });
  const result = await second.run({ ID: 'key' }, {}, '');
  assert.equal(result.operation, 'created');
  assert.equal(second.requests.filter(r => r.url.includes('/auth/')).length, 0);
});

test('write reports progress for match, each screenshot and final write', async () => {
  const c = client({ type: 'base', pages: [[]] });
  const stages = [];
  await c.run({ ID: 'key' },
    { 图一: 'data:image/png;base64,AA==', 图二: 'data:image/png;base64,AA==' },
    'ID', { onProgress: progress => stages.push(progress) });
  assert.deepEqual(stages.map(s => s.stage), ['match', 'upload', 'upload', 'write']);
  assert.equal(stages[1].total, 2);
  assert.match(stages[1].label, /正在上传截图 1\/2/);
});

test('sheet write reports header, match and write stages', async () => {
  const c = client({ rows: [['key']] });
  const stages = [];
  await c.run({ ID: 'key', 标题: '新标题' }, {}, 'ID', { onProgress: progress => stages.push(progress.stage) });
  assert.deepEqual(stages, ['header', 'match', 'write']);
});

test('progress callback failures never abort the write', async () => {
  const c = client();
  const result = await c.run({ ID: 'key' }, {}, '', { onProgress: () => { throw new Error('boom'); } });
  assert.equal(result.operation, 'created');
});

test('bitable hyperlink columns receive { link, text } instead of raw text', async () => {
  const c = client({ type: 'base', pages: [[]], fieldSchema: [
    { field_name: '主页链接', type: 15, ui_type: 'Url' },
    { field_name: '达人昵称', type: 1, ui_type: 'Text' }
  ] });
  await c.run({ ID: 'key', 主页链接: 'https://www.douyin.com/user/abc', 达人昵称: '小张' }, {}, '');
  const fields = c.writes[0].body.fields;
  assert.deepEqual(fields['主页链接'], { link: 'https://www.douyin.com/user/abc', text: 'https://www.douyin.com/user/abc' });
  assert.equal(fields['达人昵称'], '小张');
});

test('bitable hyperlink extracts the URL out of share text', async () => {
  const c = client({ type: 'base', pages: [[]], fieldSchema: [
    { field_name: '主页链接', type: 15, ui_type: 'Url' }
  ] });
  await c.run({ ID: 'key', 主页链接: '复制打开抖音，看看 https://v.douyin.com/abcd/ 的作品' }, {}, '');
  assert.equal(c.writes[0].body.fields['主页链接'].link, 'https://v.douyin.com/abcd/');
});

test('bitable hyperlink skips non-URL values with a warning instead of failing the row', async () => {
  const c = client({ type: 'base', pages: [[]], fieldSchema: [
    { field_name: '主页链接', type: 15, ui_type: 'Url' },
    { field_name: '达人昵称', type: 1, ui_type: 'Text' }
  ] });
  const result = await c.run({ ID: 'key', 主页链接: '抖音号 12345', 达人昵称: '小张' }, {}, '');
  assert.equal(result.operation, 'created');
  assert.match(result.warnings[0], /超链接/);
  assert.equal(Object.hasOwn(c.writes[0].body.fields, '主页链接'), false);
  assert.equal(c.writes[0].body.fields['达人昵称'], '小张');
});

test('bitable write stops before creating a record when every field is dropped', async () => {
  const c = client({ type: 'base', pages: [[]], fieldSchema: [
    { field_name: '主页链接', type: 15, ui_type: 'Url' }
  ] });
  await assert.rejects(c.run({ 主页链接: '抖音号 12345' }, {}, ''), /没有可写入/);
  assert.equal(c.writes.length, 0);
});

test('bitable write keeps raw values when no field schema is available', async () => {
  const c = client({ type: 'base', pages: [[]], fieldSchema: [] });
  await c.run({ ID: 'key', 主页链接: 'https://www.douyin.com/user/abc' }, {}, '');
  assert.equal(c.writes[0].body.fields['主页链接'], 'https://www.douyin.com/user/abc');
});

// ==== 匹配查找：服务端过滤 + 字段 schema 缓存 / 并行 ====

test('bitable match filters on the server instead of scanning the whole table', async () => {
  const c = client({ type: 'base', pages: [[{ record_id: 'target', fields: { ID: 'key' } }]] });
  const result = await c.run({ ID: 'key', 标题: '新标题' });
  assert.equal(result.operation, 'updated');
  const lookups = c.requests.filter(r => r.url.includes('/records/search'));
  assert.equal(lookups.length, 1);
  assert.equal(lookups[0].method, 'POST');
  assert.deepEqual(lookups[0].body, {
    filter: { conjunction: 'and', conditions: [{ field_name: 'ID', operator: 'is', value: ['key'] }] },
    page_size: 500
  });
  // 不再逐页 GET 整张表
  assert.equal(c.requests.filter(r => r.method === 'GET' && /\/records(\?|$)/.test(r.url)).length, 0);
});

test('bitable match keeps paginating the filtered search through page_token in the body', async () => {
  const c = client({ type: 'base', pages: [
    [{ record_id: 'other', fields: { ID: 'other' } }],
    [{ record_id: 'target', fields: { ID: 'key' } }]
  ] });
  assert.equal((await c.run()).operation, 'updated');
  const lookups = c.requests.filter(r => r.url.includes('/records/search'));
  assert.equal(lookups.length, 2);
  assert.equal(Object.hasOwn(lookups[0].body, 'page_token'), false);
  assert.equal(lookups[1].body.page_token, '1');
});

test('bitable match drops server hits that fail local verification', async () => {
  // 服务端「等于」若忽略大小写会多返回 KEY；本地比对区分大小写，不能把它当成命中去更新
  const c = client({ type: 'base', pages: [[{ record_id: 'loose', fields: { ID: 'KEY' } }]] });
  const result = await c.run({ ID: 'key', 标题: '新标题' });
  assert.equal(result.operation, 'created');
  assert.equal(c.writes.length, 1);
  assert.equal(c.writes[0].method, 'POST');
});

test('bitable fetches the field schema in parallel with the match lookup', async () => {
  const c = client({ type: 'base', pages: [[]], fieldSchema: [{ field_name: '主页链接', type: 15, ui_type: 'Url' }] });
  await c.run({ ID: 'key', 主页链接: 'https://www.douyin.com/user/abc' });
  assert.equal(c.requests.filter(r => r.url.includes('/records/search')).length, 1);
  assert.equal(c.requests.filter(r => r.url.includes('/fields')).length, 1);
  assert.ok(c.maxInFlight() >= 2, `schema 与匹配查找应同时在途，峰值 ${c.maxInFlight()}`);
});

// storage.session 桩：local 与 session 共用一个字典，靠键名区分
function sessionChrome(initial = {}) {
  const store = { ...initial };
  const get = keys => { const out = {}; for (const key of keys) if (Object.hasOwn(store, key)) out[key] = store[key]; return out; };
  return {
    storage: {
      local: { get(keys, cb) { cb(get(keys)); }, set(values, cb) { Object.assign(store, values); if (cb) cb(); } },
      session: { get(keys, cb) { cb(get(keys)); }, set(values, cb) { Object.assign(store, values); if (cb) cb(); } }
    },
    runtime: { get lastError() { return undefined; } }
  };
}

const urlSchema = [{ field_name: '主页链接', type: 15, ui_type: 'Url' }];
const linkValue = { link: 'https://www.douyin.com/user/abc', text: 'https://www.douyin.com/user/abc' };
const fieldMapKey = 'FEISHU_BITABLE_FIELD_MAP:token|tbl1';

test('bitable field schema is fetched once per table and survives a service worker restart', async () => {
  const chromeGlobal = sessionChrome();
  const first = client({ type: 'base', pages: [[]], fieldSchema: urlSchema, chromeGlobal });
  await first.run({ ID: 'key', 主页链接: 'https://www.douyin.com/user/abc' });
  assert.deepEqual(first.writes[0].body.fields['主页链接'], linkValue);
  // 新上下文相当于 Service Worker 重启：内存缓存为空，应命中 storage.session 而不是再次请求
  const second = client({ type: 'base', pages: [[]], fieldSchema: urlSchema, chromeGlobal });
  await second.run({ ID: 'key', 主页链接: 'https://www.douyin.com/user/abc' });
  assert.equal(first.requests.filter(r => r.url.includes('/fields')).length, 1);
  assert.equal(second.requests.filter(r => r.url.includes('/fields')).length, 0);
  assert.deepEqual(second.writes[0].body.fields['主页链接'], linkValue);
});

test('fresh field schema cache is used without hitting the server', async () => {
  const chromeGlobal = sessionChrome({ [fieldMapKey]: { expireAt: Date.now() + 60_000, fields: [['主页链接', urlSchema[0]]] } });
  const c = client({ type: 'base', pages: [[]], fieldSchema: [], chromeGlobal });
  await c.run({ ID: 'key', 主页链接: 'https://www.douyin.com/user/abc' });
  assert.equal(c.requests.filter(r => r.url.includes('/fields')).length, 0);
  assert.deepEqual(c.writes[0].body.fields['主页链接'], linkValue);
});

test('expired field schema cache is refreshed from the server', async () => {
  const chromeGlobal = sessionChrome({ [fieldMapKey]: { expireAt: Date.now() - 1_000, fields: [['主页链接', urlSchema[0]]] } });
  // 服务端现在说这是文本列：以服务端为准，不再按超链接归一化
  const c = client({ type: 'base', pages: [[]], fieldSchema: [{ field_name: '主页链接', type: 1, ui_type: 'Text' }], chromeGlobal });
  await c.run({ ID: 'key', 主页链接: 'https://www.douyin.com/user/abc' });
  assert.equal(c.requests.filter(r => r.url.includes('/fields')).length, 1);
  assert.equal(c.writes[0].body.fields['主页链接'], 'https://www.douyin.com/user/abc');
});

test('an empty field schema is not cached, so a later successful fetch is picked up', async () => {
  const chromeGlobal = sessionChrome();
  await client({ type: 'base', pages: [[]], fieldSchema: [], chromeGlobal })
    .run({ ID: 'key', 主页链接: 'https://www.douyin.com/user/abc' });
  const second = client({ type: 'base', pages: [[]], fieldSchema: urlSchema, chromeGlobal });
  await second.run({ ID: 'key', 主页链接: 'https://www.douyin.com/user/abc' });
  assert.equal(second.requests.filter(r => r.url.includes('/fields')).length, 1);
  assert.deepEqual(second.writes[0].body.fields['主页链接'], linkValue);
});

test('field schema cache failures never block the write', async () => {
  const chromeGlobal = sessionChrome();
  chromeGlobal.storage.session.get = () => { throw new Error('session storage unavailable'); };
  const c = client({ type: 'base', pages: [[]], fieldSchema: urlSchema, chromeGlobal });
  const result = await c.run({ ID: 'key', 主页链接: 'https://www.douyin.com/user/abc' });
  assert.equal(result.operation, 'created');
  assert.deepEqual(c.writes[0].body.fields['主页链接'], linkValue);
});

test('sheet match reads independent chunks concurrently and still detects duplicates across chunks', async () => {
  const rows = Array.from({ length: 10001 }, () => []);
  rows[2] = ['key'];
  rows[5002] = ['key'];
  const c = client({ rows, rowCount: 10001 });
  await assert.rejects(c.run(), /多行|多条/);
  assert.equal(c.writes.length, 0);
  const chunkReads = c.requests.filter(r => /!A\d+:A\d+/.test(decodeURIComponent(r.url.split('/values/')[1] || '')));
  assert.equal(chunkReads.length, 2);
  assert.ok(c.maxInFlight() >= 2, `分块读取应同时在途，峰值 ${c.maxInFlight()}`);
});
