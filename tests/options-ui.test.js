const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.join(__dirname, '..');
const htmlSource = fs.readFileSync(path.join(rootDir, 'options/options.html'), 'utf8');

class MockClassList {
  constructor(el) {
    this.el = el;
    this.set = new Set();
  }
  add(...tokens) {
    tokens.forEach(t => t && this.set.add(t));
  }
  remove(...tokens) {
    tokens.forEach(t => this.set.delete(t));
  }
  toggle(token, force) {
    if (force === undefined) {
      if (this.set.has(token)) {
        this.set.delete(token);
        return false;
      }
      this.set.add(token);
      return true;
    }
    if (force) {
      this.set.add(token);
      return true;
    }
    this.set.delete(token);
    return false;
  }
  contains(token) {
    return this.set.has(token);
  }
}

class MockElement {
  constructor(tag = 'div', { id = '', classes = [] } = {}) {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.value = '';
    this.type = 'text';
    this.checked = false;
    this.disabled = false;
    this.hidden = false;
    this.placeholder = '';
    this.title = '';
    this.dataset = {};
    this.attributes = {};
    this.style = {};
    this.events = {};
    this.children = [];
    this.parentElement = null;
    this.classList = new MockClassList(this);
    classes.forEach(c => this.classList.add(c));
    this._textContent = '';
  }

  get className() {
    return Array.from(this.classList.set).join(' ');
  }
  set className(val) {
    this.classList.set = new Set(String(val || '').split(/\s+/).filter(Boolean));
  }

  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this._textContent + this.children.map(c => c.textContent).join('');
  }
  set textContent(val) {
    this._textContent = val == null ? '' : String(val);
    if (this._textContent === '') {
      this.children = [];
    }
  }

  get nextElementSibling() {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentElement.children.length
      ? this.parentElement.children[idx + 1]
      : null;
  }

  setAttribute(name, val) {
    this.attributes[name] = String(val);
    if (name === 'id') this.id = String(val);
  }
  getAttribute(name) {
    return this.attributes[name];
  }

  addEventListener(name, fn) {
    if (!this.events[name]) this.events[name] = [];
    this.events[name].push(fn);
  }

  async dispatch(name, event = {}) {
    const handlers = this.events[name] || [];
    for (const fn of handlers) {
      await fn({
        target: this,
        preventDefault() {},
        stopPropagation() {},
        ...event
      });
    }
  }

  click() {
    return this.dispatch('click');
  }

  appendChild(child) {
    if (child._isFragment) {
      const moved = [...child.children];
      child.children = [];
      moved.forEach(c => this.appendChild(c));
      return child;
    }
    if (child.parentElement) {
      const oldIdx = child.parentElement.children.indexOf(child);
      if (oldIdx >= 0) child.parentElement.children.splice(oldIdx, 1);
    }
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  insertBefore(child, ref) {
    if (child._isFragment) {
      const moved = [...child.children];
      child.children = [];
      moved.forEach(c => this.insertBefore(c, ref));
      return child;
    }
    if (!ref) return this.appendChild(child);
    if (child.parentElement) {
      const oldIdx = child.parentElement.children.indexOf(child);
      if (oldIdx >= 0) child.parentElement.children.splice(oldIdx, 1);
    }
    const idx = this.children.indexOf(ref);
    if (idx < 0) return this.appendChild(child);
    child.parentElement = this;
    this.children.splice(idx, 0, child);
    return child;
  }

  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }

  matches(selector) {
    if (selector.startsWith('#')) return this.id === selector.slice(1);
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    if (selector === '[data-close]') return 'close' in this.dataset;
    return this.tagName.toLowerCase() === selector.toLowerCase();
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector) {
    const res = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) res.push(child);
        walk(child);
      }
    };
    walk(this);
    return res;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function buildRuleTemplateClone() {
  const frag = new MockElement('fragment');
  frag._isFragment = true;
  const ruleBlock = new MockElement('div', { classes: ['rule-block'] });
  const ruleHeader = new MockElement('div', { classes: ['rule-header'] });
  const toggleIcon = new MockElement('svg', { classes: ['toggle-icon', 'rotate-180'] });
  const ruleAvatar = new MockElement('span', { classes: ['rule-avatar'] });
  const headerTitle = new MockElement('span', { classes: ['rule-header-title'] });
  const urlBadge = new MockElement('span', { classes: ['rule-url-badge'] });
  const fieldBadge = new MockElement('span', { classes: ['rule-field-badge'] });
  const moveUp = new MockElement('button', { classes: ['move-rule-up-btn'] });
  const moveDown = new MockElement('button', { classes: ['move-rule-down-btn'] });
  const copyBtn = new MockElement('button', { classes: ['copy-rule-btn'] });
  const delBtn = new MockElement('button', { classes: ['delete-rule-btn'] });
  ruleHeader.appendChild(toggleIcon);
  ruleHeader.appendChild(ruleAvatar);
  ruleHeader.appendChild(headerTitle);
  ruleHeader.appendChild(urlBadge);
  ruleHeader.appendChild(fieldBadge);
  ruleHeader.appendChild(moveUp);
  ruleHeader.appendChild(moveDown);
  ruleHeader.appendChild(copyBtn);
  ruleHeader.appendChild(delBtn);

  const ruleContent = new MockElement('div', { classes: ['rule-content'] });
  const nameInput = new MockElement('input', { classes: ['rule-name'] });
  const urlInput = new MockElement('input', { classes: ['rule-url'] });
  const matchField = new MockElement('input', { classes: ['rule-match-field'] });
  const advToggle = new MockElement('button', { classes: ['rule-advanced-toggle'] });
  const advBadge = new MockElement('span', { classes: ['rule-advanced-badge', 'hidden'] });
  advToggle.appendChild(advBadge);
  const advBody = new MockElement('div', { classes: ['rule-advanced-body'] });
  const tabSel = new MockElement('input', { classes: ['rule-tab-selector'] });
  const pickTab = new MockElement('button', { classes: ['pick-tab-btn'] });
  const preSel = new MockElement('input', { classes: ['rule-pre-selector'] });
  const pickPre = new MockElement('button', { classes: ['pick-pre-btn'] });
  const preType = new MockElement('select', { classes: ['rule-pre-type'] });
  advBody.appendChild(tabSel);
  advBody.appendChild(pickTab);
  advBody.appendChild(preSel);
  advBody.appendChild(pickPre);
  advBody.appendChild(preType);

  const addFieldBtn = new MockElement('button', { classes: ['add-field-btn'] });
  const fieldsContainer = new MockElement('div', { classes: ['fields-container'] });

  ruleContent.appendChild(nameInput);
  ruleContent.appendChild(urlInput);
  ruleContent.appendChild(matchField);
  ruleContent.appendChild(advToggle);
  ruleContent.appendChild(advBody);
  ruleContent.appendChild(addFieldBtn);
  ruleContent.appendChild(fieldsContainer);

  ruleBlock.appendChild(ruleHeader);
  ruleBlock.appendChild(ruleContent);
  frag.appendChild(ruleBlock);
  return frag;
}

