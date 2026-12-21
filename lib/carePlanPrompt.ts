// 照顧計畫撰寫模式：提示詞、資料型別、轉成照管家欄位文字的工具
// 規則來源：.claude/skills/ltc-care-plan-builder（SKILL.md、references/）
import { WRITING_GUIDE, SERVICE_CODES } from './carePlanRefs';

// 機構名稱由使用者在網站上填（存在瀏覽器）；沒填就用「本機構」
export const DEFAULT_ORG = '居家長照機構';

export type PlanRow = {
  code: string;
  name: string;
  count?: number | string; // 每月核定次數（組數）
  goal: string; // 照顧目標（A 個管「計畫目標／欲改善重點」原文）
  plan: string[]; // 執行計畫（頻率、內容、安全重點…）
  evaluation?: string[]; // 評值；新開案留空
};

export type Referral = {
  date?: string;
  reason: string;
  unit: string;
  consent?: boolean | null;
  result?: string;
};

// 照管家「個案資料」頁下半部的文字欄（順序、分區同畫面）；goal、exec 是督導貼進來的原文
export const CASE_SECTIONS = [
  { title: '', fields: [['note', '個案備註'], ['disease', '疾病史']] },
  { title: '綜合問題與建議', fields: [['goal', '計畫目標'], ['exec', '計畫執行規劃'], ['planGoalOther', '計畫目標其他說明']] },
  { title: '計畫摘要與簡述', fields: [['subject', '主旨、異動摘要'], ['brief', '計畫簡述']] },
] as const;
export const CASE_AI_KEYS = ['note', 'disease', 'planGoalOther', 'subject', 'brief'] as const;
export type CaseInfo = Record<string, string>;

export type CarePlan = {
  caseInfo: CaseInfo;
  header: {
    name?: string; sex?: string; phone?: string; address?: string; dob?: string;
    cms?: number | string; welfare?: string; supervisor?: string;
    openDate?: string; planDate?: string; printDate?: string;
  };
  version: { type: 'new' | 'revise'; reason?: string };
  physical: string[];
  psychological: string[];
  internalSupport: string[];
  externalSupport: string[];
  problems: string[];
  problemDetails: string[]; // 照管家片語格式：問題[照顧清單措施]-結果（不含措施編號）
  planRows: PlanRow[];
  referrals: Referral[];
  checks: {
    blanks: string[]; // 留空請督導補的欄位
    removed: string[]; // 刪掉的個資（例如家屬身分證字號在哪一段）
    conflicts: string[]; // 原文前後矛盾，請督導確認
    suggestions: string[]; // 照顧計畫建議（不寫進計畫）
  };
};

// 官方照顧問題清單（與 build_plan.js 相同）
export const PROBLEMS = ['進食', '洗澡', '個人修飾', '穿脫衣物', '大小便控制', '上廁所', '移位', '走路', '上下樓梯', '使用電話', '購物或外出', '備餐', '處理家務', '用藥', '處理財務', '溝通', '短期記憶障礙', '疼痛', '不動症候群風險', '皮膚照護', '傷口', '水份及營養', '吞嚥', '管路照顧', '其他醫療照護', '跌倒風險', '安全疑慮', '居住環境障礙', '社會參與需協助', '困擾行為', '照顧負荷過重', '輔具使用', '感染'];

