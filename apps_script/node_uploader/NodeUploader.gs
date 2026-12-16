/**
 * 南澳知識圖譜：節點上傳工具（Google Apps Script，綁定在資料試算表上）
 * 檔名：NodeUploader.gs，搭配 HTML 檔 NodeUploaderPage（Apps Script 不允許 .gs 和 .html 同名）
 *
 * 功能：
 *   1. 上傳文章 / 訪談稿 / PDF / Word / Excel，用 AI（Gemini 或 Claude）找出其中的節點與關係
 *   2. 和 nodes_ALL 既有節點比對相同或相似的名稱
 *   3. 使用者確認後，把新節點、新關係直接寫進試算表
 *
 * 設定（專案設定 → 指令碼屬性），兩把金鑰擇一：
 *   GEMINI_API_KEY     Google AI Studio 的金鑰（有免費額度）
 *   ANTHROPIC_API_KEY  Claude API 金鑰（付費）
 *   AI_PROVIDER        選填，gemini 或 claude；不填就看有哪把金鑰（兩把都有時用 Gemini）
 *   GEMINI_MODEL       選填，預設 gemini-flash-latest
 *   GEMINI_FALLBACK_MODELS 選填，主要模型忙碌時依序改用的模型，逗號分隔，預設 gemini-flash-lite-latest
 *   CLAUDE_MODEL       選填，預設 claude-opus-5-5
 *   NODES_SHEET        選填，比對用的節點表，預設 nodes_ALL
 *   LINKS_SHEET        選填，比對用的關係表，預設 link_ALL
 *
 * 和同一個 Apps Script 專案裡的其他檔案（例如 nanao-graph-sync.gs）共存：
 *   - 所有程式都包在 NodeUploader 裡，對外只有 nodeUploader 開頭的函式，不會撞名
 *   - 不定義 onOpen / doGet。選單是用「安裝式觸發條件」加上去的：
 *     在編輯器上方選 installNodeUploaderMenu，按「執行」一次即可
 */