function buildFieldTemplateClone() {
  const frag = new MockElement('fragment');
  frag._isFragment = true;
  const fieldItem = new MockElement('div', { classes: ['field-item'] });
  const indexLabel = new MockElement('span', { classes: ['field-index-label'] });
  const moveUp = new MockElement('button', { classes: ['move-field-up-btn'] });
  const moveDown = new MockElement('button', { classes: ['move-field-down-btn'] });
  const name = new MockElement('input', { classes: ['field-name'] });
  const selector = new MockElement('input', { classes: ['field-selector'] });
  const region = new MockElement('input', { classes: ['field-region'] });
  const pick = new MockElement('button', { classes: ['pick-field-btn'] });
  pick.appendChild(new MockElement('span'));
  const type = new MockElement('select', { classes: ['field-type'] });
  type.value = 'text';
  const attr = new MockElement('input', { classes: ['field-attr', 'hidden'] });
  const cleanBtn = new MockElement('button', { classes: ['field-clean-btn'] });
  const cleanCount = new MockElement('span', { classes: ['field-clean-count'] });
  cleanCount.hidden = true;
  cleanBtn.appendChild(cleanCount);
  const dupBtn = new MockElement('button', { classes: ['duplicate-field-btn'] });
  const delBtn = new MockElement('button', { classes: ['delete-field-btn'] });
  const cleanPanel = new MockElement('div', { classes: ['field-clean-panel'] });
  cleanPanel.hidden = true;
  const cleanChips = new MockElement('div', { classes: ['clean-chips'] });
  const cleanInput = new MockElement('input', { classes: ['clean-input'] });
  cleanChips.appendChild(cleanInput);
  cleanPanel.appendChild(cleanChips);

  [indexLabel, moveUp, moveDown, name, selector, region, pick, type, attr, cleanBtn, dupBtn, delBtn, cleanPanel]
    .forEach(c => fieldItem.appendChild(c));
  frag.appendChild(fieldItem);
  return frag;
}