const RULES = `你是{{ORG}}的居家督導助理，負責把照管資料整理成本機構「居家服務個案照顧計畫」，欄位對應照管家「服務計畫」頁。
輸入是督導從照管家「照會單」A單位專區貼上的「計畫目標」「計畫執行規劃」兩段 A 個管原文，有時另附照顧清單表格與「其他備註」。

## 必守規則
1. 照管家「個案資料」頁的計畫目標、計畫執行規劃、計畫目標其他說明、主旨異動摘要、計畫簡述，一律照 A 個管原文一字不改，只能刪除第 2 條的資料。「服務計畫」頁的生理、心理、內部支持、外部支持則照督導寫法重新整理成敘述段落（見下方），但只能用資料裡有的事實。
2. 刪除家屬（含主要照顧者、聯絡人、代理人）的身分證字號；個案本人的身分證字號也不要寫進任何欄位（照管家已有，督導自己核對）。刪了什麼寫進 checks.removed（只寫「刪除○○段落中的家屬身分證字號」，不要重複號碼）。
3. 只寫有證據的內容。執行計畫的「內容」與「安全重點」也不可加入資料沒提到的輔具、設備或做法（例如資料寫浴室無扶手，就不能寫「使用扶手」）。資料沒寫的（喝水量、安眠藥、照顧技巧、照顧負荷輕中重、短中長期目標、起訖年月）留空，不要推測。
4. 主責督導、開案日期、計畫日期、產表日期若資料沒有就留空字串，並列入 checks.blanks。checks 各清單一律寫中文欄名（例如「出生日期」，不要寫 dob），每項一句話、不重複其他段已寫過的內容。日期一律用西元 YYYY/MM/DD（民國年請換算）。
5. 新開案的評值留空陣列。
6. 資料前後矛盾（主要照顧者、同住與否、吞嚥題與文字敘述不一…）列入 checks.conflicts。
7. 版本是「本機構」的版本：本機構第一次接這個個案（例如資料顯示剛派案給本機構、本機構開案日期就是最近）→ version.type = "new"，即使 A 個管的計畫是複評或異動；本機構原本就在服務、這次照專複評或核定變更 → "revise"，reason 寫「事件＋改了什麼」。拿不準時用 "new" 並寫入 checks.conflicts 請督導確認。
7-1. 計畫日期是本機構這份計畫完成的日期，不是 A 個管的送審日或訪視日；資料沒寫就留空。
7-2. 資料同時有舊、新兩次評估（例如搬家前的複評和這次異動）時，以最新一次為準，舊資料只在需要比較時提到，並在 checks.conflicts 註明採用哪一次。
8. 福利身份：第三類＝一般；第二類＝中低收；第一類＝低收。
9. 地址用居住（服務）地址，不用戶籍地址。日期用民國年 115/12/17 或資料原本的格式。
10. 一律繁體中文。不要寫 AI 式套話。

## 各欄位寫法
- physical、psychological、internalSupport、externalSupport：各寫成「一段」完整敘述（陣列只放一個元素），第三人稱，用「個案…」開頭，像督導在照管家寫的樣子，不用「●」條列。只寫資料有的事實，不加推測或心理分析套話。
  - physical（生理）：性別、教育程度、身障證明、病史與手術、近期就醫事件、意識視聽力與溝通、ADL（進食、沐浴、穿衣、如廁、大小便、移位、行走、上下樓梯）、IADL、CMS 等級。
  - psychological（心理）：意識、精神、記憶、溝通理解、情緒與行為（資料有寫的才寫）。
  - internalSupport（內部支持）：婚姻子女、同住者、主要照顧者是誰與能提供的照顧、其他家屬的協助與限制、照顧者負荷（J 題或高負荷初篩）。
  - externalSupport（外部支持）：經濟與福利身份、津貼、外看、醫療院所、家中輔具、正式長照服務規劃（本機構服務、交通、喘息…）、非正式資源。
- problemDetails：若資料有照會單「個案管理照顧計畫」的照顧清單（項次、照顧清單、照專、A單位、不使用或新增服務之原因），每個項次一行，照項次順序：「項次.問題名稱問題[照顧清單原文]-結果」。問題名稱從下列官方名稱挑最符合該措施的一個（如協助代購、陪同外出服務（含陪同散步）→一律歸購物或外出，不要歸走路；陪同外出時的維護安全→走路；居家的維護安全→跌倒風險；協助活動參與→社會參與需協助；日間安全看視→安全疑慮；協助沐浴→洗澡；名稱已含「風險、疑慮、障礙、需協助」的不加「問題」）。結果：原因是「服務對象無使用意願」就照寫；否則寫本機構核定的對應服務名稱（如「協助沐浴及洗頭」「陪同外出」），沒有對應服務就照寫原因。不要寫措施編號。沒有照顧清單就給空陣列。
- problems：依計畫目標的照顧問題分析、ADL/IADL 描述與擬定照顧目標，挑出有明確證據的照顧問題；若有 problemDetails，problems 要涵蓋其中每個問題名稱。用下列官方名稱（不要加「問題」二字）：${PROBLEMS.join('、')}。清單外的照原文。
- planRows：照專核定的每個服務碼一列（含非本單位項目）。count 為每月核定組數；goal 寫這個服務碼自己的照顧目標一句（例如 BA07「協助案主穿脫衣物及沐浴，維持身體乾淨無異味」），A 個管有針對該碼寫的目標就用它；plan 寫成一段（陣列一個元素），像「每週4次，居服員協助案主穿脫衣物及沐浴，過程中避免著涼並維護移位安全。」：頻率＋居服員做什麼（參考服務碼語句，只留本個案適用的）＋資料記載的安全重點；喘息等有額度的服務段末加「已告知案家超出補助額度須自費使用。」；非本單位項目三欄都寫「非本單位服務項目」。修正計畫的 evaluation 依複評追蹤寫：「依據：…」「執行情形：…」「目標：□達成 □部分 □未達成」「後續：■維持／■調整…」（頻率或範圍改變的勾調整，其餘勾維持）。
- referrals：資料中有記載的轉介或建議（含個案拒絕的），consent 不知道就 null。
- checks.suggestions：照顧計畫建議，不寫進計畫，給督導決定。檢查點：照顧者負荷（J 題多數是、照顧兩人以上、全職工作→建議評估喘息 GA09 或家照據點）、沐浴與居家安全（無扶手、止滑、沐浴椅→輔具評估）、新診斷或失禁（沐浴時觀察皮膚、異常通報）、體重或 BMI 大幅變動、評估資料矛盾需家訪確認、頻率或範圍改變需更新班表。

## 本機構撰寫指引（摘錄全文）
${WRITING_GUIDE}

## 服務碼參考語句
${SERVICE_CODES}`;

