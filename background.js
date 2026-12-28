const Pt = "qingyi_cache_v1";
const p = "translations", E = "contexts";
const M = /* @__PURE__ */ new Map(), L = /* @__PURE__ */ new Map();
let _ = null;
function _t() {
  return typeof indexedDB < "u" && indexedDB !== null;
}
function x() {
  return _t() ? _ || (_ = new Promise((t) => {
    try {
      const e = indexedDB.open(Pt, 1);
      e.onupgradeneeded = () => {
        const n = e.result;
        n.objectStoreNames.contains(p) || n.createObjectStore(p, { keyPath: "key" }).createIndex("createdAt", "createdAt"), n.objectStoreNames.contains(E) || n.createObjectStore(E, { keyPath: "key" }).createIndex("createdAt", "createdAt");
      }, e.onsuccess = () => t(e.result), e.onerror = () => t(null);
    } catch {
      t(null);
    }
  }), _) : Promise.resolve(null);
}
function ot(t) {
  let e = 3735928559 ^ t.length, n = 1103547991 ^ t.length;
  for (let o = 0; o < t.length; o++) {
    const r = t.charCodeAt(o);
    e = Math.imul(e ^ r, 2654435761), n = Math.imul(n ^ r, 1597334677);
  }
  return e = Math.imul(e ^ e >>> 16, 2246822507) ^ Math.imul(n ^ n >>> 13, 3266489909), n = Math.imul(n ^ n >>> 16, 2246822507) ^ Math.imul(e ^ e >>> 13, 3266489909), (n >>> 0).toString(16).padStart(8, "0") + (e >>> 0).toString(16).padStart(8, "0");
}
function kt(t) {
  const e = [
    t.provider,
    t.provider === "openai-compat" ? t.model : "gtx",
    t.provider === "openai-compat" ? t.style : "plain",
    t.highlightKeyPoints && t.provider === "openai-compat" && t.scene === "article" ? "hl1" : "hl0",
    t.targetLang,
    t.scene,
    t.text.trim()
  ].join("|");
  return `t_${ot(e)}_${e.length}`;
}
function vt(t) {
  const e = `${t.scene}|${t.targetLang}|${t.model}|${t.urlOrId}`;
  return `c_${ot(e)}`;
}
async function rt(t, e) {
  const n = t === p ? M : L, o = await x();
  if (!o) {
    const r = n.get(e);
    return r ? Date.now() - r.createdAt > 12096e5 ? (n.delete(e), null) : r.value : null;
  }
  return new Promise((r) => {
    try {
      const s = o.transaction(t, "readonly").objectStore(t).get(e);
      s.onsuccess = () => {
        const a = s.result;
        if (!a) return r(null);
        if (Date.now() - a.createdAt > 12096e5)
          return It(t, e), r(null);
        r(a.value);
      }, s.onerror = () => r(null);
    } catch {
      r(null);
    }
  });
}
async function It(t, e) {
  const n = await x();
  if (n)
    try {
      n.transaction(t, "readwrite").objectStore(t).delete(e);
    } catch {
    }
}
async function it(t, e, n, o) {
  const r = t === p ? M : L, i = { key: e, value: n, createdAt: Date.now() }, s = await x();
  if (!s) {
    if (r.set(e, i), r.size > o) {
      const a = r.keys().next().value;
      a && r.delete(a);
    }
    return;
  }
  await new Promise((a) => {
    try {
      const c = s.transaction(t, "readwrite"), u = c.objectStore(t);
      u.put(i);
      const l = u.count();
      l.onsuccess = () => {
        const f = l.result - o;
        if (f > 0) {
          const m = u.index("createdAt");
          let P = 0;
          const h = m.openCursor();
          h.onsuccess = () => {
            const S = h.result;
            S && P < f + 50 && (S.delete(), P++, S.continue());
          };
        }
      }, c.oncomplete = () => a(), c.onerror = () => a();
    } catch {
      a();
    }
  });
}
function Dt(t) {
  return rt(p, t);
}
function Nt(t, e) {
  return it(p, t, e, 5e3);
}
function Mt(t) {
  return rt(E, t);
}
function Lt(t, e) {
  return it(E, t, e, 500);
}
async function Ot() {
  const t = await x();
  if (!t)
    return { translations: M.size, contexts: L.size };
  const e = (r) => new Promise((i) => {
    try {
      const a = t.transaction(r, "readonly").objectStore(r).count();
      a.onsuccess = () => i(a.result), a.onerror = () => i(0);
    } catch {
      i(0);
    }
  }), [n, o] = await Promise.all([
    e(p),
    e(E)
  ]);
  return { translations: n, contexts: o };
}
async function Rt() {
  M.clear(), L.clear();
  const t = await x();
  t && await new Promise((e) => {
    try {
      const n = t.transaction([p, E], "readwrite");
      n.objectStore(p).clear(), n.objectStore(E).clear(), n.oncomplete = () => e(), n.onerror = () => e();
    } catch {
      e();
    }
  });
}
function $t(t) {
  if (!t) return [];
  const e = [];
  let n = 0;
  const o = (r) => {
    if (!r) return;
    const i = e[e.length - 1];
    i && i.type === "text" ? i.text += r : e.push({ type: "text", text: r });
  };
  for (; n < t.length; ) {
    const r = t.indexOf("==", n), i = t.indexOf("**", n);
    let s = -1, a = null;
    if (r !== -1 && (i === -1 || r < i) ? (s = r, a = "mark") : i !== -1 && (s = i, a = "bold"), s === -1 || !a) {
      o(t.slice(n));
      break;
    }
    const c = a === "mark" ? "==" : "**", u = t.indexOf(c, s + 2);
    if (u === -1) {
      o(t.slice(n, s + 2)), n = s + 2;
      continue;
    }
    s > n && o(t.slice(n, s));
    const l = t.slice(s + 2, u);
    !l || !l.trim() ? o(c + l + c) : e.push({ type: a, text: l }), n = u + 2;
  }
  return e;
}
function V(t) {
  return t ? $t(t).map((e) => e.text).join("") : "";
}
const at = "https://translate.googleapis.com/translate_a/single", Bt = 10, Ut = 3500, st = 3;
function ct(t) {
  const e = t.toLowerCase();
  return e === "zh-cn" || e === "zh-hans" || e === "zh" ? "zh-CN" : e === "zh-tw" || e === "zh-hk" || e === "zh-hant" ? "zh-TW" : t;
}
function Kt(t) {
  if (!Array.isArray(t) || !Array.isArray(t[0]))
    throw new Error("Google 翻译返回格式异常");
  const e = [];
  for (const n of t[0])
    Array.isArray(n) && typeof n[0] == "string" && e.push(n[0]);
  return e.join("");
}
async function ut(t, e, n = 2) {
  let o = null;
  for (let r = 0; r <= n; r++) {
    const i = new AbortController(), s = setTimeout(() => i.abort(), 15e3);
    try {
      const a = await fetch(t, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8"
        },
        body: e,
        signal: i.signal
      });
      if (a.ok) {
        const c = await a.json();
        return Kt(c);
      }
      if (a.status === 429 || a.status >= 500) {
        if (o = new Error(`Google 翻译请求受限 (${a.status})`), r < n) {
          await new Promise((c) => setTimeout(c, 400 * Math.pow(2, r)));
          continue;
        }
      } else
        throw new Error(`Google 翻译请求失败 (${a.status})`);
    } catch (a) {
      if (o = a instanceof Error ? a : new Error(String(a)), r < n) {
        await new Promise((c) => setTimeout(c, 400 * Math.pow(2, r)));
        continue;
      }
    } finally {
      clearTimeout(s);
    }
  }
  throw o ?? new Error("Google 翻译请求失败");
}
async function J(t, e) {
  if (!t.trim()) return t;
  const n = ct(e), o = `${at}?client=gtx&sl=auto&tl=${encodeURIComponent(n)}&dt=t`, r = `q=${encodeURIComponent(t)}`;
  return (await ut(o, r)).trim();
}
async function lt(t, e) {
  const n = new Array(t.length);
  let o = 0;
  async function r() {
    for (; o < t.length; ) {
      const s = o++;
      n[s] = await t[s]();
    }
  }
  const i = Array.from({ length: Math.min(e, t.length) }, () => r());
  return await Promise.all(i), n;
}
async function Gt(t, e) {
  if (t.length === 0) return [];
  if (t.length === 1)
    return [await J(t[0], e)];
  const n = `

[[QY9X7]]

`, o = /\s*\[\[\s*QY9X7\s*\]\]\s*/i, r = t.join(n), i = ct(e), s = `${at}?client=gtx&sl=auto&tl=${encodeURIComponent(i)}&dt=t`;
  try {
    const c = (await ut(s, `q=${encodeURIComponent(r)}`)).split(o);
    if (c.length === t.length)
      return c.map((u) => u.trim());
  } catch {
  }
  return lt(
    t.map((a) => () => J(a, e)),
    st
  );
}
async function jt(t, e) {
  if (t.length === 0) return [];
  const n = [];
  let o = [], r = 0;
  for (const s of t) {
    const a = s.length + 18;
    (o.length >= Bt || o.length > 0 && r + a > Ut) && (n.push(o), o = [], r = 0), o.push(s), r += a;
  }
  return o.length > 0 && n.push(o), (await lt(
    n.map((s) => () => Gt(s, e)),
    st
  )).flat();
}
const Ft = [
  { code: "zh-CN", label: "简体中文", englishName: "Simplified Chinese" },
  { code: "zh-TW", label: "繁體中文", englishName: "Traditional Chinese" },
  { code: "en", label: "English", englishName: "English" },
  { code: "ja", label: "日本語", englishName: "Japanese" },
  { code: "ko", label: "한국어", englishName: "Korean" }
], zt = {
  schemaVersion: 1,
  updatedAt: 0,
  targetLang: "zh-CN",
  webProvider: "google-free",
  youtubeProvider: "google-free",
  ai: {
    preset: "deepseek",
    baseUrl: "https://api.deepseek.com/v1",
    apiKey: "",
    model: "deepseek-flash",
    customPromptNote: ""
  },
  style: "natural",
  smartContext: !0,
  web: {
    displayMode: "bilingual",
    theme: "highlight-card",
    highlightKeyPoints: !0,
    highlightColor: "amber",
    firstLineIndent: !0,
    hoverTranslate: !0,
    showFloatingButton: !0,
    autoTranslateDomains: [],
    excludedDomains: []
  },
  youtube: {
    enabledByDefault: !0,
    displayMode: "bilingual",
    order: "translation-top",
    fontSize: 20,
    bgOpacity: 0.65,
    hoverPause: !1
  }
}, qt = {
  chromeSyncEnabled: !0,
  chromeSyncLastAt: null,
  chromeSyncBytes: 0,
  chromeSyncError: null,
  googleClientId: "",
  connected: !1,
  userEmail: "",
  autoSync: !0,
  encryptSync: !1,
  syncPassphrase: "",
  driveFileId: "",
  lastSyncedAt: null,
  lastRemoteModifiedTime: null,
  lastError: null,
  accessToken: null,
  tokenExpiresAt: 0
};
function z(t) {
  const e = Ft.find((n) => n.code === t);
  return e ? e.englishName : t;
}
function A(t, e = zt) {
  return !t || typeof t != "object" ? {
    ...e,
    ai: { ...e.ai },
    web: {
      ...e.web,
      autoTranslateDomains: [...e.web.autoTranslateDomains],
      excludedDomains: [...e.web.excludedDomains]
    },
    youtube: { ...e.youtube }
  } : {
    schemaVersion: 1,
    updatedAt: typeof t.updatedAt == "number" ? t.updatedAt : e.updatedAt,
    targetLang: typeof t.targetLang == "string" && t.targetLang.trim() ? t.targetLang : e.targetLang,
    webProvider: t.webProvider === "openai-compat" || t.webProvider === "google-free" ? t.webProvider : e.webProvider,
    youtubeProvider: t.youtubeProvider === "openai-compat" || t.youtubeProvider === "google-free" ? t.youtubeProvider : e.youtubeProvider,
    ai: {
      preset: t.ai?.preset === "deepseek" || t.ai?.preset === "openai" || t.ai?.preset === "custom" ? t.ai.preset : e.ai.preset,
      baseUrl: typeof t.ai?.baseUrl == "string" ? t.ai.baseUrl : e.ai.baseUrl,
      apiKey: typeof t.ai?.apiKey == "string" ? t.ai.apiKey : e.ai.apiKey,
      model: typeof t.ai?.model == "string" ? t.ai.model : e.ai.model,
      customPromptNote: typeof t.ai?.customPromptNote == "string" ? t.ai.customPromptNote : e.ai.customPromptNote
    },
    style: t.style === "natural" || t.style === "faithful" || t.style === "academic" ? t.style : e.style,
    smartContext: typeof t.smartContext == "boolean" ? t.smartContext : e.smartContext,
    web: {
      displayMode: t.web?.displayMode === "bilingual" || t.web?.displayMode === "translation-only" ? t.web.displayMode : e.web.displayMode,
      theme: t.web?.theme === "highlight-card" || t.web?.theme === "left-border" || t.web?.theme === "clean" ? t.web.theme : e.web.theme,
      highlightKeyPoints: typeof t.web?.highlightKeyPoints == "boolean" ? t.web.highlightKeyPoints : e.web.highlightKeyPoints,
      highlightColor: t.web?.highlightColor === "amber" || t.web?.highlightColor === "teal" || t.web?.highlightColor === "lavender" ? t.web.highlightColor : e.web.highlightColor,
      firstLineIndent: typeof t.web?.firstLineIndent == "boolean" ? t.web.firstLineIndent : e.web.firstLineIndent,
      hoverTranslate: typeof t.web?.hoverTranslate == "boolean" ? t.web.hoverTranslate : e.web.hoverTranslate,
      showFloatingButton: typeof t.web?.showFloatingButton == "boolean" ? t.web.showFloatingButton : e.web.showFloatingButton,
      autoTranslateDomains: Array.isArray(t.web?.autoTranslateDomains) ? t.web.autoTranslateDomains.filter((n) => typeof n == "string").map((n) => n.trim().toLowerCase()).filter(Boolean) : [...e.web.autoTranslateDomains],
      excludedDomains: Array.isArray(t.web?.excludedDomains) ? t.web.excludedDomains.filter((n) => typeof n == "string").map((n) => n.trim().toLowerCase()).filter(Boolean) : [...e.web.excludedDomains]
    },
    youtube: {
      enabledByDefault: typeof t.youtube?.enabledByDefault == "boolean" ? t.youtube.enabledByDefault : e.youtube.enabledByDefault,
      displayMode: t.youtube?.displayMode === "bilingual" || t.youtube?.displayMode === "translation-only" || t.youtube?.displayMode === "original-only" ? t.youtube.displayMode : e.youtube.displayMode,
      order: t.youtube?.order === "translation-top" || t.youtube?.order === "original-top" ? t.youtube.order : e.youtube.order,
      fontSize: typeof t.youtube?.fontSize == "number" && Number.isFinite(t.youtube.fontSize) ? Math.min(36, Math.max(12, Math.round(t.youtube.fontSize))) : e.youtube.fontSize,
      bgOpacity: typeof t.youtube?.bgOpacity == "number" && Number.isFinite(t.youtube.bgOpacity) ? Math.min(1, Math.max(0, t.youtube.bgOpacity)) : e.youtube.bgOpacity,
      hoverPause: typeof t.youtube?.hoverPause == "boolean" ? t.youtube.hoverPause : e.youtube.hoverPause
    }
  };
}
function dt(t, e) {
  if (e === "subtitle")
    switch (t) {
      case "faithful":
        return "字幕风格：准确贴近原话意思，同时保证口语顺畅，不做多余扩写。";
      case "academic":
        return "字幕风格：专业术语准确规范，句子仍须简练易扫读。";
      case "natural":
      default:
        return "字幕风格：像优秀民间字幕组一样，贴合说话人口气与语境，自然口语化、简洁好懂，绝不写成僵硬的书面报告体。";
    }
  switch (t) {
    case "faithful":
      return "风格要求：精准忠实，紧贴原文信息与逻辑层次，避免生硬倒装。";
    case "academic":
      return "风格要求：严谨专业，使用规范的学科术语与克制清晰的书面表达。";
    case "natural":
    default:
      return "风格要求：地道自然、本土化、细腻易读。按目标语言习惯重组长难句，彻底消除“翻译腔”（例如避免生硬的“当……的时候”“进行了……”“被……”堆砌），保留作者原本的语气与分寸。";
  }
}
function Yt(t) {
  const n = [
    `你是一位资深文学与科技译者，负责将网页文章段落精准、细腻、本土化地翻译成 ${z(t.targetLang)} (${t.targetLang})。`,
    "",
    "核心准则：",
    "1. 忠实原意：准确传达原文含义、逻辑关系、数字、语气和隐含态度，不无故增删事实，不过度脑补。",
    `2. ${dt(t.style, "article")}`,
    "3. 保留专业元素：行内代码、API 名称、函数名、URL、数学符号和约定俗成的英文专有名词（必要时括号简注）保持原样。"
  ];
  return t.highlightKeyPoints ? n.push(
    "4. 阅读重点强调（轻量克制）：",
    "   - 仅在较长段落（译文 ≥ 40 字）中，用 ==...== 标记 1～2 处最核心的观点或结论短语（柔和背景色强调）；",
    "   - 用 **...** 标记少量关键术语、核心结论词或重要数据；",
    "   - 标题、短句、列表标签保持纯净，绝对不要整段高亮或滥用粗体；",
    "   - 严禁输出任何 HTML 标签，只使用 ==...== 和 **...** 两种标记。"
  ) : n.push("4. 输出纯净译文，不要添加 ==、** 等标记或任何解释说明。"), n.push(
    "",
    "输出格式（严格遵守）：",
    '用户会提供若干带编号的 <p id="N">...</p> 段落。',
    '你必须按完全相同的 id 一一返回 <p id="N">译文</p>，不要遗漏、合并、拆分，也不要输出任何多余前言、注释或 Markdown 代码块。'
  ), t.contextSummary?.trim() && n.push("", "文章背景与术语表（用于保持全篇译名与语境一致）：", t.contextSummary.trim()), t.customPromptNote?.trim() && n.push("", "用户额外偏好：", t.customPromptNote.trim()), n.join(`
`);
}
function Ht(t) {
  const n = [
    `你是一位经验丰富的双语视频字幕译制者，负责将视频字幕准确、自然地翻译成 ${z(t.targetLang)} (${t.targetLang})。`,
    "",
    "核心准则：",
    "1. 忠实原话意思和说话人情绪，结合上下文处理省略、代词和口语习惯表达。",
    `2. ${dt(t.style, "subtitle")}`,
    "3. 字幕要简洁利落、适合快速扫读；专有名词、技术名词保持一致。",
    "4. 严禁输出 ==、** 或任何 HTML/Markdown 样式标记。",
    "",
    "输出格式（严格遵守）：",
    '用户会提供若干 <p id="N">...</p> 字幕句。',
    '你必须按完全相同的 id 一一返回 <p id="N">字幕译文</p>，不要合并、拆分或添加任何多余说明。'
  ];
  return t.contextSummary?.trim() && n.push("", "视频主题与核心术语参考：", t.contextSummary.trim()), t.recentDialogue && t.recentDialogue.length > 0 && n.push(
    "",
    "前文台词参考（仅用于理解语境，不要重新翻译输出）：",
    ...t.recentDialogue.slice(-4).map((o) => `- ${o}`)
  ), t.customPromptNote?.trim() && n.push("", "用户额外偏好：", t.customPromptNote.trim()), n.join(`
`);
}
function Xt(t) {
  const e = z(t.targetLang);
  return {
    system: `你是专业翻译前置分析助手。请阅读提供的${t.scene === "subtitle" ? "视频字幕" : "网页文章"}标题与节选，输出一段极精炼的中文背景说明（严格不超过 120 字），包含：1) 领域主题与文风/语气；2) 3～8 个关键术语或专有名词的推荐 ${e} 译法（格式如 "container→容器"）。直接输出结果，不要标题或客套话。`,
    user: `标题：${t.title || "（无标题）"}

节选：
${t.sampleText.slice(0, 2600)}`
  };
}
function Wt(t) {
  return t.replace(/<\/p>/gi, "<\\/p>");
}
function Q(t) {
  return t.map((e, n) => `<p id="${n}">${Wt(e)}</p>`).join(`
`);
}
function Z(t, e) {
  const n = new Array(e).fill(null);
  if (!t) return n;
  const o = t.replace(/^\s*```(?:xml|html|text)?\s*\n?/i, "").replace(/\n?\s*```\s*$/i, "").trim(), r = /<p\s+id=["'](\d+)["']\s*>([\s\S]*?)<\/p>/gi;
  let i, s = !1;
  for (; (i = r.exec(o)) !== null; ) {
    const a = Number.parseInt(i[1], 10);
    Number.isInteger(a) && a >= 0 && a < e && (n[a] = i[2].replace(/<\\\/p>/gi, "</p>").trim(), s = !0);
  }
  return !s && e === 1 && o.length > 0 && !o.includes("<p id=") && (n[0] = o), n;
}
function Vt(t) {
  const e = t.trim().replace(/\/+$/, "");
  if (!e)
    throw new Error("请先填写 API Base URL");
  return e.endsWith("/chat/completions") ? e : `${e}/chat/completions`;
}
async function I(t, e, n = {}) {
  const o = t.apiKey.trim(), r = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(t.baseUrl.trim());
  if (!o && !r)
    throw new Error("尚未填写 API Key，请在设置页配置或切换回免费 Google 翻译");
  if (!t.model.trim())
    throw new Error("尚未填写模型名称（例如 deepseek-flash）");
  const i = Vt(t.baseUrl), s = n.timeoutMs ?? 35e3, a = n.retries ?? 1, c = {
    "Content-Type": "application/json"
  };
  o && (c.Authorization = `Bearer ${o}`);
  const u = {
    model: t.model.trim(),
    messages: e,
    temperature: n.temperature ?? 0.25,
    stream: !1
  };
  n.maxTokens && (u.max_tokens = n.maxTokens);
  let l = null;
  for (let f = 0; f <= a; f++) {
    const m = new AbortController(), P = setTimeout(() => m.abort(), s);
    try {
      const h = await fetch(i, {
        method: "POST",
        headers: c,
        body: JSON.stringify(u),
        signal: m.signal
      }), S = await h.text();
      let B = null;
      try {
        B = JSON.parse(S);
      } catch {
      }
      if (h.ok) {
        const T = B?.choices?.[0]?.message?.content;
        if (typeof T != "string" || !T.trim())
          throw new Error("模型返回内容为空");
        return T.trim();
      }
      const W = B?.error?.message || S.slice(0, 180) || `HTTP ${h.status}`;
      if (h.status === 401 || h.status === 403)
        throw new Error(`API Key 无效或无权限 (${h.status})：${W}`);
      if (h.status === 404)
        throw new Error(`接口或模型不存在 (${h.status})：请检查 Base URL 与模型名`);
      if (l = new Error(`AI 请求失败 (${h.status})：${W}`), (h.status === 429 || h.status >= 500) && f < a) {
        await new Promise((T) => setTimeout(T, 600 * Math.pow(2, f)));
        continue;
      }
      throw l;
    } catch (h) {
      if (h instanceof Error && h.name === "AbortError" ? l = new Error("AI 请求超时，请稍后重试") : l = h instanceof Error ? h : new Error(String(h)), f < a && !l.message.includes("API Key") && !l.message.includes("不存在")) {
        await new Promise((S) => setTimeout(S, 500));
        continue;
      }
      throw l;
    } finally {
      clearTimeout(P);
    }
  }
  throw l ?? new Error("AI 请求失败");
}
async function Jt(t) {
  if (t.texts.length === 0) return [];
  const e = t.scene === "subtitle" ? Ht({
    targetLang: t.targetLang,
    style: t.style,
    contextSummary: t.contextSummary,
    recentDialogue: t.recentDialogue,
    customPromptNote: t.ai.customPromptNote
  }) : Yt({
    targetLang: t.targetLang,
    style: t.style,
    highlightKeyPoints: t.highlightKeyPoints,
    contextSummary: t.contextSummary,
    customPromptNote: t.ai.customPromptNote
  }), n = Q(t.texts), o = await I(
    t.ai,
    [
      { role: "system", content: e },
      { role: "user", content: n }
    ],
    { temperature: 0.25 }
  ), r = Z(o, t.texts.length), i = [];
  for (let s = 0; s < r.length; s++)
    r[s] === null && i.push(s);
  return i.length > 0 && await Promise.all(
    i.map(async (s) => {
      const a = await I(
        t.ai,
        [
          { role: "system", content: e },
          { role: "user", content: Q([t.texts[s]]) }
        ],
        { temperature: 0.2, retries: 1 }
      ), c = Z(a, 1);
      r[s] = c[0] ?? a.trim();
    })
  ), r.map((s, a) => s && s.trim() ? s.trim() : t.texts[a]);
}
async function Qt(t) {
  const { system: e, user: n } = Xt({
    title: t.title,
    sampleText: t.sampleText,
    scene: t.scene,
    targetLang: t.targetLang
  });
  return I(
    t.ai,
    [
      { role: "system", content: e },
      { role: "user", content: n }
    ],
    { temperature: 0.2, timeoutMs: 2e4, retries: 0, maxTokens: 220 }
  );
}
async function Zt(t) {
  const e = Date.now();
  try {
    const n = await I(
      t,
      [
        {
          role: "system",
          content: "Translate the user sentence into natural Simplified Chinese. Output only the translation."
        },
        {
          role: "user",
          content: "Good tools disappear into your workflow."
        }
      ],
      { temperature: 0.2, timeoutMs: 15e3, retries: 0, maxTokens: 60 }
    );
    return {
      ok: !0,
      latencyMs: Date.now() - e,
      model: t.model.trim(),
      sample: n
    };
  } catch (n) {
    return {
      ok: !1,
      latencyMs: Date.now() - e,
      model: t.model.trim(),
      error: n instanceof Error ? n.message : String(n)
    };
  }
}
async function te(t) {
  const e = t.targetLang || t.config.targetLang, n = t.providerOverride || (t.scene === "subtitle" ? t.config.youtubeProvider : t.config.webProvider), o = n === "openai-compat" && t.scene === "article" && (t.highlightKeyPoints ?? t.config.web.highlightKeyPoints);
  if (t.texts.length === 0)
    return { ok: !0, translations: [], providerUsed: n, cacheHits: 0 };
  const r = new Array(t.texts.length).fill(""), i = new Array(t.texts.length).fill(""), s = [], a = [];
  let c = 0;
  for (let u = 0; u < t.texts.length; u++) {
    const l = t.texts[u];
    if (!l.trim()) {
      r[u] = "";
      continue;
    }
    const f = kt({
      provider: n,
      model: t.config.ai.model.trim(),
      style: t.config.style,
      highlightKeyPoints: o,
      targetLang: e,
      scene: t.scene,
      text: l
    });
    if (i[u] = f, !t.skipCache) {
      const m = await Dt(f);
      if (m !== null) {
        r[u] = t.scene === "subtitle" ? V(m) : m, c++;
        continue;
      }
    }
    s.push(u), a.push(l);
  }
  if (a.length === 0)
    return { ok: !0, translations: r, providerUsed: n, cacheHits: c };
  try {
    let u;
    n === "openai-compat" ? u = await Jt({
      texts: a,
      ai: t.config.ai,
      targetLang: e,
      scene: t.scene,
      style: t.config.style,
      highlightKeyPoints: o,
      contextSummary: t.config.smartContext ? t.contextSummary : void 0,
      recentDialogue: t.recentDialogue
    }) : u = await jt(a, e);
    for (let l = 0; l < s.length; l++) {
      const f = s[l];
      let m = u[l] ?? a[l];
      t.scene === "subtitle" && (m = V(m)), r[f] = m, i[f] && m.trim() && Nt(i[f], m);
    }
    return { ok: !0, translations: r, providerUsed: n, cacheHits: c };
  } catch (u) {
    return {
      ok: !1,
      translations: r,
      providerUsed: n,
      cacheHits: c,
      error: u instanceof Error ? u.message : String(u)
    };
  }
}
async function ee(t) {
  const e = t.scene === "subtitle" ? t.config.youtubeProvider : t.config.webProvider;
  if (!t.config.smartContext || e !== "openai-compat")
    return { ok: !0, summary: "" };
  const n = t.targetLang || t.config.targetLang, o = vt({
    urlOrId: t.urlOrId,
    targetLang: n,
    scene: t.scene,
    model: t.config.ai.model.trim()
  }), r = await Mt(o);
  if (r !== null)
    return { ok: !0, summary: r, cached: !0 };
  try {
    const i = await Qt({
      ai: t.config.ai,
      title: t.title,
      sampleText: t.sampleText,
      scene: t.scene,
      targetLang: n
    });
    return i.trim() && Lt(o, i.trim()), { ok: !0, summary: i.trim(), cached: !1 };
  } catch (i) {
    return {
      ok: !1,
      summary: "",
      error: i instanceof Error ? i.message : String(i)
    };
  }
}
const D = "qingyi_config", G = "qingyi_sync_state", C = "qingyi_google_client_id";
async function w() {
  const t = await chrome.storage.local.get(D);
  return A(t[D]);
}
async function ne(t, e = {}) {
  const n = await w(), o = A(t, n);
  return e.bumpUpdatedAt !== !1 && (o.updatedAt = Date.now()), await chrome.storage.local.set({ [D]: o }), o;
}
async function b(t) {
  const e = A(t);
  return await chrome.storage.local.set({ [D]: e }), e;
}
async function g() {
  const e = (await chrome.storage.local.get(G))[G], n = {
    ...qt,
    ...e && typeof e == "object" ? e : {}
  };
  if (!n.googleClientId)
    try {
      const o = await chrome.storage.sync.get(C);
      typeof o[C] == "string" && o[C].trim() && (n.googleClientId = o[C].trim());
    } catch {
    }
  return n;
}
async function d(t) {
  const n = {
    ...await g(),
    ...t
  };
  if (await chrome.storage.local.set({ [G]: n }), typeof t.googleClientId == "string")
    try {
      await chrome.storage.sync.set({
        [C]: t.googleClientId.trim()
      });
    } catch {
    }
  return n;
}
function oe(t) {
  const { accessToken: e, ...n } = t;
  return n;
}
async function y() {
  const [t, e] = await Promise.all([w(), g()]);
  return {
    config: t,
    sync: oe(e)
  };
}
const q = [
  "qy_cfg_meta",
  "qy_cfg_core",
  "qy_cfg_ai",
  "qy_cfg_domains"
], re = 102400, yt = "qy_cfg_meta", ft = "qy_cfg_core", ht = "qy_cfg_ai", mt = "qy_cfg_domains";
function ie(t) {
  const { autoTranslateDomains: e, excludedDomains: n, ...o } = t.web;
  return {
    [yt]: {
      schemaVersion: 1,
      updatedAt: t.updatedAt
    },
    [ft]: {
      targetLang: t.targetLang,
      webProvider: t.webProvider,
      youtubeProvider: t.youtubeProvider,
      style: t.style,
      smartContext: t.smartContext,
      web: o,
      youtube: t.youtube
    },
    [ht]: {
      ...t.ai
    },
    [mt]: {
      autoTranslateDomains: [...e],
      excludedDomains: [...n]
    }
  };
}
function ae(t) {
  const e = t[yt], n = t[ft];
  if (!e || typeof e != "object" || !n || typeof n != "object")
    return null;
  const o = t[ht], r = t[mt], i = {
    updatedAt: typeof e.updatedAt == "number" ? e.updatedAt : 0,
    targetLang: n.targetLang,
    webProvider: n.webProvider,
    youtubeProvider: n.youtubeProvider,
    style: n.style,
    smartContext: n.smartContext,
    ai: o && typeof o == "object" ? o : void 0,
    web: {
      ...n.web && typeof n.web == "object" ? n.web : {},
      autoTranslateDomains: Array.isArray(r?.autoTranslateDomains) ? r.autoTranslateDomains : void 0,
      excludedDomains: Array.isArray(r?.excludedDomains) ? r.excludedDomains : void 0
    },
    youtube: n.youtube && typeof n.youtube == "object" ? n.youtube : void 0
  };
  return A(i);
}
function gt(t) {
  const e = new TextEncoder();
  let n = 0;
  for (const [o, r] of Object.entries(t))
    n += e.encode(o).length, n += e.encode(JSON.stringify(r ?? null)).length;
  return n;
}
function se(t, e) {
  return e ? e.updatedAt > t.updatedAt ? "pull" : t.updatedAt > e.updatedAt ? "push" : "noop" : t.updatedAt > 0 ? "push" : "noop";
}
async function wt(t) {
  if (typeof chrome.storage.sync.getBytesInUse == "function")
    try {
      return await chrome.storage.sync.getBytesInUse([...q]);
    } catch {
    }
  return gt(t);
}
async function Y() {
  const t = await chrome.storage.sync.get([...q]), e = ae(t), n = await wt(t);
  return { config: e, bytes: n };
}
async function H(t) {
  const e = ie(t), n = gt(e);
  if (n > re)
    throw new Error(`配置超出 Chrome 同步空间上限（${(n / 1024).toFixed(1)} KB / 100 KB），请精简域名列表`);
  await chrome.storage.sync.set(e);
  const o = await wt(e);
  return await d({
    chromeSyncLastAt: Date.now(),
    chromeSyncBytes: o,
    chromeSyncError: null
  }), o;
}
async function O() {
  try {
    const [t, e] = await Promise.all([
      w(),
      Y()
    ]), n = se(t, e.config);
    return n === "pull" && e.config ? (await b(e.config), await d({
      chromeSyncLastAt: Date.now(),
      chromeSyncBytes: e.bytes,
      chromeSyncError: null
    })) : n === "push" ? await H(t) : await d({
      chromeSyncLastAt: Date.now(),
      chromeSyncBytes: e.bytes,
      chromeSyncError: null
    }), {
      ok: !0,
      action: n,
      state: await y()
    };
  } catch (t) {
    const e = t instanceof Error ? t.message : String(t);
    return await d({ chromeSyncError: e }), {
      ok: !1,
      state: await y(),
      error: e
    };
  }
}
async function ce() {
  try {
    const t = await Y();
    if (!t.config) {
      const e = "Chrome 账号云端尚无已保存的配置，请先在另一台已配置的电脑上推送一次";
      return await d({ chromeSyncError: e }), {
        ok: !1,
        state: await y(),
        error: e
      };
    }
    return await b(t.config), await d({
      chromeSyncLastAt: Date.now(),
      chromeSyncBytes: t.bytes,
      chromeSyncError: null
    }), {
      ok: !0,
      action: "pull",
      state: await y()
    };
  } catch (t) {
    const e = t instanceof Error ? t.message : String(t);
    return await d({ chromeSyncError: e }), {
      ok: !1,
      state: await y(),
      error: e
    };
  }
}
async function ue() {
  try {
    const e = { ...await w(), updatedAt: Date.now() };
    return await b(e), await H(e), {
      ok: !0,
      action: "push",
      state: await y()
    };
  } catch (t) {
    const e = t instanceof Error ? t.message : String(t);
    return await d({ chromeSyncError: e }), {
      ok: !1,
      state: await y(),
      error: e
    };
  }
}
const j = 1e5;
function U(t) {
  let e = "";
  for (let n = 0; n < t.length; n++)
    e += String.fromCharCode(t[n]);
  return btoa(e);
}
function K(t) {
  const e = atob(t), n = new ArrayBuffer(e.length), o = new Uint8Array(n);
  for (let r = 0; r < e.length; r++)
    o[r] = e.charCodeAt(r);
  return o;
}
async function pt(t, e, n) {
  const o = new TextEncoder(), r = await crypto.subtle.importKey(
    "raw",
    o.encode(t),
    "PBKDF2",
    !1,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: e,
      iterations: n,
      hash: "SHA-256"
    },
    r,
    { name: "AES-GCM", length: 256 },
    !1,
    ["encrypt", "decrypt"]
  );
}
async function le(t, e) {
  if (!e)
    throw new Error("请先输入同步加密密码");
  const n = new ArrayBuffer(16), o = new Uint8Array(n);
  crypto.getRandomValues(o);
  const r = new ArrayBuffer(12), i = new Uint8Array(r);
  crypto.getRandomValues(i);
  const s = await pt(e, o, j), a = new TextEncoder(), c = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: i },
    s,
    a.encode(t)
  );
  return {
    qingyiEncrypted: !0,
    version: 1,
    alg: "AES-GCM",
    kdf: "PBKDF2",
    iterations: j,
    salt: U(o),
    iv: U(i),
    ciphertext: U(new Uint8Array(c))
  };
}
async function de(t, e) {
  if (!e)
    throw new Error("云端配置已加密，请在同步设置中输入加密密码");
  const n = K(t.salt), o = K(t.iv), r = K(t.ciphertext), i = await pt(e, n, t.iterations || j);
  try {
    const s = await crypto.subtle.decrypt({ name: "AES-GCM", iv: o }, i, r);
    return new TextDecoder().decode(s);
  } catch {
    throw new Error("加密密码错误或云端文件已损坏，无法解密");
  }
}
function ye(t) {
  if (!t || typeof t != "object") return !1;
  const e = t;
  return e.qingyiEncrypted === !0 && e.alg === "AES-GCM" && typeof e.salt == "string" && typeof e.iv == "string" && typeof e.ciphertext == "string";
}
const fe = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/userinfo.email"
].join(" ");
function St() {
  try {
    return !!chrome.runtime.getManifest().oauth2?.client_id;
  } catch {
    return !1;
  }
}
function he() {
  const t = new Uint8Array(16);
  return crypto.getRandomValues(t), Array.from(t, (e) => e.toString(16).padStart(2, "0")).join("");
}
function me(t) {
  const e = t.indexOf("#");
  if (e === -1) return {};
  const n = new URLSearchParams(t.slice(e + 1)), o = {};
  return n.forEach((r, i) => {
    o[i] = r;
  }), o;
}
async function ge(t) {
  return new Promise((e, n) => {
    chrome.identity.getAuthToken({ interactive: t }, (o) => {
      if (chrome.runtime.lastError)
        return n(new Error(chrome.runtime.lastError.message || "Google 授权失败"));
      const r = o, i = typeof r == "string" ? r : r?.token;
      if (!i)
        return n(new Error("未获取到 Google 访问令牌"));
      e({ token: i, expiresAt: Date.now() + 3e3 * 1e3 });
    });
  });
}
async function tt(t, e) {
  const n = t.trim();
  if (!n)
    throw new Error("请先填写 Google OAuth Client ID");
  const o = chrome.identity.getRedirectURL(), r = he(), i = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  i.searchParams.set("client_id", n), i.searchParams.set("redirect_uri", o), i.searchParams.set("response_type", "token"), i.searchParams.set("scope", fe), i.searchParams.set("include_granted_scopes", "true"), i.searchParams.set("state", r), i.searchParams.set("prompt", e ? "select_account" : "none");
  const s = await new Promise((l, f) => {
    chrome.identity.launchWebAuthFlow(
      { url: i.toString(), interactive: e },
      (m) => {
        if (chrome.runtime.lastError)
          return f(new Error(chrome.runtime.lastError.message || "Google 授权窗口已取消或失败"));
        if (!m)
          return f(new Error("未收到 Google 授权回调"));
        l(m);
      }
    );
  }), a = me(s);
  if (a.error)
    throw new Error(`Google 授权失败：${a.error_description || a.error}`);
  if (a.state !== r)
    throw new Error("Google 授权校验失败（state 不匹配）");
  if (!a.access_token)
    throw new Error("Google 未返回 access_token");
  const c = Number.parseInt(a.expires_in || "3600", 10), u = Date.now() + Math.max(60, c - 30) * 1e3;
  return { token: a.access_token, expiresAt: u };
}
async function we(t) {
  const e = await g(), n = (t.clientIdOverride ?? e.googleClientId).trim();
  if (e.accessToken && e.tokenExpiresAt > Date.now() + 6e4)
    return e.accessToken;
  let o;
  if (St() && !n)
    o = await ge(t.interactive);
  else
    try {
      o = await tt(n, !1);
    } catch (r) {
      if (!t.interactive)
        throw new Error("Google 登录授权已过期，请在设置中点击「重新同步 / 重新连接」");
      if (r instanceof Error && r.message.includes("Client ID"))
        throw r;
      o = await tt(n, !0);
    }
  return await d({
    accessToken: o.token,
    tokenExpiresAt: o.expiresAt,
    ...t.clientIdOverride ? { googleClientId: n } : {}
  }), o.token;
}
async function pe(t) {
  try {
    const e = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${t}` }
    });
    if (e.ok) {
      const n = await e.json();
      if (n.email) return n.email;
    }
  } catch {
  }
  try {
    const e = await fetch("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)", {
      headers: { Authorization: `Bearer ${t}` }
    });
    if (e.ok) {
      const n = await e.json();
      if (n.user?.emailAddress) return n.user.emailAddress;
    }
  } catch {
  }
  return "";
}
async function Se(t) {
  if (t) {
    St() && await new Promise((e) => {
      chrome.identity.removeCachedAuthToken({ token: t }, () => e());
    });
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t)}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" }
      });
    } catch {
    }
  }
}
const N = "qingyi-config.json", bt = "https://www.googleapis.com/drive/v3/files", et = "https://www.googleapis.com/upload/drive/v3/files";
function be(t) {
  return t.remoteConfig ? t.lastSyncedAt === null || t.remoteConfig.updatedAt > t.localConfig.updatedAt ? "pull" : t.localConfig.updatedAt > t.remoteConfig.updatedAt ? "push" : "noop" : "push";
}
async function X(t) {
  const e = `name='${N}' and trashed=false`, n = `${bt}?q=${encodeURIComponent(e)}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=5`, o = await fetch(n, {
    headers: { Authorization: `Bearer ${t}` }
  });
  if (o.status === 401)
    throw new Error("AUTH_EXPIRED");
  if (!o.ok) {
    const i = await o.text();
    throw new Error(`查询 Google 网盘文件失败 (${o.status})：${i.slice(0, 140)}`);
  }
  const r = await o.json();
  return r.files && r.files.length > 0 ? r.files[0] : null;
}
async function Et(t, e, n) {
  const o = `${bt}/${encodeURIComponent(e)}?alt=media`, r = await fetch(o, {
    headers: { Authorization: `Bearer ${t}` }
  });
  if (r.status === 401)
    throw new Error("AUTH_EXPIRED");
  if (!r.ok) {
    const s = await r.text();
    throw new Error(`读取 Google 网盘配置失败 (${r.status})：${s.slice(0, 140)}`);
  }
  const i = await r.json();
  if (ye(i)) {
    const s = await de(i, n), a = JSON.parse(s);
    return A(a);
  }
  return A(i);
}
function Ee(t, e, n) {
  return [
    `--${n}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(t),
    `--${n}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    e,
    `--${n}--`
  ].join(`\r
`);
}
async function At(t, e, n, o) {
  const r = JSON.stringify(e, null, 2), i = o.enabled ? JSON.stringify(await le(r, o.passphrase), null, 2) : r, s = "qingyi_boundary_" + Math.random().toString(36).slice(2), c = Ee(n ? { name: N } : { name: N, mimeType: "application/json" }, i, s), u = n ? `${et}/${encodeURIComponent(n)}?uploadType=multipart&fields=id,name,modifiedTime` : `${et}?uploadType=multipart&fields=id,name,modifiedTime`, l = await fetch(u, {
    method: n ? "PATCH" : "POST",
    headers: {
      Authorization: `Bearer ${t}`,
      "Content-Type": `multipart/related; boundary=${s}`
    },
    body: c
  });
  if (l.status === 401)
    throw new Error("AUTH_EXPIRED");
  if (!l.ok) {
    const f = await l.text();
    throw new Error(`上传配置到 Google 网盘失败 (${l.status})：${f.slice(0, 140)}`);
  }
  return await l.json();
}
async function R(t, e) {
  try {
    return await we({ interactive: t, clientIdOverride: e });
  } catch (n) {
    throw await d({
      lastError: n instanceof Error ? n.message : String(n)
    }), n;
  }
}
async function Ae(t) {
  try {
    const e = await R(!0, t), n = await pe(e);
    await d({
      connected: !0,
      userEmail: n,
      lastError: null
    });
    const o = await $({ interactive: !1 });
    return o.ok ? {
      ok: !0,
      action: o.action ?? "connected",
      state: o.state ?? await y()
    } : {
      ok: !0,
      action: "connected",
      state: await y(),
      error: o.error
    };
  } catch (e) {
    const n = e instanceof Error ? e.message : String(e);
    return await d({ lastError: n }), {
      ok: !1,
      state: await y(),
      error: n
    };
  }
}
async function Te() {
  const t = await g();
  return await Se(t.accessToken), await d({
    connected: !1,
    userEmail: "",
    driveFileId: "",
    accessToken: null,
    tokenExpiresAt: 0,
    lastError: null
  }), {
    ok: !0,
    action: "disconnected",
    state: await y()
  };
}
async function $(t = {}) {
  const e = t.interactive ?? !1;
  try {
    const n = await R(e), [o, r] = await Promise.all([w(), g()]), i = await X(n);
    let s = null;
    i && (s = await Et(n, i.id, r.syncPassphrase));
    const a = be({
      localConfig: o,
      remoteConfig: s,
      lastSyncedAt: r.lastSyncedAt
    });
    if (a === "pull" && s)
      await b(s), await d({
        driveFileId: i?.id ?? r.driveFileId,
        lastRemoteModifiedTime: i?.modifiedTime ?? null,
        lastSyncedAt: Date.now(),
        lastError: null
      });
    else if (a === "push") {
      const c = o.updatedAt > 0 ? o : { ...o, updatedAt: Date.now() };
      o.updatedAt === 0 && await b(c);
      const u = await At(n, c, i?.id ?? null, {
        enabled: r.encryptSync,
        passphrase: r.syncPassphrase
      });
      await d({
        driveFileId: u.id,
        lastRemoteModifiedTime: u.modifiedTime ?? null,
        lastSyncedAt: Date.now(),
        lastError: null
      });
    } else
      await d({
        driveFileId: i?.id ?? r.driveFileId,
        lastRemoteModifiedTime: i?.modifiedTime ?? r.lastRemoteModifiedTime,
        lastSyncedAt: Date.now(),
        lastError: null
      });
    return {
      ok: !0,
      action: a,
      state: await y()
    };
  } catch (n) {
    const o = n instanceof Error ? n.message : String(n);
    if (o === "AUTH_EXPIRED") {
      if (await d({ accessToken: null, tokenExpiresAt: 0 }), e)
        return $({ interactive: !1 });
      const r = "Google 登录已过期，请点击「立即同步」重新授权";
      return await d({ lastError: r }), { ok: !1, state: await y(), error: r };
    }
    return await d({ lastError: o }), { ok: !1, state: await y(), error: o };
  }
}
async function Ce(t = !0) {
  try {
    const e = await R(t), n = await g(), o = await X(e);
    if (!o) {
      const i = `Google 网盘中尚未找到 ${N}`;
      return await d({ lastError: i }), { ok: !1, state: await y(), error: i };
    }
    const r = await Et(e, o.id, n.syncPassphrase);
    return await b(r), await d({
      driveFileId: o.id,
      lastRemoteModifiedTime: o.modifiedTime ?? null,
      lastSyncedAt: Date.now(),
      lastError: null
    }), { ok: !0, action: "pull", state: await y() };
  } catch (e) {
    const n = e instanceof Error ? e.message : String(e);
    return await d({ lastError: n }), { ok: !1, state: await y(), error: n };
  }
}
async function Tt(t = !0) {
  try {
    const e = await R(t), [n, o] = await Promise.all([w(), g()]), r = await X(e), i = { ...n, updatedAt: Date.now() };
    await b(i);
    const s = await At(e, i, r?.id ?? null, {
      enabled: o.encryptSync,
      passphrase: o.syncPassphrase
    });
    return await d({
      driveFileId: s.id,
      lastRemoteModifiedTime: s.modifiedTime ?? null,
      lastSyncedAt: Date.now(),
      lastError: null
    }), { ok: !0, action: "push", state: await y() };
  } catch (e) {
    const n = e instanceof Error ? e.message : String(e);
    return await d({ lastError: n }), { ok: !1, state: await y(), error: n };
  }
}
const F = "qingyi-auto-sync";
let k = null, v = null, nt = !1;
function xe() {
  v && clearTimeout(v), v = setTimeout(() => {
    v = null, (async () => {
      if ((await g()).chromeSyncEnabled)
        try {
          const e = await w();
          await H(e);
        } catch (e) {
          const n = e instanceof Error ? e.message : String(e);
          await d({ chromeSyncError: n });
        }
    })();
  }, 600);
}
function Pe() {
  xe(), k && clearTimeout(k), k = setTimeout(() => {
    k = null, (async () => {
      const t = await g();
      t.connected && t.autoSync && await Tt(!1);
    })();
  }, 2500);
}
async function Ct() {
  try {
    await chrome.alarms.get(F) || chrome.alarms.create(F, { periodInMinutes: 30 });
  } catch {
  }
}
async function _e() {
  if (!nt) {
    nt = !0;
    try {
      (await g()).chromeSyncEnabled && await O();
    } catch {
    }
  }
}
async function xt() {
  const t = await g();
  t.chromeSyncEnabled && await O(), t.connected && t.autoSync && await $({ interactive: !1 });
}
chrome.runtime.onInstalled.addListener(() => {
  Ct(), (async () => (await g()).chromeSyncEnabled && await O())();
});
chrome.runtime.onStartup.addListener(() => {
  Ct(), xt();
});
chrome.alarms.onAlarm.addListener((t) => {
  t.name === F && xt();
});
chrome.storage.onChanged.addListener((t, e) => {
  e !== "sync" || !q.some((o) => o in t) || (async () => {
    if ((await g()).chromeSyncEnabled)
      try {
        const [r, i] = await Promise.all([
          w(),
          Y()
        ]);
        i.config && i.config.updatedAt > r.updatedAt && (await b(i.config), await d({
          chromeSyncLastAt: Date.now(),
          chromeSyncBytes: i.bytes,
          chromeSyncError: null
        }));
      } catch {
      }
  })();
});
chrome.commands.onCommand.addListener((t) => {
  t === "toggle-page-translate" && (async () => {
    const [e] = await chrome.tabs.query({ active: !0, currentWindow: !0 });
    e?.id !== void 0 && chrome.tabs.sendMessage(e.id, { type: "TOGGLE_PAGE_TRANSLATE" }).catch(() => {
    });
  })();
});
async function ke(t) {
  switch (t.type) {
    case "GET_STATE":
      return y();
    case "UPDATE_CONFIG":
      return await ne(t.partial, { bumpUpdatedAt: !0 }), Pe(), y();
    case "UPDATE_SYNC_PREFS":
      return await d(t.partial), y();
    case "CHROME_SYNC_NOW":
      return O();
    case "CHROME_SYNC_PULL":
      return ce();
    case "CHROME_SYNC_PUSH":
      return ue();
    case "TRANSLATE_BATCH": {
      const e = await w();
      return te({
        texts: t.texts,
        config: e,
        scene: t.scene,
        targetLang: t.targetLang,
        providerOverride: t.provider,
        contextSummary: t.contextSummary,
        recentDialogue: t.recentDialogue,
        highlightKeyPoints: t.highlightKeyPoints,
        skipCache: t.skipCache
      });
    }
    case "SUMMARIZE_CONTEXT": {
      const e = await w();
      return ee({
        urlOrId: t.urlOrId,
        title: t.title,
        sampleText: t.sampleText,
        scene: t.scene,
        config: e,
        targetLang: t.targetLang
      });
    }
    case "TEST_AI_CONNECTION":
      return Zt(t.ai);
    case "SYNC_CONNECT":
      return Ae(t.googleClientId);
    case "SYNC_DISCONNECT":
      return Te();
    case "SYNC_NOW":
      return $({ interactive: !0 });
    case "SYNC_PULL":
      return Ce(!0);
    case "SYNC_PUSH":
      return Tt(!0);
    case "GET_CACHE_STATS":
      return { ok: !0, ...await Ot() };
    case "CLEAR_CACHE":
      return await Rt(), { ok: !0, translations: 0, contexts: 0 };
    default:
      return { ok: !1, error: "未知消息类型" };
  }
}
chrome.runtime.onMessage.addListener((t, e, n) => !t || typeof t != "object" || !("type" in t) ? !1 : (ke(t).then((o) => n(o)).catch(
  (o) => n({
    ok: !1,
    error: o instanceof Error ? o.message : String(o)
  })
), !0));
_e();
