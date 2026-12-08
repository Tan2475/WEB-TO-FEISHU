const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

function config() {
  const c = vm.createContext({ self: {} });
  vm.runInContext(read('shared/config-io.js'), c);
  return c;
}

/** 加载 content.js，用一个假元素返回指定文本，走真实的 EXTRACT_DATA 流程 */
function extractField(field, text, href = 'https://example.com/creator') {
  let listener;
  const el = { innerText: text };
  const context = vm.createContext({
    self: {},
    console: { log() {}, error() {} },
    window: { location: { href } },
    document: {
      querySelector: selector => (selector === '#v' ? el : null),
      querySelectorAll: () => []
    },
    getComputedStyle: () => ({ visibility: 'visible' }),
    chrome: { runtime: { onMessage: { addListener: fn => { listener = fn; } } } }
  });
  vm.runInContext(read('content/content.js'), context);
  return new Promise(resolve => listener({ action: 'EXTRACT_DATA', rule: { fields: [field] } }, {}, resolve));
}

const field = (extra = {}) => ({ name: '值', selector: '#v', type: 'text', ...extra });

test('剔除前缀后只保留真实内容', async () => {
  const result = await extractField(field({ removeText: ['达人微信号：'] }), '达人微信号：xzz789');
  assert.equal(result.data['值'], 'xzz789');
  assert.equal(result.missing.length, 0);
});

test('剔除后缀：2602粉丝 → 2602', async () => {
  const result = await extractField(field({ removeText: ['粉丝'] }), '2602粉丝');
  assert.equal(result.data['值'], '2602');
});

test('中间出现、多次出现都会删干净', async () => {
  const result = await extractField(field({ removeText: ['粉丝'] }), '粉丝2602粉丝');
  assert.equal(result.data['值'], '2602');
});

test('一条字段可以配多个剔除文案，按顺序全部生效', async () => {
  const result = await extractField(field({ removeText: ['达人微信号：', '（商务）'] }), '达人微信号：xzz789（商务）');
  assert.equal(result.data['值'], 'xzz789');
});

test('前缀写半角冒号也能匹配页面上的全角冒号', async () => {
  const result = await extractField(field({ removeText: ['达人微信号:'] }), '达人微信号：xzz789');
  assert.equal(result.data['值'], 'xzz789');
});

test('文案内部的空白不影响匹配', async () => {
  const result = await extractField(field({ removeText: ['达人微信号：'] }), '达人 微信号：xzz789');
  assert.equal(result.data['值'], 'xzz789');
});

test('带正则特殊字符的文案按普通文字处理', async () => {
  const result = await extractField(field({ removeText: ['(9.9元)'] }), '价格(9.9元)');
  assert.equal(result.data['值'], '价格');
});

test('文案对不上时原样保留，不误删数据', async () => {
  const result = await extractField(field({ removeText: ['手机号：'] }), '达人微信号：xzz789');
  assert.equal(result.data['值'], '达人微信号：xzz789');
});

test('整段被剔除干净时按未抓到处理', async () => {
  const result = await extractField(field({ removeText: ['粉丝'] }), '粉丝');
  assert.equal(result.data['值'], null);
  assert.equal(result.missing.includes('值'), true);
});

test('没配置剔除文案时行为与原来一致', async () => {
  const result = await extractField(field(), '2602粉丝');
  assert.equal(result.data['值'], '2602粉丝');
});

test('兼容早期配置里的 stripPrefix 单值', async () => {
  const result = await extractField(field({ stripPrefix: '达人微信号：' }), '达人微信号：xzz789');
  assert.equal(result.data['值'], 'xzz789');
});

test('当前页面 URL 字段也能剔除文案', async () => {
  const result = await extractField({ name: '来源', type: 'current_url', removeText: ['https://'] }, '', 'https://example.com/p');
  assert.equal(result.data['来源'], 'example.com/p');
});

test('含剔除文案的配置导出为 v7，且 round-trip 保留', () => {
  const c = config();
  const cleanField = { name: '粉丝量', selector: '#v', type: 'text', removeText: [' 粉丝 ', '人'] };
  const payload = c.buildConfigPayload({ rules: [{ url: 'example.com', fields: [cleanField] }] });
  assert.equal(payload.schemaVersion, 7);

  const result = c.validateConfigPayload(plain(payload));
  assert.equal(result.ok, true);
  assert.deepEqual(plain(result.payload.rules[0].fields[0]), { name: '粉丝量', selector: '#v', type: 'text', removeText: ['粉丝', '人'] });
});

test('早期 v7 的 stripPrefix 导入后转换为 removeText', () => {
  const c = config();
  const result = c.validateConfigPayload({
    rules: [{ fields: [{ name: '微信号', selector: '#v', type: 'text', stripPrefix: '达人微信号：' }] }]
  });
  assert.equal(result.ok, true);
  assert.deepEqual(plain(result.payload.rules[0].fields[0].removeText), ['达人微信号：']);
  assert.equal(result.payload.rules[0].fields[0].stripPrefix, undefined);
});

test('非法条目被丢弃、重复去重、最多保留 10 条', () => {
  const c = config();
  const raw = [null, 42, {}, '   ', ' 粉丝 ', '粉丝', 'x'.repeat(200), ...Array.from({ length: 12 }, (_, i) => `第${i}项`)];
  const normalized = plain(c.normalizeConfigField({ name: '值', selector: '#v', type: 'text', removeText: raw }));
  assert.deepEqual(normalized.removeText, ['粉丝', '第0项', '第1项', '第2项', '第3项', '第4项', '第5项', '第6项', '第7项', '第8项']);

  const empty = plain(c.normalizeConfigField({ name: '值', selector: '#v', type: 'text', removeText: ['   ', 42] }));
  assert.equal(empty.removeText, undefined);
  assert.equal(c.buildConfigPayload({ rules: [{ fields: [{ name: '值', selector: '#v', removeText: [42] }] }] }).schemaVersion, 1);
});

test('截图字段不携带剔除文案设置', () => {
  const c = config();
  const region = { anchorSelector: '#chart', width: 10, height: 20 };
  const normalized = plain(c.normalizeConfigField({ name: '截图', type: 'screenshot', removeText: ['粉丝'], region }));
  assert.equal(normalized.removeText, undefined);
  assert.equal(normalized.type, 'screenshot');
});