var NodeUploader = (function () {
  const DEFAULTS = {
    CLAUDE_MODEL: 'claude-opus-5-5',
    GEMINI_MODEL: 'gemini-flash-latest',
    GEMINI_FALLBACK_MODELS: 'gemini-flash-lite-latest',
    NODES_SHEET: 'nodes_ALL',
    LINKS_SHEET: 'link_ALL',
    NODE_COLOR_SHEET: 'nodes_color',
    LINK_COLOR_SHEET: 'links_color',
  };

  // 試算表欄位名稱（不分大小寫）→ 程式內部欄位
  const NODE_FIELDS = {
    id: ['id'],
    node_Group: ['node_group', 'group'],
    info: ['info'],
    start_year: ['start_year'],
    end_year: ['end_year'],
    link: ['相關連結', 'link'],
  };
  const LINK_FIELDS = {
    node_A: ['node_a', 'source'],
    node_B: ['node_b', 'target'],
    label: ['label', 'relation', 'link_group'],
    info: ['info'],
    Date: ['date'],
  };

  // ───────────────────────── 工具函式 ─────────────────────────

  function prop_(key) {
    return PropertiesService.getScriptProperties().getProperty(key) || DEFAULTS[key] || '';
  }

  function ss_() {
    return SpreadsheetApp.getActive();
  }

  function sheet_(name) {
    const sh = ss_().getSheetByName(name);
    if (!sh) throw new Error('找不到工作表：' + name);
    return sh;
  }

  function readTable_(name) {
    const sh = sheet_(name);
    const values = sh.getDataRange().getValues();
    const headers = (values[0] || []).map(h => String(h).trim());
    return { sh, headers, rows: values.slice(1) };
  }

  function colIndex_(headers, aliases) {
    const lower = headers.map(h => h.toLowerCase());
    for (const a of aliases) {
      const i = lower.indexOf(a.toLowerCase());
      if (i >= 0) return i;
    }
    return -1;
  }

  function str_(v) {
    return v === null || v === undefined ? '' : String(v).trim();
  }

  // ───────────────────────── 給網頁讀的資料 ─────────────────────────

  function getContext() {
    const nodesT = readTable_(prop_('NODES_SHEET'));
    const iId = colIndex_(nodesT.headers, NODE_FIELDS.id);
    const iGroup = colIndex_(nodesT.headers, NODE_FIELDS.node_Group);
    const iInfo = colIndex_(nodesT.headers, NODE_FIELDS.info);
    if (iId < 0) throw new Error(prop_('NODES_SHEET') + ' 沒有 id 欄位');

    const nodes = [];
    const seen = {};
    nodesT.rows.forEach(r => {
      const id = str_(r[iId]);
      if (!id || seen[id]) return;
      seen[id] = true;
      nodes.push({
        id,
        group: iGroup >= 0 ? str_(r[iGroup]) : '',
        info: iInfo >= 0 ? str_(r[iInfo]).slice(0, 160) : '',
      });
    });

    const groups = {};
    nodes.forEach(n => n.group && (groups[n.group] = true));
    firstColumn_(DEFAULTS.NODE_COLOR_SHEET).forEach(g => (groups[g] = true));

    const labels = {};
    firstColumn_(DEFAULTS.LINK_COLOR_SHEET).forEach(l => (labels[l] = true));
    const linkPairs = [];
    try {
      const linksT = readTable_(prop_('LINKS_SHEET'));
      const ia = colIndex_(linksT.headers, LINK_FIELDS.node_A);
      const ib = colIndex_(linksT.headers, LINK_FIELDS.node_B);
      const il = colIndex_(linksT.headers, LINK_FIELDS.label);
      linksT.rows.forEach(r => {
        const a = str_(r[ia]), b = str_(r[ib]);
        if (a && b) linkPairs.push(a + '\u0001' + b);
        if (il >= 0 && str_(r[il])) labels[str_(r[il])] = true;
      });
    } catch (e) {
      // 關係表讀不到時仍可使用，只是不比對重複關係
    }

    const sheetNames = ss_().getSheets().map(s => s.getName());
    return {
      nodes,
      groups: Object.keys(groups),
      labels: Object.keys(labels),
      linkPairs,
      nodeSheets: sheetNames.filter(n => /^nodes?_/i.test(n) && !/color/i.test(n)),
      linkSheets: sheetNames.filter(n => /^links?_/i.test(n) && !/color/i.test(n)),
      defaultNodeSheet: prop_('NODES_SHEET'),
      defaultLinkSheet: prop_('LINKS_SHEET'),
      aiProvider: aiProvider_(),
    };
  }

  function firstColumn_(name) {
    try {
      const v = sheet_(name).getDataRange().getValues();
      return v.slice(1).map(r => str_(r[0])).filter(x => x && !x.startsWith('#'));
    } catch (e) {
      return [];
    }
  }

  // ───────────────────────── AI 分析 ─────────────────────────

  const EXTRACT_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['nodes', 'links'],
    properties: {
      nodes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'node_Group', 'info', 'start_year', 'end_year', 'existing_match', 'evidence'],
          properties: {
            id: { type: 'string', description: '節點名稱（簡短中文名）' },
            node_Group: { type: 'string', description: '分類，盡量沿用既有分類' },
            info: { type: 'string', description: '一到三句的節點說明，只根據資料內容' },
            start_year: { type: 'string', description: '西元起始年，不確定就留空字串' },
            end_year: { type: 'string', description: '西元結束年，不確定就留空字串' },
            existing_match: { type: 'string', description: '若和既有節點是同一個對象，填既有節點的 id；否則空字串' },
            evidence: { type: 'string', description: '資料中提到它的一小段原文' },
          },
        },
      },
      links: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['node_A', 'node_B', 'label', 'info', 'Date'],
          properties: {
            node_A: { type: 'string' },
            node_B: { type: 'string' },
            label: { type: 'string', description: '關係類型，盡量沿用既有類型' },
            info: { type: 'string', description: '一句話說明這個關係' },
            Date: { type: 'string', description: '關係發生的西元年，不確定就留空字串' },
          },
        },
      },
    },
  };

  /**
   * req: { text?: string, pdfBase64?: string, fileName?: string, note?: string }
   * 有 GEMINI_API_KEY 就用 Gemini（免費額度），否則用 Claude。AI_PROVIDER 可強制指定。
   */
  function extractNodes(req) {
    if (!req || (!str_(req.text) && !req.pdfBase64)) throw new Error('沒有可分析的內容');
    const provider = aiProvider_();
    if (!provider) throw new Error('還沒設定 AI 金鑰：請在「專案設定 → 指令碼屬性」加上 GEMINI_API_KEY 或 ANTHROPIC_API_KEY');

    const ctx = getContext();
    const system = buildSystemPrompt_(ctx);
    const userText = buildUserText_(ctx, req);
    const out = provider === 'claude' ? callClaude_(system, userText, req.pdfBase64) : callGemini_(system, userText, req.pdfBase64);
    out.provider = provider;
    return out;
  }

  function aiProvider_() {
    const p = PropertiesService.getScriptProperties();
    const forced = str_(p.getProperty('AI_PROVIDER')).toLowerCase();
    if (forced === 'claude' || forced === 'gemini') return forced;
    if (p.getProperty('GEMINI_API_KEY')) return 'gemini';
    if (p.getProperty('ANTHROPIC_API_KEY')) return 'claude';
    return '';
  }

  function buildSystemPrompt_(ctx) {
    return [
      '你協助整理「南澳知識圖譜」（宜蘭南澳 Klesan 群泰雅族人文地景數位典藏）的資料。',
      '從使用者提供的資料中找出值得成為知識圖譜節點的對象：人物、部落與地點、組織、事件、物件、計畫與行動、文獻等。',
      '規則：',
      '- 只收資料裡明確提到、而且有具體內容可寫的對象，不要收泛稱（例如「居民」「政府」）。',
      '- id 用最常見、最完整的中文名稱；族語名稱可寫在 info 裡。',
      '- 如果某個對象和既有節點是同一個（包含別名、簡稱、不同寫法），existing_match 填既有節點的 id，id 也直接用既有 id；不是就填空字串。',
      '- node_Group 優先使用既有分類：' + ctx.groups.join('、') + '。',
      '- 關係 label 優先使用既有類型：' + ctx.labels.join('、') + '。',
      '- 關係的 node_A、node_B 必須是你輸出的節點 id 或既有節點 id。',
      '- 年份用西元年數字，不確定就留空字串。',
      '- info 用繁體中文，只寫資料中有根據的內容，不要自行補充。',
      '- evidence 摘一小段提到該節點的原文。',
    ].join('\n');
  }

  function buildUserText_(ctx, req) {
    const existing = ctx.nodes.map(n => n.id + '｜' + n.group).join('\n');
    return '<既有節點 格式="id｜分類">\n' + existing + '\n</既有節點>\n\n' +
      (req.fileName ? '檔名：' + req.fileName + '\n' : '') +
      (str_(req.note) ? '使用者補充說明：' + req.note + '\n' : '') +
      (str_(req.text) ? '<資料>\n' + req.text + '\n</資料>\n' : '（資料在附上的 PDF）\n') +
      '\n請列出資料中的節點與節點之間的關係。';
  }

  function parseJsonText_(text) {
    const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const out = JSON.parse(t);
    out.nodes = out.nodes || [];
    out.links = out.links || [];
    return out;
  }

  function callClaude_(system, userText, pdfBase64) {
    const apiKey = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY');
    if (!apiKey) throw new Error('還沒設定 ANTHROPIC_API_KEY');
    const content = [];
    if (pdfBase64) content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } });
    content.push({ type: 'text', text: userText });

    const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      payload: JSON.stringify({
        model: prop_('CLAUDE_MODEL'),
        max_tokens: 16000,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: EXTRACT_SCHEMA } },
        fallbacks: 'default',
        system,
        messages: [{ role: 'user', content }],
      }),
      muteHttpExceptions: true,
    });
    const code = res.getResponseCode();
    const data = JSON.parse(res.getContentText() || '{}');
    if (code !== 200) throw new Error('Claude API 錯誤（' + code + '）：' + ((data.error && data.error.message) || res.getContentText()));
    if (data.stop_reason === 'refusal') throw new Error('Claude 拒絕處理這份資料');
    if (data.stop_reason === 'max_tokens') throw new Error('資料太長，回覆被截斷，請分段上傳');
    const block = (data.content || []).find(b => b.type === 'text');
    if (!block) throw new Error('Claude 沒有回傳結果');
    return parseJsonText_(block.text);
  }

  function stripAdditionalProps_(schema) {
    return JSON.parse(JSON.stringify(schema, (k, v) => (k === 'additionalProperties' ? undefined : v)));
  }

  // 暫時性錯誤：過載、伺服器錯誤、每分鐘額度
  const GEMINI_RETRY_CODES = [429, 500, 502, 503, 504];
  const GEMINI_WAITS_MS = [3000, 8000]; // 每個模型最多重試 2 次
  const GEMINI_TIME_BUDGET_MS = 4 * 60 * 1000; // Apps Script 單次最多 6 分鐘，留一點餘裕

  function geminiModels_() {
    const list = [prop_('GEMINI_MODEL')].concat(
      prop_('GEMINI_FALLBACK_MODELS').split(',').map(s => s.trim()).filter(Boolean)
    );
    return list.filter((m, i) => m && list.indexOf(m) === i);
  }

  /** 依序嘗試各個 Gemini 模型，遇到暫時性錯誤就等一下重試；全部失敗時，有 Claude 金鑰就改用 Claude */
  function callGemini_(system, userText, pdfBase64) {
    const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
    if (!apiKey) throw new Error('還沒設定 GEMINI_API_KEY');
    const parts = [];
    if (pdfBase64) parts.push({ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } });
    parts.push({ text: userText });
    const payload = JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: stripAdditionalProps_(EXTRACT_SCHEMA),
        maxOutputTokens: 16000,
      },
    });

    const started = Date.now();
    const tried = [];
    let lastErr = null;
    for (const model of geminiModels_()) {
      for (let attempt = 0; attempt <= GEMINI_WAITS_MS.length; attempt++) {
        if (Date.now() - started > GEMINI_TIME_BUDGET_MS) break;
        const r = geminiOnce_(apiKey, model, payload);
        if (r.ok) {
          const out = parseJsonText_(r.text);
          out.model = model;
          out.retries = tried.length;
          return out;
        }
        tried.push(model + '：' + r.code);
        lastErr = r;
        if (!r.retryable) break; // 這個模型不能用（例如名稱錯誤），換下一個
        if (r.dailyQuota) break; // 今天的額度用完了，換下一個模型
        if (attempt < GEMINI_WAITS_MS.length) Utilities.sleep(GEMINI_WAITS_MS[attempt]);
      }
      if (lastErr && lastErr.fatal) break; // 金鑰錯誤、資料太長等，換模型也沒用
    }

    if (PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY') && !(lastErr && lastErr.fatal)) {
      const out = callClaude_(system, userText, pdfBase64);
      out.model = prop_('CLAUDE_MODEL') + '（Gemini 忙碌，改用 Claude）';
      out.providerFallback = 'claude';
      return out;
    }

    if (lastErr && lastErr.fatal) throw new Error(lastErr.message);
    const busy = lastErr && (lastErr.code === 503 || lastErr.code === 500 || lastErr.code === 502 || lastErr.code === 504);
    throw new Error(
      (busy ? 'Gemini 目前太多人使用，已自動重試仍失敗，請過幾分鐘再按一次「分析節點」。'
            : lastErr && lastErr.code === 429 ? 'Gemini 免費額度暫時用完了，請過幾分鐘再試；如果是今天的額度用完，台灣時間下午 4 點左右會重置。'
            : 'Gemini 呼叫失敗。') +
      '（嘗試紀錄：' + tried.join('、') + (lastErr && lastErr.message ? '；' + lastErr.message : '') + '）'
    );
  }

  function geminiOnce_(apiKey, model, payload) {
    let res;
    try {
      res = UrlFetchApp.fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
        { method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': apiKey }, payload, muteHttpExceptions: true }
      );
    } catch (e) {
      return { ok: false, code: 'network', retryable: true, message: String(e.message || e) };
    }
    const code = res.getResponseCode();
    let data = {};
    try { data = JSON.parse(res.getContentText() || '{}'); } catch (e) {}
    const msg = (data.error && data.error.message) || '';
    if (code === 200) {
      const cand = (data.candidates || [])[0];
      if (!cand) return { ok: false, code: 'empty', retryable: false, fatal: true, message: 'Gemini 沒有回傳結果' + (data.promptFeedback ? '：' + JSON.stringify(data.promptFeedback) : '') };
      if (cand.finishReason === 'MAX_TOKENS') return { ok: false, code: 'max_tokens', fatal: true, message: '資料太長，回覆被截斷，請分段上傳' };
      const text = ((cand.content && cand.content.parts) || []).map(p => p.text || '').join('');
      if (!text) return { ok: false, code: cand.finishReason || 'empty', retryable: true, message: 'Gemini 沒有回傳內容（' + cand.finishReason + '）' };
      return { ok: true, text };
    }
    if (GEMINI_RETRY_CODES.indexOf(code) >= 0) {
      return { ok: false, code, retryable: true, dailyQuota: code === 429 && /per ?day|daily/i.test(msg), message: msg };
    }
    if (code === 400 && /api key/i.test(msg) || code === 401 || code === 403) {
      return { ok: false, code, fatal: true, message: 'Gemini 金鑰有問題（' + code + '）：' + msg };
    }
    // 404 模型不存在等：換下一個模型
    return { ok: false, code, retryable: false, message: msg || res.getContentText().slice(0, 200) };
  }

  // ───────────────────────── 寫入試算表 ─────────────────────────

  /**
   * payload: {
   *   nodeSheet, linkSheet,
   *   nodes: [{id, node_Group, info, start_year, end_year, link}],
   *   links: [{node_A, node_B, label, info, Date}]
   * }
   */
  function commitRows(payload) {
    const lock = LockService.getDocumentLock() || LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const result = { nodesAdded: 0, linksAdded: 0, skippedNodes: [], skippedLinks: [] };

      // 以 nodes_ALL 與目標表的 id 為準再檢查一次，避免兩人同時寫入時重複
      const existingIds = {};
      [prop_('NODES_SHEET'), payload.nodeSheet].forEach(name => {
        try {
          const t = readTable_(name);
          const i = colIndex_(t.headers, NODE_FIELDS.id);
          if (i >= 0) t.rows.forEach(r => str_(r[i]) && (existingIds[str_(r[i])] = true));
        } catch (e) {}
      });

      const nodes = (payload.nodes || []).filter(n => {
        const id = str_(n.id);
        if (!id || existingIds[id]) {
          result.skippedNodes.push(id || '(空白)');
          return false;
        }
        existingIds[id] = true;
        return true;
      });
      if (nodes.length) result.nodesAdded = appendObjects_(payload.nodeSheet, NODE_FIELDS, nodes);

      const existingPairs = {};
      [prop_('LINKS_SHEET'), payload.linkSheet].forEach(name => {
        try {
          const t = readTable_(name);
          const ia = colIndex_(t.headers, LINK_FIELDS.node_A);
          const ib = colIndex_(t.headers, LINK_FIELDS.node_B);
          t.rows.forEach(r => (existingPairs[str_(r[ia]) + '\u0001' + str_(r[ib])] = true));
        } catch (e) {}
      });
      const links = (payload.links || []).filter(l => {
        const key = str_(l.node_A) + '\u0001' + str_(l.node_B);
        const rev = str_(l.node_B) + '\u0001' + str_(l.node_A);
        if (!str_(l.node_A) || !str_(l.node_B) || existingPairs[key] || existingPairs[rev]) {
          result.skippedLinks.push(str_(l.node_A) + ' → ' + str_(l.node_B));
          return false;
        }
        existingPairs[key] = true;
        return true;
      });
      if (links.length) result.linksAdded = appendObjects_(payload.linkSheet, LINK_FIELDS, links);

      return result;
    } finally {
      lock.releaseLock();
    }
  }

  function appendObjects_(sheetName, fields, objs) {
    const t = readTable_(sheetName);
    if (t.rows.length && t.sh.getRange(2, 1).getFormula()) {
      throw new Error('「' + sheetName + '」是用公式自動彙整的，直接寫入會被覆蓋，請改選其他工作表');
    }
    const map = {}; // 欄位 index → 物件 key
    Object.keys(fields).forEach(key => {
      const i = colIndex_(t.headers, fields[key]);
      if (i >= 0) map[i] = key;
    });
    if (!Object.keys(map).length) throw new Error('「' + sheetName + '」找不到對應的欄位標題');

    const rows = objs.map(o => t.headers.map((_, i) => (map[i] ? str_(o[map[i]]) : '')));
    // 從最後一列有內容的下一列開始寫
    const start = t.sh.getLastRow() + 1;
    t.sh.getRange(start, 1, rows.length, t.headers.length).setValues(rows);
    return rows.length;
  }

  return { getContext, extractNodes, commitRows };
})();

