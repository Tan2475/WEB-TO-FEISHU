const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function load() {
  const context = vm.createContext({ self: {}, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'shared/errors.js'), 'utf8'), context);
  return context.describeError;
}

test('hyperlink failure names the cause and the next move', () => {
  const describeError = load();
  const info = describeError('Bitable API 写入失败: URLFieldConvFail（code 1254068）');
  assert.match(info.title, /超链接/);
  assert.match(info.hint, /文本|链接/);
  assert.match(info.detail, /1254068/);
});

test('credential and permission failures are told apart', () => {
  const describeError = load();
  assert.match(describeError('Auth Error: invalid app_id（code 10003）').title, /凭证/);
  assert.match(describeError('Bitable API 写入失败: Forbidden（code 1254302）').title, /权限/);
  assert.match(describeError('上传图片素材失败: permission denied（code 1061004）').title, /权限/);
});

test('field type failures name the column type instead of an error code', () => {
  const describeError = load();
  for (const [message, expected] of [
    ['Bitable API 写入失败: TextFieldConvFail（code 1254060）', /文本/],
    ['Bitable API 写入失败: NumberFieldConvFail（code 1254061）', /数字/],
    ['Bitable API 写入失败: FieldNameNotFound（code 1254045）', /列/],
    ['Bitable API 写入失败: DateTimeFieldConvFail（code 1254064）', /日期/]
  ]) {
    assert.match(describeError(message).title, expected);
  }
});

test('link and table problems stay short and actionable', () => {
  const describeError = load();
  assert.match(describeError('无效的飞书表格链接，无法识别为多维表格(base)或电子表格(sheets)或知识库(wiki)。').title, /链接/);
  assert.match(describeError('多维表格URL缺少 table 参数。').title, /table/);
  assert.match(describeError('电子表格写入失败: TableNotFound（code 91402）').title, /找不到这张表/);
  assert.match(describeError('Bitable API 写入失败: TooManyRequest（code 1254290）').title, /忙/);
});

test('local validation errors keep their own wording', () => {
  const describeError = load();
  assert.match(describeError('以下字段未匹配电子表格表头：主页链接。请检查列名，数据尚未写入。').title, /表头/);
  assert.match(describeError('匹配字段「ID」存在多条相同值记录，请先处理重复数据。').title, /重复/);
  assert.match(describeError('本次没有可写入的有效字段，记录未创建').title, /没有可写入/);
});

test('every message is one short line plus one short hint', () => {
  const describeError = load();
  const samples = [
    'Bitable API 写入失败: URLFieldConvFail（code 1254068）',
    'Bitable API 写入失败: Forbidden（code 1254302）',
    '上传图片素材失败: AttachmentFieldConvFail（code 1254069）',
    'Auth Error: invalid app_id（code 10003）',
    '解析 Wiki 链接失败: not exist（code 1310054）',
    '未找到子表(s1)，请检查链接中的 sheet 参数是否有效。',
    '子表「图表」不是普通数据表（类型：dashboard），无法按单元格写入。'
  ];
  for (const message of samples) {
    const info = describeError(message);
    assert.ok(info.title.length <= 16, `标题过长：${info.title}`);
    assert.ok(info.hint.length <= 24, `建议过长：${info.hint}`);
  }
});

test('unknown errors surface the raw message instead of hiding it', () => {
  const describeError = load();
  const info = describeError('保存失败：浏览器存储配额不足');
  assert.equal(info.title, '保存失败：浏览器存储配额不足');
  assert.equal(info.hint, '');
  assert.equal(info.detail, '保存失败：浏览器存储配额不足');
});

test('empty input still produces a readable result', () => {
  const describeError = load();
  const info = describeError('');
  assert.ok(info.title.length > 0);
  assert.equal(info.detail, '');
});
