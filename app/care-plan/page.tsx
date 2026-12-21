'use client';

import { useState } from 'react';

function StepTitle({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h2 className="font-bold text-base flex items-center gap-2">
      <span className="w-6 h-6 rounded-full bg-[#2B6A5E] text-white text-xs flex items-center justify-center shrink-0">{n}</span>{children}
    </h2>
  );
}
import {
  mergePhases, parseJsonLoose, lines, problemsText, versionText, CASE_SECTIONS, CASE_AI_KEYS, buildCarePlanPrompt,
  type CarePlan,
} from '@/lib/carePlanPrompt';
import { AiRunner, useAiSettings } from '@/components/AiRunner';

// 照管家「照會單」→「A單位專區」的兩個欄位，加上選填的照顧清單
const INPUTS = [
  ['goal', '計畫目標', '照會單 → A單位專區 →「計畫目標」整段複製貼上', 10],
  ['exec', '計畫執行規劃', '照會單 → A單位專區 →「計畫執行規劃」整段複製貼上', 5],
  ['list', '照顧清單（選填）', '照會單 →「個案管理照顧計畫」的照顧清單表格（項次、照顧清單、照專、A單位、原因）；有貼才會產出問題界定逐項版', 4],
  ['other', '其他備註（選填）', '照會單 → A單位專區 →「其他備註」整段複製貼上；會原文帶到照管家「計畫目標其他說明」', 3],
] as const;