// 四段平行生成（D 個案資料、A 身心、C 支持與問題、B 服務計畫），各自在 Vercel 60 秒內完成（真實個案原文長，兩段時第一段會超過 60 秒）
export const PHASES = {
  D: {
    label: '個案資料',
    keys: ['caseInfo', 'checks'],
    instruction: `本次只輸出下列 JSON（不要其他文字、不要程式碼區塊標記），對應照管家「個案資料」頁下半部：
{"caseInfo":{"note":"","disease":"","planGoalOther":"","subject":"","brief":""},
 "checks":{"blanks":[],"removed":[],"conflicts":[],"suggestions":[]}}
- note 個案備註：資料裡有需要服務人員特別注意的事（例如搬遷、特殊照顧注意事項、指定服務時段、聯絡人）才用一兩句寫，沒有就留空。
- disease 疾病史：用照管家疾病勾選項的寫法，分號分隔，同系統的病放括號內，例如「高血壓；高血脂；骨骼系統（頸椎術後、腰椎退化、骨折、雙膝退化）；心房顫動或其他節律障礙；泌尿生殖系統疾病（良性攝護腺肥大）；其他（高尿酸血症）」。只寫資料有的病。
- planGoalOther 計畫目標其他說明：有【其他備註】就照原文一字不改填入；沒有則通常留空，除非資料有寫不進計畫目標的補充說明。【其他備註】若寫到不同意申報的碼別或其他限制，排服務項目時要遵守，相關提醒寫進 checks.suggestions。
- subject 主旨、異動摘要：兩行。第一行「最新一次異動或評估的日期（照原文格式，如 115.12.16）＋個管員姓名＋計畫異動／初評／複評」；第二行「異動原因:」加一句說明（誰表示、什麼改變、要增加或調整哪些服務碼類別）。資料沒有異動就只寫第一行。
- brief 計畫簡述：第一行寫「初評」「複評」或「計畫異動」（依最新一次），空一行後分段：
  1.身體狀況：(1)基本資料（年次或年齡、性別、教育程度、身障證明、病史與就醫）(2)ADL／IADL 與行動、輔具 (3)近期事件
  2.心理狀況：意識、認知、溝通、情緒
  3.家庭狀況：婚姻子女、同住者、主要照顧者與能提供的照顧
  4.經濟狀況：福利身份、津貼、外看
  5.居家環境：房屋型態、門檻扶手、輔具
  6.照顧計畫：核定的服務碼、次數與服務單位
  只用最新資料，舊資料與新資料衝突時用新的；只寫資料有的事實，不推測；刪除家屬身分證字號。
資料找不到的欄留空字串，不要猜，也不要列入 checks.blanks。suggestions 留空陣列。`,
  },
  A: {
    label: '基本資料與身心評估',
    keys: ['header', 'version', 'physical', 'psychological', 'checks'],
    instruction: `本次只輸出下列 JSON（不要其他文字、不要程式碼區塊標記）：
{"header":{"name":"","sex":"","phone":"","address":"","dob":"","cms":"","welfare":"","supervisor":"","openDate":"","planDate":"","printDate":""},
 "version":{"type":"new|revise","reason":""},
 "physical":[],"psychological":[],
 "checks":{"blanks":[],"removed":[],"conflicts":[],"suggestions":[]}}
checks 只寫與本段欄位相關的；suggestions 本段留空陣列。`,
  },
  C: {
    label: '支持網絡與問題界定',
    keys: ['internalSupport', 'externalSupport', 'problems', 'problemDetails', 'checks'],
    instruction: `本次只輸出下列 JSON（不要其他文字、不要程式碼區塊標記）：
{"internalSupport":[],"externalSupport":[],"problems":[],"problemDetails":[],
 "checks":{"blanks":[],"removed":[],"conflicts":[],"suggestions":[]}}
checks 只寫與內部、外部支持、問題界定相關的；suggestions 本段留空陣列。`,
  },
  B: {
    label: '服務計畫',
    keys: ['planRows', 'referrals', 'checks'],
    instruction: `本次只輸出下列 JSON（不要其他文字、不要程式碼區塊標記）：
{ "planRows":[{"code":"BA07","name":"協助沐浴及洗頭","count":14,"goal":"","plan":[],"evaluation":[]}],
 "referrals":[{"date":"","reason":"","unit":"","consent":null,"result":""}],
 "checks":{"blanks":[],"removed":[],"conflicts":[],"suggestions":[]}}
checks 只寫與本段欄位相關的（服務碼組數、轉介），不要重寫主要照顧者、同住者、福利身份等其他段已處理的矛盾；conflicts 最多 3 項、suggestions 最多 3 項，各一句話。`,
  },
} as const;

