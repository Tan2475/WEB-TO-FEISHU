// 组合抓取只负责读取与合并；最后由预览确认统一发起一次写入。
function executionMatchField(rules) {
  const fields = [...new Set(rules.map(rule => (rule.matchField || '').trim()).filter(Boolean))];
  if (fields.length > 1) throw new Error('组合规则的匹配字段不一致，请统一后再执行。');
  return fields[0] || '';
}

// 只有连续、同页签且不改变页面的规则可以共用一次 DOM 读取。
function planTextRead(rules, start) {
  if (start + 1 >= rules.length) return null;
  const first = rules[start];
  const fields = [];
  const keys = [];
  for (let i = start; i < rules.length; i++) {
    const rule = rules[i];
    if ((rule.tabSelector || '') !== (first.tabSelector || '') || rule.preSelector ||
        !rule.fields?.length || rule.fields.some(field => field.type === 'screenshot')) break;
    // 同名字段也独立提取，交回原有的冲突检查。
    keys.push(rule.fields.map(field => {
      const key = String(fields.length);
      fields.push({ ...field, name: key });
      return [key, field.name];
    }));
  }
  if (keys.length < 2) return null;
  return {
    rule: { ...first, fields },
    split(response) {
      if (response?.error || !response?.data) throw new Error(response?.error || '未收到页面提取结果，请刷新网页后重试。');
      const missing = new Set(response.missing);
      return keys.map(entries => ({
        data: Object.fromEntries(entries.map(([key, name]) => [name, response.data[key]])),
        missing: entries.filter(([key]) => missing.has(key)).map(([, name]) => name)
      }));
    }
  };
}

function createRuleMerger() {
  const data = Object.create(null);
  const owners = Object.create(null);
  const empty = value => value == null || value === '';
  function add(result) {
    for (const [key, value] of Object.entries(result.data || {})) {
      if (Object.hasOwn(data, key) && !empty(data[key]) && !empty(value) && JSON.stringify(data[key]) !== JSON.stringify(value)) {
        throw new Error(`字段「${key}」在「${owners[key]}」与「${result.name || '未命名规则'}」中结果冲突，请调整字段名后重试。`);
      }
      if (!Object.hasOwn(data, key) || !empty(value)) {
        data[key] = value;
        owners[key] = result.name || '未命名规则';
      }
    }
  }
  return { data, add };
}

function mergeRuleResults(results) {
  const { data, add } = createRuleMerger();
  results.forEach(add);
  return data;
}

async function executeRuleBatch(rules, extractRule) {
  const matchField = executionMatchField(rules);
  const { data, add } = createRuleMerger();
  const warnings = [];
  for (let i = 0; i < rules.length; i++) {
    const result = await extractRule(rules[i], i);
    const name = rules[i].name;
    add({ name, ...result });
    for (const warning of result.warnings || []) warnings.push(`${name || '规则'}：${warning}`);
  }
  if (matchField && (data[matchField] == null || String(data[matchField]).trim() === '')) {
    throw new Error(`匹配字段「${matchField}」未抓取到有效值，组合结果尚未写入。`);
  }
  return { data, matchField, warnings };
}
