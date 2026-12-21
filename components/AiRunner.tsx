'use client';

import { useEffect, useState } from 'react';
import { PROVIDERS, DEFAULT_SETTINGS, loadSettings, saveSettings, listModels, callAi, chatPrompt, type AiSettings, type Provider } from '@/lib/ai';

type Mode = 'copy' | 'key';
const MODE_LS = 'ltc_ai_mode';
const CHAT_LS = 'ltc_ai_chat';
const CHATS = [
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/new' },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app' },
] as const;
type ChatId = (typeof CHATS)[number]['id'];

export function useAiSettings() {
  const [s, setS] = useState<AiSettings>(DEFAULT_SETTINGS);
  useEffect(() => setS(loadSettings()), []);
  // 每次都以瀏覽器裡最新的設定為底再合併，避免兩個元件各拿舊資料互相覆蓋（例如改機構名稱時把金鑰蓋掉）
  const update = (p: Partial<AiSettings>) => setS(() => { const n = { ...loadSettings(), ...p }; saveSettings(n); return n; });
  return [s, update] as const;
}

// 小型分段按鈕
function Seg<T extends string>({ items, value, onChange }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-[#cfd8e3] bg-[#f6f7f8] p-1 gap-1 flex-wrap">
      {items.map((it) => (
        <button key={it.id} type="button" onClick={() => onChange(it.id)}
          className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${value === it.id ? 'bg-white shadow-sm font-medium text-[#2B6A5E]' : 'text-[#4e7397] hover:text-[#0e141b]'}`}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <div className="shrink-0 w-7 h-7 rounded-full bg-[#2B6A5E] text-white text-sm font-bold flex items-center justify-center">{n}</div>
      <div className="flex-1 min-w-0 space-y-2">
        <p className="font-medium text-sm pt-1">{title}</p>
        {children}
      </div>
    </div>
  );
}

export function AiSettingsForm({ s, update }: { s: AiSettings; update: (p: Partial<AiSettings>) => void }) {
  const [models, setModels] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const pv = PROVIDERS.find((p) => p.id === s.provider)!;

  // 換廠商：金鑰、模型都清空，不留上一家的金鑰
  function switchProvider(id: Provider) {
    if (id === s.provider) return;
    update({ provider: id, key: '', model: '' });
    setModels([]); setMsg(null); setShow(false);
  }
  async function load() {
    setLoading(true); setMsg(null);
    try {
      const m = await listModels(s.provider, s.key.trim());
      setModels(m);
      setMsg(m.length ? { ok: true, text: `金鑰可以用，找到 ${m.length} 個模型` } : { ok: false, text: '這把金鑰沒有可用的模型' });
      if (m.length && !m.includes(s.model)) update({ model: m[0] });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : '讀取失敗' }); }
    finally { setLoading(false); }
  }
  return (
    <div className="space-y-3 text-sm">
      <Seg items={PROVIDERS.map((p) => ({ id: p.id, label: p.name }))} value={s.provider} onChange={switchProvider} />
      <p className="text-xs text-[#4e7397] leading-relaxed">{pv.note} <a href={pv.keyUrl} target="_blank" rel="noreferrer" className="underline text-[#2B6A5E]">取得 {pv.name} 金鑰 ↗</a></p>
      <div>
        <label className="text-xs">API 金鑰</label>
        <div className="flex gap-2">
          <input type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder={pv.keyHint} value={s.key}
            onChange={(e) => { update({ key: e.target.value }); setModels([]); setMsg(null); }} />
          <button type="button" className="btn-secondary !px-3 shrink-0" onClick={() => setShow((x) => !x)} title={show ? '隱藏' : '顯示'}>{show ? '🙈' : '👁'}</button>
          {s.key && <button type="button" className="btn-secondary !px-3 shrink-0" onClick={() => { update({ key: '', model: '' }); setModels([]); setMsg(null); }}>清除</button>}
        </div>
      </div>
      <div>
        <label className="text-xs">模型</label>
        <div className="flex gap-2">
          {models.length ? (
            <select value={s.model} onChange={(e) => update({ model: e.target.value })}>
              {models.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          ) : (
            <input placeholder="先按「檢查金鑰並讀取模型」，或直接輸入模型名稱" value={s.model} onChange={(e) => update({ model: e.target.value })} />
          )}
          <button type="button" className="btn-secondary shrink-0" disabled={!s.key.trim() || loading} onClick={load}>
            {loading ? '檢查中…' : '檢查金鑰並讀取模型'}
          </button>
        </div>
      </div>
      {msg && <p className={`text-xs ${msg.ok ? 'text-[#0f766e]' : 'text-red-600'}`}>{msg.ok ? '✓ ' : '⚠ '}{msg.text}</p>}
      <label className="flex items-start gap-1.5 text-xs !mb-0 text-[#4e7397]">
        <input type="checkbox" className="!w-auto mt-0.5" checked={s.remember} onChange={(e) => update({ remember: e.target.checked })} />
        在這台電腦記住金鑰（沒勾的話，關掉分頁就清除；共用電腦請不要勾）
      </label>
      <p className="text-xs text-[#8a97a6]">{s.provider === 'openai'
        ? '金鑰存在你的瀏覽器；產生時金鑰與內容經本站伺服器原樣轉送給 OpenAI，本站不儲存、不記錄。費用由你在 OpenAI 的帳戶支付。'
        : '金鑰只存在你的瀏覽器，由瀏覽器直接連到該家 AI，不經過本站伺服器。費用由你在該平台的帳戶支付。'}</p>
    </div>
  );
}

// 兩種模式共用的執行區：複製貼上（免費）或自帶金鑰
export function AiRunner({ build, maxTokens, onResult, actionLabel, minHint, hideTitle }: {
  build: () => { system: string; user: string } | null; // 資料不夠時回 null
  maxTokens: number;
  onResult: (text: string) => void; // 解析失敗請丟錯誤
  actionLabel: string;
  minHint: string;
  hideTitle?: boolean;
}) {
  const [mode, setMode] = useState<Mode>('copy');
  const [chat, setChat] = useState<ChatId>('chatgpt');
  useEffect(() => {
    const m = localStorage.getItem(MODE_LS); if (m === 'copy' || m === 'key') setMode(m);
    const c = localStorage.getItem(CHAT_LS); if (CHATS.some((x) => x.id === c)) setChat(c as ChatId);
  }, []);
  const pickMode = (m: Mode) => { setMode(m); localStorage.setItem(MODE_LS, m); setErr(''); setMsg(''); };
  const pickChat = (c: ChatId) => { setChat(c); localStorage.setItem(CHAT_LS, c); };
  const [s, update] = useAiSettings();
  const [showSet, setShowSet] = useState(false);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [reply, setReply] = useState('');
  const [copied, setCopied] = useState(false);
  const ready = build() !== null;
  const keyReady = !!s.key.trim() && !!s.model.trim();
  const cur = CHATS.find((c) => c.id === chat)!;
  const pv = PROVIDERS.find((p) => p.id === s.provider)!;

  async function copyAndOpen() {
    const p = build(); if (!p) return;
    // 先開新分頁（要在點擊當下開，才不會被瀏覽器擋），再複製
    window.open(cur.url, '_blank', 'noopener');
    try { await navigator.clipboard.writeText(chatPrompt(p.system, p.user)); setCopied(true); setTimeout(() => setCopied(false), 4000); }
    catch { setErr('複製失敗，請允許瀏覽器使用剪貼簿後再試'); }
  }
  function fillFrom(text: string) {
    setErr(''); setMsg('');
    try { onResult(text); setMsg('✓ 已填入下面的欄位，請檢查後再使用'); }
    catch (e) { setErr(e instanceof Error ? e.message : '無法解析回覆'); }
  }
  async function pasteClipboard() {
    try { const t = await navigator.clipboard.readText(); setReply(t); if (t.trim()) fillFrom(t); }
    catch { setErr('讀不到剪貼簿，請直接在框內按 Ctrl+V 貼上'); }
  }
  async function run() {
    const p = build(); if (!p) return;
    setErr(''); setMsg(''); setRunning(true); setElapsed(0);
    const t0 = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
    try {
      const out = await callAi(s, p.system, p.user, maxTokens);
      onResult(out);
      setMsg(`✓ 完成（${Math.round((Date.now() - t0) / 1000)} 秒），已填入下面的欄位`);
    } catch (e) {
      const m = e instanceof Error ? e.message : '產生失敗';
      setErr(/Failed to fetch|NetworkError/i.test(m) ? '連不到 AI 服務（網路問題，或瀏覽器擋住了連線），請稍後再試' : m);
    } finally { clearInterval(timer); setRunning(false); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!hideTitle && <p className="text-sm text-[#4e7397]">選一種方式：</p>}
        <Seg items={[{ id: 'copy', label: '📋 複製貼上（免費）' }, { id: 'key', label: '🔑 自帶金鑰' }]} value={mode} onChange={pickMode} />
      </div>

      {!ready && <p className="text-sm text-[#8a97a6] bg-[#f6f7f8] rounded-lg px-3 py-2">↑ {minHint}</p>}

      {mode === 'copy' ? (
        <div className="space-y-4">
          <Step n={1} title="選一個免費的 AI 聊天網站，按下按鈕：指令會自動複製，並開啟該網站">
            <div className="flex flex-wrap items-center gap-2">
              <Seg items={CHATS.map((c) => ({ id: c.id, label: c.name }))} value={chat} onChange={pickChat} />
              <button type="button" className="btn-primary" disabled={!ready} onClick={copyAndOpen}>
                {copied ? '✓ 已複製，請到新分頁貼上' : `📋 複製指令並開啟 ${cur.name}`}
              </button>
            </div>
            <p className="text-xs text-[#8a97a6]">在新分頁的輸入框按 Ctrl+V（手機長按貼上）再送出。指令很長是正常的；若網站說訊息太長，換一家或改用自帶金鑰。</p>
          </Step>
          <Step n={2} title="AI 回覆後，複製整段回覆，貼回這裡（貼上後會自動填入）">
            <textarea rows={4} className="text-[13px] font-mono" value={reply}
              onChange={(e) => setReply(e.target.value)}
              onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t.trim()) setTimeout(() => fillFrom(t), 0); }}
              placeholder="在這裡按 Ctrl+V 貼上 AI 的回覆" />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary" onClick={pasteClipboard}>📥 從剪貼簿貼上</button>
              <button type="button" className="btn-secondary" disabled={!reply.trim()} onClick={() => fillFrom(reply)}>重新填入</button>
              {reply && <button type="button" className="btn-secondary" onClick={() => { setReply(''); setMsg(''); setErr(''); }}>清空</button>}
            </div>
          </Step>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm rounded-lg bg-[#f6f7f8] px-3 py-2">
            <span className={`w-2 h-2 rounded-full ${keyReady ? 'bg-emerald-500' : 'bg-amber-400'}`} />
            <span>{pv.name}{s.model ? `／${s.model}` : ''}{keyReady ? '' : '：尚未設定完成'}</span>
            <button type="button" className="ml-auto text-xs underline text-[#2B6A5E]" onClick={() => setShowSet((x) => !x)}>
              {showSet || !keyReady ? '收起設定' : '⚙ 修改設定'}
            </button>
          </div>
          {(showSet || !keyReady) && <div className="rounded-xl border border-[#e7edf3] p-3"><AiSettingsForm s={s} update={update} /></div>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary" disabled={!ready || running || !keyReady} onClick={run}>
              {running ? '產生中…' : `✨ ${actionLabel}`}
            </button>
            {running && <span className="text-xs text-[#4e7397] animate-pulse">⏳ 已等待 {elapsed} 秒（視模型而定，約 10 秒到 3 分鐘，請勿關閉頁面）</span>}
          </div>
        </div>
      )}

      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
        🔒 送給 AI 之前，建議先把姓名、身分證字號、電話、地址改成代稱。內容會送到你選的 AI 公司（選 OpenAI 時經本站伺服器轉送），本站不保存。
      </p>
      {msg && <p className="text-sm text-[#0f766e] font-medium">{msg}</p>}
      {err && <p className="text-sm text-red-600">⚠ {err}</p>}
    </div>
  );
}
