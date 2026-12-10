// options.js

document.addEventListener('DOMContentLoaded', async () => {
  // 核心配置与动作元素
  const appIdEl = document.getElementById('feishuAppId');
  const appSecretEl = document.getElementById('feishuAppSecret');
  const saveGlobalBtn = document.getElementById('saveGlobalBtn');
  const addRuleBtn = document.getElementById('addRuleBtn');
  const rulesContainer = document.getElementById('rulesContainer');
  const ruleTemplate = document.getElementById('ruleTemplate');
  const fieldTemplate = document.getElementById('fieldTemplate');
  const toast = document.getElementById('toast');
  const toastMessage = document.getElementById('toastMessage');
  const toastErrorIcon = document.getElementById('toastErrorIcon');
  const toastUndoBtn = document.getElementById('toastUndoBtn');
  let toastTimer;
  let undoAction = null;

  // 工作台导航与状态元素
  const navCredentialsBtn = document.getElementById('navCredentialsBtn');
  const credBadgeDot = document.getElementById('credBadgeDot');
  const credStatusSub = document.getElementById('credStatusSub');
  const credHealthBanner = document.getElementById('credHealthBanner');
  const credHealthText = document.getElementById('credHealthText');
  const copyAppIdBtn = document.getElementById('copyAppIdBtn');
  const toggleSecretBtn = document.getElementById('toggleSecretBtn');
  const eyeIconShow = document.getElementById('eyeIconShow');
  const eyeIconHide = document.getElementById('eyeIconHide');
  const goToRulesBtn = document.getElementById('goToRulesBtn');

  const credentialsPanel = document.getElementById('credentialsPanel');
  const rulesPanel = document.getElementById('rulesPanel');
  const saveStatusPill = document.getElementById('saveStatusPill');
  const saveStatusText = document.getElementById('saveStatusText');
  const saveShortcutHint = document.getElementById('saveShortcutHint');

  const sidebarRuleCount = document.getElementById('sidebarRuleCount');
  const ruleSearchInput = document.getElementById('ruleSearchInput');
  const ruleSearchClearBtn = document.getElementById('ruleSearchClearBtn');
  const ruleNavList = document.getElementById('ruleNavList');
  const ruleNavEmpty = document.getElementById('ruleNavEmpty');
  const rulesCountBadge = document.getElementById('rulesCountBadge');
  const fieldsCountBadge = document.getElementById('fieldsCountBadge');
  const viewModeFocusBtn = document.getElementById('viewModeFocus');
  const viewModeAllBtn = document.getElementById('viewModeAll');
  const rulesEmptyState = document.getElementById('rulesEmptyState');
  const emptyAddRuleBtn = document.getElementById('emptyAddRuleBtn');

  // 导入导出相关元素
  const exportConfigBtn = document.getElementById('exportConfigBtn');
  const importConfigBtn = document.getElementById('importConfigBtn');
  const exportModal = document.getElementById('exportModal');
  const importModal = document.getElementById('importModal');
  const importFileInput = document.getElementById('importFileInput');
  const includeCredentialsEl = document.getElementById('includeCredentials');
  const exportCredentialRow = document.getElementById('exportCredentialRow');
  const exportCredentialDesc = document.getElementById('exportCredentialDesc');
  const exportSummaryEl = document.getElementById('exportSummary');
  const exportFilenameHintEl = document.getElementById('exportFilenameHint');
  const importMetaEl = document.getElementById('importMeta');
  const importWarningsEl = document.getElementById('importWarnings');
  const confirmExportBtn = document.getElementById('confirmExportBtn');
  const confirmAppendBtn = document.getElementById('confirmAppendBtn');
  const confirmReplaceBtn = document.getElementById('confirmReplaceBtn');

  let pendingImport = null; // 已校验通过、等待用户选择合并策略的导入结果
  let activePickerInput = null; // 正在等待元素拾取结果的选择器输入框
  let activeRegionTarget = null; // 正在等待区域框选结果的字段上下文
  let incompleteScreenshotCount = 0; // 本次保存中被丢弃的未框选截图字段数
  let incompleteAttrCount = 0; // 本次保存中被丢弃的缺属性名的属性提取字段数

  let activeSection = 'rules'; // 'rules' | 'credentials'
  let viewMode = 'focus'; // 'focus' | 'all'
  let activeRuleBlock = null;
  let searchQuery = '';
  let isDirty = false;
  let isRestoring = false;

  // 跨平台快捷键徽标提示
  if (saveShortcutHint && typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || '')) {
    saveShortcutHint.textContent = '⌘ S';
  }

  // 安全调用 DOM 属性方法（兼容极简测试 DOM mock）
  const setAttr = (el, name, val) => {
    if (el && typeof el.setAttribute === 'function') el.setAttribute(name, val);
  };
  const setStyle = (el, prop, val) => {
    if (el && el.style) el.style[prop] = val;
  };
  const safeFocus = (el) => {
    if (el && typeof el.focus === 'function') el.focus();
  };
  const safeRemove = (el) => {
    if (el && typeof el.remove === 'function') el.remove();
  };

  // 为不同域名/规则生成克制优雅的莫兰迪/中台低饱和色调
  const AVATAR_PALETTES = [
    { bg: '#f1f5f9', fg: '#334155' },
    { bg: '#eef2ff', fg: '#4338ca' },
    { bg: '#ecfdf5', fg: '#047857' },
    { bg: '#fffbeb', fg: '#b45309' },
    { bg: '#f5f3ff', fg: '#6d28d9' },
    { bg: '#f0f9ff', fg: '#0369a1' }
  ];
  function pickAvatarPalette(seedText) {
    const str = seedText || 'R';
    let hash = 0;
    for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    return AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
  }
  function getRuleBlocks() {
    if (!rulesContainer || typeof rulesContainer.querySelectorAll !== 'function') return [];
    const list = Array.from(rulesContainer.querySelectorAll('.rule-block'));
    if (list.length > 0) return list;
    return Array.isArray(rulesContainer.children) ? rulesContainer.children.filter(Boolean) : [];
  }

  function setDirty(dirty) {
    isDirty = !!dirty;
    if (saveStatusPill) saveStatusPill.classList.toggle('is-dirty', isDirty);
    if (saveGlobalBtn) saveGlobalBtn.classList.toggle('is-dirty', isDirty);
    if (saveStatusText) saveStatusText.textContent = isDirty ? '有未保存修改' : '已同步';
  }

  function markDirty() {
    if (!isRestoring) setDirty(true);
  }

  function syncCredentialStatus() {
    const id = (appIdEl.value || '').trim();
    const secret = (appSecretEl.value || '').trim();
    const ready = !!(id && secret);

    if (credBadgeDot) {
      credBadgeDot.classList.toggle('bg-emerald-500', ready);
      credBadgeDot.classList.toggle('bg-amber-500', !ready);
    }
    if (credStatusSub) {
      if (ready) {
        const masked = id.length > 8 ? `${id.slice(0, 7)}***` : id;
        credStatusSub.textContent = `已就绪 · ${masked}`;
      } else if (id || secret) {
        credStatusSub.textContent = id ? '缺少 App Secret' : '缺少 App ID';
      } else {
        credStatusSub.textContent = '待配置 App ID / Secret';
      }
    }
    if (credHealthBanner && credHealthText) {
      credHealthBanner.classList.toggle('bg-emerald-50', ready);
      credHealthBanner.classList.toggle('border-emerald-200/80', ready);
      credHealthBanner.classList.toggle('text-emerald-800', ready);
      credHealthBanner.classList.toggle('bg-amber-50', !ready);
      credHealthBanner.classList.toggle('border-amber-200/80', !ready);
      credHealthBanner.classList.toggle('text-amber-800', !ready);
      credHealthText.textContent = ready
        ? '飞书应用凭证已配置完整，可正常使用弹窗提取与写入功能。'
        : '请完善 App ID 与 App Secret，以便在弹窗一键推送数据到飞书表格。';
    }
  }

  function switchSection(section) {
    activeSection = section === 'credentials' ? 'credentials' : 'rules';
    if (credentialsPanel) credentialsPanel.hidden = activeSection !== 'credentials';
    if (rulesPanel) rulesPanel.hidden = activeSection !== 'rules';
    if (navCredentialsBtn) navCredentialsBtn.classList.toggle('is-active', activeSection === 'credentials');
    syncRuleNavSelection();
  }

  function setViewMode(mode) {
    viewMode = mode === 'all' ? 'all' : 'focus';
    if (viewModeFocusBtn) {
      viewModeFocusBtn.classList.toggle('is-active', viewMode === 'focus');
      setAttr(viewModeFocusBtn, 'aria-selected', String(viewMode === 'focus'));
    }
    if (viewModeAllBtn) {
      viewModeAllBtn.classList.toggle('is-active', viewMode === 'all');
      setAttr(viewModeAllBtn, 'aria-selected', String(viewMode === 'all'));
    }
    applyRuleVisibility();
  }

  function ruleMatchesSearch(ruleBlock, query) {
    if (!query) return true;
    const q = query.toLowerCase();
    const name = (ruleBlock.querySelector('.rule-name').value || '').toLowerCase();
    const url = (ruleBlock.querySelector('.rule-url').value || '').toLowerCase();
    if (name.includes(q) || url.includes(q)) return true;
    const fields = typeof ruleBlock.querySelectorAll === 'function'
      ? Array.from(ruleBlock.querySelectorAll('.field-name'))
      : [];
    return fields.some(input => (input.value || '').toLowerCase().includes(q));
  }

  function applyRuleVisibility() {
    const blocks = getRuleBlocks();
    if (rulesEmptyState) rulesEmptyState.hidden = blocks.length > 0;
    if (!activeRuleBlock || !blocks.includes(activeRuleBlock)) {
      activeRuleBlock = blocks[0] || null;
    }

    blocks.forEach((block) => {
      const hiddenByMode = viewMode === 'focus'
        ? block !== activeRuleBlock
        : !ruleMatchesSearch(block, searchQuery);
      block.classList.toggle('is-hidden-by-mode', hiddenByMode);
    });
  }

  function syncRuleNavSelection() {
    if (!ruleNavList || typeof ruleNavList.querySelectorAll !== 'function') return;
    const items = Array.from(ruleNavList.querySelectorAll('.rule-nav-item'));
    const blocks = getRuleBlocks();
    items.forEach((item, idx) => {
      const isSelected = activeSection === 'rules' && blocks[idx] === activeRuleBlock;
      item.classList.toggle('is-active', isSelected);
    });
  }

  function syncWorkspaceStats() {
    const blocks = getRuleBlocks();
    const totalFields = blocks.reduce((sum, b) => {
      const fields = typeof b.querySelectorAll === 'function' ? b.querySelectorAll('.field-item').length : 0;
      return sum + fields;
    }, 0);

    if (sidebarRuleCount) sidebarRuleCount.textContent = String(blocks.length);
    if (rulesCountBadge) rulesCountBadge.textContent = `${blocks.length} 条规则`;
    if (fieldsCountBadge) fieldsCountBadge.textContent = `${totalFields} 个字段`;
  }

  function renderRuleNav() {
    syncWorkspaceStats();
    applyRuleVisibility();
    if (!ruleNavList) return;

    const blocks = getRuleBlocks();
    ruleNavList.textContent = '';
    let visibleCount = 0;

    blocks.forEach((block, index) => {
      if (!ruleMatchesSearch(block, searchQuery)) return;
      visibleCount++;

      const name = (block.querySelector('.rule-name').value || '').trim() || '新规则';
      const url = (block.querySelector('.rule-url').value || '').trim();
      const fieldCount = typeof block.querySelectorAll === 'function'
        ? block.querySelectorAll('.field-item').length
        : 0;
      const palette = pickAvatarPalette(url || name);

      const item = document.createElement('div');
      item.className = 'rule-nav-item';
      if (activeSection === 'rules' && block === activeRuleBlock) {
        item.classList.add('is-active');
      }
      setStyle(item, 'animationDelay', `${Math.min(index * 24, 140)}ms`);

      const avatar = document.createElement('span');
      avatar.className = 'rule-nav-avatar';
      avatar.textContent = (url || name).replace(/^https?:\/\//, '').charAt(0).toUpperCase() || 'R';
      setStyle(avatar, 'backgroundColor', palette.bg);
      setStyle(avatar, 'color', palette.fg);

      const main = document.createElement('div');
      main.className = 'min-w-0 flex-1';

      const titleEl = document.createElement('div');
      titleEl.className = 'text-xs font-semibold text-slate-800 truncate';
      titleEl.textContent = name;

      const metaEl = document.createElement('div');
      metaEl.className = 'flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-400 truncate';
      metaEl.textContent = url ? `${url} · ${fieldCount} 字段` : `未填域名 · ${fieldCount} 字段`;

      main.appendChild(titleEl);
      main.appendChild(metaEl);

      const actions = document.createElement('div');
      actions.className = 'rule-nav-actions';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'mini-icon-btn';
      upBtn.title = '上移规则';
      upBtn.disabled = index === 0;
      upBtn.innerHTML = '<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M5 15l7-7 7 7"></path></svg>';
      upBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        moveRuleBlock(block, -1);
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'mini-icon-btn';
      downBtn.title = '下移规则';
      downBtn.disabled = index === blocks.length - 1;
      downBtn.innerHTML = '<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M19 9l-7 7-7-7"></path></svg>';
      downBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        moveRuleBlock(block, 1);
      });

      actions.appendChild(upBtn);
      actions.appendChild(downBtn);

      item.appendChild(avatar);
      item.appendChild(main);
      item.appendChild(actions);

      item.addEventListener('click', () => {
        selectRuleBlock(block, { scroll: true });
      });

      ruleNavList.appendChild(item);
    });

    if (ruleNavEmpty) {
      ruleNavEmpty.hidden = visibleCount > 0 || blocks.length === 0;
      ruleNavEmpty.classList.toggle('hidden', !(blocks.length > 0 && visibleCount === 0));
    }
  }

  function selectRuleBlock(block, { scroll = false } = {}) {
    activeRuleBlock = block;
    switchSection('rules');
    applyRuleVisibility();
    syncRuleNavSelection();

    if (block && viewMode === 'all' && scroll && typeof block.scrollIntoView === 'function') {
      block.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function moveRuleBlock(ruleBlock, direction) {
    const blocks = getRuleBlocks();
    const index = blocks.indexOf(ruleBlock);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= blocks.length) return;

    const reference = blocks[targetIndex];
    if (typeof rulesContainer.insertBefore === 'function') {
      if (direction < 0) {
        rulesContainer.insertBefore(ruleBlock, reference);
      } else {
        rulesContainer.insertBefore(ruleBlock, reference.nextElementSibling || null);
      }
    }
    markDirty();
    renderRuleNav();
    syncAllRuleOrderButtons();
  }

  function syncAllRuleOrderButtons() {
    const blocks = getRuleBlocks();
    blocks.forEach((block, idx) => {
      const upBtn = block.querySelector('.move-rule-up-btn');
      const downBtn = block.querySelector('.move-rule-down-btn');
      if (upBtn) upBtn.disabled = idx === 0;
      if (downBtn) downBtn.disabled = idx === blocks.length - 1;
    });
  }

  function syncFieldOrderButtons(fieldsContainer) {
    if (!fieldsContainer || typeof fieldsContainer.querySelectorAll !== 'function') return;
    const items = Array.from(fieldsContainer.querySelectorAll('.field-item'));
    items.forEach((item, idx) => {
      const upBtn = item.querySelector('.move-field-up-btn');
      const downBtn = item.querySelector('.move-field-down-btn');
      const indexLabel = item.querySelector('.field-index-label');
      if (upBtn) upBtn.disabled = idx === 0;
      if (downBtn) downBtn.disabled = idx === items.length - 1;
      if (indexLabel) indexLabel.textContent = String(idx + 1).padStart(2, '0');
    });
  }

  // 读取现有配置
  let data;
  try {
    data = await getStorageData([
      StorageKeys.FEISHU_APP_ID,
      StorageKeys.FEISHU_APP_SECRET,
      StorageKeys.FEISHU_DB_URL,
      StorageKeys.SCRAPING_RULES
    ]);
  } catch (e) {
    showToast('读取配置失败：' + e.message, true);
    return;
  }

  isRestoring = true;
  if (data[StorageKeys.FEISHU_APP_ID]) appIdEl.value = data[StorageKeys.FEISHU_APP_ID];
  if (data[StorageKeys.FEISHU_APP_SECRET]) appSecretEl.value = data[StorageKeys.FEISHU_APP_SECRET];
  syncCredentialStatus();

  const rules = data[StorageKeys.SCRAPING_RULES] || [];
  renderRules(rules);
  isRestoring = false;
  setDirty(false);

  // 凭证面板与导航交互
  if (navCredentialsBtn) {
    navCredentialsBtn.addEventListener('click', () => switchSection('credentials'));
  }
  if (goToRulesBtn) {
    goToRulesBtn.addEventListener('click', () => switchSection('rules'));
  }
  if (appIdEl) {
    appIdEl.addEventListener('input', () => {
      syncCredentialStatus();
      markDirty();
    });
  }
  if (appSecretEl) {
    appSecretEl.addEventListener('input', () => {
      syncCredentialStatus();
      markDirty();
    });
  }
  if (toggleSecretBtn) {
    toggleSecretBtn.addEventListener('click', () => {
      const nextIsText = appSecretEl.type === 'password';
      appSecretEl.type = nextIsText ? 'text' : 'password';
      if (eyeIconShow) eyeIconShow.classList.toggle('hidden', nextIsText);
      if (eyeIconHide) eyeIconHide.classList.toggle('hidden', !nextIsText);
    });
  }
  if (copyAppIdBtn) {
    copyAppIdBtn.addEventListener('click', async () => {
      const val = (appIdEl.value || '').trim();
      if (!val) {
        showToast('App ID 为空，暂无可复制内容', true);
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(val);
          showToast('已复制 App ID');
          return;
        } catch (_e) { /* 降级提示 */ }
      }
      showToast('当前环境不支持自动复制，请手动选择复制', true);
    });
  }

  // 视图模式切换 & 搜索
  if (viewModeFocusBtn) viewModeFocusBtn.addEventListener('click', () => setViewMode('focus'));
  if (viewModeAllBtn) viewModeAllBtn.addEventListener('click', () => setViewMode('all'));

  if (ruleSearchInput) {
    ruleSearchInput.addEventListener('input', () => {
      searchQuery = ruleSearchInput.value.trim();
      if (ruleSearchClearBtn) ruleSearchClearBtn.classList.toggle('hidden', !searchQuery);
      renderRuleNav();
    });
  }
  if (ruleSearchClearBtn) {
    ruleSearchClearBtn.addEventListener('click', () => {
      ruleSearchInput.value = '';
      searchQuery = '';
      ruleSearchClearBtn.classList.add('hidden');
      renderRuleNav();
      safeFocus(ruleSearchInput);
    });
  }

  // Handle Save
  saveGlobalBtn.addEventListener('click', async () => {
    incompleteScreenshotCount = 0;
    incompleteAttrCount = 0;
    const rulesToSave = collectRulesFromUI();
    const matchError = rulesToSave.map(validateRuleMatchField).find(Boolean);
    if (matchError) {
      showToast(matchError, true);
      return;
    }

    try {
      await setStorageData({
        [StorageKeys.FEISHU_APP_ID]: appIdEl.value.trim(),
        [StorageKeys.FEISHU_APP_SECRET]: appSecretEl.value.trim(),
        [StorageKeys.SCRAPING_RULES]: rulesToSave,
        // 规则一旦重新保存，弹窗侧的临时区域覆盖即失效，避免与最新配置冲突
        [StorageKeys.TEMP_REGION_OVERRIDES]: {}
      });
    } catch (e) {
      showToast('保存失败：' + e.message, true);
      return;
    }

    setDirty(false);
    syncCredentialStatus();

    if (incompleteScreenshotCount > 0) {
      showToast(`已保存，但有 ${incompleteScreenshotCount} 个截图字段未框选区域，暂不会执行`);
    } else if (incompleteAttrCount > 0) {
      showToast(`已保存，但有 ${incompleteAttrCount} 个属性字段缺少属性名或选择器，暂不会执行`);
    } else {
      showToast('配置与规则已成功保存！');
    }
  });

  // Handle Add Rule
  function handleCreateRule() {
    if (searchQuery && ruleSearchInput) {
      ruleSearchInput.value = '';
      searchQuery = '';
      if (ruleSearchClearBtn) ruleSearchClearBtn.classList.add('hidden');
    }
    const block = addRuleToUI({}, { activate: true });
    markDirty();
    if (block) {
      const nameInput = block.querySelector('.rule-name');
      safeFocus(nameInput);
    }
  }
  addRuleBtn.addEventListener('click', handleCreateRule);
  if (emptyAddRuleBtn) emptyAddRuleBtn.addEventListener('click', handleCreateRule);

  // Ctrl+S / Cmd+S 快捷保存 & 离开提醒
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 's') {
        e.preventDefault();
        if (saveGlobalBtn && typeof saveGlobalBtn.click === 'function') {
          saveGlobalBtn.click();
        }
      }
    });
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', (e) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = '';
    });
  }

  // ==== 规则容器渲染 ====
  function renderRules(ruleList) {
    rulesContainer.textContent = '';
    activeRuleBlock = null;
    const list = Array.isArray(ruleList) ? ruleList : [];
    if (list.length === 0) {
      // 无规则时留一个空块，避免页面空白无从下手
      addRuleToUI({}, { activate: true });
      return;
    }
    list.forEach((r, idx) => addRuleToUI(r, { activate: idx === 0 }));
  }

  // ==== 从当前表单收集规则（导出与保存共用） ====
  function collectRulesFromUI() {
    const collected = [];
    document.querySelectorAll('.rule-block').forEach(ruleBlock => {
      const data = getRuleDataFromElement(ruleBlock);
      if (data.url || data.fields.length > 0) {
        collected.push({
          name: data.name || '未命名规则',
          url: data.url,
          tabSelector: data.tabSelector,
          preSelector: data.preSelector,
          preType: data.preType,
          matchField: data.matchField,
          fields: data.fields
        });
      }
    });
    return collected;
  }

  /** 读取字段清洗面板里的剔除文案：已确认的标签 + 还没按 Enter 的输入 */
  function collectRemoveText(panel) {
    const values = Array.from(panel.querySelectorAll('.clean-chip'))
      .map(chip => (chip.dataset.value || '').trim())
      .filter(Boolean);
    const pendingInput = panel.querySelector('.clean-input');
    const pending = pendingInput ? pendingInput.value.trim() : '';
    if (pending) values.push(pending);
    return Array.from(new Set(values)).slice(0, 10);
  }

  function getRuleDataFromElement(ruleBlock) {
    const name = ruleBlock.querySelector('.rule-name').value.trim();
    const url = ruleBlock.querySelector('.rule-url').value.trim();
    const tabSelector = ruleBlock.querySelector('.rule-tab-selector').value.trim();
    const preSelector = ruleBlock.querySelector('.rule-pre-selector').value.trim();
    const preType = ruleBlock.querySelector('.rule-pre-type').value;
    const matchField = ruleBlock.querySelector('.rule-match-field').value.trim();

    const fields = [];
    ruleBlock.querySelectorAll('.field-item').forEach(fieldItem => {
      const fieldName = fieldItem.querySelector('.field-name').value.trim();
      const type = fieldItem.querySelector('.field-type').value;
      const selector = fieldItem.querySelector('.field-selector').value.trim();
      const regionInput = fieldItem.querySelector('.field-region');
      const attrInput = fieldItem.querySelector('.field-attr');
      const attr = attrInput ? attrInput.value.trim() : '';
      const cleanPanel = fieldItem.querySelector('.field-clean-panel');
      const removeText = cleanPanel ? collectRemoveText(cleanPanel) : [];

      if (type === 'screenshot' || type === 'module_screenshot') {
        const region = parseRegionValue(regionInput ? regionInput.value : '');
        if (fieldName && region && (region.mode === 'module') === (type === 'module_screenshot')) {
          // 截图字段不使用 CSS 选择器，区域配置单独保存
          fields.push({ name: fieldName, selector: '', type: 'screenshot', region });
        } else if (fieldName) {
          incompleteScreenshotCount++;
        }
        return;
      }

      // 属性提取：选择器与属性名缺一不可，缺了就不落库，交由保存后的提示暴露
      if (type === 'attr') {
        if (fieldName && selector && attr) {
          fields.push({ name: fieldName, selector, type, attr, ...(removeText.length ? { removeText } : {}) });
        } else if (fieldName) {
          incompleteAttrCount++;
        }
        return;
      }

      if (fieldName && (selector || type === 'current_url')) {
        fields.push({ name: fieldName, selector, type, ...(removeText.length ? { removeText } : {}) });
      }
    });
    return { name, url, tabSelector, preSelector, preType, matchField, fields };
  }

  function parseRegionValue(raw) {
    if (!raw) return null;
    try {
      const region = JSON.parse(raw);
      if (!region || !region.width || !region.height) return null;
      return region;
    } catch (e) {
      return null;
    }
  }

  function describeRegion(region) {
    if (!region) return '';
    if (region.mode === 'module') return region.modules.map(m => m.title).join(' + ');
    return `已框选 ${Math.round(region.width)} × ${Math.round(region.height)}`;
  }

  function addRuleToUI(ruleData, { activate = true, insertBeforeEl = null } = {}) {
    const clone = ruleTemplate.content.cloneNode(true);
    const ruleBlock = clone.querySelector('.rule-block');
    const nameInput = clone.querySelector('.rule-name');
    const urlInput = clone.querySelector('.rule-url');
    const tabSelectorInput = clone.querySelector('.rule-tab-selector');
    const preSelectorInput = clone.querySelector('.rule-pre-selector');
    const preTypeSelect = clone.querySelector('.rule-pre-type');
    const matchFieldInput = clone.querySelector('.rule-match-field');
    const addFieldBtn = clone.querySelector('.add-field-btn');
    const fieldsContainer = clone.querySelector('.fields-container');
    const delRuleBtn = clone.querySelector('.delete-rule-btn');
    const pickPreBtn = clone.querySelector('.pick-pre-btn');
    const pickTabBtn = clone.querySelector('.pick-tab-btn');

    // Header & 控制元素
    const headerTitle = clone.querySelector('.rule-header-title');
    const ruleHeader = clone.querySelector('.rule-header');
    const ruleContent = clone.querySelector('.rule-content');
    const toggleIcon = clone.querySelector('.toggle-icon');
    const copyRuleBtn = clone.querySelector('.copy-rule-btn');
    const moveUpBtn = clone.querySelector('.move-rule-up-btn');
    const moveDownBtn = clone.querySelector('.move-rule-down-btn');
    const ruleAvatar = clone.querySelector('.rule-avatar');
    const ruleUrlBadge = clone.querySelector('.rule-url-badge');
    const ruleFieldBadge = clone.querySelector('.rule-field-badge');

    // 高级动作抽屉
    const advToggleBtn = clone.querySelector('.rule-advanced-toggle');
    const advBody = clone.querySelector('.rule-advanced-body');
    const advBadge = clone.querySelector('.rule-advanced-badge');

    pickPreBtn.addEventListener('click', () => {
      startPicking(preSelectorInput, urlInput.value.trim());
    });
    pickTabBtn.addEventListener('click', () => {
      startPicking(tabSelectorInput, urlInput.value.trim());
    });
    tabSelectorInput.value = ruleData.tabSelector || '';

    if (ruleData.name) nameInput.value = ruleData.name;
    if (ruleData.url) urlInput.value = ruleData.url;
    if (ruleData.preSelector) preSelectorInput.value = ruleData.preSelector;
    if (ruleData.preType) preTypeSelect.value = ruleData.preType;
    matchFieldInput.value = ruleData.matchField || '';

    const syncAdvancedBadge = () => {
      const hasTab = !!tabSelectorInput.value.trim();
      const hasPre = !!(preSelectorInput.value.trim() || preTypeSelect.value);
      const count = (hasTab ? 1 : 0) + (hasPre ? 1 : 0);
      if (advBadge) {
        advBadge.classList.toggle('hidden', count === 0);
        const parts = [];
        if (hasTab) parts.push('页签');
        if (hasPre) parts.push('预交互');
        advBadge.textContent = count ? `已配 ${parts.join('+')}` : '已配置';
      }
      return count > 0;
    };

    const setAdvancedOpen = (open) => {
      if (advBody) advBody.classList.toggle('is-open', open);
      setAttr(advToggleBtn, 'aria-expanded', String(open));
    };

    if (advToggleBtn && advBody) {
      const hasAdvanced = syncAdvancedBadge();
      setAdvancedOpen(hasAdvanced);
      advToggleBtn.addEventListener('click', () => {
        const nextOpen = !advBody.classList.contains('is-open');
        setAdvancedOpen(nextOpen);
      });
    }

    const syncRuleFieldBadge = () => {
      if (!ruleFieldBadge || !fieldsContainer) return;
      const count = typeof fieldsContainer.querySelectorAll === 'function'
        ? fieldsContainer.querySelectorAll('.field-item').length
        : 0;
      ruleFieldBadge.textContent = `${count} 字段`;
    };

    if (ruleData.fields && ruleData.fields.length > 0) {
      ruleData.fields.forEach(f => addFieldToRuleUI(fieldsContainer, f, { onCountChange: syncRuleFieldBadge }));
    } else {
      addFieldToRuleUI(fieldsContainer, {}, { onCountChange: syncRuleFieldBadge });
    }
    syncRuleFieldBadge();
    syncFieldOrderButtons(fieldsContainer);

    // 同步头部标题、URL 徽标与头像
    function updateHeader() {
      const n = nameInput.value.trim() || '新规则';
      const u = urlInput.value.trim();
      headerTitle.textContent = n;
      if (ruleUrlBadge) {
        ruleUrlBadge.textContent = u || '未填域名';
        ruleUrlBadge.classList.toggle('text-slate-400', !u);
      }
      if (ruleAvatar) {
        const palette = pickAvatarPalette(u || n);
        ruleAvatar.textContent = (u || n).replace(/^https?:\/\//, '').charAt(0).toUpperCase() || 'R';
        setStyle(ruleAvatar, 'backgroundColor', palette.bg);
        setStyle(ruleAvatar, 'color', palette.fg);
      }
    }
    nameInput.addEventListener('input', () => {
      updateHeader();
      markDirty();
      renderRuleNav();
    });
    urlInput.addEventListener('input', () => {
      updateHeader();
      markDirty();
      renderRuleNav();
    });
    matchFieldInput.addEventListener('input', markDirty);
    tabSelectorInput.addEventListener('input', () => { syncAdvancedBadge(); markDirty(); });
    preSelectorInput.addEventListener('input', () => { syncAdvancedBadge(); markDirty(); });
    preTypeSelect.addEventListener('change', () => { syncAdvancedBadge(); markDirty(); });
    updateHeader();

    // Collapse/Expand functionality（全部展开模式下可单条收起；专注模式下保持展开）
    ruleHeader.addEventListener('click', () => {
      if (viewMode === 'focus') return;
      ruleContent.classList.toggle('hidden');
      if (ruleContent.classList.contains('hidden')) {
        toggleIcon.classList.remove('rotate-180');
      } else {
        toggleIcon.classList.add('rotate-180');
      }
    });

    // 上下移动规则
    if (moveUpBtn) {
      moveUpBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        moveRuleBlock(ruleBlock, -1);
      });
    }
    if (moveDownBtn) {
      moveDownBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        moveRuleBlock(ruleBlock, 1);
      });
    }

    // Copy functionality
    copyRuleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const currentData = getRuleDataFromElement(ruleBlock);
      currentData.name = currentData.name ? currentData.name + ' (副本)' : '新规则 (副本)';
      addRuleToUI(currentData, { activate: true });
      markDirty();
      showToast('已复制规则：' + currentData.name);
    });

    addFieldBtn.addEventListener('click', () => {
      const item = addFieldToRuleUI(fieldsContainer, {}, { onCountChange: syncRuleFieldBadge, focusName: true });
      syncRuleFieldBadge();
      syncFieldOrderButtons(fieldsContainer);
      markDirty();
      renderRuleNav();
      if (item && typeof item.scrollIntoView === 'function') {
        item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });

    delRuleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const blocksBefore = getRuleBlocks();
      const removedIndex = blocksBefore.indexOf(ruleBlock);
      const snapshot = getRuleDataFromElement(ruleBlock);
      const label = snapshot.name || '未命名规则';

      const finishDelete = () => {
        safeRemove(ruleBlock);
        const remaining = getRuleBlocks();
        if (activeRuleBlock === ruleBlock) {
          activeRuleBlock = remaining[Math.min(removedIndex, Math.max(0, remaining.length - 1))] || null;
        }
        markDirty();
        renderRuleNav();
        syncAllRuleOrderButtons();

        showToast(`已删除规则「${label}」`, false, {
          undo: () => {
            const currentBlocks = getRuleBlocks();
            const anchor = currentBlocks[removedIndex] || null;
            addRuleToUI(snapshot, { activate: true, insertBeforeEl: anchor });
            markDirty();
          }
        });
      };

      if (ruleBlock.classList && typeof window !== 'undefined' && typeof setTimeout === 'function') {
        ruleBlock.classList.add('is-leaving');
        setTimeout(finishDelete, 170);
      } else {
        finishDelete();
      }
    });

    if (insertBeforeEl && typeof rulesContainer.insertBefore === 'function') {
      rulesContainer.insertBefore(clone, insertBeforeEl);
    } else {
      rulesContainer.appendChild(clone);
    }

    if (activate || !activeRuleBlock) {
      activeRuleBlock = ruleBlock;
    }
    if (activate) {
      switchSection('rules');
    }
    renderRuleNav();
    syncAllRuleOrderButtons();
    return ruleBlock;
  }

  function addFieldToRuleUI(container, fieldData, { onCountChange, insertBeforeEl = null, focusName = false } = {}) {
    const clone = fieldTemplate.content.cloneNode(true);
    const fieldItem = clone.querySelector('.field-item');
    const nameInput = clone.querySelector('.field-name');
    const selectorInput = clone.querySelector('.field-selector');
    const typeSelect = clone.querySelector('.field-type');
    const delFieldBtn = clone.querySelector('.delete-field-btn');
    const dupFieldBtn = clone.querySelector('.duplicate-field-btn');
    const moveUpBtn = clone.querySelector('.move-field-up-btn');
    const moveDownBtn = clone.querySelector('.move-field-down-btn');
    const regionInput = clone.querySelector('.field-region');
    const attrInput = clone.querySelector('.field-attr');
    const pickFieldBtn = clone.querySelector('.pick-field-btn');
    const cleanBtn = clone.querySelector('.field-clean-btn');
    const cleanPanel = clone.querySelector('.field-clean-panel');
    const cleanChips = clone.querySelector('.clean-chips');
    const cleanInput = clone.querySelector('.clean-input');
    const cleanCount = clone.querySelector('.field-clean-count');

    if (fieldData.name) nameInput.value = fieldData.name;
    if (fieldData.selector) selectorInput.value = fieldData.selector;
    if (fieldData.type) typeSelect.value = fieldData.region?.mode === 'module' ? 'module_screenshot' : fieldData.type;
    if (fieldData.region) regionInput.value = JSON.stringify(fieldData.region);
    if (attrInput && fieldData.attr) attrInput.value = fieldData.attr;

    const readFieldSnapshot = () => {
      const type = typeSelect.value;
      const removeText = cleanPanel ? collectRemoveText(cleanPanel) : [];
      const region = parseRegionValue(regionInput ? regionInput.value : '');
      return {
        name: nameInput.value.trim(),
        selector: (type === 'screenshot' || type === 'module_screenshot') ? '' : selectorInput.value.trim(),
        type: type === 'module_screenshot' ? 'screenshot' : type,
        ...(type === 'attr' ? { attr: attrInput ? attrInput.value.trim() : '' } : {}),
        ...(region ? { region } : {}),
        ...(removeText.length ? { removeText } : {})
      };
    };

    // ==== 抓取后剔除文案：标签式输入，默认收起，仅在有配置或点击时展开 ====
    const readChips = () => Array.from(cleanChips.querySelectorAll('.clean-chip'))
      .map(chip => (chip.dataset.value || '').trim())
      .filter(Boolean);

    const syncCleanState = () => {
      const count = readChips().length;
      cleanBtn.classList.toggle('is-active', count > 0);
      cleanCount.textContent = String(count);
      cleanCount.hidden = count === 0;
      setAttr(cleanBtn, 'aria-expanded', String(!cleanPanel.hidden));
    };

    const addCleanChip = (raw, { fromUser = false } = {}) => {
      const text = typeof raw === 'string' ? raw.trim() : '';
      if (!text) return;
      if (readChips().includes(text)) return;
      if (readChips().length >= 10) return;

      const chip = document.createElement('span');
      chip.className = 'clean-chip';
      chip.dataset.value = text;
      const label = document.createElement('span');
      label.className = 'clean-chip-label';
      label.textContent = text;
      label.title = text;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'clean-chip-x';
      setAttr(remove, 'aria-label', `移除「${text}」`);
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        safeRemove(chip);
        syncCleanState();
        markDirty();
      });
      chip.appendChild(label);
      chip.appendChild(remove);
      // 测试环境的精简 DOM 没有 insertBefore，退化为 appendChild
      if (typeof cleanChips.insertBefore === 'function') {
        cleanChips.insertBefore(chip, cleanInput);
      } else {
        cleanChips.appendChild(chip);
      }
      syncCleanState();
      if (fromUser) markDirty();
    };

    const commitCleanInput = () => {
      const raw = cleanInput.value;
      // 支持一次粘贴多个（逗号/顿号/分号分隔）
      raw.split(/[,，、;；]/).forEach(part => addCleanChip(part, { fromUser: true }));
      cleanInput.value = '';
    };

    if (cleanBtn && cleanPanel) {
      cleanBtn.addEventListener('click', () => {
        cleanPanel.hidden = !cleanPanel.hidden;
        syncCleanState();
        if (!cleanPanel.hidden) safeFocus(cleanInput);
      });
      cleanInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ',' || e.key === '，' || e.key === '、' || e.key === ';' || e.key === '；') {
          e.preventDefault();
          commitCleanInput();
        } else if (e.key === 'Backspace' && !cleanInput.value) {
          const chips = Array.from(cleanChips.querySelectorAll('.clean-chip'));
          if (chips.length) {
            safeRemove(chips[chips.length - 1]);
            syncCleanState();
            markDirty();
          }
        } else if (e.key === 'Escape') {
          cleanPanel.hidden = true;
          syncCleanState();
          safeFocus(cleanBtn);
        }
      });
      cleanInput.addEventListener('blur', () => {
        if (cleanInput.value.trim()) commitCleanInput();
      });

      // 兼容 v7 早期的单值 stripPrefix
      const initial = Array.isArray(fieldData.removeText) && fieldData.removeText.length
        ? fieldData.removeText
        : fieldData.stripPrefix ? [fieldData.stripPrefix] : [];
      initial.forEach(item => addCleanChip(item, { fromUser: false }));
      syncCleanState();
    }

    const readRegion = () => parseRegionValue(regionInput.value);

    // 截图字段用只读文本回显已框选区域，普通字段则恢复为可编辑选择器输入框
    const syncRegionDisplay = () => {
      if (typeSelect.value === 'screenshot' || typeSelect.value === 'module_screenshot') {
        const region = readRegion();
        const sameMode = region && (region.mode === 'module') === (typeSelect.value === 'module_screenshot');
        const text = (sameMode ? describeRegion(region) : '') || (typeSelect.value === 'module_screenshot' ? '尚未选择模块' : '尚未框选区域');
        selectorInput.value = text;
        selectorInput.dataset.regionText = text;
      } else if (selectorInput.dataset.regionText && selectorInput.value === selectorInput.dataset.regionText) {
        selectorInput.value = '';
        delete selectorInput.dataset.regionText;
      }
    };

    const setPickButtonLabel = (labelText) => {
      if (!pickFieldBtn) return;
      const labelSpan = typeof pickFieldBtn.querySelector === 'function' ? pickFieldBtn.querySelector('span') : null;
      if (labelSpan) {
        labelSpan.textContent = labelText;
      } else {
        pickFieldBtn.textContent = labelText;
      }
    };

    // Toggle selector input state according to the selected field type
    const updateSelectorState = () => {
      const type = typeSelect.value;
      const isShot = type === 'screenshot' || type === 'module_screenshot';
      if (fieldItem && fieldItem.dataset) {
        fieldItem.dataset.fieldKind = type === 'current_url' ? 'url' : isShot ? 'shot' : 'text';
      }

      if (type === 'current_url') {
        selectorInput.disabled = true;
        selectorInput.classList.add('opacity-70');
        selectorInput.placeholder = '当前页面 URL 无需填写选择器';
        if (pickFieldBtn) pickFieldBtn.classList.add('hidden');
      } else if (isShot) {
        selectorInput.disabled = true;
        selectorInput.classList.add('opacity-70');
        selectorInput.placeholder = '区域截图无需选择器';
        if (pickFieldBtn) {
          pickFieldBtn.classList.remove('hidden');
          setPickButtonLabel(type === 'module_screenshot' ? '选择模块' : '框选区域');
          pickFieldBtn.title = type === 'module_screenshot' ? '在网页上选择截图模块' : '在网页上拖拽框选要截图的区域';
        }
      } else {
        selectorInput.disabled = false;
        selectorInput.classList.remove('opacity-70');
        selectorInput.placeholder = 'CSS选择器，例如：a.profile-link';
        if (pickFieldBtn) {
          pickFieldBtn.classList.remove('hidden');
          setPickButtonLabel('拾取');
          pickFieldBtn.title = '在网页上点击选取目标元素';
        }
      }

      // 属性名输入框只在「提取属性」下出现；切换类型时保留已填内容，避免误清空
      if (attrInput) attrInput.classList.toggle('hidden', type !== 'attr');

      // 截图没有文本可清洗：隐藏入口并收起面板，已填内容保留，切回文本类型仍在
      if (cleanBtn) cleanBtn.classList.toggle('hidden', isShot);
      if (isShot && cleanPanel) {
        cleanPanel.hidden = true;
        syncCleanState();
      }
      if (type === 'attr') selectorInput.placeholder = 'CSS选择器，例如：[data-author-level]';
    };

    typeSelect.addEventListener('change', () => {
      updateSelectorState();
      syncRegionDisplay();
      markDirty();
    });
    nameInput.addEventListener('input', () => {
      markDirty();
      if (searchQuery) renderRuleNav();
    });
    selectorInput.addEventListener('input', markDirty);
    if (attrInput) attrInput.addEventListener('input', markDirty);

    updateSelectorState();
    syncRegionDisplay();

    const moveField = (direction) => {
      if (typeof container.querySelectorAll !== 'function') return;
      const items = Array.from(container.querySelectorAll('.field-item'));
      const idx = items.indexOf(fieldItem);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= items.length) return;
      const ref = items[targetIdx];
      if (typeof container.insertBefore === 'function') {
        if (direction < 0) {
          container.insertBefore(fieldItem, ref);
        } else {
          container.insertBefore(fieldItem, ref.nextElementSibling || null);
        }
      }
      syncFieldOrderButtons(container);
      markDirty();
    };
    if (moveUpBtn) moveUpBtn.addEventListener('click', () => moveField(-1));
    if (moveDownBtn) moveDownBtn.addEventListener('click', () => moveField(1));

    if (dupFieldBtn) {
      dupFieldBtn.addEventListener('click', () => {
        const snapshot = readFieldSnapshot();
        if (snapshot.name) snapshot.name = `${snapshot.name} (副本)`;
        const anchor = fieldItem.nextElementSibling || null;
        addFieldToRuleUI(container, snapshot, { onCountChange, insertBeforeEl: anchor, focusName: true });
        if (onCountChange) onCountChange();
        syncFieldOrderButtons(container);
        markDirty();
        renderRuleNav();
      });
    }

    delFieldBtn.addEventListener('click', () => {
      const itemsBefore = typeof container.querySelectorAll === 'function'
        ? Array.from(container.querySelectorAll('.field-item'))
        : [];
      const removedIndex = itemsBefore.indexOf(fieldItem);
      const snapshot = readFieldSnapshot();

      const finishFieldDelete = () => {
        safeRemove(fieldItem);
        if (onCountChange) onCountChange();
        syncFieldOrderButtons(container);
        markDirty();
        renderRuleNav();

        if (snapshot.name || snapshot.selector) {
          showToast(`已移除字段「${snapshot.name || '未命名'}」`, false, {
            undo: () => {
              const nowItems = typeof container.querySelectorAll === 'function'
                ? Array.from(container.querySelectorAll('.field-item'))
                : [];
              const anchor = nowItems[removedIndex] || null;
              addFieldToRuleUI(container, snapshot, { onCountChange, insertBeforeEl: anchor });
              if (onCountChange) onCountChange();
              syncFieldOrderButtons(container);
              markDirty();
              renderRuleNav();
            }
          });
        }
      };

      if (fieldItem.classList && typeof window !== 'undefined' && typeof setTimeout === 'function') {
        fieldItem.classList.add('is-leaving');
        setTimeout(finishFieldDelete, 160);
      } else {
        finishFieldDelete();
      }
    });

    if (pickFieldBtn) {
      pickFieldBtn.addEventListener('click', () => {
        const ruleBlock = typeof fieldItem.closest === 'function' ? fieldItem.closest('.rule-block') : null;
        const ruleUrl = ruleBlock ? ruleBlock.querySelector('.rule-url').value.trim() : '';

        if (typeSelect.value === 'screenshot' || typeSelect.value === 'module_screenshot') {
          startRegionPicking({ regionInput, selectorInput }, ruleUrl, typeSelect.value === 'module_screenshot');
        } else {
          startPicking(selectorInput, ruleUrl, ruleBlock);
        }
      });
    }

    if (insertBeforeEl && typeof container.insertBefore === 'function') {
      container.insertBefore(clone, insertBeforeEl);
    } else {
      container.appendChild(clone);
    }
    if (focusName) safeFocus(nameInput);
    return fieldItem;
  }

  // ==== 目标标签页查找 ====
  async function findTargetTab(urlKeyword, ruleBlock) {
    if (!urlKeyword) {
      showToast('请先填写当前规则的「匹配 URL 关键字」（如 xingtu.cn），再在对应网页中拾取元素', true);
      if (ruleBlock) {
        const urlEl = ruleBlock.querySelector('.rule-url');
        safeFocus(urlEl);
      }
      return null;
    }

    const tabs = await chrome.tabs.query({});
    const targetTab = tabs.find(t => t.url && t.url.includes(urlKeyword) && !t.url.includes(chrome.runtime.id));

    if (!targetTab) {
      showToast(`未找到包含「${urlKeyword}」的已打开标签页，请先打开目标网站`, true);
      return null;
    }

    await chrome.tabs.update(targetTab.id, { active: true });
    await chrome.windows.update(targetTab.windowId, { focused: true });
    return targetTab;
  }

  // ==== Element Picker Logic ====
  async function startPicking(inputEl, urlKeyword, ruleBlock = null) {
    const targetTab = await findTargetTab(urlKeyword, ruleBlock);
    if (!targetTab) return;

    activePickerInput = inputEl;

    chrome.tabs.sendMessage(targetTab.id, { action: 'START_PICKING' }, () => {
      if (chrome.runtime.lastError) {
        chrome.scripting.executeScript({
          target: { tabId: targetTab.id },
          files: ['content/content.js']
        }, () => {
          chrome.tabs.sendMessage(targetTab.id, { action: 'START_PICKING' });
        });
      }
    });
  }

  // ==== Region Picker Logic ====
  async function startRegionPicking(targets, urlKeyword, moduleMode = false) {
    const targetTab = await findTargetTab(urlKeyword);
    if (!targetTab) return;

    activeRegionTarget = targets;

    const message = { action: moduleMode ? 'START_MODULE_PICK' : 'START_REGION_PICK' };
    chrome.tabs.sendMessage(targetTab.id, message, (response) => {
      if (chrome.runtime.lastError) {
        chrome.scripting.executeScript({
          target: { tabId: targetTab.id },
          files: ['content/module-capture.js', 'content/content.js']
        }, () => {
          chrome.tabs.sendMessage(targetTab.id, message, result => {
            if (chrome.runtime.lastError || result?.error) showToast(result?.error || chrome.runtime.lastError.message, true);
          });
        });
      } else if (response?.error) showToast(response.error, true);
    });
  }

  async function focusOptionsTab() {
    const currentTab = await chrome.tabs.getCurrent();
    if (currentTab) {
      chrome.tabs.update(currentTab.id, { active: true });
    } else {
      const tabs = await chrome.tabs.query({ url: chrome.runtime.getURL('options/options.html') });
      if (tabs.length > 0) chrome.tabs.update(tabs[0].id, { active: true });
    }
  }

  // Listen for picker responses
  // 普通监听器不能返回无关的 Promise，否则空响应会抢走后台写入/截图结果。
  chrome.runtime.onMessage.addListener((request) => {
    if (!['PICKED_SELECTOR', 'PICKED_REGION', 'REGION_PICK_CANCELLED'].includes(request.action)) return;
    handlePickerResponse(request).catch(e => {
      console.error('[Scraper] 处理拾取结果失败:', e);
      showToast('处理拾取结果失败：' + e.message, true);
    });
  });

  async function handlePickerResponse(request) {
    if (request.action === 'PICKED_SELECTOR' && activePickerInput) {
      const targetInput = activePickerInput;
      targetInput.value = request.selector;
      targetInput.classList.add('is-picked');
      setTimeout(() => targetInput.classList.remove('is-picked'), 1500);
      markDirty();

      await focusOptionsTab();
      activePickerInput = null;
      showToast('已填入所选元素选择器');
    }

    if (request.action === 'PICKED_REGION' && activeRegionTarget) {
      const { regionInput, selectorInput } = activeRegionTarget;
      const region = request.region;

      regionInput.value = JSON.stringify(region);
      const text = describeRegion(region);
      selectorInput.value = text;
      selectorInput.dataset.regionText = text;
      selectorInput.classList.add('is-picked');
      setTimeout(() => selectorInput.classList.remove('is-picked'), 1500);
      markDirty();

      await focusOptionsTab();
      activeRegionTarget = null;
      showToast('已记录截图区域，请保存配置');
    }

    if (request.action === 'REGION_PICK_CANCELLED' && activeRegionTarget) {
      activeRegionTarget = null;
      await focusOptionsTab();
    }
  }

  // ==== 配置导出 / 导入 ====
  exportConfigBtn.addEventListener('click', () => {
    const currentRules = collectRulesFromUI();
    const fieldTotal = currentRules.reduce((sum, r) => sum + r.fields.length, 0);
    exportSummaryEl.textContent =
      `将导出 ${currentRules.length} 条规则、共 ${fieldTotal} 个字段。数据取自当前页面，包含尚未保存的修改。`;

    const hasCredentials = !!(appIdEl.value.trim() && appSecretEl.value.trim());
    includeCredentialsEl.checked = false;
    if (hasCredentials) {
      exportCredentialRow.classList.remove('is-disabled');
      includeCredentialsEl.disabled = false;
      exportCredentialDesc.textContent =
        '勾选后文件内会写入 App ID / App Secret 明文，等同于密码，请勿外发或提交到代码仓库。';
    } else {
      exportCredentialRow.classList.add('is-disabled');
      includeCredentialsEl.disabled = true;
      exportCredentialDesc.textContent = '当前未填写 App ID / App Secret，无法导出凭证。';
    }

    updateExportFilenameHint();
    exportModal.hidden = false;
  });

  includeCredentialsEl.addEventListener('change', updateExportFilenameHint);

  function updateExportFilenameHint() {
    const preview = buildConfigPayload({ includeCredentials: includeCredentialsEl.checked });
    exportFilenameHintEl.textContent = `文件名：${buildConfigFilename(preview)}`;
  }

  confirmExportBtn.addEventListener('click', () => {
    const payload = buildConfigPayload({
      appId: appIdEl.value,
      appSecret: appSecretEl.value,
      targetUrl: data[StorageKeys.FEISHU_DB_URL] || '',
      rules: collectRulesFromUI(),
      includeCredentials: includeCredentialsEl.checked,
      extensionVersion: chrome.runtime.getManifest().version
    });

    downloadJsonFile(payload, buildConfigFilename(payload));
    closeOverlay(exportModal);
    showToast(`已导出 ${payload.rules.length} 条规则${payload.includesCredentials ? '（含凭证）' : ''}`);
  });

  function downloadJsonFile(payload, filename) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    safeRemove(link);
    // 立即 revoke 可能导致部分浏览器中断下载，留出缓冲
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  importConfigBtn.addEventListener('click', () => {
    importFileInput.value = '';
    importFileInput.click();
  });

  importFileInput.addEventListener('change', async () => {
    const file = importFileInput.files && importFileInput.files[0];
    if (!file) return;

    let raw;
    try {
      raw = JSON.parse(await file.text());
    } catch (e) {
      showToast(`无法解析文件，不是合法 JSON：${e.message}`, true);
      return;
    }

    const result = validateConfigPayload(raw);
    if (!result.ok) {
      showToast(`导入校验失败：${result.error}`, true);
      return;
    }

    pendingImport = { filename: file.name, ...result };
    renderImportModal();
    importModal.hidden = false;
  });

  function renderImportModal() {
    if (!pendingImport) return;
    const { filename, payload, stats, warnings } = pendingImport;
    const currentRules = collectRulesFromUI();

    let exportedAtText = '未知';
    if (payload.exportedAt) {
      const parsed = new Date(payload.exportedAt);
      if (!Number.isNaN(parsed.getTime())) exportedAtText = parsed.toLocaleString('zh-CN');
    }

    const lines = [
      `文件：${filename}`,
      `导出时间：${exportedAtText}`,
      `来源扩展版本：${payload.extensionVersion || '未知'}`,
      `包含：${stats.rules} 条规则 / ${stats.fields} 个字段（其中截图字段 ${stats.screenshotFields} 个）`,
      `凭证：${payload.credentials ? '含 App ID 与 App Secret，覆盖导入时会一并写入' : '不含凭证'}`,
      `当前页面已有：${currentRules.length} 条规则`
    ];

    importMetaEl.textContent = '';
    lines.forEach((line) => {
      const div = document.createElement('div');
      div.textContent = line;
      importMetaEl.appendChild(div);
    });

    if (warnings && warnings.length > 0) {
      importWarningsEl.textContent = '';
      const head = document.createElement('div');
      head.textContent = '以下内容被调整：';
      importWarningsEl.appendChild(head);
      warnings.forEach((w) => {
        const div = document.createElement('div');
        div.textContent = `· ${w}`;
        importWarningsEl.appendChild(div);
      });
      importWarningsEl.hidden = false;
    } else {
      importWarningsEl.hidden = true;
    }
  }

  confirmAppendBtn.addEventListener('click', () => applyPendingImport('append'));
  confirmReplaceBtn.addEventListener('click', () => applyPendingImport('replace'));

  async function applyPendingImport(strategy) {
    if (!pendingImport) return;

    const { payload } = pendingImport;
    const mergedRules = mergeConfigRules(collectRulesFromUI(), payload.rules, strategy);
    const matchError = mergedRules.map(validateRuleMatchField).find(Boolean);
    if (matchError) {
      showToast(matchError, true);
      return;
    }

    const updates = {
      [StorageKeys.SCRAPING_RULES]: mergedRules,
      // 规则整体变更后，旧的临时区域覆盖不再适用
      [StorageKeys.TEMP_REGION_OVERRIDES]: {}
    };

    if (strategy === 'replace' && payload.credentials) {
      updates[StorageKeys.FEISHU_APP_ID] = payload.credentials.appId;
      updates[StorageKeys.FEISHU_APP_SECRET] = payload.credentials.appSecret;

      if (payload.targetUrl) {
        updates[StorageKeys.FEISHU_DB_URL] = payload.targetUrl;
      }
    }

    try {
      await setStorageData(updates);
    } catch (e) {
      showToast('导入失败：' + e.message, true);
      return;
    }

    // 持久化成功后才更新表单与导出使用的快照，失败时保留导入内容供重试。
    isRestoring = true;
    Object.assign(data, updates);
    if (strategy === 'replace' && payload.credentials) {
      appIdEl.value = payload.credentials.appId;
      appSecretEl.value = payload.credentials.appSecret;
    }
    syncCredentialStatus();
    renderRules(mergedRules);
    isRestoring = false;
    setDirty(false);

    const importedCount = payload.rules.length;
    pendingImport = null;
    closeOverlay(importModal);

    showToast(
      strategy === 'replace'
        ? `已覆盖为 ${importedCount} 条规则${payload.credentials ? '，凭证已同步' : ''}`
        : `已追加 ${importedCount} 条规则，当前共 ${mergedRules.length} 条`
    );
  }

  function closeOverlay(overlay) {
    if (!overlay) return;
    overlay.hidden = true;
    if (overlay === importModal) pendingImport = null;
  }

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeOverlay(document.getElementById(btn.dataset.close)));
  });

  [exportModal, importModal].forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeOverlay(overlay);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!exportModal.hidden) closeOverlay(exportModal);
    if (!importModal.hidden) closeOverlay(importModal);
  });

  if (toastUndoBtn) {
    toastUndoBtn.addEventListener('click', () => {
      if (typeof undoAction === 'function') {
        const fn = undoAction;
        undoAction = null;
        toastUndoBtn.hidden = true;
        fn();
      }
    });
  }

  function showToast(msg, isError = false, options = {}) {
    toastMessage.textContent = msg;
    const successIcon = toast.querySelector('svg');
    if (successIcon) successIcon.classList.toggle('hidden', isError);
    if (toastErrorIcon) toastErrorIcon.classList.toggle('hidden', !isError);
    toastMessage.classList.toggle('text-rose-200', isError);

    undoAction = typeof options.undo === 'function' ? options.undo : null;
    if (toastUndoBtn) toastUndoBtn.hidden = !undoAction;

    toast.classList.remove('translate-y-20', 'opacity-0');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.add('translate-y-20', 'opacity-0');
      undoAction = null;
      if (toastUndoBtn) toastUndoBtn.hidden = true;
    }, undoAction ? 4800 : 3000);
  }
});
