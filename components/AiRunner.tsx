'use client';

import { useEffect, useState } from 'react';
import { PROVIDERS, DEFAULT_SETTINGS, loadSettings, saveSettings, listModels, callAi, chatPrompt, type AiSettings } from '@/lib/ai';

type Mode = 'copy' | 'key';
const MODE_LS = 'ltc_ai_mode';
const CHATS = [
  ['ChatGPT', 'https://chatgpt.com/'],
  ['Claude', 'https://claude.ai/new'],
  ['Gemini', 'https://gemini.google.com/app'],
] as const;

export function useAiSettings() {
  const [s, setS] = useState<AiSettings>(DEFAULT_SETTINGS);
  useEffect(() => setS(loadSettings()), []);
  const update = (p: Partial<AiSettings>) => setS((o) => { const n = { ...o, ...p }; saveSettings(n); return n; });
  return [s, update] as const;
}

export function AiSettingsForm({ s, update }: { s: AiSettings; update: (p: Partial<AiSettings>) => void }) {
  const [models, setModels] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const pv = PROVIDERS.find((p) => p.id === s.provider)!;
  async function load() {
    setMsg('讀取中…');
    try {
      const m = await listModels(s.provider, s.key.trim());
      setModels(m);
      setMsg(m.length ? `找到 ${m.length} 個模型，請選一個` : '這把金鑰沒有可用的模型');
      if (m.length && !m.includes(s.model)) update({ model: m[0] });
    } catch (e) { setMsg(e instanceof Error ? e.message : '讀取失敗'); }
  }
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-2">
        {PROVIDERS.map((p) => (
          <button key={p.id} type="button" onClick={() => { update({ provider: p.id, model: '' }); setModels([]); setMsg(''); }}
            className={`px-3 py-1 rounded-full border text-xs ${s.provider === p.id ? 'bg-[#2B6A5E] text-white border-[#2B6A5E]' : 'bg-white border-[#cfd8e3]'}`}>
            {p.name}
          </button>
        ))}
      </div>
      <p className="text-xs text-[#4e7397]">{pv.note} <a href={pv.keyUrl} target="_blank" rel="noreferrer" className="underline">到官方網站取得金鑰 ↗</a></p>
      <div>
        <label className="text-xs">API 金鑰</label>
        <input type="password" autoComplete="off" placeholder={pv.keyHint} value={s.key}
          onChange={(e) => update({ key: e.target.value })} />
      </div>
      <label className="flex items-center gap-1.5 text-xs !mb-0">
        <input type="checkbox" className="!w-auto" checked={s.remember} onChange={(e) => update({ remember: e.target.checked })} />
        在這台電腦記住金鑰（沒勾的話，關掉分頁就清除；共用電腦請不要勾）
      </label>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex-1 min-w-[12rem]">
          <label className="text-xs">模型</label>
          {models.length ? (
            <select value={s.model} onChange={(e) => update({ model: e.target.value })}>
              {models.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          ) : (
            <input placeholder="按右邊「讀取可用模型」，或直接輸入模型名稱" value={s.model} onChange={(e) => update({ model: e.target.value })} />
          )}
        </div>
        <button type="button" className="btn-secondary" disabled={!s.key.trim()} onClick={load}>讀取可用模型</button>
      </div>
      {msg && <p className="text-xs text-[#0f766e]">{msg}</p>}
      <p className="text-xs text-[#8a97a6]">{s.provider === 'openai'
        ? '金鑰存在你的瀏覽器；產生時金鑰與內容經本站伺服器原樣轉送給 OpenAI，本站不儲存、不記錄。費用由你在 OpenAI 的帳戶支付。'
        : '金鑰只存在你的瀏覽器，由瀏覽器直接連到該家 AI，不經過本站伺服器。費用由你在該平台的帳戶支付。'}</p>
    </div>
  );
}

