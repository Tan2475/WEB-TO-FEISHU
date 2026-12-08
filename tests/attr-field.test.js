const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function config() {
  const c = vm.createContext({ self: {} });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../shared/config-io.js'), 'utf8'), c);
  return c;
}

const attrField = { name: '作者等级', selector: '[data-author-level]', type: 'attr', attr: 'data-author-level' };

// vm 里构造的对象原型与本上下文不同，比较前统一 JSON 归一化
const plain = value => JSON.parse(JSON.stringify(value));

test('attr 字段导出为 v6，round-trip 保留属性名', () => {
  const c = config();
  const payload = c.buildConfigPayload({ rules: [{ url: 'example.com', fields: [attrField] }] });
  assert.equal(payload.schemaVersion, 6);

  const result = c.validateConfigPayload(plain(payload));
  assert.equal(result.ok, true);
  assert.deepEqual(plain(result.payload.rules[0].fields[0]), attrField);
  assert.equal(result.stats.fields, 1);
  assert.equal(result.stats.droppedFields, 0);
});

test('属性名缺失或非法时字段被丢弃，而不是降级成 text', () => {
  const c = config();
  for (const attr of [undefined, '', '   ', 'data author level', '1level', 'a'.repeat(200), null, 42]) {
    assert.equal(c.normalizeConfigField({ ...attrField, attr }), null);
  }
});

test('属性提取缺选择器同样是废字段', () => {
  const c = config();
  assert.equal(c.normalizeConfigField({ ...attrField, selector: '' }), null);
  assert.equal(c.normalizeConfigField({ ...attrField, selector: '   ' }), null);
});

test('属性名两端空白被裁掉，data-* / aria-* / 原生属性都合法', () => {
  const c = config();
  assert.equal(c.normalizeConfigField({ ...attrField, attr: '  data-author-level  ' }).attr, 'data-author-level');
  assert.equal(c.normalizeConfigField({ ...attrField, attr: 'aria-label' }).attr, 'aria-label');
  assert.equal(c.normalizeConfigField({ ...attrField, attr: 'href' }).attr, 'href');
  assert.equal(c.normalizeConfigField({ ...attrField, attr: 'xlink:href' }).attr, 'xlink:href');
});

test('不含 attr 字段的老配置版本号与字段结构不变', () => {
  const c = config();
  const payload = c.buildConfigPayload({
    rules: [{ url: 'example.com', fields: [{ name: '标题', selector: 'h1', type: 'text' }] }]
  });
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.rules[0].fields[0].attr, undefined);

  const result = c.validateConfigPayload(plain(payload));
  assert.deepEqual(plain(result.payload.rules[0].fields[0]), { name: '标题', selector: 'h1', type: 'text' });
});

test('attr 与模块截图混用时版本号取更高者', () => {
  const c = config();
  const region = {
    mode: 'module',
    modules: [{ selector: '.card', title: '画像', tag: 'SECTION', classes: ['card'], headingDepth: 1 }],
    width: 400,
    height: 300
  };
  const payload = c.buildConfigPayload({
    rules: [{ url: 'example.com', fields: [{ name: '截图', type: 'screenshot', region }, attrField] }]
  });
  assert.equal(payload.schemaVersion, 6);
  assert.equal(c.validateConfigPayload(JSON.parse(JSON.stringify(payload))).ok, true);
});
