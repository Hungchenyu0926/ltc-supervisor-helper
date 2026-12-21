'use client';

export type Provider = 'gemini' | 'claude' | 'openai';
export type AiSettings = { provider: Provider; key: string; model: string; remember: boolean; org: string };

export const PROVIDERS: { id: Provider; name: string; keyUrl: string; keyHint: string; note: string }[] = [
  {
    id: 'gemini', name: 'Google Gemini', keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'AIza…',
    note: 'Google AI Studio 可申請免費金鑰。注意：免費版送出的內容可能被 Google 用來改進產品、也可能有人工審閱；處理個案資料建議改用付費版或先去識別化。',
  },
  {
    id: 'claude', name: 'Anthropic Claude', keyUrl: 'https://console.anthropic.com/settings/keys', keyHint: 'sk-ant-…',
    note: 'API 需自行儲值付費（與 claude.ai 聊天網頁的免費方案不同）。',
  },
  {
    id: 'openai', name: 'OpenAI（ChatGPT）', keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'sk-…',
    note: 'API 需自行儲值付費（與 chatgpt.com 聊天網頁的免費方案不同）。OpenAI 不允許瀏覽器直連，金鑰與內容會經過本站伺服器原樣轉送，本站不儲存、不記錄。',
  },
];

const LS = 'ltc_ai_settings';
const SS = 'ltc_ai_key';
export const DEFAULT_SETTINGS: AiSettings = { provider: 'gemini', key: '', model: '', remember: false, org: '' };

// 金鑰：勾「記住」存 localStorage；沒勾只存 sessionStorage（關掉分頁就清除）
export function loadSettings(): AiSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const s = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(LS) || '{}') } as AiSettings;
    if (!s.remember) s.key = sessionStorage.getItem(SS) || '';
    return s;
  } catch { return DEFAULT_SETTINGS; }
}
export function saveSettings(s: AiSettings) {
  const { key, ...rest } = s;
  localStorage.setItem(LS, JSON.stringify(s.remember ? s : { ...rest, key: '' }));
  if (s.remember) sessionStorage.removeItem(SS); else sessionStorage.setItem(SS, key);
}

async function fail(res: Response, name: string): Promise<never> {
  let msg = '';
  try { const j = await res.json(); msg = j?.error?.message || j?.error?.type || JSON.stringify(j).slice(0, 200); } catch { msg = await res.text().catch(() => ''); }
  if (res.status === 401 || res.status === 403) throw new Error(`${name} 金鑰無效或沒有權限：${msg}`);
  if (res.status === 429) throw new Error(`${name} 額度不足或請求太頻繁，請稍後再試或檢查帳戶餘額：${msg}`);
  if (/credit balance|billing|quota/i.test(msg)) throw new Error(`${name} 帳戶額度不足，請到該平台儲值：${msg}`);
  throw new Error(`${name} 回應錯誤（${res.status}）：${msg}`);
}

// 列出這把金鑰能用的模型（讓使用者自己選，避免模型名稱過期）
export async function listModels(p: Provider, key: string): Promise<string[]> {
  if (p === 'gemini') {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
    if (!res.ok) await fail(res, 'Gemini');
    const j = await res.json();
    return (j.models ?? [])
      .filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m: { name: string }) => m.name.replace(/^models\//, ''))
      .filter((n: string) => /gemini/i.test(n) && !/embedding|image|tts|audio|live/i.test(n));
  }
  if (p === 'claude') {
    const res = await fetch('https://api.anthropic.com/v1/models?limit=100', {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    });
    if (!res.ok) await fail(res, 'Claude');
    const j = await res.json();
    return (j.data ?? []).map((m: { id: string }) => m.id);
  }
  const res = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) await fail(res, 'OpenAI');
  const j = await res.json();
  return (j.data ?? []).map((m: { id: string }) => m.id)
    .filter((n: string) => /^(gpt|o\d|chatgpt)/i.test(n) && !/audio|realtime|transcribe|tts|image|search|embedding/i.test(n))
    .sort().reverse();
}

// 呼叫一次模型，回傳純文字（要求輸出 JSON）
export async function callAi(s: AiSettings, system: string, user: string, maxTokens: number, signal?: AbortSignal): Promise<string> {
  if (!s.key.trim()) throw new Error('請先在「AI 設定」貼上你的 API 金鑰');
  if (!s.model.trim()) throw new Error('請先在「AI 設定」選擇模型');
  const key = s.key.trim();
  if (s.provider === 'gemini') {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.model)}:generateContent`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: maxTokens, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) await fail(res, 'Gemini');
    const j = await res.json();
    const c = j.candidates?.[0];
    if (c?.finishReason === 'MAX_TOKENS') throw new Error('內容過長被截斷，請重試或分段貼上');
    const out = (c?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
    if (!out) throw new Error(`Gemini 沒有回傳內容（${c?.finishReason ?? j.promptFeedback?.blockReason ?? '原因不明'}）`);
    return out;
  }
  if (s.provider === 'claude') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal,
      headers: {
        'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: s.model, max_tokens: maxTokens,
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: user }],
      }),
    });
    if (!res.ok) await fail(res, 'Claude');
    const j = await res.json();
    if (j.stop_reason === 'max_tokens') throw new Error('內容過長被截斷，請重試或分段貼上');
    return (j.content ?? []).map((b: { type: string; text?: string }) => (b.type === 'text' ? b.text : '')).join('');
  }
  // OpenAI 不允許瀏覽器直連，改由本站 /api/openai 原樣轉送（不儲存、不記錄）
  const res = await fetch('/api/openai', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: s.model, max_completion_tokens: maxTokens,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  });
  if (!res.ok) await fail(res, 'OpenAI');
  const j = await res.json();
  const c = j.choices?.[0];
  if (c?.finish_reason === 'length') throw new Error('內容過長被截斷，請重試或分段貼上');
  return c?.message?.content ?? '';
}

// 複製貼上模式：把系統指令與資料組成一段，給使用者貼到聊天網頁
export function chatPrompt(system: string, user: string) {
  return `${system}\n\n==========\n\n${user}\n\n（請只回覆一個 JSON 物件，不要其他文字；若介面會把 JSON 放進程式碼區塊也沒關係。）`;
}