// 一個照管家文字框：標題＋可編輯內容＋複製鈕
function Field({ title, value, onChange, rows = 6 }: {
  title: string; value: string; onChange: (v: string) => void; rows?: number;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className="!mb-0">{title}</label>
        <button
          className="btn-secondary !py-1 !px-2 text-xs"
          onClick={async () => { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
        >
          {copied ? '✓ 已複製' : '📋 複製'}
        </button>
      </div>
      <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} className="text-[13px] leading-relaxed" />
    </div>
  );
}

// 照管家服務項目下拉選單（照顧清單的碼別）
const SERVICES = [
  ['BA01', '基本身體清潔'], ['BA02', '基本日常照顧'], ['BA03', '測量生命徵象'], ['BA04', '協助進食或管灌餵食'],
  ['BA05-1', '餐食照顧'], ['BA07', '協助沐浴及洗頭'], ['BA08', '足部照護'], ['BA09', '到宅沐浴車服務-第1型'],
  ['BA09a', '到宅沐浴車服務-第2型'], ['BA10', '翻身拍背'], ['BA11', '肢體關節活動'], ['BA12', '協助上（下）樓梯'],
  ['BA13', '陪同外出'], ['BA14', '陪同就醫'], ['BA15-1', '家務協助（自用）'], ['BA16-1', '代購服務'],
  ['BA17a', '人工氣道管內分泌物抽吸'], ['BA17b', '口腔內分泌物抽吸'], ['BA17c', '尿管及鼻胃管之清潔與固定'],
  ['BA17d1', '血糖機驗血糖'], ['BA17d2', '甘油球通便'], ['BA17e', '依指示置入藥盒'], ['BA18', '安全看視'],
  ['BA20', '陪伴服務'], ['BA22', '巡視服務'], ['BA23', '協助洗頭'], ['BA24', '協助排泄'],
  ['CA07', 'IADLs、ADLs 復能照護'], ['DA01', '交通接送'], ['GA09', '居家喘息服務'],
] as const;
const COUNTS = Array.from({ length: 200 }, (_, i) => String(i + 1));
type Row = { code: string; count: string; goal: string; plan: string; eval: string; nonUnit: boolean };

function CheckList({ title, items, tone }: { title: string; items: string[]; tone: 'amber' | 'red' | 'blue' }) {
  if (!items.length) return null;
  const c = { amber: 'border-amber-200 bg-amber-50 text-amber-900', red: 'border-red-200 bg-red-50 text-red-800', blue: 'border-sky-200 bg-sky-50 text-sky-900' }[tone];
  return (
    <div className={`rounded-lg border px-4 py-3 ${c}`}>
      <p className="text-sm font-medium">{title}</p>
      <ul className="text-xs mt-1 list-disc list-inside space-y-0.5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}


export default function CarePlanPage() {
  const [inp, setInp] = useState<Record<string, string>>({ goal: '', exec: '', list: '', other: '' });
  // 送給 AI 的文字：各段加標題
  const text = INPUTS.filter(([k]) => inp[k].trim()).map(([k, t]) => `【${t.replace('（選填）', '')}】\n${inp[k].trim()}`).join('\n\n');
  const [settings, updateSettings] = useAiSettings();
  const [plan, setPlan] = useState<CarePlan | null>(null);
  // 各文字框（照管家欄位）可編輯的內容
  const [f, setF] = useState<Record<string, string>>({});
  const set = (k: string) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  const [rows, setRows] = useState<Row[]>([]);
  const setRow = (i: number, p: Partial<Row>) => setRows((o) => o.map((r, j) => (j === i ? { ...r, ...p } : r)));

  const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const build = () => (inp.goal.trim().length < 50 ? null : buildCarePlanPrompt(settings.org, today(), text));

  // AI 回覆（自帶金鑰或複製貼上）→ 填入各欄位
  function fill(out: string) {
      let all: Record<string, unknown>;
      try { all = parseJsonLoose(out); } catch { throw new Error('回覆不是完整的 JSON：請確認整段都有貼上（AI 若中途停住，請它「繼續」後把全部內容合併再貼）'); }
      const d = mergePhases(all, all, all, all);
      setPlan(d);
      // 填好後捲到結果區
      setTimeout(() => document.getElementById('results')?.scrollIntoView({ block: 'start' }), 300);
      const h = d.header;
      const next: Record<string, string> = {
        basic: [
          `姓名：${h.name ?? ''}`, `性別：${h.sex ?? ''}`, `電話：${h.phone ?? ''}`, `地址：${h.address ?? ''}`,
          `出生日期：${h.dob ?? ''}`, `CMS等級：${h.cms ? `第${h.cms}級` : ''}`, `福利身份：${h.welfare ?? ''}`,
          `主責督導：${h.supervisor ?? ''}`, `開案日期：${h.openDate ?? ''}`,
        ].join('\n'),
        version: versionText(d.version) + (h.planDate ? `\n計畫日期：${h.planDate}` : ''),
        physical: lines(d.physical),
        psychological: lines(d.psychological),
        internalSupport: lines(d.internalSupport),
        externalSupport: lines(d.externalSupport),
        problems: problemsText(d.problems),
        problemDetails: d.problemDetails.join('\n'),
      };
      for (const k of CASE_AI_KEYS) next[`ci_${k}`] = d.caseInfo[k] ?? '';
      next.ci_goal = inp.goal.trim();
      next.ci_exec = inp.exec.trim();
      // 照會單「其他備註」原文 → 照管家「計畫目標其他說明」
      if (inp.other.trim()) next.ci_planGoalOther = inp.other.trim();
      setF(next);
      setRows(d.planRows.map((r) => ({
        code: r.code, count: String(r.count ?? '').replace(/[^0-9]/g, ''), goal: r.goal,
        plan: lines(r.plan), eval: lines(r.evaluation ?? []), nonUnit: r.goal === '非本單位服務項目',
      })));
  }

  // 把畫面上改過的內容寫回計畫再產生 Word
  async function handleDocx() {
    if (!plan) return;
    const split = (s: string) => s.split('\n').filter((x) => x.trim());
    // 基本資料框是「欄名：值」一行一欄，讀回表頭（督導補的主責督導、日期也會帶進 Word）
    const kv: Record<string, string> = {};
    for (const l of split(f.basic ?? '')) {
      const m = l.match(/^(.+?)[：:](.*)$/);
      if (m) kv[m[1].trim()] = m[2].trim();
    }
    const ver = f.version ?? '';
    const planDate = (ver.match(/計畫日期[：:]\s*(.+)/) ?? [])[1]?.trim() ?? plan.header.planDate;
    const header: CarePlan['header'] = {
      ...plan.header,
      name: kv['姓名'] ?? plan.header.name, sex: kv['性別'] ?? plan.header.sex,
      phone: kv['電話'] ?? plan.header.phone, address: kv['地址'] ?? plan.header.address,
      dob: kv['出生日期'] ?? plan.header.dob,
      cms: (kv['CMS等級'] ?? '').replace(/[^0-9]/g, '') || plan.header.cms,
      welfare: kv['福利身份'] ?? plan.header.welfare, supervisor: kv['主責督導'] ?? plan.header.supervisor,
      openDate: kv['開案日期'] ?? plan.header.openDate, planDate,
    };
    const version: CarePlan['version'] = ver.startsWith('新開案')
      ? { type: 'new' }
      : { type: 'revise', reason: (ver.match(/變更原因[：:](.*?)）?$/m) ?? [])[1] ?? plan.version.reason };
    const problems = (f.problems ?? '').split('●').map((x) => x.trim()).filter(Boolean);
    const d: CarePlan = {
      ...plan, header, version, problems,
      physical: split(f.physical ?? ''), psychological: split(f.psychological ?? ''),
      internalSupport: split(f.internalSupport ?? ''), externalSupport: split(f.externalSupport ?? ''),
      planRows: rows.map((r) => ({
        code: r.code, name: SERVICES.find(([c]) => c === r.code)?.[1] ?? '', count: r.count,
        goal: r.goal, plan: split(r.plan), evaluation: split(r.eval),
      })),
    };
    const { buildCarePlanDocx, fileName } = await import('@/lib/carePlanDocx');
    const blob = await buildCarePlanDocx(d, settings.org);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName(d) + '.docx';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">照顧計畫專家</h1>
        <p className="text-sm text-[#4e7397] mt-0.5">
          貼上照會單 A單位專區的「計畫目標」與「計畫執行規劃」，一鍵產出照管家「個案資料」與「服務計畫」各欄內容，一格一格複製貼上
        </p>
      </div>

      <div className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StepTitle n={1}>貼上照會單資料</StepTitle>
          {Object.values(inp).some((v) => v.trim()) && (
            <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => { if (confirm('清空上面貼的所有資料？')) setInp({ goal: '', exec: '', list: '', other: '' }); }}>清空輸入</button>
          )}
        </div>
        <div>
          <label>機構名稱（選填，寫進指令與 Word 表頭；只存在你的瀏覽器）</label>
          <input value={settings.org} onChange={(e) => updateSettings({ org: e.target.value })} placeholder="例如：○○居家長照機構" />
        </div>
        {INPUTS.map(([k, t, ph, rows]) => (
          <div key={k}>
            <div className="flex items-baseline justify-between gap-2">
              <label>{t}</label>
              {inp[k].trim() && <span className="text-xs text-[#8a97a6]">{inp[k].trim().length} 字</span>}
            </div>
            <textarea rows={rows} value={inp[k]} placeholder={ph} className="text-[13px]"
              onChange={(e) => setInp((o) => ({ ...o, [k]: e.target.value }))} />
          </div>
        ))}
      </div>

      <div className="card space-y-3">
        <StepTitle n={2}>用 AI 產生</StepTitle>
        <AiRunner build={build} maxTokens={32000} onResult={fill} actionLabel="產生照顧計畫"
          minHint="請先貼上「計畫目標」（至少 50 字）" />
      </div>

      {plan && (
        <div className="space-y-2">
          <CheckList title="⚠️ 資料前後矛盾，請督導確認" items={plan.checks.conflicts} tone="red" />
          <CheckList title="✏️ 留空請補" items={plan.checks.blanks} tone="amber" />
          <CheckList title="🗑 已刪除的個資" items={plan.checks.removed} tone="amber" />
        </div>
      )}

      {/* 照管家各欄位的框一進頁面就顯示；按產生後自動填入，也可以自己打字再複製 */}
      <>
          <div id="results" className="scroll-mt-28 pt-2">
            <StepTitle n={3}>檢查內容，逐格複製到照管家</StepTitle>
          </div>

          <div className="card space-y-3">
            <h2 className="font-bold text-base">照管家「個案資料」頁</h2>
            <p className="text-xs text-[#4e7397]">對應個案資料頁下半部。計畫目標、計畫執行規劃、計畫目標其他說明（＝其他備註）就是你貼進來的原文，照管家已經有的話不用再貼。</p>
            {CASE_SECTIONS.map((sec, si) => (
              <div key={si} className="space-y-2">
                {sec.title && <h3 className="font-bold text-sm text-[#7b3fb0]">{sec.title}</h3>}
                <div className={`grid grid-cols-1 gap-3 ${sec.fields.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
                  {sec.fields.map(([k, t]) => (
                    <Field key={k} title={t} value={f[`ci_${k}`] ?? (k === 'goal' ? inp.goal : k === 'exec' ? inp.exec : k === 'planGoalOther' ? inp.other : '')} onChange={set(`ci_${k}`)} rows={k === 'brief' || k === 'goal' ? 12 : 6} />
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="card space-y-4">
            <h2 className="font-bold text-base">照管家「服務計畫」頁</h2>
            <p className="text-xs text-[#4e7397]">順序與照管家相同（一、個案基本資料照管家會自動帶入）。可以直接在框內修改，再按「複製」貼到照管家對應欄位。</p>
            <p className="text-sm">二、照顧計畫版本：<strong>{f.version?.split('\n')[0] ?? '（產生後顯示）'}</strong></p>
            <h3 className="font-bold text-sm">三、個案身心及家庭評估簡述</h3>
            <Field title="(一) 個案生理狀況" value={f.physical ?? ''} onChange={set('physical')} rows={10} />
            <Field title="(二) 個案心理狀況" value={f.psychological ?? ''} onChange={set('psychological')} />
            <h3 className="font-bold text-sm">四、個案及案家社會支持網絡評估簡述</h3>
            <Field title="(一) 內部支持系統" value={f.internalSupport ?? ''} onChange={set('internalSupport')} />
            <Field title="(二) 外部支持系統" value={f.externalSupport ?? ''} onChange={set('externalSupport')} />
            <h3 className="font-bold text-sm">五、個案照顧服務問題界定</h3>
            <Field title="個案照顧服務問題界定（● 清單）" value={f.problems ?? ''} onChange={set('problems')} rows={3} />
            {(f.problemDetails ?? '') !== '' && (
              <Field title="個案照顧服務問題界定（照會單照顧清單逐項，措施編號請自行補）" value={f.problemDetails ?? ''} onChange={set('problemDetails')} rows={6} />
            )}
            <h3 className="font-bold text-sm">六、照護項目及照護服務計畫</h3>
            <p className="text-xs text-[#4e7397]">服務項目、次數可以用下拉選單改；改了碼別，目標和執行計劃不會自動重寫，請自己調整。</p>
            {rows.map((r, i) => r.nonUnit ? (
              <p key={i} className="text-sm text-[#8a97a6]">{r.code} {SERVICES.find(([c]) => c === r.code)?.[1]}：非本單位服務項目（照管家不用填，只放進 Word 表一）</p>
            ) : (
              <div key={i} className="rounded-lg border border-[#e7edf3] p-3 space-y-2">
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label className="!mb-0.5 text-xs">服務項目</label>
                    <select value={r.code} onChange={(e) => setRow(i, { code: e.target.value })} className="text-[13px] !py-1">
                      {!SERVICES.some(([c]) => c === r.code) && <option value={r.code}>{r.code}</option>}
                      {SERVICES.map(([c, n]) => <option key={c} value={c}>{c} {n}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="!mb-0.5 text-xs">次數</label>
                    <select value={r.count} onChange={(e) => setRow(i, { count: e.target.value })} className="text-[13px] !py-1 w-24">
                      <option value="">—</option>
                      {COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                  <button className="btn-secondary !py-1 !px-2 text-xs ml-auto" onClick={() => setRows((o) => o.filter((_, j) => j !== i))}>刪除此項</button>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  <Field title="照顧目標" value={r.goal} onChange={(v) => setRow(i, { goal: v })} rows={4} />
                  <Field title="照護服務執行計劃" value={r.plan} onChange={(v) => setRow(i, { plan: v })} rows={4} />
                  <Field title="評值" value={r.eval} onChange={(v) => setRow(i, { eval: v })} rows={4} />
                </div>
              </div>
            ))}
            <button className="btn-secondary text-sm"
              onClick={() => setRows((o) => [...o, { code: 'BA01', count: '', goal: '', plan: '', eval: '', nonUnit: false }])}>
              ＋ 新增服務項目
            </button>
            {plan && plan.referrals.length > 0 && (
              <>
                <h3 className="font-bold text-sm">資源媒合與轉介</h3>
                <ul className="text-sm list-disc list-inside">
                  {plan.referrals.map((x, i) => (
                    <li key={i}>{[x.date, x.reason, x.unit, x.consent === false ? '個案無意願' : '', x.result].filter(Boolean).join('｜')}</li>
                  ))}
                </ul>
              </>
            )}
          </div>

          {plan && (
          <>
          <CheckList title="💡 照顧計畫建議（不寫進計畫，給督導決定）" items={plan.checks.suggestions} tone="blue" />

          <details className="card">
            <summary className="cursor-pointer text-sm font-medium">備用：表一 Word 檔</summary>
            <div className="space-y-3 mt-3">
              <p className="text-xs text-[#4e7397]">需要紙本時才用。下載的 Word 會用畫面上修改後的內容。</p>
              <Field title="基本資料（Word 用）" value={f.basic ?? ''} onChange={set('basic')} rows={5} />
              <Field title="計畫版本（Word 用）" value={f.version ?? ''} onChange={set('version')} rows={2} />
              <button className="btn-primary" onClick={handleDocx}>⬇ 下載表一 Word</button>
            </div>
          </details>
          </>
          )}
      </>
    </div>
  );
}