export type PhaseKey = keyof typeof PHASES;

// 三家模型通用：一段系統指令＋一段使用者資料（不用各家專屬功能）
export function buildCarePlanPrompt(org: string, today: string, text: string) {
  const sys = systemBlocksAll(today).map((b) => b.text).join('\n\n').replace('{{ORG}}', org.trim() || DEFAULT_ORG);
  const user = `以下是督導貼上的照管資料：\n\n${text}\n\n請依規則一次產出全部四部分的合併 JSON。`;
  return { system: sys, user };
}

// 第一段（規則＋指引）兩個階段共用，可被快取；第二段才放各階段的任務
export function systemBlocks(phase: PhaseKey, today: string) {
  return [
    { type: 'text' as const, text: RULES, cache_control: { type: 'ephemeral' as const } },
    { type: 'text' as const, text: `## 本次任務\n${PHASES[phase].instruction}\n\n今天日期：${today}` },
  ];
}

// 一次請求產出全部四部分（省掉重複送四次規則與資料的輸入費用）
export function systemBlocksAll(today: string) {
  const order: PhaseKey[] = ['D', 'A', 'C', 'B'];
  const parts = order.map((k, i) => `### 第${i + 1}部分：${PHASES[k].label}\n${PHASES[k].instruction}`).join('\n\n');
  return [
    { type: 'text' as const, text: RULES, cache_control: { type: 'ephemeral' as const } },
    {
      type: 'text' as const,
      text: `## 本次任務\n一次完成下面四部分，只輸出「一個」JSON 物件（不要其他文字、不要程式碼區塊標記），把四部分各自要求的鍵全部放在同一層；checks 只出一份，四部分的 blanks、removed、conflicts、suggestions 合併在一起（去掉重複）。各部分內「本次只輸出下列 JSON」的說法，在這裡是指那部分要放進這個合併 JSON 的鍵。\n\n${parts}\n\n今天日期：${today}`,
    },
  ];
}

