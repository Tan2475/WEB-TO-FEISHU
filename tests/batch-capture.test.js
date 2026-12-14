const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
function batch() {
  const c = vm.createContext({ self: {} });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'shared/batch.js'), 'utf8'), c);
  return c;
}
test('three rule results merge into one record and preserve shared keys', () => {
  const c = batch();
  const result = c.mergeRuleResults([
    { name: '概览', data: { ID: '达人1', 粉丝: '10w' } },
    { name: '商业', data: { ID: '达人1', 报价: '5000' } },
    { name: '连接', data: { ID: '达人1', 用户: '1000' } }
  ]);
  assert.equal(result.ID, '达人1');
  assert.equal(Object.keys(result).length, 4);
});
test('missing values never replace data extracted by another rule', () => {
  const c = batch();
  const result = c.mergeRuleResults([{ data: { 数量: 0, 启用: false, 标题: 'test' } }, { data: { 数量: null, 标题: '' } }]);
  assert.equal(result.数量, 0);
  assert.equal(result.启用, false);
  assert.equal(result.标题, 'test');
});
test('conflicting nonempty fields block merge and identify the field', () => {
  const c = batch();
  assert.throws(() => c.mergeRuleResults([{ name: '概览', data: { ID: 'one' } }, { name: '连接', data: { ID: 'two' } }]), /ID.*冲突|冲突.*ID/);
});
test('different match fields are rejected before any extraction starts', () => {
  const c = batch();
  assert.throws(() => c.executionMatchField([{ matchField: 'ID' }, { matchField: 'URL' }]), /匹配字段/);
  assert.equal(c.executionMatchField([{ matchField: 'ID' }, {}]), 'ID');
  assert.equal(c.executionMatchField([{}, {}]), '');
});

test('text groups stop at page actions and conflicts block subsequent actions', async () => {
  const c = batch();
  const a = { name: '甲', fields: [{ name: 'ID', selector: '#id' }] };
  const b = { ...a, name: '乙' };
  for (const change of [{ tabSelector: '#tab' }, { preSelector: '#click', preType: 'click' },
    { preSelector: '#hover', preType: 'hover' }, { fields: [{ type: 'screenshot' }] }]) {
    const boundary = { ...a, ...change };
    assert.equal(c.planTextRead([a, boundary, b], 0), null);
    const rules = [a, b, boundary];
    const group = c.planTextRead(rules, 0);
    assert.equal(group.rule.fields.length, 2);
    const parts = group.split({ data: { 0: 'one', 1: 'two' } });
    let calls = 0;
    await assert.rejects(c.executeRuleBatch(rules, () => parts[calls++]), /ID.*甲.*乙.*冲突/);
    assert.equal(calls, 2);
  }
});

test('waiting only polls missing selectors and rechecks replaced nodes before returning', async () => {
  let listener, time = 0, reads = 0;
  const c = vm.createContext({
    window: {}, console: { log() {}, error() {} },
    chrome: { runtime: { onMessage: { addListener(fn) { listener = fn; } } } },
    Date: { now: () => time },
    setTimeout(fn, ms) { time += ms; queueMicrotask(fn); },
    document: {
      querySelectorAll: () => [],
      querySelector(selector) {
        if (selector === '#late') return time >= 900 ? { innerText: '就绪' } : null;
        reads++;
        return { innerText: time < 500 ? '旧值' : '新值', href: 'url' };
      }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'content/content.js'), 'utf8'), c);
  const fields = [{ name: '标题', selector: '#a' }, { name: '链接', selector: '#a', type: 'href' },
    { name: '延迟字段', selector: '#late' }];
  const response = await new Promise(resolve => listener({ action: 'EXTRACT_DATA', rule: { fields } }, {}, resolve));
  assert.equal(response.data.标题, '新值');
  assert.equal(response.data.链接, 'url');
  assert.equal(response.data.延迟字段, '就绪');
  assert.equal(reads, 2);
});