// 兩種模式共用的執行區：複製貼上（免費）或自帶金鑰
export function AiRunner({ build, maxTokens, onResult, actionLabel, minHint }: {
  build: () => { system: string; user: string } | null; // 資料不夠時回 null
  maxTokens: number;
  onResult: (text: string) => void; // 解析失敗請丟錯誤
  actionLabel: string;
  minHint: string;
}) {
  const [mode, setMode] = useState<Mode>('copy');
  useEffect(() => { const m = localStorage.getItem(MODE_LS); if (m === 'copy' || m === 'key') setMode(m); }, []);
  const pick = (m: Mode) => { setMode(m); localStorage.setItem(MODE_LS, m); };
  const [s, update] = useAiSettings();
  const [showSet, setShowSet] = useState(false);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [reply, setReply] = useState('');
  const [copied, setCopied] = useState(false);
  const ready = build() !== null;

  async function copyPrompt() {
    const p = build(); if (!p) return;
    await navigator.clipboard.writeText(chatPrompt(p.system, p.user));
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  }
  function fillFromReply() {
    setErr(''); setMsg('');
    try { onResult(reply); setMsg('✓ 已填入下面的欄位，請檢查後再複製到照管家'); }
    catch (e) { setErr(e instanceof Error ? e.message : '無法解析回覆'); }
  }
  async function run() {
    const p = build(); if (!p) return;
    setErr(''); setMsg(''); setRunning(true); setElapsed(0);
    const t0 = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
    try {
      const out = await callAi(s, p.system, p.user, maxTokens);
      onResult(out);
      setMsg('✓ 完成，已填入下面的欄位');
    } catch (e) {
      const m = e instanceof Error ? e.message : '產生失敗';
      setErr(/Failed to fetch|NetworkError/i.test(m) ? '連不到 AI 服務（網路問題，或瀏覽器擋住了連線），請稍後再試' : m);
    } finally { clearInterval(timer); setRunning(false); }
  }

  const tab = (on: boolean) => `px-4 py-1.5 rounded-lg text-sm font-medium ${on ? 'bg-[#2B6A5E] text-white' : 'bg-white border border-[#cfd8e3]'}`;
  const pv = PROVIDERS.find((p) => p.id === s.provider)!;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={tab(mode === 'copy')} onClick={() => pick('copy')}>📋 複製貼上（免費）</button>
        <button type="button" className={tab(mode === 'key')} onClick={() => pick('key')}>🔑 自帶金鑰</button>
      </div>
      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
        送給 AI 之前，建議先把姓名、身分證字號、電話、地址改成代稱（例如「案主」「王○○」）。內容會送到你選的 AI 公司（選 OpenAI 時經本站伺服器轉送），本站不保存。
      </p>

      {mode === 'copy' ? (
        <div className="space-y-2">
          <p className="text-sm"><strong>步驟 1</strong>　複製指令，貼到任一個免費的 AI 聊天網頁送出：</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary" disabled={!ready} onClick={copyPrompt}>{copied ? '✓ 已複製' : '📋 複製指令'}</button>
            {CHATS.map(([n, u]) => <a key={n} href={u} target="_blank" rel="noreferrer" className="text-sm underline text-[#2B6A5E]">開啟 {n} ↗</a>)}
          </div>
          {!ready && <p className="text-xs text-[#8a97a6]">{minHint}</p>}
          <p className="text-xs text-[#4e7397]">指令很長是正常的（含撰寫規則）。若網頁說訊息太長，換一家試試，或改用自帶金鑰。</p>
          <p className="text-sm pt-1"><strong>步驟 2</strong>　把 AI 的整段回覆貼回這裡：</p>
          <textarea rows={5} className="text-[13px]" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="把 AI 回覆的內容（JSON）整段貼上" />
          <button type="button" className="btn-primary" disabled={!reply.trim()} onClick={fillFromReply}>⬇ {actionLabel}</button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>目前：<strong>{pv.name}</strong>{s.model ? `／${s.model}` : '（尚未選模型）'}{s.key ? '' : '（尚未填金鑰）'}</span>
            <button type="button" className="btn-secondary !py-1 !px-2 text-xs" onClick={() => setShowSet((x) => !x)}>⚙ AI 設定</button>
          </div>
          {(showSet || !s.key || !s.model) && <div className="rounded-lg border border-[#e7edf3] p-3"><AiSettingsForm s={s} update={update} /></div>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary" disabled={!ready || running || !s.key || !s.model} onClick={run}>
              {running ? '產生中…' : `✨ ${actionLabel}`}
            </button>
            {running && <span className="text-xs text-[#4e7397]">⏳ {elapsed} 秒（視模型而定，約 10 秒到 3 分鐘）</span>}
          </div>
          {!ready && <p className="text-xs text-[#8a97a6]">{minHint}</p>}
        </div>
      )}
      {msg && <p className="text-sm text-[#0f766e]">{msg}</p>}
      {err && <p className="text-sm text-red-600">{err}</p>}
    </div>
  );
}