// 從模型輸出取出 JSON（容忍前後多餘文字或 ``` 標記）
export function parseJsonLoose(text: string): Record<string, unknown> {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('AI 回傳的內容不是完整的 JSON');
  return JSON.parse(text.slice(s, e + 1));
}

const arr = (x: unknown): string[] =>
  Array.isArray(x) ? x.map((v) => String(v ?? '')).filter((v) => v.trim()) : [];

const uniq = (a: string[]) => Array.from(new Set(a));
// 「社會參與需協助問題」「跌倒風險問題」這類多加的「問題」拿掉
const fixSuffix = (line: string) => line.replace(/(需協助|風險|疑慮|障礙|負荷過重|行為)問題(?=\[)/g, '$1');

// 合併各段結果
export function mergePhases(a: Record<string, unknown>, b: Record<string, unknown>, c: Record<string, unknown>, d: Record<string, unknown> = {}): CarePlan {
  const cd = (d.checks ?? {}) as Record<string, unknown>;
  const ci = (d.caseInfo ?? {}) as Record<string, unknown>;
  const ca = (a.checks ?? {}) as Record<string, unknown>;
  const cb = (b.checks ?? {}) as Record<string, unknown>;
  const cc = (c.checks ?? {}) as Record<string, unknown>;
  const v = (a.version ?? {}) as CarePlan['version'];
  return {
    caseInfo: Object.fromEntries(Object.entries(ci).map(([k, v]) => [k, String(v ?? '')])),
    header: (() => {
      const h = (a.header ?? {}) as CarePlan['header'];
      // 模型可能回「第4級」，統一只留數字，畫面與 Word 會自己加「第…級」
      const cms = String(h.cms ?? '').replace(/[^0-9]/g, '');
      return { ...h, cms };
    })(),
    version: { type: v.type === 'revise' ? 'revise' : 'new', reason: v.reason ?? '' },
    physical: arr(a.physical),
    psychological: arr(a.psychological),
    internalSupport: arr(c.internalSupport),
    externalSupport: arr(c.externalSupport),
    problemDetails: arr(c.problemDetails).map(fixSuffix),
    // ● 清單要涵蓋逐項版的每個問題（模型常漏），用程式補齊
    problems: uniq([
      ...arr(c.problems).map((x) => x.replace(/問題$/, '')),
      ...arr(c.problemDetails)
        .map((d) => d.replace(/^\s*\d+[.、]\s*/, '').split('[')[0].trim().replace(/問題$/, ''))
        .filter(Boolean),
    ]),
    planRows: Array.isArray(b.planRows)
      ? (b.planRows as PlanRow[]).map((r) => ({
          code: String(r.code ?? ''), name: String(r.name ?? ''), count: r.count ?? '',
          goal: String(r.goal ?? ''), plan: arr(r.plan), evaluation: arr(r.evaluation),
        }))
      : [],
    referrals: Array.isArray(b.referrals)
      ? (b.referrals as Referral[]).filter((r) => r && (r.reason || r.unit))
      : [],
    checks: {
      // 兩段可能列出相同項目，去重
      blanks: uniq([...arr(cd.blanks), ...arr(ca.blanks), ...arr(cc.blanks), ...arr(cb.blanks)]),
      removed: uniq([...arr(cd.removed), ...arr(ca.removed), ...arr(cc.removed), ...arr(cb.removed)]),
      conflicts: uniq([...arr(cd.conflicts), ...arr(ca.conflicts), ...arr(cc.conflicts), ...arr(cb.conflicts)]),
      suggestions: uniq([...arr(cd.suggestions), ...arr(ca.suggestions), ...arr(cc.suggestions), ...arr(cb.suggestions)]),
    },
  };
}

// ── 轉成照管家「服務計畫」各文字框的內容 ──
export const lines = (a: string[]) => a.join('\n');
export const problemsText = (p: string[]) =>
  p.map((x) => '●' + (x.endsWith('問題') || /障礙|風險|疑慮|協助|負荷過重|行為/.test(x) ? x : x + '問題')).join('');
export const versionText = (v: CarePlan['version']) =>
  v.type === 'new' ? '新開案第一版' : `修正計畫（變更原因：${v.reason ?? ''}）`;
