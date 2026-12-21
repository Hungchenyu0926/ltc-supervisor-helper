// 在瀏覽器產生「表一 居家服務個案照顧計畫」Word 檔（個案資料不經過伺服器）
// 移植自 .claude/skills/ltc-care-plan-builder/scripts/lib.js 與 build_plan.js
import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  WidthType, AlignmentType, BorderStyle, ShadingType, VerticalAlign, TableLayoutType,
} from 'docx';
import { DEFAULT_ORG, PROBLEMS, type CarePlan } from './carePlanPrompt';

const FONT = { ascii: '標楷體', eastAsia: '標楷體', hAnsi: '標楷體', cs: '標楷體' };
const B = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
const borders = { top: B, bottom: B, left: B, right: B, insideHorizontal: B, insideVertical: B };
const NB = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const noBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };
const GRAY = { type: ShadingType.CLEAR, color: 'auto', fill: 'E7E6E6' };
type Align = (typeof AlignmentType)[keyof typeof AlignmentType];
type PO = { size?: number; bold?: boolean; align?: Align; before?: number; after?: number; keepNext?: boolean };

const r = (text: string, o: PO = {}) => new TextRun({ text, font: FONT, size: o.size || 22, bold: o.bold });
function p(content: string | TextRun | (string | TextRun)[], o: PO = {}) {
  const runs = (Array.isArray(content) ? content : [content]).map((c) => (typeof c === 'string' ? r(c, o) : c));
  return new Paragraph({
    children: runs, alignment: o.align || AlignmentType.LEFT,
    spacing: { before: o.before ?? 0, after: o.after ?? 40, line: 300 },
    keepNext: o.keepNext, keepLines: true,
  });
}
const lv = (label: string, val = '', size = 21) => p([r(label, { bold: true, size }), r(val, { size })], { size });
type CO = { shade?: boolean; span?: number; bold?: boolean; align?: Align; size?: number; valign?: typeof VerticalAlign.TOP | typeof VerticalAlign.CENTER | typeof VerticalAlign.BOTTOM };
function cell(content: string | Paragraph | (string | Paragraph)[], width: number, o: CO = {}) {
  const paras = (Array.isArray(content) ? content : [content]).map((c) =>
    c instanceof Paragraph ? c : p(c, { size: o.size || 21, bold: o.bold, align: o.align }));
  return new TableCell({
    children: paras, width: { size: width, type: WidthType.DXA },
    shading: o.shade ? GRAY : undefined, columnSpan: o.span,
    verticalAlign: o.valign || VerticalAlign.TOP,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
  });
}
function table(widths: number[], rows: TableCell[][], o: { noBorder?: boolean; header?: boolean; minH?: number } = {}) {
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths, layout: TableLayoutType.FIXED,
    borders: o.noBorder ? noBorders : borders,
    rows: rows.map((cells, i) => new TableRow({
      children: cells, cantSplit: true, tableHeader: o.header && i === 0,
      height: o.minH ? { value: o.minH, rule: 'atLeast' } : undefined,
    })),
  });
}
const H = (t: string) => p(t, { bold: true, size: 24, before: 160, after: 80, keepNext: true });
const sp = () => new Paragraph({ children: [], spacing: { after: 0 } });
const BL = '___/___/___';
const W = 10466;
const lw = [1900, W - 1900];
const lab = (t: string) => cell(t, lw[0], { bold: true, shade: true });
const body = (a: string[]) => cell((a.length ? a : ['']).map((t) => p(t, { size: 21 })), lw[1]);
const v = (x: unknown) => (x !== undefined && x !== null && String(x).trim() ? String(x) : '');
const box = (on: boolean | number) => (on ? '■' : '□');

export function fileName(d: CarePlan) {
  return `${v(d.header.name) || '個案'}_居家服務個案照顧計畫_${d.version.type === 'new' ? '新開案第一版' : '修正計畫'}`;
}

