// popup.js

document.addEventListener('DOMContentLoaded', async () => {
  const initView = document.getElementById('initView');
  const previewView = document.getElementById('previewView');
  const loadingView = document.getElementById('loadingView');
  const resultView = document.getElementById('resultView');

  const ruleSelector = document.getElementById('ruleSelector');
  const ruleMetaInfo = document.getElementById('ruleMetaInfo');
  const extractBtn = document.getElementById('extractBtn');
  const openOptionsBtn = document.getElementById('openOptionsBtn');

  const cancelBtn = document.getElementById('cancelBtn');
  const confirmPushBtn = document.getElementById('confirmPushBtn');
  const previewDataContainer = document.getElementById('previewDataContainer');
  const shotWarning = document.getElementById('shotWarning');
  const targetDbUrlEl = document.getElementById('targetDbUrl');

  const dbToggleBtn = document.getElementById('dbUrlToggleBtn');
  const dbPanel = document.getElementById('dbUrlPanel');
  const dbSearchInput = document.getElementById('dbSearchInput');
  const dbList = document.getElementById('dbList');
  const dbEmpty = document.getElementById('dbEmpty');
  const dbAddBtn = document.getElementById('dbAddBtn');
  const dbHit = document.getElementById('dbUrlHit');
  const dbEditPanel = document.getElementById('dbEditPanel');
  const dbEditBack = document.getElementById('dbEditBack');
  const dbEditName = document.getElementById('dbEditName');
  const dbEditUrl = document.getElementById('dbEditUrl');
  const dbEditNote = document.getElementById('dbEditNote');
  const dbNoteCount = document.getElementById('dbNoteCount');
  const dbEditHint = document.getElementById('dbEditHint');
  const dbEditError = document.getElementById('dbEditError');
  const dbEditCancel = document.getElementById('dbEditCancel');
  const dbEditSave = document.getElementById('dbEditSave');

  const shotPanel = document.getElementById('shotPanel');
  const shotFieldList = document.getElementById('shotFieldList');
  const shotHint = document.getElementById('shotHint');
  const clearOverridesBtn = document.getElementById('clearOverridesBtn');

  const resultIcon = document.getElementById('resultIcon');
  const resultMsg = document.getElementById('resultMsg');
  const resultHint = document.getElementById('resultHint');
  const resultDetail = document.getElementById('resultDetail');
  const detailBtn = document.getElementById('detailBtn');
  const closeBtn = document.getElementById('closeBtn');
  const loadingText = loadingView.querySelector('p');

  let currentRule = null;
  let extractedData = null;
  let previewWarnings = [];
  let currentRequestId = null;
  let resultDetailText = '';

  // 后台逐阶段回报写入进度，弹窗只展示本次请求的消息
  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.action !== 'PUSH_PROGRESS') return;
    if (!currentRequestId || message.requestId !== currentRequestId) return;
    if (message.label) setLoadingText(message.label);
  });

  const isImageDataUrl = (value) => typeof value === 'string' && value.startsWith('data:image/');

  function sendTabMessage(tabId, message) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ error: '等待页面响应超时，请刷新网页后重试。' }),
        message.action === 'PREPARE_REGION' ? 45000 : 20000);
      chrome.tabs.sendMessage(tabId, message, (response) => {
        clearTimeout(timer);
        if (chrome.runtime.lastError) {
          resolve({ error: chrome.runtime.lastError.message, transportError: true });
        } else {
          resolve(response);
        }
      });
    });
  }

  function sendRuntimeMessage(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ success: false, error: chrome.runtime.lastError.message });
          } else if (!response || typeof response.success !== 'boolean') {
            resolve({
              success: false,
              error: message.action === 'PUSH_TO_FEISHU'
                ? '未收到后台写入结果，请先检查目标表格是否已写入，再重新加载扩展。'
                : '未收到后台截图结果，请重新加载扩展后重试。'
            });
          } else {
            resolve(response);
          }
        });
      } catch (e) {
        resolve({ success: false, error: e.message || '扩展连接已断开，请重新加载扩展。' });
      }
    });
  }

  // 1. Check current URL and find matching rule
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url) {
    showError("无法获取当前页面URL");
    return;
  }

  let settings;
  try {
    settings = await getStorageData([
      StorageKeys.SCRAPING_RULES,
      StorageKeys.TEMP_REGION_OVERRIDES,
      StorageKeys.FEISHU_DB_URL,
      StorageKeys.FEISHU_DB_URLS
    ]);
  } catch (e) {
    showError('读取配置失败：' + e.message);
    return;
  }
  const { SCRAPING_RULES, TEMP_REGION_OVERRIDES } = settings;
  const rules = SCRAPING_RULES || [];
  const regionOverrides = TEMP_REGION_OVERRIDES || {};

  const ruleKeyOf = (rule) => `${rule.name || ''}|${rule.url || ''}`;

  // 把弹窗内「重新框选」产生的临时区域覆盖到规则副本上，不改动已保存的规则
  const applyRegionOverrides = (rule) => {
    const bucket = regionOverrides[ruleKeyOf(rule)] || {};
    if (!rule.fields || Object.keys(bucket).length === 0) return rule;
    const fields = rule.fields.map((f) =>
      f.type === 'screenshot' && bucket[f.name] ? { ...f, region: bucket[f.name], __overridden: true } : f
    );
    return { ...rule, fields };
  };

  // Find all matched rules
  const matchedRules = rules
    .filter(r => r.url && tab.url.includes(r.url))
    .map(applyRegionOverrides);

  // Populate select
  ruleSelector.innerHTML = '';
  if (matchedRules.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = `❌ 未匹配 (当前: ${new URL(tab.url).hostname})`;
    ruleSelector.appendChild(opt);
    ruleSelector.disabled = true;
  } else {
    matchedRules.forEach((r, idx) => {
      const opt = document.createElement('option');
      opt.value = idx;
      opt.textContent = r.name ? `${r.name}` : `规则 ${idx + 1} (${r.url})`;
      ruleSelector.appendChild(opt);
    });
    if (matchedRules.length > 1) {
      const option = document.createElement('option');
      option.value = '__all__';
      option.textContent = `全部匹配规则（${matchedRules.length}）`;
      ruleSelector.appendChild(option);
    }
    ruleSelector.disabled = false;
    extractBtn.classList.remove('pointer-events-none', 'opacity-50');

    // Show meta logic
    const updateMeta = () => {
      if (ruleSelector.value === '__all__') {
        ruleMetaInfo.textContent = `依次执行 ${matchedRules.length} 条规则，合并后统一写入`;
        ruleMetaInfo.classList.remove('hidden');
        shotPanel.classList.add('hidden');
        return;
      }
      const r = matchedRules[ruleSelector.value];
      if (r) {
        const shotCount = (r.fields || []).filter(f => f.type === 'screenshot').length;
        ruleMetaInfo.textContent = shotCount > 0
          ? `包含 ${r.fields.length} 个字段配置（其中 ${shotCount} 个区域截图）`
          : `包含 ${r.fields.length} 个字段配置`;
        if (r.matchField) ruleMetaInfo.textContent += ` · 按「${r.matchField}」匹配更新`;
        ruleMetaInfo.classList.remove('hidden');
        renderShotPanel(r);
      }
    };
    ruleSelector.addEventListener('change', updateMeta);
    updateMeta();
  }

  // Handle Options opening
  openOptionsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // ---- 常用表格收藏：下拉选择 + 备注 ----
  // 设计取舍：输入框仍是唯一真值来源（存完整 URL），下拉只负责快速写入，
  // 因此「选中收藏」和「手动粘贴」走的是同一条保存路径，写入逻辑无需改动。
  const DB_STORE_KEY = StorageKeys.FEISHU_DB_URLS || 'FEISHU_DB_URLS';
  const MAX_BOOKMARKS = 20;
  const MAX_NAME = 24;
  const MAX_NOTE = 60;
  const CONFIRM_DELETE_MS = 4000;

  // bookmarks 必须在 normalizeBookmarks / urlKeyOf 定义之后再初始化
  let bookmarks = [];
  let editingId = null;
  let activeIndex = -1;
  let pendingDeleteId = null;
  let pendingDeleteTimer = null;

  const setAttr = (el, name, value) => {
    if (el && typeof el.setAttribute === 'function') el.setAttribute(name, value);
  };
  const focusEl = (el) => {
    if (el && typeof el.focus === 'function') el.focus();
  };
  // 飞书链接的 query（如 table=tblxxx）决定写入哪张子表，只去掉尾部斜杠做归一化
  const urlKeyOf = (url) => String(url == null ? '' : url).trim().replace(/\/+$/, '');
  const makeBookmarkId = () => `db_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const isHttpUrl = (url) => /^https?:\/\//i.test(url);

  function normalizeBookmarks(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    raw.forEach((item) => {
      if (!item || typeof item !== 'object') return;
      const url = typeof item.url === 'string' ? item.url.trim() : '';
      const key = urlKeyOf(url);
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push({
        id: typeof item.id === 'string' && item.id ? item.id : makeBookmarkId(),
        url,
        name: (typeof item.name === 'string' ? item.name : '').slice(0, MAX_NAME),
        note: (typeof item.note === 'string' ? item.note : '').slice(0, MAX_NOTE),
        updatedAt: Number(item.updatedAt) || 0,
        lastUsedAt: Number(item.lastUsedAt) || 0
      });
    });
    return out.slice(0, MAX_BOOKMARKS);
  }

  bookmarks = normalizeBookmarks(settings[DB_STORE_KEY]);

  // 飞书文档链接形如 xxx.feishu.cn/base|wiki|sheets/...，larksuite.com 同理。
  // 当前标签页本身是这类页面时，目标表格默认就用它 —— 人在表里，写的就该是这张表。
  function feishuDocUrlOf(url) {
    if (!url) return '';
    try {
      const parsed = new URL(url);
      if (!/(^|\.)(feishu\.cn|larksuite\.com)$/i.test(parsed.hostname)) return '';
      if (!/^\/(base|wiki|sheets|bitable)\//i.test(parsed.pathname)) return '';
      return url;
    } catch (e) {
      return '';
    }
  }

  function relativeTime(ts) {
    if (!ts) return '';
    const diff = Date.now() - ts;
    if (diff < 0) return '刚刚';
    if (diff < 60e3) return '刚刚';
    if (diff < 3600e3) return `${Math.floor(diff / 60e3)} 分钟前`;
    if (diff < 86400e3) return `${Math.floor(diff / 3600e3)} 小时前`;
    if (diff < 30 * 86400e3) return `${Math.floor(diff / 86400e3)} 天前`;
    return `${Math.floor(diff / (30 * 86400e3))} 个月前`;
  }

  function setEditError(text) {
    if (!dbEditError) return;
    dbEditError.textContent = text || '';
    dbEditError.hidden = !text;
  }

  function syncNoteCount() {
    if (!dbNoteCount) return;
    const len = dbEditNote && dbEditNote.value ? dbEditNote.value.length : 0;
    dbNoteCount.textContent = `${len} / ${MAX_NOTE}`;
  }

  function updateHit() {
    if (!dbHit) return;
    const key = urlKeyOf(targetDbUrlEl ? targetDbUrlEl.value : '');
    const hit = key ? bookmarks.find((b) => urlKeyOf(b.url) === key) : null;
    dbHit.hidden = !hit;
    dbHit.textContent = hit ? hit.name || hit.url : '';
  }

  function syncAddButton() {
    if (!dbAddBtn) return;
    dbAddBtn.disabled = !(targetDbUrlEl && targetDbUrlEl.value.trim());
  }

  function buildListRow(bookmark, isActive) {
    const row = document.createElement('div');
    const isCurrent = urlKeyOf(targetDbUrlEl ? targetDbUrlEl.value : '') === urlKeyOf(bookmark.url);
    row.className = 'db-item' + (isActive ? ' is-active' : '') + (isCurrent ? ' is-current' : '');
    row.dataset.id = bookmark.id;
    row.title = bookmark.url;

    const main = document.createElement('div');
    main.className = 'db-item-main';

    const nameEl = document.createElement('div');
    nameEl.className = 'db-item-name';
    nameEl.textContent = bookmark.name || bookmark.url;

    const noteEl = document.createElement('div');
    noteEl.className = 'db-item-note';
    noteEl.textContent = bookmark.note || (bookmark.name ? bookmark.url : '');

    main.appendChild(nameEl);
    main.appendChild(noteEl);

    const side = document.createElement('div');
    side.className = 'db-item-side';
    side.textContent = relativeTime(bookmark.lastUsedAt) || '未使用';

    const actions = document.createElement('div');
    actions.className = 'db-item-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'db-act';
    editBtn.textContent = '编辑';
    editBtn.addEventListener('click', (e) => {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      openEditPanel(bookmark, false);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'db-act danger' + (pendingDeleteId === bookmark.id ? ' is-confirm' : '');
    delBtn.textContent = pendingDeleteId === bookmark.id ? '确认删除' : '删除';
    delBtn.addEventListener('click', (e) => {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      handleDelete(bookmark.id);
    });

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    row.appendChild(main);
    row.appendChild(side);
    row.appendChild(actions);
    row.addEventListener('click', () => selectBookmark(bookmark));
    return row;
  }

  function renderList() {
    if (!dbList) return;
    const keyword = (dbSearchInput && dbSearchInput.value ? dbSearchInput.value : '').trim().toLowerCase();
    const visible = bookmarks.filter((b) => {
      if (!keyword) return true;
      return `${b.name} ${b.note} ${b.url}`.toLowerCase().includes(keyword);
    });

    dbList.innerHTML = '';
    activeIndex = -1;
    visible.forEach((bookmark) => {
      dbList.appendChild(buildListRow(bookmark, false));
    });

    if (dbEmpty) {
      if (bookmarks.length === 0) {
        dbEmpty.hidden = false;
        dbEmpty.textContent = '还没有常用表格，粘贴链接后点下面收藏';
      } else if (visible.length === 0) {
        dbEmpty.hidden = false;
        dbEmpty.textContent = '没有匹配的常用表格';
      } else {
        dbEmpty.hidden = true;
        dbEmpty.textContent = '';
      }
    }
  }

  function moveActive(delta) {
    const rows = dbList && dbList.children ? dbList.children : [];
    const count = rows.length;
    if (!count) return;
    activeIndex = activeIndex < 0
      ? (delta > 0 ? 0 : count - 1)
      : (activeIndex + delta + count) % count;
    for (let i = 0; i < count; i++) {
      rows[i].classList.toggle('is-active', i === activeIndex);
    }
  }

  function openPanel() {
    if (dbEditPanel) dbEditPanel.hidden = true;
    if (dbPanel) dbPanel.hidden = false;
    setAttr(dbToggleBtn, 'aria-expanded', 'true');
    if (dbToggleBtn) dbToggleBtn.classList.add('is-open');
    if (dbSearchInput) dbSearchInput.value = '';
    pendingDeleteId = null;
    editingId = null;
    renderList();
  }

  function syncEditHint() {
    if (!dbEditHint) return;
    const key = urlKeyOf(dbEditUrl ? dbEditUrl.value : '');
    if (!key) {
      dbEditHint.hidden = true;
      dbEditHint.textContent = '';
      return;
    }
    const dup = bookmarks.find((b) => b.id !== editingId && urlKeyOf(b.url) === key);
    if (!dup) {
      dbEditHint.hidden = true;
      dbEditHint.textContent = '';
      dbEditHint.classList.remove('is-warn');
      return;
    }
    // 编辑态改成别人的链接会保存失败，提示要说得不一样，否则用户以为还能存
    const isEditingExisting = bookmarks.some((b) => b.id === editingId);
    dbEditHint.hidden = false;
    dbEditHint.classList.toggle('is-warn', isEditingExisting);
    dbEditHint.textContent = isEditingExisting
      ? `这个链接已被「${dup.name || dup.url}」使用，换一个链接才能保存。`
      : `这个链接已经在常用表格里，保存会更新「${dup.name || dup.url}」。`;
  }

  function openEditPanel(bookmark, isNew) {
    editingId = bookmark.id;
    if (dbPanel) dbPanel.hidden = true;
    if (dbEditPanel) dbEditPanel.hidden = false;
    setEditError('');
    if (dbEditName) dbEditName.value = bookmark.name || '';
    if (dbEditUrl) dbEditUrl.value = bookmark.url || '';
    if (dbEditNote) dbEditNote.value = bookmark.note || '';
    syncNoteCount();
    syncEditHint();
    // 编辑已有条目时最常改的是备注，直接落焦；新建时先让人填名称
    focusEl(isNew ? dbEditName : dbEditNote);
  }

  function closePanels() {
    if (dbPanel) dbPanel.hidden = true;
    if (dbEditPanel) dbEditPanel.hidden = true;
    editingId = null;
    pendingDeleteId = null;
    if (pendingDeleteTimer) {
      clearTimeout(pendingDeleteTimer);
      pendingDeleteTimer = null;
    }
    setAttr(dbToggleBtn, 'aria-expanded', 'false');
    if (dbToggleBtn) dbToggleBtn.classList.remove('is-open');
  }

  async function persistBookmarks() {
    try {
      await setStorageData({ [DB_STORE_KEY]: bookmarks });
      return true;
    } catch (e) {
      return e && e.message ? e.message : '存储写入失败';
    }
  }

  async function selectBookmark(bookmark) {
    if (targetDbUrlEl) targetDbUrlEl.value = bookmark.url;
    bookmark.lastUsedAt = Date.now();
    closePanels();
    updateHit();
    syncAddButton();
    try {
      await setStorageData({
        [StorageKeys.FEISHU_DB_URL]: bookmark.url,
        [DB_STORE_KEY]: bookmarks
      });
    } catch (e) {
      // 链接已填进输入框，点「提取数据」时会再次尝试保存并给出明确提示
    }
  }

  function handleDelete(id) {
    if (pendingDeleteId !== id) {
      pendingDeleteId = id;
      if (pendingDeleteTimer) clearTimeout(pendingDeleteTimer);
      pendingDeleteTimer = setTimeout(() => {
        pendingDeleteId = null;
        pendingDeleteTimer = null;
        renderList();
      }, CONFIRM_DELETE_MS);
      renderList();
      return;
    }
    bookmarks = bookmarks.filter((b) => b.id !== id);
    pendingDeleteId = null;
    if (pendingDeleteTimer) {
      clearTimeout(pendingDeleteTimer);
      pendingDeleteTimer = null;
    }
    persistBookmarks();
    updateHit();
    renderList();
  }

  function startAddBookmark() {
    const url = targetDbUrlEl ? targetDbUrlEl.value.trim() : '';
    if (!url) {
      focusEl(targetDbUrlEl);
      return;
    }
    // 一律开空白新建：输入框里可能是上次预填的旧链接，
    // 按链接命中就跳编辑，会让人以为「收藏」变成了「改上一条」。
    // 链接撞车交给保存时处理（更新那一条，不新增重复记录）。
    const duplicated = bookmarks.find((b) => urlKeyOf(b.url) === urlKeyOf(url));
    if (!duplicated && bookmarks.length >= MAX_BOOKMARKS) {
      if (dbPanel) dbPanel.hidden = false;
      if (dbEditPanel) dbEditPanel.hidden = true;
      if (dbEmpty) {
        dbEmpty.hidden = false;
        dbEmpty.textContent = `最多收藏 ${MAX_BOOKMARKS} 个，先删掉不用的`;
      }
      return;
    }
    openEditPanel({ id: makeBookmarkId(), url, name: '', note: '', updatedAt: 0, lastUsedAt: 0 }, true);
  }

  async function saveEditPanel() {
    const name = (dbEditName && dbEditName.value ? dbEditName.value : '').trim().slice(0, MAX_NAME);
    const url = (dbEditUrl && dbEditUrl.value ? dbEditUrl.value : '').trim();
    const note = (dbEditNote && dbEditNote.value ? dbEditNote.value : '').trim().slice(0, MAX_NOTE);

    if (!url) {
      setEditError('链接不能为空。');
      return;
    }
    if (!isHttpUrl(url)) {
      setEditError('链接需要以 http:// 或 https:// 开头。');
      return;
    }
    const existing = bookmarks.find((b) => b.id === editingId);
    const duplicated = bookmarks.find((b) => b.id !== editingId && urlKeyOf(b.url) === urlKeyOf(url));

    // 编辑态把链接改成别人已用的，是真冲突，直接拒绝；
    // 新建态撞车说明这条本来就在列表里，更新它而不是再插一条重复的。
    if (existing && duplicated) {
      setEditError('链接与已有收藏重复，未保存。');
      return;
    }

    const target = existing || duplicated;
    if (target) {
      target.url = url;
      target.name = name;
      target.note = note;
      target.updatedAt = Date.now();
    } else {
      bookmarks.push({
        id: makeBookmarkId(),
        url,
        name,
        note,
        updatedAt: Date.now(),
        lastUsedAt: 0
      });
    }

    const result = await persistBookmarks();
    if (result !== true) {
      setEditError(`保存失败：${result}`);
      return;
    }
    closePanels();
    updateHit();
    syncAddButton();
  }

  if (dbToggleBtn) {
    dbToggleBtn.addEventListener('click', () => {
      if (dbPanel && dbPanel.hidden) openPanel();
      else closePanels();
    });
  }
  if (dbAddBtn) dbAddBtn.addEventListener('click', startAddBookmark);
  if (dbEditBack) dbEditBack.addEventListener('click', () => { openPanel(); });
  if (dbEditCancel) dbEditCancel.addEventListener('click', () => { closePanels(); });
  if (dbEditSave) dbEditSave.addEventListener('click', saveEditPanel);
  if (dbEditNote) dbEditNote.addEventListener('input', syncNoteCount);
  if (dbEditUrl) dbEditUrl.addEventListener('input', syncEditHint);
  if (dbSearchInput) {
    dbSearchInput.addEventListener('input', renderList);
    dbSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveActive(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveActive(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const row = activeIndex >= 0 && dbList && dbList.children ? dbList.children[activeIndex] : null;
        const bookmark = row ? bookmarks.find((b) => b.id === row.dataset.id) : null;
        if (bookmark) selectBookmark(bookmark);
      } else if (e.key === 'Escape') {
        closePanels();
      }
    });
  }

  // 点击面板外部收起。用 click 而非 mousedown：点下拉按钮时先关闭再被自身逻辑打开会闪
  document.addEventListener('click', (e) => {
    if (dbPanel && dbPanel.hidden && dbEditPanel && dbEditPanel.hidden) return;
    const target = e ? e.target : null;
    if (dbToggleBtn && typeof dbToggleBtn.contains === 'function' && target && dbToggleBtn.contains(target)) return;
    if (dbPanel && typeof dbPanel.contains === 'function' && target && dbPanel.contains(target)) return;
    if (dbEditPanel && typeof dbEditPanel.contains === 'function' && target && dbEditPanel.contains(target)) return;
    if (targetDbUrlEl && target === targetDbUrlEl) return;
    closePanels();
  });

  document.addEventListener('keydown', (e) => {
    if (e && e.key === 'Escape') closePanels();
  });

  if (targetDbUrlEl) {
    targetDbUrlEl.addEventListener('input', () => {
      updateHit();
      syncAddButton();
    });
    // 当前页是飞书文档就用自己的链接，否则沿用上次用过的，省掉重复粘贴
    const prefill = feishuDocUrlOf(tab.url) || settings[StorageKeys.FEISHU_DB_URL] || '';
    if (prefill) targetDbUrlEl.value = prefill;
    syncAddButton();
    updateHit();
  }

  // 截图字段面板：展示当前区域尺寸，并提供本次临时重选入口
  function renderShotPanel(rule) {
    const shotFields = (rule.fields || []).filter(f => f.type === 'screenshot');
    if (shotFields.length === 0) {
      shotPanel.classList.add('hidden');
      return;
    }
    shotPanel.classList.remove('hidden');
    shotFieldList.innerHTML = '';

    shotFields.forEach((field) => {
      const row = document.createElement('div');
      row.className = 'flex items-center gap-2 text-xs';

      const nameEl = document.createElement('div');
      nameEl.className = 'min-w-0 flex-1 truncate text-gray-600';
      nameEl.textContent = field.name;
      nameEl.title = field.name;

      const metaEl = document.createElement('span');
      const size = field.region
        ? field.region.mode === 'module' ? `${field.region.modules.length} 个模块` : `${Math.round(field.region.width)}×${Math.round(field.region.height)}`
        : '未框选';
      metaEl.className = 'shrink-0 text-[10px] ' + (field.__overridden ? 'text-blue-600 font-medium' : 'text-gray-400');
      metaEl.textContent = field.__overridden ? `${size} · 本次重选` : size;

      const btn = document.createElement('button');
      btn.className = 'shrink-0 text-[10px] text-purple-600 border border-purple-200 hover:bg-purple-50 rounded px-2 py-1 transition';
      btn.textContent = '重选';
      btn.title = '在网页上重新框选该字段的截图区域（仅本次生效，不改动已保存的规则）';
      btn.addEventListener('click', () => repickRegion(rule, field));

      row.append(nameEl, metaEl, btn);
      shotFieldList.appendChild(row);
    });

    clearOverridesBtn.classList.toggle('hidden', !shotFields.some(f => f.__overridden));
  }

  clearOverridesBtn.addEventListener('click', async () => {
    const key = ruleKeyOf(matchedRules[ruleSelector.value] || {});
    const next = { ...regionOverrides };
    delete next[key];
    try {
      await setStorageData({ [StorageKeys.TEMP_REGION_OVERRIDES]: next });
    } catch (e) {
      showError('保存失败：' + e.message);
      return;
    }
    location.reload();
  });

  async function repickRegion(rule, field) {
    const moduleMode = field.region?.mode === 'module';
    shotHint.textContent = moduleMode ? '请在网页选择模块，完成后重新打开此窗口。' : '请在网页拖拽框选，完成后重新打开此窗口。';
    shotHint.classList.remove('hidden');

    const message = {
      action: moduleMode ? 'START_MODULE_PICK' : 'START_REGION_PICK',
      payload: { ruleKey: ruleKeyOf(rule), fieldName: field.name }
    };

    let response = await sendTabMessage(tab.id, message);
    if (response && response.error) {
      // 内容脚本尚未注入时按需注入并重试
      await new Promise((resolve) => {
        chrome.scripting.executeScript(
          { target: { tabId: tab.id }, files: ['content/module-capture.js', 'content/content.js'] },
          () => resolve()
        );
      });
      response = await sendTabMessage(tab.id, message);
    }

    if (response && response.error) {
      shotHint.className = 'text-[10px] text-red-500 leading-relaxed';
      shotHint.textContent = '无法启动框选：' + response.error;
      shotHint.classList.remove('hidden');
    } else {
      shotHint.className = 'text-[10px] text-amber-600 leading-relaxed';
    }
  }

  // 2. Click Extract -> Message Content Script -> Show Preview
  extractBtn.addEventListener('click', async () => {
    const selectedIdx = ruleSelector.value;
    if (selectedIdx !== '__all__' && (selectedIdx === '' || !matchedRules[selectedIdx])) return;

    const dbUrl = targetDbUrlEl.value.trim();
    if (!dbUrl) {
      alert("请先填写目标飞书表格链接！");
      return;
    }
    closePanels();
    // 命中收藏时顺手刷新「上次使用」，下拉里的相对时间才有意义
    const usedBookmark = bookmarks.find((b) => urlKeyOf(b.url) === urlKeyOf(dbUrl));
    if (usedBookmark) usedBookmark.lastUsedAt = Date.now();
    try {
      await setStorageData(usedBookmark
        ? { [StorageKeys.FEISHU_DB_URL]: dbUrl, [DB_STORE_KEY]: bookmarks }
        : { [StorageKeys.FEISHU_DB_URL]: dbUrl });
    } catch (e) {
      showError('保存失败：' + e.message);
      return;
    }

    currentRule = matchedRules[selectedIdx];
    showView(loadingView);
    setLoadingText('正在抓取页面数据...');

    try {
      const rulesToRun = selectedIdx === '__all__' ? matchedRules : [currentRule];
      const responses = [];
      const merged = await executeRuleBatch(rulesToRun, async (rule, index) => {
        currentRule = rule;
        if (responses[index]) return handleExtractResponse(responses[index], rule);
        const group = planTextRead(rulesToRun, index);
        const message = { action: 'EXTRACT_DATA', rule: group?.rule || rule };
        setLoadingText(`正在抓取 ${index + 1}/${rulesToRun.length}：${rule.name || '规则'}`);
        let response = await sendTabMessage(tab.id, message);
        if (response?.transportError) {
          await new Promise((resolve, reject) => {
            chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content/module-capture.js', 'content/content.js'] }, () => {
              if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
              else resolve();
            });
          });
          response = await sendTabMessage(tab.id, message);
        }
        if (!group) return handleExtractResponse(response, rule);
        group.split(response).forEach((part, offset) => { responses[index + offset] = part; });
        return handleExtractResponse(responses[index], rule);
      });
      currentRule = { matchField: merged.matchField };
      extractedData = merged.data;
      previewWarnings = merged.warnings;
      renderPreview(extractedData);
      renderShotWarning();
      showView(previewView);
    } catch (e) {
      extractedData = null;
      showError('抓取失败：' + e.message);
    }
  });

  async function handleExtractResponse(response, rule) {
    if (!response || response.error) {
      throw new Error(response?.error || '未收到页面提取结果，请刷新网页后重试。');
    }
    extractedData = response.data || {};
    previewWarnings = [];
    if (response.preActionWarning) previewWarnings.push(response.preActionWarning);

    // 文本字段没命中元素时明确说出来，否则用户只看到「未找到」无从排查
    if (Array.isArray(response.missing) && response.missing.length > 0) {
      previewWarnings.push(
        `未找到，已跳过：${response.missing.join('、')}`
      );
    }

    // 截图字段需要先滚动定位再逐张捕获，与文本字段分开处理
    try {
      await captureScreenshotFields(tab.id, rule);
    } catch (e) {
      console.error('[Scraper] 截图流程异常:', e);
      previewWarnings.push(`截图流程异常：${e.message || e}`);
    }

    return { data: extractedData, warnings: [...previewWarnings] };
  }

  async function captureScreenshotFields(tabId, rule) {
    const shotFields = (rule.fields || []).filter(f => f.type === 'screenshot');
    if (shotFields.length === 0) return;

    const ready = [];
    for (const field of shotFields) {
      if (field.region && field.region.width && field.region.height) {
        ready.push(field);
      } else {
        previewWarnings.push(`「${field.name}」未配置截图区域，已跳过`);
      }
    }

    for (let i = 0; i < ready.length; i++) {
      const field = ready[i];
      setLoadingText(`正在截取区域 ${i + 1}/${ready.length}：${field.name}`);

      const prepared = await sendTabMessage(tabId, { action: 'PREPARE_REGION', region: field.region });
      if (!prepared || prepared.error) {
        previewWarnings.push(`「${field.name}」${prepared ? prepared.error : '定位区域失败'}`);
        continue;
      }
      if (prepared.warning) {
        previewWarnings.push(`「${field.name}」${prepared.warning}`);
      }

      const shot = await sendRuntimeMessage({ action: 'CAPTURE_REGION', tabId, rect: prepared.rect });
      if (shot && shot.success && shot.dataUrl) {
        extractedData[field.name] = shot.dataUrl;
      } else {
        previewWarnings.push(`「${field.name}」截图失败：${shot ? (shot.error || '未知错误') : '无响应'}`);
      }
    }
  }

  function renderPreview(data) {
    previewDataContainer.innerHTML = '';
    const table = document.createElement('table');
    table.className = "w-full text-left border-collapse";

    for (const [key, value] of Object.entries(data)) {
      const tr = document.createElement('tr');
      tr.className = "border-b border-gray-100 last:border-0";

      const tdKey = document.createElement('td');
      tdKey.className = "py-2 pr-2 font-medium text-gray-600 w-1/3 truncate align-top";
      tdKey.textContent = key;
      tdKey.title = key;

      const tdVal = document.createElement('td');
      tdVal.className = "py-2 break-all text-gray-900";

      if (value === null || value === undefined) {
        tdVal.innerHTML = `<span class="text-gray-400 italic">未找到</span>`;
      } else if (isImageDataUrl(value)) {
        const img = document.createElement('img');
        img.src = value;
        img.className = 'max-w-full rounded border border-gray-200 block';
        img.alt = key;
        tdVal.appendChild(img);
        const meta = document.createElement('div');
        meta.className = 'text-[10px] text-gray-400 mt-1';
        meta.textContent = '区域截图';
        tdVal.appendChild(meta);
      } else {
        // Trim length for display if too long
        const text = String(value);
        tdVal.textContent = text.length > 100 ? text.substring(0, 100) + '...' : text;
      }

      tr.appendChild(tdKey);
      tr.appendChild(tdVal);
      table.appendChild(tr);
    }
    previewDataContainer.appendChild(table);
  }

  function renderShotWarning() {
    if (previewWarnings.length === 0) {
      shotWarning.classList.add('hidden');
      shotWarning.textContent = '';
      return;
    }
    shotWarning.classList.remove('hidden');
    shotWarning.textContent = previewWarnings.join('；');
  }

  // 3. Confirm Push
  confirmPushBtn.addEventListener('click', async () => {
    if (extractedData && !Object.values(extractedData).some(value => value != null)) {
      showError('未抓取到可写入的数据。');
      return;
    }
    const dbUrl = targetDbUrlEl.value.trim();
    showView(loadingView);
    setLoadingText('正在写入飞书...');
    currentRequestId = `push-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    // 文本字段与截图字段分开传递，后端按表类型走不同的图片写入通道
    const recordData = {};
    const screenshots = {};
    for (const [key, value] of Object.entries(extractedData || {})) {
      if (value == null) continue;
      if (isImageDataUrl(value)) {
        screenshots[key] = value;
      } else {
        recordData[key] = value;
      }
    }

    const response = await sendRuntimeMessage({
      action: 'PUSH_TO_FEISHU',
      requestId: currentRequestId,
      recordData,
      screenshots,
      matchField: currentRule?.matchField || '',
      dbUrl
    });
    currentRequestId = null;

    if (!response || !response.success) {
      showError(response?.error || '后台没有返回写入结果，请先确认目标表格里是否已经多了一行。');
      return;
    }

    const warnings = (response.result && response.result.warnings) || [];
    const imageCount = Object.keys(screenshots).length;
    const operation = response.result?.operation === 'updated' ? '已更新匹配行' : '已新增一行';
    let msg = imageCount > 0 ? `${operation}（含 ${imageCount} 张截图）` : operation;
    if (warnings.length > 0) {
      // 提示只保留前两条，避免结果页被一长串说明淹掉
      const shown = warnings.slice(0, 2).join('；');
      msg += ` 但：${shown}${warnings.length > 2 ? ` 等 ${warnings.length} 项` : ''}`;
    }
    warnings.length > 0 ? showWarn(msg) : showSuccess(msg);
  });

  // View toggles
  cancelBtn.addEventListener('click', () => {
    showView(initView);
  });

  closeBtn.addEventListener('click', () => {
    window.close();
  });

  function setLoadingText(text) {
    if (loadingText) loadingText.textContent = text || '正在处理中...';
  }

  function showView(viewEl) {
    [initView, previewView, loadingView, resultView].forEach(v => v.classList.add('hidden'));
    viewEl.classList.remove('hidden');
  }

  // 错误文案统一走 shared/errors.js：一句结论 + 一句建议，原始报错折进「详情」
  function describe(raw) {
    if (typeof describeError === 'function') return describeError(raw);
    const text = String(raw == null ? '' : raw);
    return { title: text || '出错了', hint: '', detail: text };
  }

  function resetResult() {
    resultHint.textContent = '';
    resultHint.classList.add('hidden');
    resultDetail.textContent = '';
    resultDetail.classList.add('hidden');
    detailBtn.textContent = '详情';
    detailBtn.classList.add('hidden');
    resultDetailText = '';
  }

  detailBtn.addEventListener('click', () => {
    const opened = !resultDetail.classList.contains('hidden');
    resultDetail.textContent = opened ? '' : resultDetailText;
    resultDetail.classList.toggle('hidden', opened);
    detailBtn.textContent = opened ? '详情' : '收起';
  });

  function showError(msg) {
    const info = describe(msg);
    showView(resultView);
    resetResult();
    resultIcon.innerHTML = `<div class="w-10 h-10 mx-auto bg-red-50 text-red-500 rounded-full flex items-center justify-center mb-3"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg></div>`;
    resultMsg.className = "text-sm text-red-600 font-medium px-3 break-words";
    resultMsg.textContent = info.title;

    if (info.hint) {
      resultHint.textContent = info.hint;
      resultHint.classList.remove('hidden');
    }
    resultDetailText = info.detail && info.detail !== info.title ? info.detail : '';
    detailBtn.classList.toggle('hidden', !resultDetailText);
  }

  function showSuccess(msg) {
    showView(resultView);
    resetResult();
    resultIcon.innerHTML = `<div class="w-10 h-10 mx-auto bg-green-50 text-green-500 rounded-full flex items-center justify-center mb-3"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg></div>`;
    resultMsg.className = "text-sm text-green-600 font-medium px-3";
    resultMsg.textContent = msg;
  }

  function showWarn(msg) {
    showView(resultView);
    resetResult();
    resultIcon.innerHTML = `<div class="w-10 h-10 mx-auto bg-amber-50 text-amber-500 rounded-full flex items-center justify-center mb-3"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"></path></svg></div>`;
    resultMsg.className = "text-sm text-amber-600 font-medium px-3 break-words";
    resultMsg.textContent = msg;
  }
});