function createOptionsHarness(initialData = {}) {
  const root = new MockElement('body');
  const byId = new Map();
  const register = (id, tag = 'div', extra = {}) => {
    const el = new MockElement(tag, { id, ...extra });
    root.appendChild(el);
    byId.set(id, el);
    return el;
  };

  register('feishuAppId', 'input');
  const secretEl = register('feishuAppSecret', 'input');
  secretEl.type = 'password';
  register('saveGlobalBtn', 'button');
  register('addRuleBtn', 'button');
  register('emptyAddRuleBtn', 'button');
  register('rulesContainer', 'div');

  const ruleTpl = register('ruleTemplate', 'template');
  ruleTpl.content = { cloneNode: () => buildRuleTemplateClone() };
  const fieldTpl = register('fieldTemplate', 'template');
  fieldTpl.content = { cloneNode: () => buildFieldTemplateClone() };

  const toast = register('toast', 'div', { classes: ['translate-y-20', 'opacity-0'] });
  const toastSvg = new MockElement('svg');
  toast.appendChild(toastSvg);
  const toastErr = register('toastErrorIcon', 'svg', { classes: ['hidden'] });
  toast.appendChild(toastErr);
  const toastMsg = register('toastMessage', 'span');
  toast.appendChild(toastMsg);
  const toastUndo = register('toastUndoBtn', 'button');
  toastUndo.hidden = true;
  toast.appendChild(toastUndo);

  register('navCredentialsBtn', 'button');
  register('credBadgeDot', 'span');
  register('credStatusSub', 'p');
  register('credHealthBanner', 'div');
  register('credHealthText', 'span');
  register('copyAppIdBtn', 'button');
  register('toggleSecretBtn', 'button');
  register('eyeIconShow', 'svg');
  register('eyeIconHide', 'svg', { classes: ['hidden'] });
  register('goToRulesBtn', 'button');

  const credPanel = register('credentialsPanel', 'section');
  credPanel.hidden = true;
  register('rulesPanel', 'section');
  register('saveStatusPill', 'span');
  register('saveStatusText', 'span');
  register('saveShortcutHint', 'span');

  register('sidebarRuleCount', 'span');
  register('ruleSearchInput', 'input');
  register('ruleSearchClearBtn', 'button', { classes: ['hidden'] });
  register('ruleNavList', 'div');
  const ruleNavEmpty = register('ruleNavEmpty', 'div', { classes: ['hidden'] });
  ruleNavEmpty.hidden = true;
  register('rulesCountBadge', 'span');
  register('fieldsCountBadge', 'span');
  register('viewModeFocus', 'button', { classes: ['is-active'] });
  register('viewModeAll', 'button');
  const rulesEmptyState = register('rulesEmptyState', 'div');
  rulesEmptyState.hidden = true;

  register('exportConfigBtn', 'button');
  register('importConfigBtn', 'button');
  const exportModal = register('exportModal', 'div');
  exportModal.hidden = true;
  const importModal = register('importModal', 'div');
  importModal.hidden = true;
  register('importFileInput', 'input');
  register('includeCredentials', 'input');
  register('exportCredentialRow', 'label');
  register('exportCredentialDesc', 'span');
  register('exportSummary', 'p');
  register('exportFilenameHint', 'p');
  register('importMeta', 'p');
  register('importWarnings', 'div');
  register('confirmExportBtn', 'button');
  register('confirmAppendBtn', 'button');
  register('confirmReplaceBtn', 'button');

  const document = {
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new MockElement(tag),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    querySelector: (sel) => root.querySelector(sel),
    addEventListener: (name, fn) => root.addEventListener(name, fn)
  };

  let savedStore = null;
  const keys = {
    FEISHU_APP_ID: 'FEISHU_APP_ID',
    FEISHU_APP_SECRET: 'FEISHU_APP_SECRET',
    FEISHU_DB_URL: 'FEISHU_DB_URL',
    SCRAPING_RULES: 'SCRAPING_RULES',
    TEMP_REGION_OVERRIDES: 'TEMP_REGION_OVERRIDES'
  };

  const context = vm.createContext({
    self: {},
    console,
    URL,
    StorageKeys: keys,
    document,
    setTimeout: (fn) => { fn._scheduled = true; return 1; },
    clearTimeout() {},
    chrome: {
      runtime: {
        id: 'ext-id',
        onMessage: { addListener() {} },
        getManifest: () => ({ version: '1.4.0' })
      },
      tabs: { query: async () => [] }
    },
    getStorageData: async () => ({
      FEISHU_APP_ID: 'cli_test_123456',
      FEISHU_APP_SECRET: 'sec_secret',
      SCRAPING_RULES: [
        {
          name: '达人主页',
          url: 'xingtu.cn',
          fields: [
            { name: '昵称', selector: '.nick', type: 'text' },
            { name: '粉丝数', selector: '.fans', type: 'text', removeText: ['粉丝'] }
          ]
        },
        {
          name: '商业能力',
          url: 'xiaohongshu.com',
          tabSelector: '#biz-tab',
          fields: [{ name: '报价', selector: '.price', type: 'text' }]
        }
      ],
      ...initialData
    }),
    setStorageData: async (updates) => { savedStore = updates; }
  });

  vm.runInContext(fs.readFileSync(path.join(rootDir, 'shared/config-io.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'options/options.js'), 'utf8'), context);

  return {
    init: () => root.dispatch('DOMContentLoaded'),
    el: (id) => byId.get(id),
    root,
    saved: () => savedStore,
    pressCtrlS: () => root.dispatch('keydown', { ctrlKey: true, key: 's' })
  };
}

test('options.html keeps batch-server fixture injection point and required CSS links', () => {
  assert.match(htmlSource, /<link rel="stylesheet" href="\.\.\/dist\/tailwind\.css">/);
  assert.match(htmlSource, /<link rel="stylesheet" href="options\.css">/);
  assert.match(htmlSource, /<script src="\.\.\/shared\/storage\.js"><\/script>/);
  assert.equal(fs.existsSync(path.join(rootDir, 'options/options.css')), true);
  assert.equal(fs.existsSync(path.join(rootDir, 'dist/tailwind.css')), true);
});

test('focus mode, sidebar navigation, search filtering and view switching work cleanly', async () => {
  const ui = createOptionsHarness();
  await ui.init();

  const rules = ui.el('rulesContainer').querySelectorAll('.rule-block');
  assert.equal(rules.length, 2);
  // 默认专注模式：第一条可见，第二条隐藏
  assert.equal(rules[0].classList.contains('is-hidden-by-mode'), false);
  assert.equal(rules[1].classList.contains('is-hidden-by-mode'), true);
  assert.equal(ui.el('rulesCountBadge').textContent, '2 条规则');
  assert.equal(ui.el('fieldsCountBadge').textContent, '3 个字段');

  // 有 tabSelector 的第二条规则自动展开高级面板
  assert.equal(rules[0].querySelector('.rule-advanced-body').classList.contains('is-open'), false);
  assert.equal(rules[1].querySelector('.rule-advanced-body').classList.contains('is-open'), true);

  // 点击左侧导航第二条规则，切换到第二条
  const navItems = ui.el('ruleNavList').querySelectorAll('.rule-nav-item');
  assert.equal(navItems.length, 2);
  await navItems[1].click();
  assert.equal(rules[0].classList.contains('is-hidden-by-mode'), true);
  assert.equal(rules[1].classList.contains('is-hidden-by-mode'), false);

  // 切换到「全部展开」模式，所有规则都可见
  await ui.el('viewModeAll').click();
  assert.equal(rules[0].classList.contains('is-hidden-by-mode'), false);
  assert.equal(rules[1].classList.contains('is-hidden-by-mode'), false);

  // 搜索过滤按字段名与域名生效
  ui.el('ruleSearchInput').value = '报价';
  await ui.el('ruleSearchInput').dispatch('input');
  assert.equal(ui.el('ruleNavList').querySelectorAll('.rule-nav-item').length, 1);
  assert.equal(rules[0].classList.contains('is-hidden-by-mode'), true);
  assert.equal(rules[1].classList.contains('is-hidden-by-mode'), false);
});

test('credentials view toggle, secret visibility toggle, dirty tracking and Ctrl+S save', async () => {
  const ui = createOptionsHarness();
  await ui.init();

  assert.equal(ui.el('saveStatusText').textContent, '已同步');
  assert.match(ui.el('credStatusSub').textContent, /已就绪/);

  // 切换到凭证配置面板
  await ui.el('navCredentialsBtn').click();
  assert.equal(ui.el('credentialsPanel').hidden, false);
  assert.equal(ui.el('rulesPanel').hidden, true);

  // 密钥显示/隐藏切换
  assert.equal(ui.el('feishuAppSecret').type, 'password');
  await ui.el('toggleSecretBtn').click();
  assert.equal(ui.el('feishuAppSecret').type, 'text');
  await ui.el('toggleSecretBtn').click();
  assert.equal(ui.el('feishuAppSecret').type, 'password');

  // 修改触发未保存状态，Ctrl+S 保存后恢复已同步
  ui.el('feishuAppId').value = 'cli_updated_999';
  await ui.el('feishuAppId').dispatch('input');
  assert.equal(ui.el('saveStatusText').textContent, '有未保存修改');
  assert.equal(ui.el('saveStatusPill').classList.contains('is-dirty'), true);

  await ui.pressCtrlS();
  assert.equal(ui.saved().FEISHU_APP_ID, 'cli_updated_999');
  assert.equal(ui.el('saveStatusText').textContent, '已同步');
});

test('field duplication, reordering and rule/field delete undo restore data cleanly', async () => {
  const ui = createOptionsHarness();
  await ui.init();

  const firstRule = ui.el('rulesContainer').querySelectorAll('.rule-block')[0];
  const fieldsContainer = firstRule.querySelector('.fields-container');
  assert.equal(fieldsContainer.querySelectorAll('.field-item').length, 2);

  // 复制第一个字段并核对序标 01/02/03 及类型语义色标切换
  const firstField = fieldsContainer.querySelectorAll('.field-item')[0];
  assert.equal(firstField.querySelector('.field-index-label').textContent, '01');
  assert.equal(firstField.dataset.fieldKind, 'text');
  firstField.querySelector('.field-type').value = 'current_url';
  await firstField.querySelector('.field-type').dispatch('change');
  assert.equal(firstField.dataset.fieldKind, 'url');
  firstField.querySelector('.field-type').value = 'text';
  await firstField.querySelector('.field-type').dispatch('change');

  await firstField.querySelector('.duplicate-field-btn').click();
  const afterDup = fieldsContainer.querySelectorAll('.field-item');
  assert.equal(afterDup.length, 3);
  assert.equal(afterDup[1].querySelector('.field-name').value, '昵称 (副本)');
  assert.equal(afterDup[2].querySelector('.field-index-label').textContent, '03');

  // 下移第一个字段
  await afterDup[0].querySelector('.move-field-down-btn').click();
  const afterMove = fieldsContainer.querySelectorAll('.field-item');
  assert.equal(afterMove[0].querySelector('.field-name').value, '昵称 (副本)');
  assert.equal(afterMove[1].querySelector('.field-name').value, '昵称');

  // 删除字段并点击 Toast 撤销恢复
  await afterMove[0].querySelector('.delete-field-btn').click();
  assert.equal(fieldsContainer.querySelectorAll('.field-item').length, 2);
  assert.equal(ui.el('toastUndoBtn').hidden, false);
  await ui.el('toastUndoBtn').click();
  assert.equal(fieldsContainer.querySelectorAll('.field-item').length, 3);
  assert.equal(fieldsContainer.querySelectorAll('.field-item')[0].querySelector('.field-name').value, '昵称 (副本)');

  // 删除第一条规则并点击撤销恢复
  await firstRule.querySelector('.delete-rule-btn').click();
  assert.equal(ui.el('rulesContainer').querySelectorAll('.rule-block').length, 1);
  await ui.el('toastUndoBtn').click();
  assert.equal(ui.el('rulesContainer').querySelectorAll('.rule-block').length, 2);
});
