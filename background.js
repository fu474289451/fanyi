const gt = "qingyi_cache_v1";
const m = "translations", T = "contexts";
const M = /* @__PURE__ */ new Map(), D = /* @__PURE__ */ new Map();
let P = null;
function yt() {
  return typeof indexedDB < "u" && indexedDB !== null;
}
function C() {
  return yt() ? P || (P = new Promise((t) => {
    try {
      const e = indexedDB.open(gt, 1);
      e.onupgradeneeded = () => {
        const n = e.result;
        n.objectStoreNames.contains(m) || n.createObjectStore(m, { keyPath: "key" }).createIndex("createdAt", "createdAt"), n.objectStoreNames.contains(T) || n.createObjectStore(T, { keyPath: "key" }).createIndex("createdAt", "createdAt");
      }, e.onsuccess = () => t(e.result), e.onerror = () => t(null);
    } catch {
      t(null);
    }
  }), P) : Promise.resolve(null);
}
function J(t) {
  let e = 3735928559 ^ t.length, n = 1103547991 ^ t.length;
  for (let o = 0; o < t.length; o++) {
    const r = t.charCodeAt(o);
    e = Math.imul(e ^ r, 2654435761), n = Math.imul(n ^ r, 1597334677);
  }
  return e = Math.imul(e ^ e >>> 16, 2246822507) ^ Math.imul(n ^ n >>> 13, 3266489909), n = Math.imul(n ^ n >>> 16, 2246822507) ^ Math.imul(e ^ e >>> 13, 3266489909), (n >>> 0).toString(16).padStart(8, "0") + (e >>> 0).toString(16).padStart(8, "0");
}
function mt(t) {
  const e = [
    t.provider,
    t.provider === "openai-compat" ? t.model : "gtx",
    t.provider === "openai-compat" ? t.style : "plain",
    t.highlightKeyPoints && t.provider === "openai-compat" && t.scene === "article" ? "hl1" : "hl0",
    t.targetLang,
    t.scene,
    t.text.trim()
  ].join("|");
  return `t_${J(e)}_${e.length}`;
}
function wt(t) {
  const e = `${t.scene}|${t.targetLang}|${t.model}|${t.urlOrId}`;
  return `c_${J(e)}`;
}
async function Q(t, e) {
  const n = t === m ? M : D, o = await C();
  if (!o) {
    const r = n.get(e);
    return r ? Date.now() - r.createdAt > 12096e5 ? (n.delete(e), null) : r.value : null;
  }
  return new Promise((r) => {
    try {
      const a = o.transaction(t, "readonly").objectStore(t).get(e);
      a.onsuccess = () => {
        const s = a.result;
        if (!s) return r(null);
        if (Date.now() - s.createdAt > 12096e5)
          return pt(t, e), r(null);
        r(s.value);
      }, a.onerror = () => r(null);
    } catch {
      r(null);
    }
  });
}
async function pt(t, e) {
  const n = await C();
  if (n)
    try {
      n.transaction(t, "readwrite").objectStore(t).delete(e);
    } catch {
    }
}
async function Z(t, e, n, o) {
  const r = t === m ? M : D, i = { key: e, value: n, createdAt: Date.now() }, a = await C();
  if (!a) {
    if (r.set(e, i), r.size > o) {
      const s = r.keys().next().value;
      s && r.delete(s);
    }
    return;
  }
  await new Promise((s) => {
    try {
      const c = a.transaction(t, "readwrite"), l = c.objectStore(t);
      l.put(i);
      const u = l.count();
      u.onsuccess = () => {
        const d = u.result - o;
        if (d > 0) {
          const h = l.index("createdAt");
          let x = 0;
          const f = h.openCursor();
          f.onsuccess = () => {
            const p = f.result;
            p && x < d + 50 && (p.delete(), x++, p.continue());
          };
        }
      }, c.oncomplete = () => s(), c.onerror = () => s();
    } catch {
      s();
    }
  });
}
function Tt(t) {
  return Q(m, t);
}
function bt(t, e) {
  return Z(m, t, e, 5e3);
}
function Et(t) {
  return Q(T, t);
}
function At(t, e) {
  return Z(T, t, e, 500);
}
async function St() {
  const t = await C();
  if (!t)
    return { translations: M.size, contexts: D.size };
  const e = (r) => new Promise((i) => {
    try {
      const s = t.transaction(r, "readonly").objectStore(r).count();
      s.onsuccess = () => i(s.result), s.onerror = () => i(0);
    } catch {
      i(0);
    }
  }), [n, o] = await Promise.all([
    e(m),
    e(T)
  ]);
  return { translations: n, contexts: o };
}
async function Ct() {
  M.clear(), D.clear();
  const t = await C();
  t && await new Promise((e) => {
    try {
      const n = t.transaction([m, T], "readwrite");
      n.objectStore(m).clear(), n.objectStore(T).clear(), n.oncomplete = () => e(), n.onerror = () => e();
    } catch {
      e();
    }
  });
}
function xt(t) {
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
    let a = -1, s = null;
    if (r !== -1 && (i === -1 || r < i) ? (a = r, s = "mark") : i !== -1 && (a = i, s = "bold"), a === -1 || !s) {
      o(t.slice(n));
      break;
    }
    const c = s === "mark" ? "==" : "**", l = t.indexOf(c, a + 2);
    if (l === -1) {
      o(t.slice(n, a + 2)), n = a + 2;
      continue;
    }
    a > n && o(t.slice(n, a));
    const u = t.slice(a + 2, l);
    !u || !u.trim() ? o(c + u + c) : e.push({ type: s, text: u }), n = l + 2;
  }
  return e;
}
function q(t) {
  return t ? xt(t).map((e) => e.text).join("") : "";
}
const tt = "https://translate.googleapis.com/translate_a/single", Pt = 10, kt = 3500, et = 3;
function nt(t) {
  const e = t.toLowerCase();
  return e === "zh-cn" || e === "zh-hans" || e === "zh" ? "zh-CN" : e === "zh-tw" || e === "zh-hk" || e === "zh-hant" ? "zh-TW" : t;
}
function It(t) {
  if (!Array.isArray(t) || !Array.isArray(t[0]))
    throw new Error("Google 翻译返回格式异常");
  const e = [];
  for (const n of t[0])
    Array.isArray(n) && typeof n[0] == "string" && e.push(n[0]);
  return e.join("");
}
async function ot(t, e, n = 2) {
  let o = null;
  for (let r = 0; r <= n; r++) {
    const i = new AbortController(), a = setTimeout(() => i.abort(), 15e3);
    try {
      const s = await fetch(t, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8"
        },
        body: e,
        signal: i.signal
      });
      if (s.ok) {
        const c = await s.json();
        return It(c);
      }
      if (s.status === 429 || s.status >= 500) {
        if (o = new Error(`Google 翻译请求受限 (${s.status})`), r < n) {
          await new Promise((c) => setTimeout(c, 400 * Math.pow(2, r)));
          continue;
        }
      } else
        throw new Error(`Google 翻译请求失败 (${s.status})`);
    } catch (s) {
      if (o = s instanceof Error ? s : new Error(String(s)), r < n) {
        await new Promise((c) => setTimeout(c, 400 * Math.pow(2, r)));
        continue;
      }
    } finally {
      clearTimeout(a);
    }
  }
  throw o ?? new Error("Google 翻译请求失败");
}
async function H(t, e) {
  if (!t.trim()) return t;
  const n = nt(e), o = `${tt}?client=gtx&sl=auto&tl=${encodeURIComponent(n)}&dt=t`, r = `q=${encodeURIComponent(t)}`;
  return (await ot(o, r)).trim();
}
async function rt(t, e) {
  const n = new Array(t.length);
  let o = 0;
  async function r() {
    for (; o < t.length; ) {
      const a = o++;
      n[a] = await t[a]();
    }
  }
  const i = Array.from({ length: Math.min(e, t.length) }, () => r());
  return await Promise.all(i), n;
}
async function _t(t, e) {
  if (t.length === 0) return [];
  if (t.length === 1)
    return [await H(t[0], e)];
  const n = `

[[QY9X7]]

`, o = /\s*\[\[\s*QY9X7\s*\]\]\s*/i, r = t.join(n), i = nt(e), a = `${tt}?client=gtx&sl=auto&tl=${encodeURIComponent(i)}&dt=t`;
  try {
    const c = (await ot(a, `q=${encodeURIComponent(r)}`)).split(o);
    if (c.length === t.length)
      return c.map((l) => l.trim());
  } catch {
  }
  return rt(
    t.map((s) => () => H(s, e)),
    et
  );
}
async function vt(t, e) {
  if (t.length === 0) return [];
  const n = [];
  let o = [], r = 0;
  for (const a of t) {
    const s = a.length + 18;
    (o.length >= Pt || o.length > 0 && r + s > kt) && (n.push(o), o = [], r = 0), o.push(a), r += s;
  }
  return o.length > 0 && n.push(o), (await rt(
    n.map((a) => () => _t(a, e)),
    et
  )).flat();
}
const Nt = [
  { code: "zh-CN", label: "简体中文", englishName: "Simplified Chinese" },
  { code: "zh-TW", label: "繁體中文", englishName: "Traditional Chinese" },
  { code: "en", label: "English", englishName: "English" },
  { code: "ja", label: "日本語", englishName: "Japanese" },
  { code: "ko", label: "한국어", englishName: "Korean" }
], Mt = {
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
}, Dt = {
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
function j(t) {
  const e = Nt.find((n) => n.code === t);
  return e ? e.englishName : t;
}
function S(t, e = Mt) {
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
function it(t, e) {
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
function Lt(t) {
  const n = [
    `你是一位资深文学与科技译者，负责将网页文章段落精准、细腻、本土化地翻译成 ${j(t.targetLang)} (${t.targetLang})。`,
    "",
    "核心准则：",
    "1. 忠实原意：准确传达原文含义、逻辑关系、数字、语气和隐含态度，不无故增删事实，不过度脑补。",
    `2. ${it(t.style, "article")}`,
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
function Ot(t) {
  const n = [
    `你是一位经验丰富的双语视频字幕译制者，负责将视频字幕准确、自然地翻译成 ${j(t.targetLang)} (${t.targetLang})。`,
    "",
    "核心准则：",
    "1. 忠实原话意思和说话人情绪，结合上下文处理省略、代词和口语习惯表达。",
    `2. ${it(t.style, "subtitle")}`,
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
function Rt(t) {
  const e = j(t.targetLang);
  return {
    system: `你是专业翻译前置分析助手。请阅读提供的${t.scene === "subtitle" ? "视频字幕" : "网页文章"}标题与节选，输出一段极精炼的中文背景说明（严格不超过 120 字），包含：1) 领域主题与文风/语气；2) 3～8 个关键术语或专有名词的推荐 ${e} 译法（格式如 "container→容器"）。直接输出结果，不要标题或客套话。`,
    user: `标题：${t.title || "（无标题）"}

节选：
${t.sampleText.slice(0, 2600)}`
  };
}
function $t(t) {
  return t.replace(/<\/p>/gi, "<\\/p>");
}
function X(t) {
  return t.map((e, n) => `<p id="${n}">${$t(e)}</p>`).join(`
`);
}
function Y(t, e) {
  const n = new Array(e).fill(null);
  if (!t) return n;
  const o = t.replace(/^\s*```(?:xml|html|text)?\s*\n?/i, "").replace(/\n?\s*```\s*$/i, "").trim(), r = /<p\s+id=["'](\d+)["']\s*>([\s\S]*?)<\/p>/gi;
  let i, a = !1;
  for (; (i = r.exec(o)) !== null; ) {
    const s = Number.parseInt(i[1], 10);
    Number.isInteger(s) && s >= 0 && s < e && (n[s] = i[2].replace(/<\\\/p>/gi, "</p>").trim(), a = !0);
  }
  return !a && e === 1 && o.length > 0 && !o.includes("<p id=") && (n[0] = o), n;
}
function Ut(t) {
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
  const i = Ut(t.baseUrl), a = n.timeoutMs ?? 35e3, s = n.retries ?? 1, c = {
    "Content-Type": "application/json"
  };
  o && (c.Authorization = `Bearer ${o}`);
  const l = {
    model: t.model.trim(),
    messages: e,
    temperature: n.temperature ?? 0.25,
    stream: !1
  };
  n.maxTokens && (l.max_tokens = n.maxTokens);
  let u = null;
  for (let d = 0; d <= s; d++) {
    const h = new AbortController(), x = setTimeout(() => h.abort(), a);
    try {
      const f = await fetch(i, {
        method: "POST",
        headers: c,
        body: JSON.stringify(l),
        signal: h.signal
      }), p = await f.text();
      let R = null;
      try {
        R = JSON.parse(p);
      } catch {
      }
      if (f.ok) {
        const E = R?.choices?.[0]?.message?.content;
        if (typeof E != "string" || !E.trim())
          throw new Error("模型返回内容为空");
        return E.trim();
      }
      const z = R?.error?.message || p.slice(0, 180) || `HTTP ${f.status}`;
      if (f.status === 401 || f.status === 403)
        throw new Error(`API Key 无效或无权限 (${f.status})：${z}`);
      if (f.status === 404)
        throw new Error(`接口或模型不存在 (${f.status})：请检查 Base URL 与模型名`);
      if (u = new Error(`AI 请求失败 (${f.status})：${z}`), (f.status === 429 || f.status >= 500) && d < s) {
        await new Promise((E) => setTimeout(E, 600 * Math.pow(2, d)));
        continue;
      }
      throw u;
    } catch (f) {
      if (f instanceof Error && f.name === "AbortError" ? u = new Error("AI 请求超时，请稍后重试") : u = f instanceof Error ? f : new Error(String(f)), d < s && !u.message.includes("API Key") && !u.message.includes("不存在")) {
        await new Promise((p) => setTimeout(p, 500));
        continue;
      }
      throw u;
    } finally {
      clearTimeout(x);
    }
  }
  throw u ?? new Error("AI 请求失败");
}
async function Bt(t) {
  if (t.texts.length === 0) return [];
  const e = t.scene === "subtitle" ? Ot({
    targetLang: t.targetLang,
    style: t.style,
    contextSummary: t.contextSummary,
    recentDialogue: t.recentDialogue,
    customPromptNote: t.ai.customPromptNote
  }) : Lt({
    targetLang: t.targetLang,
    style: t.style,
    highlightKeyPoints: t.highlightKeyPoints,
    contextSummary: t.contextSummary,
    customPromptNote: t.ai.customPromptNote
  }), n = X(t.texts), o = await I(
    t.ai,
    [
      { role: "system", content: e },
      { role: "user", content: n }
    ],
    { temperature: 0.25 }
  ), r = Y(o, t.texts.length), i = [];
  for (let a = 0; a < r.length; a++)
    r[a] === null && i.push(a);
  return i.length > 0 && await Promise.all(
    i.map(async (a) => {
      const s = await I(
        t.ai,
        [
          { role: "system", content: e },
          { role: "user", content: X([t.texts[a]]) }
        ],
        { temperature: 0.2, retries: 1 }
      ), c = Y(s, 1);
      r[a] = c[0] ?? s.trim();
    })
  ), r.map((a, s) => a && a.trim() ? a.trim() : t.texts[s]);
}
async function Gt(t) {
  const { system: e, user: n } = Rt({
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
async function Kt(t) {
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
async function jt(t) {
  const e = t.targetLang || t.config.targetLang, n = t.providerOverride || (t.scene === "subtitle" ? t.config.youtubeProvider : t.config.webProvider), o = n === "openai-compat" && t.scene === "article" && (t.highlightKeyPoints ?? t.config.web.highlightKeyPoints);
  if (t.texts.length === 0)
    return { ok: !0, translations: [], providerUsed: n, cacheHits: 0 };
  const r = new Array(t.texts.length).fill(""), i = new Array(t.texts.length).fill(""), a = [], s = [];
  let c = 0;
  for (let l = 0; l < t.texts.length; l++) {
    const u = t.texts[l];
    if (!u.trim()) {
      r[l] = "";
      continue;
    }
    const d = mt({
      provider: n,
      model: t.config.ai.model.trim(),
      style: t.config.style,
      highlightKeyPoints: o,
      targetLang: e,
      scene: t.scene,
      text: u
    });
    if (i[l] = d, !t.skipCache) {
      const h = await Tt(d);
      if (h !== null) {
        r[l] = t.scene === "subtitle" ? q(h) : h, c++;
        continue;
      }
    }
    a.push(l), s.push(u);
  }
  if (s.length === 0)
    return { ok: !0, translations: r, providerUsed: n, cacheHits: c };
  try {
    let l;
    n === "openai-compat" ? l = await Bt({
      texts: s,
      ai: t.config.ai,
      targetLang: e,
      scene: t.scene,
      style: t.config.style,
      highlightKeyPoints: o,
      contextSummary: t.config.smartContext ? t.contextSummary : void 0,
      recentDialogue: t.recentDialogue
    }) : l = await vt(s, e);
    for (let u = 0; u < a.length; u++) {
      const d = a[u];
      let h = l[u] ?? s[u];
      t.scene === "subtitle" && (h = q(h)), r[d] = h, i[d] && h.trim() && bt(i[d], h);
    }
    return { ok: !0, translations: r, providerUsed: n, cacheHits: c };
  } catch (l) {
    return {
      ok: !1,
      translations: r,
      providerUsed: n,
      cacheHits: c,
      error: l instanceof Error ? l.message : String(l)
    };
  }
}
async function Ft(t) {
  const e = t.scene === "subtitle" ? t.config.youtubeProvider : t.config.webProvider;
  if (!t.config.smartContext || e !== "openai-compat")
    return { ok: !0, summary: "" };
  const n = t.targetLang || t.config.targetLang, o = wt({
    urlOrId: t.urlOrId,
    targetLang: n,
    scene: t.scene,
    model: t.config.ai.model.trim()
  }), r = await Et(o);
  if (r !== null)
    return { ok: !0, summary: r, cached: !0 };
  try {
    const i = await Gt({
      ai: t.config.ai,
      title: t.title,
      sampleText: t.sampleText,
      scene: t.scene,
      targetLang: n
    });
    return i.trim() && At(o, i.trim()), { ok: !0, summary: i.trim(), cached: !1 };
  } catch (i) {
    return {
      ok: !1,
      summary: "",
      error: i instanceof Error ? i.message : String(i)
    };
  }
}
const _ = "qingyi_config", B = "qingyi_sync_state", A = "qingyi_google_client_id";
async function b() {
  const t = await chrome.storage.local.get(_);
  return S(t[_]);
}
async function zt(t, e = {}) {
  const n = await b(), o = S(t, n);
  return e.bumpUpdatedAt !== !1 && (o.updatedAt = Date.now()), await chrome.storage.local.set({ [_]: o }), o;
}
async function v(t) {
  const e = S(t);
  return await chrome.storage.local.set({ [_]: e }), e;
}
async function w() {
  const e = (await chrome.storage.local.get(B))[B], n = {
    ...Dt,
    ...e && typeof e == "object" ? e : {}
  };
  if (!n.googleClientId)
    try {
      const o = await chrome.storage.sync.get(A);
      typeof o[A] == "string" && o[A].trim() && (n.googleClientId = o[A].trim());
    } catch {
    }
  return n;
}
async function g(t) {
  const n = {
    ...await w(),
    ...t
  };
  if (await chrome.storage.local.set({ [B]: n }), typeof t.googleClientId == "string")
    try {
      await chrome.storage.sync.set({
        [A]: t.googleClientId.trim()
      });
    } catch {
    }
  return n;
}
function qt(t) {
  const { accessToken: e, ...n } = t;
  return n;
}
async function y() {
  const [t, e] = await Promise.all([b(), w()]);
  return {
    config: t,
    sync: qt(e)
  };
}
const G = 1e5;
function $(t) {
  let e = "";
  for (let n = 0; n < t.length; n++)
    e += String.fromCharCode(t[n]);
  return btoa(e);
}
function U(t) {
  const e = atob(t), n = new ArrayBuffer(e.length), o = new Uint8Array(n);
  for (let r = 0; r < e.length; r++)
    o[r] = e.charCodeAt(r);
  return o;
}
async function st(t, e, n) {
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
async function Ht(t, e) {
  if (!e)
    throw new Error("请先输入同步加密密码");
  const n = new ArrayBuffer(16), o = new Uint8Array(n);
  crypto.getRandomValues(o);
  const r = new ArrayBuffer(12), i = new Uint8Array(r);
  crypto.getRandomValues(i);
  const a = await st(e, o, G), s = new TextEncoder(), c = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: i },
    a,
    s.encode(t)
  );
  return {
    qingyiEncrypted: !0,
    version: 1,
    alg: "AES-GCM",
    kdf: "PBKDF2",
    iterations: G,
    salt: $(o),
    iv: $(i),
    ciphertext: $(new Uint8Array(c))
  };
}
async function Xt(t, e) {
  if (!e)
    throw new Error("云端配置已加密，请在同步设置中输入加密密码");
  const n = U(t.salt), o = U(t.iv), r = U(t.ciphertext), i = await st(e, n, t.iterations || G);
  try {
    const a = await crypto.subtle.decrypt({ name: "AES-GCM", iv: o }, i, r);
    return new TextDecoder().decode(a);
  } catch {
    throw new Error("加密密码错误或云端文件已损坏，无法解密");
  }
}
function Yt(t) {
  if (!t || typeof t != "object") return !1;
  const e = t;
  return e.qingyiEncrypted === !0 && e.alg === "AES-GCM" && typeof e.salt == "string" && typeof e.iv == "string" && typeof e.ciphertext == "string";
}
const Vt = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/userinfo.email"
].join(" ");
function at() {
  try {
    return !!chrome.runtime.getManifest().oauth2?.client_id;
  } catch {
    return !1;
  }
}
function Wt() {
  const t = new Uint8Array(16);
  return crypto.getRandomValues(t), Array.from(t, (e) => e.toString(16).padStart(2, "0")).join("");
}
function Jt(t) {
  const e = t.indexOf("#");
  if (e === -1) return {};
  const n = new URLSearchParams(t.slice(e + 1)), o = {};
  return n.forEach((r, i) => {
    o[i] = r;
  }), o;
}
async function Qt(t) {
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
async function V(t, e) {
  const n = t.trim();
  if (!n)
    throw new Error("请先填写 Google OAuth Client ID");
  const o = chrome.identity.getRedirectURL(), r = Wt(), i = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  i.searchParams.set("client_id", n), i.searchParams.set("redirect_uri", o), i.searchParams.set("response_type", "token"), i.searchParams.set("scope", Vt), i.searchParams.set("include_granted_scopes", "true"), i.searchParams.set("state", r), i.searchParams.set("prompt", e ? "select_account" : "none");
  const a = await new Promise((u, d) => {
    chrome.identity.launchWebAuthFlow(
      { url: i.toString(), interactive: e },
      (h) => {
        if (chrome.runtime.lastError)
          return d(new Error(chrome.runtime.lastError.message || "Google 授权窗口已取消或失败"));
        if (!h)
          return d(new Error("未收到 Google 授权回调"));
        u(h);
      }
    );
  }), s = Jt(a);
  if (s.error)
    throw new Error(`Google 授权失败：${s.error_description || s.error}`);
  if (s.state !== r)
    throw new Error("Google 授权校验失败（state 不匹配）");
  if (!s.access_token)
    throw new Error("Google 未返回 access_token");
  const c = Number.parseInt(s.expires_in || "3600", 10), l = Date.now() + Math.max(60, c - 30) * 1e3;
  return { token: s.access_token, expiresAt: l };
}
async function Zt(t) {
  const e = await w(), n = (t.clientIdOverride ?? e.googleClientId).trim();
  if (e.accessToken && e.tokenExpiresAt > Date.now() + 6e4)
    return e.accessToken;
  let o;
  if (at() && !n)
    o = await Qt(t.interactive);
  else
    try {
      o = await V(n, !1);
    } catch (r) {
      if (!t.interactive)
        throw new Error("Google 登录授权已过期，请在设置中点击「重新同步 / 重新连接」");
      if (r instanceof Error && r.message.includes("Client ID"))
        throw r;
      o = await V(n, !0);
    }
  return await g({
    accessToken: o.token,
    tokenExpiresAt: o.expiresAt,
    ...t.clientIdOverride ? { googleClientId: n } : {}
  }), o.token;
}
async function te(t) {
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
async function ee(t) {
  if (t) {
    at() && await new Promise((e) => {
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
const N = "qingyi-config.json", ct = "https://www.googleapis.com/drive/v3/files", W = "https://www.googleapis.com/upload/drive/v3/files";
function ne(t) {
  return t.remoteConfig ? t.lastSyncedAt === null || t.remoteConfig.updatedAt > t.localConfig.updatedAt ? "pull" : t.localConfig.updatedAt > t.remoteConfig.updatedAt ? "push" : "noop" : "push";
}
async function F(t) {
  const e = `name='${N}' and trashed=false`, n = `${ct}?q=${encodeURIComponent(e)}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=5`, o = await fetch(n, {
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
async function lt(t, e, n) {
  const o = `${ct}/${encodeURIComponent(e)}?alt=media`, r = await fetch(o, {
    headers: { Authorization: `Bearer ${t}` }
  });
  if (r.status === 401)
    throw new Error("AUTH_EXPIRED");
  if (!r.ok) {
    const a = await r.text();
    throw new Error(`读取 Google 网盘配置失败 (${r.status})：${a.slice(0, 140)}`);
  }
  const i = await r.json();
  if (Yt(i)) {
    const a = await Xt(i, n), s = JSON.parse(a);
    return S(s);
  }
  return S(i);
}
function oe(t, e, n) {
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
async function ut(t, e, n, o) {
  const r = JSON.stringify(e, null, 2), i = o.enabled ? JSON.stringify(await Ht(r, o.passphrase), null, 2) : r, a = "qingyi_boundary_" + Math.random().toString(36).slice(2), c = oe(n ? { name: N } : { name: N, mimeType: "application/json" }, i, a), l = n ? `${W}/${encodeURIComponent(n)}?uploadType=multipart&fields=id,name,modifiedTime` : `${W}?uploadType=multipart&fields=id,name,modifiedTime`, u = await fetch(l, {
    method: n ? "PATCH" : "POST",
    headers: {
      Authorization: `Bearer ${t}`,
      "Content-Type": `multipart/related; boundary=${a}`
    },
    body: c
  });
  if (u.status === 401)
    throw new Error("AUTH_EXPIRED");
  if (!u.ok) {
    const d = await u.text();
    throw new Error(`上传配置到 Google 网盘失败 (${u.status})：${d.slice(0, 140)}`);
  }
  return await u.json();
}
async function L(t, e) {
  try {
    return await Zt({ interactive: t, clientIdOverride: e });
  } catch (n) {
    throw await g({
      lastError: n instanceof Error ? n.message : String(n)
    }), n;
  }
}
async function re(t) {
  try {
    const e = await L(!0, t), n = await te(e);
    await g({
      connected: !0,
      userEmail: n,
      lastError: null
    });
    const o = await O({ interactive: !1 });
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
    return await g({ lastError: n }), {
      ok: !1,
      state: await y(),
      error: n
    };
  }
}
async function ie() {
  const t = await w();
  return await ee(t.accessToken), await g({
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
async function O(t = {}) {
  const e = t.interactive ?? !1;
  try {
    const n = await L(e), [o, r] = await Promise.all([b(), w()]), i = await F(n);
    let a = null;
    i && (a = await lt(n, i.id, r.syncPassphrase));
    const s = ne({
      localConfig: o,
      remoteConfig: a,
      lastSyncedAt: r.lastSyncedAt
    });
    if (s === "pull" && a)
      await v(a), await g({
        driveFileId: i?.id ?? r.driveFileId,
        lastRemoteModifiedTime: i?.modifiedTime ?? null,
        lastSyncedAt: Date.now(),
        lastError: null
      });
    else if (s === "push") {
      const c = o.updatedAt > 0 ? o : { ...o, updatedAt: Date.now() };
      o.updatedAt === 0 && await v(c);
      const l = await ut(n, c, i?.id ?? null, {
        enabled: r.encryptSync,
        passphrase: r.syncPassphrase
      });
      await g({
        driveFileId: l.id,
        lastRemoteModifiedTime: l.modifiedTime ?? null,
        lastSyncedAt: Date.now(),
        lastError: null
      });
    } else
      await g({
        driveFileId: i?.id ?? r.driveFileId,
        lastRemoteModifiedTime: i?.modifiedTime ?? r.lastRemoteModifiedTime,
        lastSyncedAt: Date.now(),
        lastError: null
      });
    return {
      ok: !0,
      action: s,
      state: await y()
    };
  } catch (n) {
    const o = n instanceof Error ? n.message : String(n);
    if (o === "AUTH_EXPIRED") {
      if (await g({ accessToken: null, tokenExpiresAt: 0 }), e)
        return O({ interactive: !1 });
      const r = "Google 登录已过期，请点击「立即同步」重新授权";
      return await g({ lastError: r }), { ok: !1, state: await y(), error: r };
    }
    return await g({ lastError: o }), { ok: !1, state: await y(), error: o };
  }
}
async function se(t = !0) {
  try {
    const e = await L(t), n = await w(), o = await F(e);
    if (!o) {
      const i = `Google 网盘中尚未找到 ${N}`;
      return await g({ lastError: i }), { ok: !1, state: await y(), error: i };
    }
    const r = await lt(e, o.id, n.syncPassphrase);
    return await v(r), await g({
      driveFileId: o.id,
      lastRemoteModifiedTime: o.modifiedTime ?? null,
      lastSyncedAt: Date.now(),
      lastError: null
    }), { ok: !0, action: "pull", state: await y() };
  } catch (e) {
    const n = e instanceof Error ? e.message : String(e);
    return await g({ lastError: n }), { ok: !1, state: await y(), error: n };
  }
}
async function dt(t = !0) {
  try {
    const e = await L(t), [n, o] = await Promise.all([b(), w()]), r = await F(e), i = { ...n, updatedAt: Date.now() };
    await v(i);
    const a = await ut(e, i, r?.id ?? null, {
      enabled: o.encryptSync,
      passphrase: o.syncPassphrase
    });
    return await g({
      driveFileId: a.id,
      lastRemoteModifiedTime: a.modifiedTime ?? null,
      lastSyncedAt: Date.now(),
      lastError: null
    }), { ok: !0, action: "push", state: await y() };
  } catch (e) {
    const n = e instanceof Error ? e.message : String(e);
    return await g({ lastError: n }), { ok: !1, state: await y(), error: n };
  }
}
const K = "qingyi-auto-sync";
let k = null;
function ae() {
  k && clearTimeout(k), k = setTimeout(() => {
    k = null, (async () => {
      const t = await w();
      t.connected && t.autoSync && await dt(!1);
    })();
  }, 2500);
}
async function ft() {
  try {
    await chrome.alarms.get(K) || chrome.alarms.create(K, { periodInMinutes: 30 });
  } catch {
  }
}
async function ht() {
  const t = await w();
  t.connected && t.autoSync && await O({ interactive: !1 });
}
chrome.runtime.onInstalled.addListener(() => {
  ft();
});
chrome.runtime.onStartup.addListener(() => {
  ft(), ht();
});
chrome.alarms.onAlarm.addListener((t) => {
  t.name === K && ht();
});
chrome.commands.onCommand.addListener((t) => {
  t === "toggle-page-translate" && (async () => {
    const [e] = await chrome.tabs.query({ active: !0, currentWindow: !0 });
    e?.id !== void 0 && chrome.tabs.sendMessage(e.id, { type: "TOGGLE_PAGE_TRANSLATE" }).catch(() => {
    });
  })();
});
async function ce(t) {
  switch (t.type) {
    case "GET_STATE":
      return y();
    case "UPDATE_CONFIG":
      return await zt(t.partial, { bumpUpdatedAt: !0 }), ae(), y();
    case "UPDATE_SYNC_PREFS":
      return await g(t.partial), y();
    case "TRANSLATE_BATCH": {
      const e = await b();
      return jt({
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
      const e = await b();
      return Ft({
        urlOrId: t.urlOrId,
        title: t.title,
        sampleText: t.sampleText,
        scene: t.scene,
        config: e,
        targetLang: t.targetLang
      });
    }
    case "TEST_AI_CONNECTION":
      return Kt(t.ai);
    case "SYNC_CONNECT":
      return re(t.googleClientId);
    case "SYNC_DISCONNECT":
      return ie();
    case "SYNC_NOW":
      return O({ interactive: !0 });
    case "SYNC_PULL":
      return se(!0);
    case "SYNC_PUSH":
      return dt(!0);
    case "GET_CACHE_STATS":
      return { ok: !0, ...await St() };
    case "CLEAR_CACHE":
      return await Ct(), { ok: !0, translations: 0, contexts: 0 };
    default:
      return { ok: !1, error: "未知消息类型" };
  }
}
chrome.runtime.onMessage.addListener((t, e, n) => !t || typeof t != "object" || !("type" in t) ? !1 : (ce(t).then((o) => n(o)).catch(
  (o) => n({
    ok: !1,
    error: o instanceof Error ? o.message : String(o)
  })
), !0));
