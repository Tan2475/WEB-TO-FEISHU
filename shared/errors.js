// shared/errors.js
//
// 把飞书接口返回的英文错误码翻译成能看懂、能照做的提示。
// 每条规则给出：一句话结论（title）+ 可操作建议（hints），
// 原始信息保留在 detail 里，供需要排查时展开查看。

const ERROR_RULES = [
  // ==== 凭证 / 应用 ====
  {
    test: /not fully configured|未配置飞书|Feishu API is not fully configured/i,
    title: '还没填飞书应用凭证',
    hints: ['点弹窗右上角 ⚙️ 进入设置，填入飞书自建应用的 App ID 和 App Secret。']
  },
  {
    test: /Auth Error|invalid app_id|app_secret|(?:^|\D)(10003|10014|99991661|99991663)(?:\D|$)/i,
    title: '飞书应用凭证不对',
    hints: [
      '去设置页重新核对 App ID 和 App Secret，别把两个应用的值混着填。',
      '如果刚在飞书后台重置过密钥，要回到设置页把新的 App Secret 存一遍。'
    ]
  },

  // ==== 权限 ====
  {
    test: /(?:^|\D)(99991672|1061004|1770032|1254302|91403)(?:\D|$)|FORBIDDEN|permission denied|no permission/i,
    title: '这个应用没有这张表的权限',
    hints: [
      '到飞书开放平台给应用开通「多维表格」和「云空间」的编辑权限（bitable:app、drive:drive）。',
      '再把应用作为协作者加进这张多维表格，只开权限不加协作者仍然写不进去。'
    ]
  },

  // ==== 字段类型对不上 ====
  {
    test: /UrlFieldConvFail|1254068/,
    title: '有列是「超链接」类型，写进去的不是链接',
    hints: [
      '把这条规则里对应列的抓取类型改成「链接」，或在飞书里把该列的类型改成文本。',
      '如果是分享文案一类的文本，扩展会自动取里面的链接；取不到就会跳过该列。'
    ]
  },
  {
    test: /TextFieldConvFail|1254060/,
    title: '有列是文本类型，但写入内容不是纯文本',
    hints: ['检查抓取类型，别把图片或整段 HTML 塞进文本列。']
  },
  {
    test: /NumberFieldConvFail|1254061/,
    title: '有列是数字类型，但写入内容不是数字',
    hints: ['把该列的抓取类型换成数字，或先在网页上把「1.2万」这类写法处理成纯数字。']
  },
  {
    test: /DateTimeFieldConvFail|1254064/,
    title: '有列是日期类型，但写入内容不是日期',
    hints: ['该列只能放日期，比如 2026-12-01；纯文本请改用文本列。']
  },
  {
    test: /(?:Single|Multi)?SelectFieldConvFail|1254062|1254063/,
    title: '有列是单选/多选类型，但里边没有这个选项',
    hints: ['先在飞书里把要写入的选项补进该列，或把该列改成文本类型。']
  },
  {
    test: /AttachmentFieldConvFail|1254069/,
    title: '附件列写入失败',
    hints: ['确认应用中该列是附件类型，并已开通云空间上传权限（drive:drive）。']
  },
  {
    test: /FieldNameNotFound|1254045|1254005/,
    title: '表格里找不到这个名字的列',
    hints: ['列名要跟飞书表头一字不差（含空格和特殊符号），改完规则记得保存。']
  },

  // ==== 表格本身 ====
  {
    test: /(?:^|\D)(1310054|91402|1254001|1254003)(?:\D|$)|NOTEXIST|TableNotFound/i,
    title: '找不到这张表',
    hints: ['确认表格链接没被删改，且应用仍是这张表的协作者。']
  },
  {
    test: /1254290|1254291|TooManyRequest|write conflict|99991400/i,
    title: '飞书接口忙不过来了',
    hints: ['等十几秒再点一次；连续批量写入时建议放慢节奏。']
  },

  // ==== 链接 / 知识库 ====
  {
    test: /无效的飞书表格链接|无法识别为/,
    title: '这个链接不是飞书表格',
    hints: ['在飞书里打开目标表格，复制浏览器地址栏里的完整链接，再粘进来。']
  },
  {
    test: /缺少 table 参数/,
    title: '链接里少了 table 参数',
    hints: ['要在多维表格里选中具体那个数据表后再复制链接，或者直接复制浏览器地址栏。']
  },
  {
    test: /解析 Wiki 链接失败/,
    title: '打不开这个知识库节点',
    hints: ['给应用开通知识库权限（wiki:wiki），并确认它对该知识库空间可见。']
  },
  {
    test: /不支持的知识库节点类型/,
    title: '这个知识库节点不是表格',
    hints: ['只支持知识库里的多维表格和电子表格，文档、脑图之类写不进去。']
  },
  {
    test: /未找到子表|sheet 参数/,
    title: '链接里的 sheet 参数失效了',
    hints: ['重新打开目标子表，复制地址栏里的链接再试。']
  },
  {
    test: /读取该表格|获取电子表格信息失败|读取电子表格元信息失败|未能获取到分表/,
    title: '读不到这个电子表格的结构',
    hints: ['确认链接指向的是电子表格而不是别的类型，并给应用开通 sheets:spreadsheet 权限。']
  },
  {
    test: /不是普通数据表|无法按单元格写入/,
    title: '这个子表不是普通数据表',
    hints: ['电子表格里的图表、看板等特殊子表不能按单元格写入，请选中普通数据表。']
  },
  {
    test: /内嵌的多维表格|未能解析出/,
    title: '没能找到这个内嵌多维表格的入口',
    hints: ['给应用开通该多维表格的编辑权限后再试；实在不行就直接用多维表格本身的链接。']
  },

  // ==== 表头 / 字段匹配 ====
  {
    test: /未匹配电子表格表头/,
    title: '有字段名跟表头对不上',
    hints: ['电子表格是按第一行表头匹配列的，列名必须完全一致（空格、全角半角都算）。']
  },
  {
    test: /必须以第1行作为表头|第1行为空/,
    title: '这张电子表格没有表头',
    hints: ['把列名写到第一行，第一行留空的话无法确定数据该写进哪一列。']
  },
  {
    test: /唯一表头|表头.*重复/,
    title: '表头里有重名列',
    hints: ['匹配字段对应的列名必须唯一，把重复的列名改掉再试。']
  },
  {
    test: /没有可写入/,
    title: '这次没有能写进表格的数据',
    hints: [
      '预览里被跳过的字段会写明原因，先按提示补上抓取规则。',
      '如果所有字段都被跳过，就不会创建空记录。'
    ]
  },

  // ==== 匹配 / 更新 ====
  {
    test: /存在多条相同值|多行相同值|重复数据/,
    title: '匹配字段有重复值',
    hints: ['同一个值在表里出现了多次，扩展不敢猜该更新哪一行。先清掉重复行，或换一个唯一的匹配字段。']
  },
  {
    test: /未提取到有效值/,
    title: '匹配字段这次没抓到值',
    hints: ['匹配字段是定位用的锚点，抓不到就不敢写入。检查该字段的选择器，或先确认页面上有没有这条内容。']
  },
  {
    test: /查找匹配记录失败|读取匹配列失败|无法读取匹配工作表行数|分页异常/,
    title: '查找要更新的那一行时出错了',
    hints: ['多半是应用缺少这张表的读取权限，或表格结构刚被改动。确认权限后重试。']
  },

  // ==== 网络 ====
  {
    test: /Failed to fetch|NetworkError|net::ERR|network error|fetch 失败/i,
    title: '连不上飞书服务器',
    hints: ['检查网络或代理；如果开了代理软件，确认 open.feishu.cn 走的是直连。']
  },

  // ==== 页面上 / 扩展自身 ====
  {
    test: /无法获取当前页面URL/i,
    title: '读不到当前页面的地址',
    hints: ['在普通网页上打开这个扩展再试；chrome:// 开头的系统页、扩展页和 PDF 查看器不支持抓取。']
  },
  {
    test: /未抓取到可写入的数据/,
    title: '这次什么都没抓到',
    hints: ['确认页面内容已经加载出来；如果页面刚改版，重新拾取一次字段。']
  },
  {
    test: /等待页面响应超时|未收到后台|重新加载扩展|扩展连接已断开/,
    title: '扩展没响应',
    hints: ['到 chrome://extensions 点一下这个扩展的刷新按钮，再重新打开弹窗。']
  }
];

const FALLBACK_HINT = ['展开下面的技术细节看具体原因；看不懂就把那段话发给我。'];

/**
 * 把原始错误信息转换成 { title, hints, detail }。
 * 识别不出具体原因时，直接把原文当标题显示，不吞掉信息。
 */
function describeError(raw) {
  const text = typeof raw === 'string' ? raw.trim() : String(raw == null ? '' : raw);
  const rule = ERROR_RULES.find(item => item.test.test(text));
  if (!rule) {
    const title = text || '出错了，但没有拿到具体原因';
    return { title, hints: text ? FALLBACK_HINT.slice() : [], detail: text };
  }
  return { title: rule.title, hints: rule.hints.slice(), detail: text };
}

if (typeof self !== 'undefined') {
  self.describeError = describeError;
}
