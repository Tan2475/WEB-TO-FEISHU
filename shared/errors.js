// shared/errors.js
//
// 把飞书接口返回的错误码翻译成一句人话 + 一句怎么办。
// 提示只承担「发生了什么、下一步做什么」，技术细节留在 detail，默认不显示。

const ERROR_RULES = [
  // ==== 凭证 / 应用 ====
  {
    test: /not fully configured|未配置飞书|Feishu API is not fully configured/i,
    title: '还没填飞书凭证',
    hint: '到设置页填 App ID 和 App Secret'
  },
  {
    test: /Auth Error|invalid app_id|app_secret|(?:^|\D)(10003|10014|99991661|99991663)(?:\D|$)/i,
    title: '应用凭证不对',
    hint: '到设置页核对两个凭证值'
  },

  // ==== 权限 ====
  {
    test: /(?:^|\D)(99991672|1061004|1770032|1254302|91403)(?:\D|$)|FORBIDDEN|permission denied|no permission/i,
    title: '没有这张表的权限',
    hint: '把应用加成表格协作者并开通编辑权限'
  },

  // ==== 字段类型 ====
  {
    test: /UrlFieldConvFail|1254068/,
    title: '超链接列收到非链接内容',
    hint: '该列改成文本，或改抓「链接」'
  },
  {
    test: /TextFieldConvFail|1254060/,
    title: '文本列收到非文本内容',
    hint: '检查该列的抓取类型'
  },
  {
    test: /NumberFieldConvFail|1254061/,
    title: '数字列收到非数字内容',
    hint: '抓纯数字，或把该列改成文本'
  },
  {
    test: /DateTimeFieldConvFail|1254064/,
    title: '日期列收到非日期内容',
    hint: '该列只放日期，如 2026-12-01'
  },
  {
    test: /(?:Single|Multi)?SelectFieldConvFail|1254062|1254063/,
    title: '选项列里没有这个值',
    hint: '先在飞书补上选项，或改成文本列'
  },
  {
    test: /AttachmentFieldConvFail|1254069/,
    title: '附件列写入失败',
    hint: '确认该列是附件类型并开通云空间权限'
  },
  {
    test: /FieldNameNotFound|1254045|1254005/,
    title: '找不到这个列名',
    hint: '列名要和表头完全一致'
  },

  // ==== 表格本身 ====
  {
    test: /(?:^|\D)(1310054|91402|1254001|1254003)(?:\D|$)|NOTEXIST|TableNotFound/i,
    title: '找不到这张表',
    hint: '检查链接，确认应用仍是协作者'
  },
  {
    test: /1254290|1254291|TooManyRequest|write conflict|99991400/i,
    title: '飞书接口忙',
    hint: '等十几秒再试'
  },

  // ==== 链接 / 知识库 ====
  {
    test: /无效的飞书表格链接|无法识别为/,
    title: '这个链接不是飞书表格',
    hint: '复制浏览器地址栏的完整链接'
  },
  {
    test: /缺少 table 参数/,
    title: '链接缺 table 参数',
    hint: '选中具体数据表后再复制链接'
  },
  {
    test: /解析 Wiki 链接失败/,
    title: '打不开这个知识库节点',
    hint: '给应用开通知识库权限'
  },
  {
    test: /不支持的知识库节点类型/,
    title: '知识库节点不是表格',
    hint: '只支持多维表格和电子表格'
  },
  {
    test: /未找到子表|sheet 参数/,
    title: 'sheet 参数已失效',
    hint: '重新复制目标子表的链接'
  },
  {
    test: /读取该表格|获取电子表格信息失败|读取电子表格元信息失败|未能获取到分表/,
    title: '读不到表格结构',
    hint: '确认链接类型，并开通表格读取权限'
  },
  {
    test: /不是普通数据表|无法按单元格写入/,
    title: '这个子表不能按单元格写',
    hint: '请选中普通数据表'
  },
  {
    test: /内嵌的多维表格|未能解析出/,
    title: '找不到内嵌表格的入口',
    hint: '给应用开通该多维表格的编辑权限'
  },

  // ==== 表头 / 字段 ====
  {
    test: /未匹配电子表格表头/,
    title: '字段名和表头对不上',
    hint: '列名要完全一致，含空格和全角半角'
  },
  {
    test: /必须以第1行作为表头|第1行为空/,
    title: '表格缺表头',
    hint: '列名要写在第一行'
  },
  {
    test: /唯一表头|表头.*重复/,
    title: '表头有重名列',
    hint: '把重复的列名改掉'
  },
  {
    test: /没有可写入/,
    title: '这次没有可写入的数据',
    hint: '看预览里哪些字段被跳过了'
  },

  // ==== 匹配 / 更新 ====
  {
    test: /存在多条相同值|多行相同值|重复数据/,
    title: '匹配字段有重复值',
    hint: '先清理重复行，或换个唯一字段'
  },
  {
    test: /未提取到有效值/,
    title: '匹配字段没抓到值',
    hint: '检查该字段的拾取规则'
  },
  {
    test: /查找匹配记录失败|读取匹配列失败|无法读取匹配工作表行数|分页异常/,
    title: '查找目标行失败',
    hint: '确认应用有这张表的读取权限'
  },

  // ==== 网络 ====
  {
    test: /Failed to fetch|NetworkError|net::ERR|network error|fetch 失败/i,
    title: '连不上飞书',
    hint: '检查网络或代理'
  },

  // ==== 页面上 / 扩展自身 ====
  {
    test: /无法获取当前页面URL/i,
    title: '读不到页面地址',
    hint: '系统页和扩展页不支持抓取'
  },
  {
    test: /未抓取到可写入的数据/,
    title: '没抓到数据',
    hint: '确认内容已加载，或重新拾取字段'
  },
  {
    test: /等待页面响应超时|未收到后台|重新加载扩展|扩展连接已断开/,
    title: '扩展没响应',
    hint: '到扩展管理页点一次刷新'
  }
];

/**
 * 把原始错误信息转换成 { title, hint, detail }。
 * 识别不出原因时把原文当标题，至少不丢信息。
 */
function describeError(raw) {
  const text = typeof raw === 'string' ? raw.trim() : String(raw == null ? '' : raw);
  const rule = ERROR_RULES.find(item => item.test.test(text));
  if (!rule) {
    return { title: text || '出错了', hint: '', detail: text };
  }
  return { title: rule.title, hint: rule.hint, detail: text };
}

if (typeof self !== 'undefined') {
  self.describeError = describeError;
}
