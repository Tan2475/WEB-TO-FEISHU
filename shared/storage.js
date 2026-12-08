// shared/storage.js
// Utility for extension storage management

const StorageKeys = {
  FEISHU_APP_ID: 'FEISHU_APP_ID',
  FEISHU_APP_SECRET: 'FEISHU_APP_SECRET',
  FEISHU_DB_URL: 'FEISHU_DB_URL',
  SCRAPING_RULES: 'SCRAPING_RULES', // Array of rules
  TEMP_REGION_OVERRIDES: 'TEMP_REGION_OVERRIDES', // 临时区域覆盖：{ "规则名|url关键字": { 字段名: region } }
  // 常用表格收藏：Array<{ id, url, name, note, updatedAt, lastUsedAt }>，顺序即下拉展示顺序
  FEISHU_DB_URLS: 'FEISHU_DB_URLS'
};

async function getStorageData(keys) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(keys, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(result);
    });
  });
}

async function setStorageData(data) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set(data, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve();
    });
  });
}

// Ensure global scope availability if used broadly
if (typeof self !== 'undefined') {
  self.StorageKeys = StorageKeys;
  self.getStorageData = getStorageData;
  self.setStorageData = setStorageData;
}