// ───────────────────────── 對外函式（名稱都以 nodeUploader 開頭）─────────────────────────

/** 執行一次：建立開啟試算表時加上「節點工具」選單的觸發條件 */
function installNodeUploaderMenu() {
  const ss = SpreadsheetApp.getActive();
  const exists = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'nodeUploaderOnOpen');
  if (!exists) ScriptApp.newTrigger('nodeUploaderOnOpen').forSpreadsheet(ss).onOpen().create();
  try { nodeUploaderOnOpen(); } catch (e) {} // 從編輯器執行時沒有試算表畫面，忽略
  Logger.log(exists ? '選單觸發條件已經存在' : '已建立選單觸發條件，重新整理試算表就會看到「節點工具」');
}

function nodeUploaderOnOpen() {
  SpreadsheetApp.getUi()
    .createMenu('節點工具')
    .addItem('上傳資料找節點', 'nodeUploaderShow')
    .addToUi();
}

function nodeUploaderShow() {
  const html = HtmlService.createHtmlOutputFromFile('NodeUploaderPage').setWidth(1200).setHeight(820);
  SpreadsheetApp.getUi().showModalDialog(html, '上傳資料找節點');
}

function nodeUploaderGetContext() { return NodeUploader.getContext(); }
function nodeUploaderExtract(req) { return NodeUploader.extractNodes(req); }
function nodeUploaderCommit(payload) { return NodeUploader.commitRows(payload); }