export async function buildCarePlanDocx(d: CarePlan, org = ''): Promise<Blob> {
  const h = d.header || {};
  const k: (Paragraph | Table)[] = [];
  const c3 = [3489, 3489, 3488];
  k.push(p(org.trim() || DEFAULT_ORG, { bold: true, size: 28, align: AlignmentType.CENTER, after: 40 }));
  k.push(p('居家服務個案照顧計畫', { bold: true, size: 28, align: AlignmentType.CENTER, after: 40 }));
  k.push(p('表一', { size: 18, align: AlignmentType.RIGHT, after: 60 }));
  k.push(p('產表日期：' + (v(h.printDate) || '____年____月____日'), { size: 21, align: AlignmentType.RIGHT, after: 60 }));
  const sex = h.sex === '男' ? '■男 □女' : h.sex === '女' ? '□男 ■女' : '□男 □女';
  const wf = ['一般', '中低收', '低收'].map((x) => box(h.welfare === x) + x).join(' ');
  k.push(table(c3, [
    [cell([lv('※個案姓名：', v(h.name))], c3[0]), cell([lv('※性別：', sex)], c3[1]), cell([lv('※電話：', v(h.phone))], c3[2])],
    [cell([lv('※地址：', v(h.address))], W, { span: 3 })],
    [cell([lv('※出生日期：', v(h.dob) || BL)], c3[0]), cell([lv('※CMS等級：', v(h.cms) ? `第${v(h.cms)}級` : '第____級')], c3[1]), cell([lv('福利身份：', wf, 19)], c3[2])],
    [cell([lv('※主責督導：', v(h.supervisor))], c3[0]), cell([lv('※開案日期：', v(h.openDate) || BL)], c3[1]), cell([lv('※計畫日期：', v(h.planDate) || BL)], c3[2])],
  ]));

  const isNew = d.version.type === 'new';
  k.push(H('一、照護計畫版本'));
  k.push(p(`${box(isNew)}新開案第一版　　${box(!isNew)}修正計畫，變更原因簡述：${isNew ? '' : v(d.version.reason)}`));
  k.push(H('二、個案身心及家庭評估簡述'));
  k.push(table(lw, [[lab('(一)個案生理狀況'), body(d.physical)], [lab('(二)個案心理狀況'), body(d.psychological)]]));
  k.push(H('三、個案及案家社會支持網絡評估簡述'));
  k.push(table(lw, [[lab('(一)內部支持系統（主要照顧者）'), body(d.internalSupport)], [lab('(二)外部支持系統（正式與非正式資源）'), body(d.externalSupport)]]));

  k.push(H('四、個案照顧服務問題界定'));
  const probs = new Set(d.problems.map((x) => x.replace(/問題$/, '')));
  const extra = d.problems.filter((x) => !PROBLEMS.includes(x.replace(/問題$/, '')));
  k.push(p(PROBLEMS.map((x) => box(probs.has(x)) + x).join('　') + `　${box(extra.length)}其他：${extra.join('、')}`, { size: 21 }));

  k.push(H('五、照護項目及照顧服務計畫'));
  const sw = [3733, 1500, 3733, 1500];
  const sh = (t: string, w: number) => cell(t, w, { bold: true, shade: true, align: AlignmentType.CENTER });
  const sc = (t: unknown, w: number) => cell(v(t), w, { align: AlignmentType.CENTER });
  const cnt = d.planRows.map((x) => [`${x.code} ${x.name}`, x.count] as [string, unknown]);
  const crow = [[sh('服務項目', sw[0]), sh('次數', sw[1]), sh('服務項目', sw[2]), sh('次數', sw[3])]];
  for (let i = 0; i < Math.max(cnt.length, 2); i += 2) {
    const a = cnt[i] || ['', ''], b = cnt[i + 1] || ['', ''];
    crow.push([cell(a[0], sw[0]), sc(a[1], sw[1]), cell(b[0], sw[2]), sc(b[1], sw[3])]);
  }
  k.push(table(sw, crow));
  k.push(sp());

  const pw = [1350, 1350, 2700, 2500, 2566];
  const cp = (a: string[]) => a.map((t) => p(t, { size: 20 }));
  const goalTail = ['(1)短期目標：', '　起訖：', '(2)中期目標：', '　起訖：', '(3)長期目標：', '　起訖：'];
  const evalBlank = ['依據：□照服員回報 □家訪 □電訪', '執行情形：', '目標：□達成 □部分 □未達成', '後續：□維持 □調整 □轉介 □結案'];
  const rows = [['日期', '服務項目', '照顧目標', '照護服務執行計劃', '評值'].map((t, i) =>
    cell(t, pw[i], { bold: true, shade: true, align: AlignmentType.CENTER, valign: VerticalAlign.CENTER }))];
  for (const x of d.planRows) rows.push([
    cell(cp([v(h.planDate) || BL]), pw[0]),
    cell(cp([x.code, x.name]), pw[1]),
    cell(cp(['計畫目標：' + v(x.goal), ...goalTail]), pw[2]),
    cell(cp(x.plan.length ? x.plan : ['頻率：', '內容：', '安全重點：']), pw[3]),
    cell(cp(x.evaluation && x.evaluation.length ? x.evaluation : evalBlank), pw[4]),
  ]);
  k.push(table(pw, rows, { header: true }));

  k.push(H('六、資源媒合與轉介紀錄'));
  const rw = [1300, 2400, 2000, 1700, 3066];
  const consent = (c: unknown) => (c === true ? '■同意 □不同意' : c === false ? '□同意 ■不同意' : '□同意 □不同意');
  const rrows = [['日期', '轉介原因', '轉介單位', '個案／家屬同意', '結果與追蹤'].map((t, i) => cell(t, rw[i], { bold: true, shade: true, align: AlignmentType.CENTER }))];
  for (const x of d.referrals) rrows.push([cell(v(x.date) || BL, rw[0]), cell(v(x.reason), rw[1]), cell(v(x.unit), rw[2]), cell(consent(x.consent), rw[3]), cell(v(x.result), rw[4])]);
  for (let i = d.referrals.length; i < Math.max(2, d.referrals.length + 1); i++) rrows.push([cell(BL, rw[0]), cell('', rw[1]), cell('', rw[2]), cell(consent(null), rw[3]), cell('', rw[4])]);
  k.push(table(rw, rrows, { header: true, minH: 560 }));
  k.push(p('', { after: 160 }));
  k.push(table([W / 2, W / 2], [['督導簽章', '業務負責人簽章'].map((n) => cell([p(`${n}：________________`, { size: 22 })], W / 2))], { noBorder: true }));

  const doc = new Document({
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 850, bottom: 850, left: 720, right: 720 } } }, children: k }],
  });
  return Packer.toBlob(doc);
}
