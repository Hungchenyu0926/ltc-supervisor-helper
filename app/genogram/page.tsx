'use client';

import { useMemo, useRef, useState } from 'react';
import { parseLocal, GENO_SYSTEM, genoUser, type Draft } from '@/lib/genogramParse';
import { AiRunner } from '@/components/AiRunner';

// 家系圖＋生態圖：台灣社工常用符號（□男 ○女、案主灰底、過世打叉、身障或慢性病右下黑塊、生活圈虛線圈）
// 資料只在瀏覽器處理，不送伺服器

type Sex = 'M' | 'F' | 'U' | 'P' | 'A'; // 男、女、性別不詳、懷孕中、伴侶動物
type Kid = 'bio' | 'adopted' | 'foster';
type Person = {
  id: string; title: string; name: string; sex: Sex; age: string;
  client: boolean; dead: boolean; ill: boolean; illness: string; unknown: boolean;
  parents: string; kid: Kid; twin: boolean; order: number; dx: number; mx: number; my: number; // mx、my＝在預覽圖拖曳的位移（px）
  live?: boolean; adopted?: boolean; // 舊版存檔欄位，開檔時轉換
};
type UType = 'married' | 'cohab' | 'dating' | 'divorced' | 'separated' | 'breakup';
type Union = { id: string; a: string; b: string; type: UType };
type EType = 'pos' | 'close' | 'fused' | 'conflict' | 'closeConflict' | 'worse' | 'cutoff' | 'distant';
type Emotion = { id: string; a: string; b: string; type: EType };
type Circle = { id: string; members: string[]; dashed: boolean };
type Link = 'strong' | 'normal' | 'weak' | 'stress';
type Energy = 'none' | 'in' | 'out' | 'both';
type Sys = { id: string; name: string; link: Link; energy: Energy; to: string[]; mx?: number; my?: number };
type Opts = {
  legend: boolean; color: boolean; transparent: boolean; seniority: boolean;
  age: 'age' | 'roc' | 'rocToAge'; font: 'n' | 'l' | 'xl'; client: 'gray' | 'double' | 'red';
};
type Data = {
  people: Person[]; unions: Union[]; note: string;
  emotions: Emotion[]; circles: Circle[];
  ecoTitle: string; ecoMembers: string[]; systems: Sys[]; ecoMx?: number; ecoMy?: number; ecoOff?: Record<string, { x: number; y: number }>; // ecoOff＝圈內成員各自的拖曳位移
};

const UTYPES: [UType, string][] = [
  ['married', '結婚'], ['cohab', '同居'], ['dating', '交往／未婚生子'], ['divorced', '離婚'], ['separated', '分居'], ['breakup', '分手（曾交往）'],
];
const ETYPES: [EType, string][] = [
  ['pos', '正向關係'], ['close', '正向親密'], ['fused', '過度親密'], ['conflict', '衝突'],
  ['closeConflict', '衝突又親密'], ['worse', '關係惡化'], ['cutoff', '溝通中斷'], ['distant', '疏遠'],
];
const ECOLOR: Record<EType, string> = {
  pos: '#2e8b57', close: '#2e8b57', fused: '#7b3fb0', conflict: '#d0342c',
  closeConflict: '#c76a00', worse: '#c76a00', cutoff: '#555', distant: '#3b6fb6',
};
const LINKS: [Link, string][] = [['strong', '強'], ['normal', '一般'], ['weak', '薄弱'], ['stress', '有壓力／衝突']];
const ENERGY: [Energy, string][] = [['none', '不標示'], ['in', '資源 → 家庭'], ['out', '家庭 → 資源'], ['both', '雙向']];
const SEXES: [Sex, string][] = [['M', '男□'], ['F', '女○'], ['U', '性別不詳'], ['P', '懷孕中'], ['A', '伴侶動物']];
const FONT = { n: 1, l: 1.2, xl: 1.4 };
const ROC_NOW = new Date().getFullYear() - 1911;

const uid = () => Math.random().toString(36).slice(2, 8);
const blank = (p: Partial<Person> = {}): Person => {
  const { live: _l, adopted, ...rest } = p;
  return {
    id: uid(), title: '', name: '', sex: 'M', age: '', client: false, dead: false, ill: false, illness: '', unknown: false,
    parents: '', kid: adopted ? 'adopted' : 'bio', twin: false, order: 1, dx: 0, mx: 0, my: 0, ...rest,
  };
};
const empty = (people: Person[] = [], extra: Partial<Data> = {}): Data => ({
  people, unions: [], note: '', emotions: [], circles: [], ecoTitle: '', ecoMembers: [], systems: [], ...extra,
});

// ── 範本（虛構） ──
function fam(spec: (h: Helpers) => void, note = ''): Data {
  const d = empty([], { note });
  const h: Helpers = {
    p: (o) => { const x = blank(o); d.people.push(x); return x; },
    u: (a, b, type = 'married') => { const x = { id: uid(), a: a.id, b: b ? b.id : '', type }; d.unions.push(x); return x; },
    kid: (u, o) => { const x = blank({ ...o, parents: u.id, order: d.people.filter((q) => q.parents === u.id).length + 1 }); d.people.push(x); return x; },
    e: (a, b, type) => { d.emotions.push({ id: uid(), a: a.id, b: b.id, type }); },
    c: (ms, dashed = false) => { d.circles.push({ id: uid(), members: ms.map((m) => m.id), dashed }); },
    s: (name, link = 'normal', energy = 'in', to = []) => { d.systems.push({ id: uid(), name, link, energy, to: to.map((m) => m.id) }); },
  };
  spec(h);
  d.ecoMembers = d.circles[0]?.members ?? d.people.filter((p) => p.client).map((p) => p.id);
  d.ecoTitle = '案家';
  return d;
}
type Helpers = {
  p: (o: Partial<Person>) => Person;
  u: (a: Person, b?: Person, type?: UType) => Union;
  kid: (u: Union, o: Partial<Person>) => Person;
  e: (a: Person, b: Person, type: EType) => void;
  c: (ms: Person[], dashed?: boolean) => void;
  s: (name: string, link?: Link, energy?: Energy, to?: Person[]) => void;
};

const TEMPLATES: [string, () => Data][] = [
  ['老老照顧（夫妻相互照顧，子女在外）', () => fam((h) => {
    const g = h.p({ title: '案主', sex: 'M', age: '83', client: true, ill: true, illness: '心臟病、膝退化' });
    const w = h.p({ title: '案妻', sex: 'F', age: '80' });
    const u = h.u(g, w);
    const s1 = h.kid(u, { title: '長子', sex: 'M', age: '55' });
    h.kid(u, { title: '長女', sex: 'F', age: '52' });
    h.kid(u, { title: '次子', sex: 'M', age: '50', dead: true });
    h.c([g, w]); h.e(g, s1, 'distant');
    h.s('居家服務', 'strong', 'in'); h.s('醫院門診', 'normal', 'in', [g]); h.s('里長／鄰里', 'weak', 'in');
  }, '（虛構範例）CMS 4級\n福利身份：一般戶')],
  ['獨居長者（子女在外地）', () => fam((h) => {
    const g = h.p({ title: '案主', sex: 'F', age: '86', client: true, ill: true, illness: '失智輕度' });
    const hb = h.p({ title: '案夫', sex: 'M', age: '', dead: true });
    const u = h.u(hb, g);
    const s = h.kid(u, { title: '兒子', sex: 'M', age: '60' });
    h.kid(u, { title: '女兒', sex: 'F', age: '57' });
    h.c([g]); h.e(g, s, 'pos');
    h.s('居家服務', 'strong', 'in'); h.s('社區據點', 'normal', 'in'); h.s('鄰居', 'weak', 'both');
  }, '（虛構範例）獨居')],
  ['主要照顧者（失智母親由未婚女兒照顧）', () => fam((h) => {
    const f = h.p({ title: '案父', sex: 'M', dead: true });
    const m = h.p({ title: '案主', sex: 'F', age: '84', client: true, ill: true, illness: '失智中度' });
    const u = h.u(f, m);
    const d1 = h.kid(u, { title: '女兒', sex: 'F', age: '56' });
    const s1 = h.kid(u, { title: '兒子', sex: 'M', age: '53' });
    h.c([m, d1]); h.e(d1, s1, 'conflict'); h.e(m, d1, 'close');
    h.s('喘息服務', 'normal', 'in', [d1]); h.s('失智共照中心', 'normal', 'in'); h.s('照顧者支持團體', 'weak', 'in', [d1]);
  })],
  ['三代同堂', () => fam((h) => {
    const gf = h.p({ title: '祖父', sex: 'M', age: '78' });
    const gm = h.p({ title: '祖母', sex: 'F', age: '75', ill: true });
    const u0 = h.u(gf, gm);
    const f = h.kid(u0, { title: '案父', sex: 'M', age: '50' });
    const m = h.p({ title: '案母', sex: 'F', age: '48' });
    const u1 = h.u(f, m);
    const c = h.kid(u1, { title: '案主', sex: 'M', age: '20', client: true });
    const s = h.kid(u1, { title: '妹', sex: 'F', age: '17' });
    h.c([gf, gm, f, m, c, s]);
  })],
  ['單親（離婚，母親帶子女）', () => fam((h) => {
    const f = h.p({ title: '案父', sex: 'M', age: '45' });
    const m = h.p({ title: '案母', sex: 'F', age: '42' });
    const u = h.u(f, m, 'divorced');
    const a = h.kid(u, { title: '案主', sex: 'F', age: '15', client: true });
    const b = h.kid(u, { title: '弟', sex: 'M', age: '12' });
    h.c([m, a, b]); h.e(f, a, 'cutoff');
  })],
  ['隔代教養（祖父母帶孫）', () => fam((h) => {
    const gf = h.p({ title: '祖父', sex: 'M', age: '70' });
    const gm = h.p({ title: '祖母', sex: 'F', age: '67' });
    const u0 = h.u(gf, gm);
    const f = h.kid(u0, { title: '案父', sex: 'M', age: '40' });
    const m = h.p({ title: '案母', sex: 'F', age: '38' });
    const u1 = h.u(f, m, 'divorced');
    const c = h.kid(u1, { title: '案主', sex: 'M', age: '10', client: true });
    h.c([gf, gm, c]);
  })],
];

// ── 排版 ──
const S = 40; // 符號大小
const W = 100; // 同一代左右間距
const H = 150; // 上下代間距

type Pos = Record<string, { x: number; y: number; g: number }>;

function layout(d: Data): Pos {
  const byId = Object.fromEntries(d.people.map((p) => [p.id, p]));
  const unionOf = Object.fromEntries(d.unions.map((u) => [u.id, u]));
  const partners = (id: string) => d.unions.filter((u) => u.a === id || u.b === id).map((u) => (u.a === id ? u.b : u.a)).filter((x) => x && byId[x]);
  const gen: Record<string, number> = {};
  const genOf = (id: string, seen = new Set<string>()): number => {
    if (gen[id] !== undefined) return gen[id];
    if (seen.has(id)) return 0;
    seen.add(id);
    const p = byId[id];
    const u = p?.parents ? unionOf[p.parents] : undefined;
    let g = 0;
    if (u) g = genOf(u.a || u.b, seen) + 1;
    else for (const q of partners(id)) if (byId[q]?.parents) { g = Math.max(g, genOf(q, seen)); }
    return (gen[id] = g);
  };
  d.people.forEach((p) => genOf(p.id));
  const maxG = Math.max(0, ...Object.values(gen));
  const rowsOf: string[][] = Array.from({ length: maxG + 1 }, () => []);
  const placed = new Set<string>();
  const put = (id: string) => {
    if (placed.has(id)) return;
    placed.add(id); rowsOf[gen[id]].push(id);
    for (const q of partners(id)) if (!placed.has(q) && gen[q] === gen[id] && !byId[q].parents) { placed.add(q); rowsOf[gen[q]].push(q); }
  };
  d.people.filter((p) => gen[p.id] === 0).forEach((p) => put(p.id));
  for (let g = 1; g <= maxG; g++) {
    for (const id of rowsOf[g - 1]) {
      for (const u of d.unions.filter((x) => x.a === id || (x.b === id && !rowsOf[g - 1].includes(x.a)))) {
        d.people.filter((p) => p.parents === u.id).sort((a, b) => a.order - b.order).forEach((c) => put(c.id));
      }
    }
    d.people.filter((p) => gen[p.id] === g).forEach((p) => put(p.id));
  }
  const x: Record<string, number> = {};
  rowsOf.forEach((r) => r.forEach((id, i) => (x[id] = i * W)));
  const fix = (g: number) => { const r = rowsOf[g]; for (let i = 1; i < r.length; i++) if (x[r[i]] < x[r[i - 1]] + W) x[r[i]] = x[r[i - 1]] + W; };
  for (let pass = 0; pass < 3; pass++) {
    for (let g = maxG - 1; g >= 0; g--) {
      for (const u of d.unions) {
        if (gen[u.a || u.b] !== g) continue;
        const kids = d.people.filter((p) => p.parents === u.id).map((p) => p.id);
        if (!kids.length) continue;
        const kc = kids.reduce((s, k) => s + x[k], 0) / kids.length;
        const ps = [u.a, u.b].filter((k) => k && x[k] !== undefined);
        const pc = ps.reduce((s, k) => s + x[k], 0) / ps.length;
        const shift = kc - pc;
        if (shift > 0) {
          const from = Math.min(...ps.map((k) => x[k]));
          rowsOf[g].forEach((k) => { if (x[k] >= from) x[k] += shift; });
        } else if (shift < 0) {
          const from = Math.min(...kids.map((k) => x[k]));
          for (let gg = g + 1; gg <= maxG; gg++) rowsOf[gg].forEach((k) => { if (x[k] >= from) x[k] -= shift; });
        }
        fix(g); for (let gg = g + 1; gg <= maxG; gg++) fix(gg);
      }
    }
  }
  const pos: Pos = {};
  d.people.forEach((p) => (pos[p.id] = { x: x[p.id] + p.dx * 25 + (p.mx || 0), y: gen[p.id] * H + (p.my || 0), g: gen[p.id] }));
  return pos;
}

const ageText = (p: Person, o: Opts) => {
  if (!p.age) return '';
  if (o.age === 'rocToAge') { const n = parseInt(p.age, 10); return Number.isFinite(n) ? String(ROC_NOW - n) : p.age; }
  return p.age;
};

// ── 共用：人物符號 ──
function Symbol({ p, x, y, h, o, label = true }: { p: Person; x: number; y: number; h: number; o: Opts; label?: boolean }) {
  const f = FONT[o.font];
  const stroke = p.client && o.client === 'red' ? '#d0342c' : '#222';
  const sw = p.client && o.client === 'red' ? 3 : 1.8;
  const fill = p.client && o.client === 'gray' ? '#c8c8c8' : '#fff';
  const dash = p.unknown ? '4 3' : undefined;
  const shape = (k: string, r: number, fl: string) => {
    if (p.sex === 'F') return <circle key={k} cx={x} cy={y} r={r} fill={fl} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />;
    if (p.sex === 'P') return <path key={k} d={`M${x},${y - r * 0.8} L${x + r * 0.8},${y + r * 0.6} L${x - r * 0.8},${y + r * 0.6} Z`} fill={fl} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />;
    if (p.sex === 'A') return <path key={k} d={`M${x},${y - r * 0.75} L${x + r * 0.75},${y} L${x},${y + r * 0.75} L${x - r * 0.75},${y} Z`} fill={fl} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />;
    return <rect key={k} x={x - r} y={y - r} width={r * 2} height={r * 2} fill={fl} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />;
  };
  const age = ageText(p, o);
  const big = p.sex !== 'P' && p.sex !== 'A';
  const lbl = [p.title, p.name].filter(Boolean).join(' ');
  const halo = { stroke: '#fff', strokeWidth: 4, paintOrder: 'stroke' as const };
  return (
    <g>
      {p.client && o.client === 'double' && shape('o', h + 5, '#fff')}
      {shape('i', h, fill)}
      {p.ill && big && (p.sex === 'F'
        ? <path d={`M${x},${y} L${x + h},${y} A${h},${h} 0 0,1 ${x},${y + h} Z`} fill="#222" />
        : <rect x={x} y={y} width={h} height={h} fill="#222" />)}
      {p.dead && <path d={`M${x - h},${y - h} L${x + h},${y + h} M${x + h},${y - h} L${x - h},${y + h}`} stroke="#222" strokeWidth={1.6} />}
      {p.sex === 'U' && !age && <text x={x} y={y + 5} textAnchor="middle" fontSize={14 * f}>?</text>}
      {age && big && <text x={p.ill ? x - h * 0.45 : x} y={y + 5 * f} textAnchor="middle" fontSize={13 * f * (h < 15 ? 0.75 : 1)} fontWeight={600} fill="#111" stroke="#fff" strokeWidth={3} paintOrder="stroke">{age}</text>}
      {label && lbl && <text x={x} y={y + h + (p.client && o.client === 'double' ? 21 : 16) * f} textAnchor="middle" fontSize={13 * f * (h < 15 ? 0.8 : 1)} fill="#111" {...halo}>{lbl}</text>}
      {label && p.illness && h >= 15 && <text x={x} y={y + h + (p.client && o.client === 'double' ? 37 : 32) * f} textAnchor="middle" fontSize={11 * f} fill="#444" {...halo}>{p.illness}</text>}
    </g>
  );
}

// 兩點之間的情感線（直線，雙／三線、鋸齒、中斷記號）
function emoPath(ax: number, ay: number, bx: number, by: number, type: EType, color: string, key: string) {
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
  const cut = S / 2 + 6;
  const x1 = ax + ux * cut, y1 = ay + uy * cut, x2 = bx - ux * cut, y2 = by - uy * cut;
  const L = (o: number, dash?: string, k = '') => <path key={key + k + o} d={`M${x1 + nx * o},${y1 + ny * o} L${x2 + nx * o},${y2 + ny * o}`} stroke={color} strokeWidth={1.6} strokeDasharray={dash} fill="none" />;
  const zig = (o: number) => {
    const n = Math.max(4, Math.floor((len - cut * 2) / 10));
    let d = `M${x1 + nx * o},${y1 + ny * o}`;
    for (let i = 1; i <= n; i++) {
      const t = i / n, s = i === n ? 0 : (i % 2 ? 6 : -6);
      d += ` L${x1 + (x2 - x1) * t + nx * (o + s)},${y1 + (y2 - y1) * t + ny * (o + s)}`;
    }
    return <path key={key + 'z' + o} d={d} stroke={color} strokeWidth={1.6} fill="none" />;
  };
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  switch (type) {
    case 'pos': return [L(0)];
    case 'close': return [L(-2.5), L(2.5)];
    case 'fused': return [L(-4), L(0), L(4)];
    case 'conflict': return [zig(0)];
    case 'closeConflict': return [L(-7), zig(0), L(7)];
    case 'worse': return [L(0, '2 4')];
    case 'distant': return [L(0, '8 5')];
    case 'cutoff': return [L(0), <path key={key + 'c'} d={`M${mx + nx * 9 - ux * 4},${my + ny * 9 - uy * 4} L${mx - nx * 9 - ux * 4},${my - ny * 9 - uy * 4} M${mx + nx * 9 + ux * 4},${my + ny * 9 + uy * 4} L${mx - nx * 9 + ux * 4},${my - ny * 9 + uy * 4}`} stroke={color} strokeWidth={1.8} />];
  }
}

// ── 圖例 ──
type LItem = { k: string; t: string };
function genoLegend(d: Data, o: Opts): LItem[] {
  const has = (f: (p: Person) => boolean) => d.people.some(f);
  const ut = new Set(d.unions.filter((u) => u.a && u.b).map((u) => u.type));
  const et = new Set(d.emotions.map((e) => e.type));
  const it: LItem[] = [];
  if (has((p) => p.sex === 'M')) it.push({ k: 'M', t: '男性' });
  if (has((p) => p.sex === 'F')) it.push({ k: 'F', t: '女性' });
  if (has((p) => p.sex === 'U')) it.push({ k: 'U', t: '性別不詳' });
  if (has((p) => p.sex === 'P')) it.push({ k: 'P', t: '懷孕中' });
  if (has((p) => p.sex === 'A')) it.push({ k: 'A', t: '伴侶動物' });
  if (has((p) => p.unknown)) it.push({ k: 'unknown', t: '身分不詳' });
  if (has((p) => p.client)) it.push({ k: 'client_' + o.client, t: '案主' });
  if (has((p) => p.dead)) it.push({ k: 'dead', t: '過世' });
  if (has((p) => p.ill)) it.push({ k: 'ill', t: '身障／慢性病' });
  for (const [k, t] of UTYPES) if (ut.has(k)) it.push({ k: 'u_' + k, t });
  if (has((p) => !!p.parents && p.kid === 'bio')) it.push({ k: 'kid', t: '親生子女' });
  if (has((p) => !!p.parents && p.kid === 'adopted')) it.push({ k: 'adopted', t: '收養' });
  if (has((p) => !!p.parents && p.kid === 'foster')) it.push({ k: 'foster', t: '寄養' });
  if (has((p) => !!p.parents && p.twin)) it.push({ k: 'twin', t: '多胞胎' });
  if (d.circles.some((c) => !c.dashed && c.members.length)) it.push({ k: 'live', t: '生活圈（同住）' });
  if (d.circles.some((c) => c.dashed && c.members.length)) it.push({ k: 'liveD', t: '輪住／部分同住' });
  for (const [k, t] of ETYPES) if (et.has(k)) it.push({ k: 'e_' + k, t });
  if (o.age !== 'age') it.push({ k: 'note', t: o.age === 'roc' ? '數字＝民國出生年' : '數字＝歲數（由民國出生年換算）' });
  return it;
}
function ecoLegend(d: Data): LItem[] {
  const lk = new Set(d.systems.map((s) => s.link));
  const en = new Set(d.systems.map((s) => s.energy).filter((e) => e !== 'none'));
  const it: LItem[] = [];
  for (const [k, t] of LINKS) if (lk.has(k)) it.push({ k: 'l_' + k, t: t === '強' ? '關係強' : t === '一般' ? '關係一般' : t === '薄弱' ? '關係薄弱' : '有壓力／衝突' });
  if (en.size) it.push({ k: 'arrow', t: '箭頭＝資源流向' });
  return it;
}

function LegendIcon({ k, x, y, o }: { k: string; x: number; y: number; o: Opts }) {
  const st = { fill: 'none', stroke: '#222', strokeWidth: 1.5 };
  const r = 8;
  const sq = (extra: object = {}) => <rect x={x - r} y={y - r} width={r * 2} height={r * 2} {...st} fill="#fff" {...extra} />;
  if (k.startsWith('e_')) {
    const t = k.slice(2) as EType;
    return <g>{emoPath(x - 16 - S / 2 - 6, y, x + 16 + S / 2 + 6, y, t, o.color ? ECOLOR[t] : '#333', k)}</g>;
  }
  if (k.startsWith('l_')) return <g>{ecoLine(x - 18, y, x + 18, y, k.slice(2) as Link, 'none', k)}</g>;
  switch (k) {
    case 'M': return sq();
    case 'F': return <circle cx={x} cy={y} r={r} {...st} fill="#fff" />;
    case 'U': return <g>{sq()}<text x={x} y={y + 4} textAnchor="middle" fontSize={11}>?</text></g>;
    case 'P': return <path d={`M${x},${y - 7} L${x + 7},${y + 6} L${x - 7},${y + 6} Z`} {...st} fill="#fff" />;
    case 'A': return <path d={`M${x},${y - 7} L${x + 7},${y} L${x},${y + 7} L${x - 7},${y} Z`} {...st} fill="#fff" />;
    case 'unknown': return sq({ strokeDasharray: '3 2' });
    case 'client_gray': return sq({ fill: '#c8c8c8' });
    case 'client_double': return <g><rect x={x - r - 3} y={y - r - 3} width={r * 2 + 6} height={r * 2 + 6} {...st} fill="#fff" />{sq()}</g>;
    case 'client_red': return sq({ stroke: '#d0342c', strokeWidth: 2.5 });
    case 'dead': return <g>{sq()}<path d={`M${x - r},${y - r} L${x + r},${y + r} M${x + r},${y - r} L${x - r},${y + r}`} {...st} /></g>;
    case 'ill': return <g>{sq()}<rect x={x} y={y} width={r} height={r} fill="#222" /></g>;
    case 'kid': return <path d={`M${x},${y - 10} V${y + 10}`} {...st} />;
    case 'adopted': return <path d={`M${x},${y - 10} V${y + 10}`} {...st} strokeDasharray="4 3" />;
    case 'foster': return <path d={`M${x},${y - 10} V${y + 10}`} {...st} strokeDasharray="1.5 2.5" />;
    case 'twin': return <path d={`M${x},${y - 10} L${x - 8},${y + 10} M${x},${y - 10} L${x + 8},${y + 10}`} {...st} />;
    case 'live': return <rect x={x - 14} y={y - 9} width={28} height={18} rx={7} {...st} />;
    case 'liveD': return <rect x={x - 14} y={y - 9} width={28} height={18} rx={7} {...st} strokeDasharray="4 3" />;
    case 'arrow': return <g>{ecoLine(x - 18, y, x + 18, y, 'normal', 'out', k)}</g>;
    case 'note': return <text x={x} y={y + 4} textAnchor="middle" fontSize={12}>#</text>;
    default: {
      const t = k.slice(2);
      const dsh = t === 'cohab' ? '6 4' : t === 'dating' || t === 'breakup' ? '2 3' : undefined;
      return <g>
        <path d={`M${x - 16},${y} H${x + 16}`} {...st} strokeDasharray={dsh} />
        {(t === 'divorced') && <path d={`M${x - 6},${y - 7} L${x - 1},${y + 7} M${x + 1},${y - 7} L${x + 6},${y + 7}`} {...st} />}
        {(t === 'separated' || t === 'breakup') && <path d={`M${x - 3},${y - 7} L${x + 3},${y + 7}`} {...st} />}
      </g>;
    }
  }
}

function Legend({ items, width, top, o }: { items: LItem[]; width: number; top: number; o: Opts }) {
  const perRow = Math.max(1, Math.floor((width - 24) / 150));
  return (
    <g>
      <line x1={12} x2={width - 12} y1={top + 4} y2={top + 4} stroke="#ccc" />
      <text x={12} y={top + 24} fontSize={12} fontWeight={700} fill="#333">圖例</text>
      {items.map((it, i) => {
        const cx = 34 + (i % perRow) * 150, cy = top + 46 + Math.floor(i / perRow) * 28;
        return <g key={it.k}><LegendIcon k={it.k} x={cx} y={cy} o={o} /><text x={cx + 26} y={cy + 4} fontSize={12} fill="#222">{it.t}</text></g>;
      })}
    </g>
  );
}
const legendHeight = (n: number, width: number) => (n ? 36 + Math.ceil(n / Math.max(1, Math.floor((width - 24) / 150))) * 28 : 0);

// ── 家系圖 ──
function Genogram({ d, pos, o, onDrag }: { d: Data; pos: Pos; o: Opts; onDrag?: (id: string, e: React.PointerEvent<SVGGElement>) => void }) {
  const f = FONT[o.font];
  const xs = Object.values(pos).map((p) => p.x), ys = Object.values(pos).map((p) => p.y);
  const minX = Math.min(0, ...xs) - 100, maxX = Math.max(0, ...xs) + 100;
  const noteLines = d.note.split('\n').filter((l) => l.trim());
  const top = 40 + noteLines.length * 18;
  const width = Math.max(maxX - minX, 420);
  const items = o.legend ? genoLegend(d, o) : [];
  const bodyH = Math.max(...ys, 0) + top + 130;
  const height = bodyH + legendHeight(items.length, width);
  const ox = -minX, oy = top + 10;
  const P = (id: string) => pos[id] && { x: pos[id].x + ox, y: pos[id].y + oy };
  const els: JSX.Element[] = [];
  // 生活圈
  d.circles.forEach((c, i) => {
    const pts = c.members.map((id) => P(id)).filter(Boolean) as { x: number; y: number }[];
    if (!pts.length) return;
    const pad = 40 + i * 6;
    const lx = Math.min(...pts.map((p) => p.x)) - pad, rx = Math.max(...pts.map((p) => p.x)) + pad;
    const ty = Math.min(...pts.map((p) => p.y)) - pad + 4, by = Math.max(...pts.map((p) => p.y)) + pad + 34 * f;
    els.push(<rect key={c.id} x={lx} y={ty} width={rx - lx} height={by - ty} rx={30} fill="none" stroke="#555" strokeDasharray={c.dashed ? '6 4' : undefined} strokeWidth={1.5} />);
  });
  // 一人多段婚姻：在線上標序號
  const seq: Record<string, number> = {};
  for (const p of d.people) {
    const us = d.unions.filter((u) => (u.a === p.id || u.b === p.id) && u.a && u.b);
    if (us.length > 1) us.forEach((u, i) => { if (seq[u.id] === undefined) seq[u.id] = i + 1; });
  }
  for (const u of d.unions) {
    const A = u.a ? P(u.a) : undefined, B = u.b ? P(u.b) : undefined;
    if (!A && !B) continue;
    const ly = (A ?? B)!.y + S / 2 + 44 * f;
    const dash = u.type === 'cohab' ? '6 4' : u.type === 'dating' || u.type === 'breakup' ? '2 3' : undefined;
    let mx = (A ?? B)!.x;
    if (A && B) {
      mx = (A.x + B.x) / 2;
      els.push(<path key={u.id} d={`M${A.x},${A.y + S / 2} V${ly} H${B.x} V${B.y + S / 2}`} fill="none" stroke="#222" strokeWidth={1.6} strokeDasharray={dash} />);
      if (u.type === 'divorced') els.push(<path key={u.id + 'x'} d={`M${mx - 9},${ly - 9} L${mx - 1},${ly + 9} M${mx + 1},${ly - 9} L${mx + 9},${ly + 9}`} stroke="#222" strokeWidth={1.6} />);
      if (u.type === 'separated' || u.type === 'breakup') els.push(<path key={u.id + 'x'} d={`M${mx - 4},${ly - 9} L${mx + 4},${ly + 9}`} stroke="#222" strokeWidth={1.6} />);
      if (seq[u.id]) els.push(<text key={u.id + 'n'} x={mx + 14} y={ly - 5} fontSize={11 * f} fill="#222" stroke="#fff" strokeWidth={3} paintOrder="stroke">{seq[u.id]}</text>);
    } else {
      els.push(<path key={u.id} d={`M${mx},${(A ?? B)!.y + S / 2} V${ly}`} stroke="#222" strokeWidth={1.6} />);
    }
    const kids = d.people.filter((p) => p.parents === u.id && pos[p.id]).sort((a, b) => a.order - b.order).map((p) => ({ p, at: P(p.id)! }));
    if (!kids.length) continue;
    const bar = Math.min(...kids.map((k) => k.at.y)) - S / 2 - 26;
    // 多胞胎：與上一位共用一個起點
    const groups: typeof kids[] = [];
    kids.forEach((k, i) => { if (i > 0 && k.p.twin) groups[groups.length - 1].push(k); else groups.push([k]); });
    const tops = groups.map((g) => g.reduce((s, k) => s + k.at.x, 0) / g.length);
    const lo = Math.min(mx, ...tops), hi = Math.max(mx, ...tops);
    els.push(<path key={u.id + 'k'} d={`M${mx},${ly} V${bar} M${lo},${bar} H${hi}`} fill="none" stroke="#222" strokeWidth={1.6} />);
    groups.forEach((g, gi) => g.forEach(({ p, at }) => {
      const kd = p.kid === 'adopted' ? '6 4' : p.kid === 'foster' ? '1.5 3' : undefined;
      const endY = at.y - S / 2 - (p.client && o.client === 'double' ? 5 : 0) + (p.sex === 'P' || p.sex === 'A' ? 5 : 0);
      els.push(<path key={p.id + 'c'} d={`M${tops[gi]},${bar} L${at.x},${endY}`} stroke="#222" strokeWidth={1.6} strokeDasharray={kd} fill="none" />);
    }));
  }
  // 情感關係
  for (const e of d.emotions) {
    const A = P(e.a), B = P(e.b);
    if (!A || !B || e.a === e.b) continue;
    els.push(<g key={e.id}>{emoPath(A.x, A.y, B.x, B.y, e.type, o.color ? ECOLOR[e.type] : '#333', e.id)}</g>);
  }
  for (const p of d.people) {
    const at = P(p.id); if (!at) continue;
    els.push(<g key={p.id} onPointerDown={onDrag ? (e) => onDrag(p.id, e) : undefined} style={onDrag ? { cursor: 'move', touchAction: 'none' } : undefined}>
      <rect x={at.x - 45} y={at.y - 28} width={90} height={80} fill="transparent" />
      <Symbol p={p} x={at.x} y={at.y} h={S / 2} o={o} />
    </g>);
  }
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`}
      fontFamily="'Microsoft JhengHei','Noto Sans TC','PingFang TC',sans-serif">
      {!o.transparent && <rect width={width} height={height} fill="#fff" />}
      {noteLines.map((l, i) => <text key={i} x={12} y={22 + i * 18} fontSize={13 * f} fill="#333">{l}</text>)}
      {els}
      {items.length > 0 && <Legend items={items} width={width} top={bodyH} o={o} />}
    </svg>
  );
}

// ── 生態圖 ──
function ecoLine(x1: number, y1: number, x2: number, y2: number, link: Link, energy: Energy, key: string) {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
  const out: JSX.Element[] = [];
  const L = (o: number, w: number, dash?: string) => out.push(<path key={key + o} d={`M${x1 + nx * o},${y1 + ny * o} L${x2 + nx * o},${y2 + ny * o}`} stroke="#1f3a4a" strokeWidth={w} strokeDasharray={dash} fill="none" />);
  if (link === 'strong') { L(-3, 2); L(3, 2); }
  else if (link === 'normal') L(0, 1.8);
  else if (link === 'weak') L(0, 1.8, '7 5');
  else {
    L(0, 1.8);
    const n = Math.max(2, Math.floor(len / 22));
    for (let i = 1; i < n; i++) {
      const cx = x1 + dx * (i / n), cy = y1 + dy * (i / n);
      out.push(<path key={key + 's' + i} d={`M${cx + nx * 7 - ux * 3},${cy + ny * 7 - uy * 3} L${cx - nx * 7 + ux * 3},${cy - ny * 7 + uy * 3}`} stroke="#1f3a4a" strokeWidth={1.8} />);
    }
  }
  const head = (hx: number, hy: number, vx: number, vy: number, k: string) => out.push(
    <path key={key + k} d={`M${hx},${hy} L${hx - vx * 11 + vy * 6},${hy - vy * 11 - vx * 6} L${hx - vx * 11 - vy * 6},${hy - vy * 11 + vx * 6} Z`} fill="#1f3a4a" />,
  );
  // 起點是資源、終點是家庭：in＝指向家庭
  if (energy === 'in' || energy === 'both') head(x2 - ux * 2, y2 - uy * 2, ux, uy, 'hi');
  if (energy === 'out' || energy === 'both') head(x1 + ux * 2, y1 + uy * 2, -ux, -uy, 'ho');
  return out;
}

function wrapText(t: string, n: number) {
  const out: string[] = [];
  for (let i = 0; i < t.length; i += n) out.push(t.slice(i, i + n));
  return out.slice(0, 3);
}

type EcoTarget = { sys?: string; member?: string };
type EcoDrag = (target: EcoTarget, e: React.PointerEvent<SVGGElement>) => void;
function Ecomap({ d, o, onDrag }: { d: Data; o: Opts; onDrag?: EcoDrag }) {
  const f = FONT[o.font];
  const members = d.ecoMembers.map((id) => d.people.find((p) => p.id === id)).filter(Boolean) as Person[];
  const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(members.length))));
  const rowsN = Math.ceil(members.length / cols) || 1;
  const R = Math.max(80, Math.hypot(cols * 64, rowsN * 70) / 2 + 24);
  const n = d.systems.length;
  const Rs = R + 190;
  // 先在以 (0,0) 為中心的座標算位置（含拖曳位移），再依範圍平移、決定畫布大小
  const c0 = { x: d.ecoMx || 0, y: d.ecoMy || 0 };
  const sp = d.systems.map((s, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(n, 1);
    return { x: Math.cos(a) * Rs + (s.mx || 0), y: Math.sin(a) * Rs + (s.my || 0) };
  });
  const xs = [c0.x - R, c0.x + R, ...sp.flatMap((q) => [q.x - 60, q.x + 60]), -(Rs + 60), Rs + 60];
  const ys = [c0.y - R, c0.y + R, ...sp.flatMap((q) => [q.y - 60, q.y + 60]), -(Rs + 60), Rs + 60];
  const pad = 30;
  const ox = -Math.min(...xs) + pad, oy = -Math.min(...ys) + pad;
  const width = Math.max(760, Math.max(...xs) + ox + pad);
  const bodyH = Math.max(...ys) + oy + pad;
  const items = o.legend ? ecoLegend(d) : [];
  const height = bodyH + legendHeight(items.length, width);
  const cx = c0.x + ox, cy = c0.y + oy;
  const mpos: Record<string, { x: number; y: number }> = {};
  members.forEach((p, i) => {
    const r = Math.floor(i / cols), c = i % cols;
    const inRow = Math.min(cols, members.length - r * cols);
    const off = d.ecoOff?.[p.id];
    mpos[p.id] = { x: cx + (c - (inRow - 1) / 2) * 64 + (off?.x || 0), y: cy + 6 + (r - (rowsN - 1) / 2) * 70 + (off?.y || 0) };
  });
  const drag = (t: EcoTarget) => (onDrag ? {
    onPointerDown: (e: React.PointerEvent<SVGGElement>) => onDrag(t, e),
    style: { cursor: 'move', touchAction: 'none' } as React.CSSProperties,
  } : {});
  const lines: JSX.Element[] = [];
  const circles: JSX.Element[] = [];
  d.systems.forEach((s, i) => {
    const sx = sp[i].x + ox, sy = sp[i].y + oy;
    const targets = s.to.map((id) => mpos[id]).filter(Boolean);
    const ends = targets.length ? targets.map((t) => ({ x: t.x, y: t.y, r: 17 })) : [{ x: cx, y: cy, r: R }];
    ends.forEach((t, j) => {
      const dx = t.x - sx, dy = t.y - sy, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      lines.push(<g key={s.id + j}>{ecoLine(sx + ux * 62, sy + uy * 62, t.x - ux * (t.r + 3), t.y - uy * (t.r + 3), s.link, s.energy, s.id + j)}</g>);
    });
    const tl = wrapText(s.name || '（未命名）', 6);
    circles.push(<g key={s.id + 'c'} {...drag({ sys: s.id })}>
      <circle cx={sx} cy={sy} r={60} fill="#fff" stroke="#1f3a4a" strokeWidth={2} />
      {tl.map((l, k) => <text key={k} x={sx} y={sy + 5 + (k - (tl.length - 1) / 2) * 18 * f} textAnchor="middle" fontSize={13 * f} fill="#111">{l}</text>)}
    </g>);
  });
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`}
      fontFamily="'Microsoft JhengHei','Noto Sans TC','PingFang TC',sans-serif">
      {!o.transparent && <rect width={width} height={height} fill="#fff" />}
      <g {...drag({})}>
        <circle cx={cx} cy={cy} r={R} fill="#fff" stroke="#1f3a4a" strokeWidth={3} />
        <text x={cx} y={cy - R + 26 * f} textAnchor="middle" fontSize={14 * f} fontWeight={700} fill="#111">{d.ecoTitle || '案家'}</text>
      </g>
      {members.map((p) => (
        <g key={p.id} {...drag({ member: p.id })}>
          <rect x={mpos[p.id].x - 30} y={mpos[p.id].y - 20} width={60} height={56} fill="transparent" />
          <Symbol p={p} x={mpos[p.id].x} y={mpos[p.id].y} h={15} o={o} />
        </g>
      ))}
      {lines}
      {circles}
      {items.length > 0 && <Legend items={items} width={width} top={bodyH} o={o} />}
    </svg>
  );
}

// 解析結果（Draft）→ 畫面資料
// AI 沒給性別時，用稱謂推斷
const sexFromTitle = (t: string): Sex | null =>
  /(子|父|夫|兄|哥|弟|公|爺|婿|叔|伯|舅)$/.test(t) ? 'M' : /(女|母|妻|姊|姐|妹|嬤|奶|媳|姑|姨|婆)$/.test(t) ? 'F' : null;

// 長幼排序：稱謂的排行字（長、次、三…；哥姊在案主前、弟妹在後），其次年齡大的在前，最後才是手動排行
const RANK: Record<string, number> = { 長: 1, 大: 1, 次: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 么: 90, 小: 90 };
function seniorKey(p: Person): number {
  const t = p.title.replace(/^案/, '');
  let r = 50;
  const m = t.match(/^(長|大|次|二|三|四|五|六|七|么|小)/);
  if (m) r = RANK[m[1]];
  else if (/^(哥|兄|姊|姐)/.test(t)) r = 20;
  else if (p.client) r = 50;
  else if (/^(弟|妹)/.test(t)) r = 80;
  const age = parseInt(p.age, 10);
  return r * 1000 - (Number.isFinite(age) ? age : 0) + p.order / 100;
}
function withSeniority(d: Data): Data {
  const groups: Record<string, Person[]> = {};
  d.people.forEach((p) => { if (p.parents) (groups[p.parents] ??= []).push(p); });
  const ord: Record<string, number> = {};
  Object.values(groups).forEach((g) => [...g].sort((a, b) => seniorKey(a) - seniorKey(b)).forEach((p, i) => (ord[p.id] = i + 1)));
  return { ...d, people: d.people.map((p) => (ord[p.id] ? { ...p, order: ord[p.id] } : p)) };
}
// 打稱謂時：自動帶性別，並把子女／父母／配偶／手足接到案主身上（已有父母或關係的不動）
function autoLink(x: Data, id: string): Data {
  const p = x.people.find((q) => q.id === id);
  const c = x.people.find((q) => q.client && q.id !== id);
  if (!p) return x;
  const t = p.title.trim().replace(/^案/, '');
  let d: Data = { ...x, people: x.people.map((q) => (q.id === id && sexFromTitle(t) ? { ...q, sex: sexFromTitle(t)! } : q)) };
  if (!c || !t) return d;
  const setPeople = (fn: (q: Person) => Person) => { d = { ...d, people: d.people.map(fn) }; };
  const clientUnion = () => d.unions.find((u) => (u.a === c.id || u.b === c.id) && u.type !== 'breakup' && u.type !== 'divorced') ?? d.unions.find((u) => u.a === c.id || u.b === c.id);
  if (/^(妻|太太|配偶|夫|先生|丈夫)$/.test(t)) {
    if (d.unions.some((u) => (u.a === c.id && u.b === id) || (u.b === c.id && u.a === id))) return d;
    const lone = d.unions.find((u) => u.a === c.id && !u.b);
    if (lone) d = { ...d, unions: d.unions.map((u) => (u === lone ? { ...u, b: id } : u)) };
    else d = { ...d, unions: [...d.unions, { id: uid(), a: c.id, b: id, type: 'married' }] };
    return d;
  }
  if (p.parents) return d;
  if (/^(長|大|次|二|三|四|五|六|七|么|小)?(子|女|兒子|女兒)$/.test(t)) {
    let u = clientUnion();
    if (!u) { u = { id: uid(), a: c.id, b: '', type: 'married' }; d = { ...d, unions: [...d.unions, u] }; }
    const uid0 = u.id;
    setPeople((q) => (q.id === id ? { ...q, parents: uid0, order: d.people.filter((z) => z.parents === uid0).length + 1 } : q));
    return d;
  }
  if (/^(父|父親|爸爸|母|母親|媽媽)$/.test(t)) {
    const pu = c.parents ? d.unions.find((u) => u.id === c.parents) : undefined;
    if (pu) {
      if (pu.a === id || pu.b === id) return d;
      if (!pu.b) d = { ...d, unions: d.unions.map((u) => (u === pu ? { ...u, b: id } : u)) };
      return d;
    }
    const nu = { id: uid(), a: id, b: '', type: 'married' as UType };
    d = { ...d, unions: [...d.unions, nu] };
    setPeople((q) => (q.id === c.id ? { ...q, parents: nu.id } : q));
    return d;
  }
  if (/^(哥哥|兄|姊姊|姐姐|姊|姐|弟弟|弟|妹妹|妹)$/.test(t) && c.parents) {
    setPeople((q) => (q.id === id ? { ...q, parents: c.parents } : q));
  }
  return d;
}

function fromDraft(x: Draft): Data {
  const idMap: Record<string, string> = {};
  const people: Person[] = (x.people ?? []).map((p) => {
    const q = blank({
      title: p.title ?? '', sex: (p.sex === 'M' || p.sex === 'F' ? p.sex : sexFromTitle(p.title ?? '') ?? 'U') as Sex, age: String(p.age ?? '').replace(/[^0-9]/g, ''),
      client: !!p.client, dead: !!p.dead, ill: !!p.ill, illness: p.illness ?? '', unknown: !!p.unknown,
    });
    idMap[p.id] = q.id;
    return q;
  });
  if (!people.some((p) => p.client) && people[0]) people[0].client = true;
  const M = (id: string) => idMap[id] ?? '';
  const unions: Union[] = [];
  const findU = (a: string, b: string) => unions.find((u) => (u.a === a && u.b === b) || (u.a === b && u.b === a));
  for (const u of x.unions ?? []) {
    const a = M(u.a), b = M(u.b);
    if (!a || findU(a, b)) continue;
    unions.push({ id: uid(), a, b, type: (UTYPES.some(([k]) => k === u.type) ? u.type : 'married') as UType });
  }
  for (const k of x.kids ?? []) {
    const c = people.find((p) => p.id === M(k.id));
    let a = M(k.a), b = M(k.b);
    if (!c || (!a && !b)) continue;
    if (!a) { a = b; b = ''; }
    let u = findU(a, b);
    if (!u) { u = { id: uid(), a, b, type: 'married' }; unions.push(u); }
    c.parents = u.id; c.order = k.order ?? (people.filter((p) => p.parents === u!.id).length);
  }
  const emotions: Emotion[] = (x.emotions ?? [])
    .filter((e) => M(e.a) && M(e.b) && ETYPES.some(([k]) => k === e.type))
    .map((e) => ({ id: uid(), a: M(e.a), b: M(e.b), type: e.type as EType }));
  const live = (x.live ?? []).map(M).filter(Boolean);
  const circles: Circle[] = live.length ? [{ id: uid(), members: live, dashed: false }] : [];
  return { ...empty(people), unions, emotions, circles, ecoTitle: '案家', ecoMembers: live.length ? live : people.filter((p) => p.client).map((p) => p.id) };
}

// ── 頁面 ──
function migrate(x: Partial<Data> & { people: Person[]; unions: Union[] }): Data {
  const people = x.people.map((p) => blank(p));
  let circles = x.circles ?? [];
  if (!x.circles) {
    const live = x.people.filter((p) => p.live).map((p) => p.id);
    if (live.length) circles = [{ id: uid(), members: live, dashed: false }];
  }
  return {
    people, unions: x.unions, note: x.note ?? '', emotions: x.emotions ?? [], circles,
    ecoTitle: x.ecoTitle ?? '', ecoMembers: x.ecoMembers ?? circles[0]?.members ?? people.filter((p) => p.client).map((p) => p.id),
    systems: x.systems ?? [], ecoMx: x.ecoMx ?? 0, ecoMy: x.ecoMy ?? 0, ecoOff: x.ecoOff ?? {},
  };
}

export default function GenogramPage() {
  const [d, setRaw] = useState<Data>(TEMPLATES[0][1]);
  const past = useRef<Data[]>([]);
  const future = useRef<Data[]>([]);
  const setD = (fn: Data | ((o: Data) => Data)) => setRaw((o) => {
    const n = typeof fn === 'function' ? fn(o) : fn;
    if (n !== o) { past.current = [...past.current.slice(-199), o]; future.current = []; }
    return n;
  });
  // 在 updater 外面動歷史，避免開發模式下 updater 被執行兩次而一次退兩步
  const undo = () => { const p = past.current.pop(); if (!p) return; future.current.push(d); setRaw(p); };
  const redo = () => { const n = future.current.pop(); if (!n) return; past.current.push(d); setRaw(n); };

  const [o, setO] = useState<Opts>({ legend: true, seniority: true, color: false, transparent: false, age: 'age', font: 'n', client: 'gray' });
  const [tab, setTab] = useState<'geno' | 'eco'>('geno');
  const [emoView, setEmoView] = useState<'list' | 'matrix'>('list');
  const [script, setScript] = useState('');
  const [parseMsg, setParseMsg] = useState('');
  function applyDraft(x: Draft, how: string) {
    const nd = fromDraft(x);
    if (!nd.people.length) { setParseMsg('沒有抓到家庭成員，請確認內容有寫稱謂（例如案主、案妻、長子）'); return; }
    if (d.people.length > 1 && !confirm('解析結果會取代目前的家系圖（可按「復原」還原），確定？')) return;
    setD(nd);
    setParseMsg(`${how}：抓到 ${nd.people.length} 位成員、${nd.unions.length} 段關係、${nd.emotions.length} 條情感線。請往下檢查表格，有錯直接改。`);
  }
  // AI 回覆（自帶金鑰或複製貼上）→ 家系圖
  function aiResult(out: string) {
    const st = out.indexOf('{'), en = out.lastIndexOf('}');
    if (st < 0 || en <= st) throw new Error('回覆不是完整的 JSON，請確認整段都有貼上');
    applyDraft(JSON.parse(out.slice(st, en + 1)), 'AI 解析');
  }
  // 生態圖拖曳：系統圓或中心家庭圓
  function startEcoDrag(t: EcoTarget, e: React.PointerEvent<SVGGElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    const k = e.currentTarget.ownerSVGElement?.getScreenCTM()?.a || 1;
    const s0 = t.sys ? d.systems.find((q) => q.id === t.sys) : undefined;
    if (t.sys && !s0) return;
    const mo = t.member ? d.ecoOff?.[t.member] : undefined;
    const m0x = (t.member ? mo?.x : s0 ? s0.mx : d.ecoMx) || 0, m0y = (t.member ? mo?.y : s0 ? s0.my : d.ecoMy) || 0;
    const sx = e.clientX, sy = e.clientY;
    past.current = [...past.current.slice(-199), d]; future.current = [];
    const move = (ev: PointerEvent) => {
      const nx = Math.round(m0x + (ev.clientX - sx) / k), ny = Math.round(m0y + (ev.clientY - sy) / k);
      setRaw((x) => (t.member
        ? { ...x, ecoOff: { ...(x.ecoOff ?? {}), [t.member]: { x: nx, y: ny } } }
        : t.sys
        ? { ...x, systems: x.systems.map((q) => (q.id === t.sys ? { ...q, mx: nx, my: ny } : q)) }
        : { ...x, ecoMx: nx, ecoMy: ny }));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  const dv = useMemo(() => (o.seniority ? withSeniority(d) : d), [d, o.seniority]);
  const pos = useMemo(() => layout(dv), [dv]);
  // 在預覽圖拖曳人物：開始時記一筆復原，移動中不記
  function startDrag(id: string, e: React.PointerEvent<SVGGElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    const svg = e.currentTarget.ownerSVGElement;
    const k = svg?.getScreenCTM()?.a || 1;
    const p0 = d.people.find((q) => q.id === id); if (!p0) return;
    const sx = e.clientX, sy = e.clientY, m0x = p0.mx || 0, m0y = p0.my || 0;
    past.current = [...past.current.slice(-199), d]; future.current = [];
    const move = (ev: PointerEvent) => {
      const nx = Math.round(m0x + (ev.clientX - sx) / k), ny = Math.round(m0y + (ev.clientY - sy) / k);
      setRaw((x) => ({ ...x, people: x.people.map((q) => (q.id === id ? { ...q, mx: nx, my: ny } : q)) }));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  const wrap = useRef<HTMLDivElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const setP = (id: string, p: Partial<Person>) => setD((x) => ({ ...x, people: x.people.map((q) => (q.id === id ? { ...q, ...p } : q)) }));
  const setU = (id: string, p: Partial<Union>) => setD((x) => ({ ...x, unions: x.unions.map((q) => (q.id === id ? { ...q, ...p } : q)) }));
  const setE = (id: string, p: Partial<Emotion>) => setD((x) => ({ ...x, emotions: x.emotions.map((q) => (q.id === id ? { ...q, ...p } : q)) }));
  const setC = (id: string, p: Partial<Circle>) => setD((x) => ({ ...x, circles: x.circles.map((q) => (q.id === id ? { ...q, ...p } : q)) }));
  const setS = (id: string, p: Partial<Sys>) => setD((x) => ({ ...x, systems: x.systems.map((q) => (q.id === id ? { ...q, ...p } : q)) }));
  const label = (id: string) => { const p = d.people.find((x) => x.id === id); return p ? ([p.title, p.name].filter(Boolean).join(' ') || '（未命名）') : '不詳'; };
  const unionLabel = (u: Union) => `${label(u.a)} ＋ ${u.b ? label(u.b) : '不詳'}`;
  const toggle = (arr: string[], id: string) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);

  function removePerson(id: string) {
    setD((x) => {
      const unions = x.unions.filter((u) => u.a !== id).map((u) => (u.b === id ? { ...u, b: '' } : u));
      const ok = new Set(unions.map((u) => u.id));
      return {
        ...x, unions,
        people: x.people.filter((p) => p.id !== id).map((p) => (p.parents && !ok.has(p.parents) ? { ...p, parents: '' } : p)),
        emotions: x.emotions.filter((e) => e.a !== id && e.b !== id),
        circles: x.circles.map((c) => ({ ...c, members: c.members.filter((m) => m !== id) })),
        ecoMembers: x.ecoMembers.filter((m) => m !== id),
        systems: x.systems.map((s) => ({ ...s, to: s.to.filter((m) => m !== id) })),
      };
    });
  }

  const fileBase = tab === 'geno' ? '家系圖' : '生態圖';
  function svgXml() {
    const svg = wrap.current?.querySelector('svg');
    return svg ? { svg, xml: new XMLSerializer().serializeToString(svg) } : null;
  }
  async function downloadPng() {
    const s = svgXml(); if (!s) return;
    const img = new Image();
    const url = URL.createObjectURL(new Blob([s.xml], { type: 'image/svg+xml;charset=utf-8' }));
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const k = 2, c = document.createElement('canvas');
    c.width = s.svg.width.baseVal.value * k; c.height = s.svg.height.baseVal.value * k;
    const ctx = c.getContext('2d')!;
    if (!o.transparent) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.scale(k, k); ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = fileBase + '.png'; a.click();
  }
  function downloadSvg() {
    const s = svgXml(); if (!s) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([s.xml], { type: 'image/svg+xml;charset=utf-8' }));
    a.download = fileBase + '.svg'; a.click(); URL.revokeObjectURL(a.href);
  }
  function saveJson() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' }));
    a.download = '家系圖.json'; a.click(); URL.revokeObjectURL(a.href);
  }
  async function openJson(file: File) {
    try {
      const x = JSON.parse(await file.text());
      if (!Array.isArray(x.people) || !Array.isArray(x.unions)) throw new Error();
      setD(migrate(x));
    } catch { alert('這個檔案不是家系圖 JSON'); }
  }

  const sel = 'text-[13px] !py-1 !px-1';
  const chip = (on: boolean) => `px-2 py-0.5 rounded-full border text-xs ${on ? 'bg-[#0f766e] text-white border-[#0f766e]' : 'bg-white border-[#cfd8e3]'}`;
  const tabBtn = (on: boolean) => `px-4 py-1.5 rounded-lg text-sm font-medium ${on ? 'bg-[#0f766e] text-white' : 'bg-white border border-[#cfd8e3]'}`;
  const people = d.people;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">家系圖／生態圖</h1>
        <p className="text-sm text-[#4e7397] mt-0.5">輸入成員與關係，自動排版畫圖，下載 PNG 後到照管家「家系圖與生態圖 → 上傳圖片」。</p>
      </div>
      <div className="card border-amber-200 bg-amber-50/50 text-xs text-amber-800">
        🔒 資料只在你的瀏覽器處理，不會送到伺服器（只有用「AI 解析」時，貼上的文字才會送到你選的 AI 公司），也不會自動儲存；離開或重新整理就會清空，要留存請按「存檔 JSON」。建議姓名欄只寫稱謂或代號。
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button className={tabBtn(tab === 'geno')} onClick={() => setTab('geno')}>家系圖</button>
        <button className={tabBtn(tab === 'eco')} onClick={() => setTab('eco')}>生態圖</button>
        <span className="mx-1 text-[#cfd8e3]">|</span>
        <button className="btn-primary" onClick={downloadPng}>⬇ 下載 PNG</button>
        <button className="btn-secondary" onClick={downloadSvg}>下載 SVG</button>
        <button className="btn-secondary" onClick={saveJson}>存檔 JSON</button>
        <button className="btn-secondary" onClick={() => fileIn.current?.click()}>開啟 JSON</button>
        <input ref={fileIn} type="file" accept="application/json,.json" className="hidden"
          onChange={(e) => { const x = e.target.files?.[0]; if (x) openJson(x); e.target.value = ''; }} />
        <button className="btn-secondary" onClick={undo} disabled={!past.current.length}>↶ 復原</button>
        <button className="btn-secondary" onClick={redo} disabled={!future.current.length}>↷ 取消復原</button>
        <button className="btn-secondary" onClick={() => { if (confirm('清空目前的圖？')) { const c = blank({ title: '案主', client: true }); setD(empty([c], { ecoMembers: [c.id], ecoTitle: '案家' })); } }}>建立新圖</button>
        <select className="text-sm !w-auto" value="" onChange={(e) => {
          const t = TEMPLATES.find(([n]) => n === e.target.value);
          if (t && confirm(`載入範本「${t[0]}」會取代目前畫面（可按復原），確定？`)) setD(t[1]());
        }}>
          <option value="">範本 ▾</option>
          {TEMPLATES.map(([n]) => <option key={n} value={n}>{n}</option>)}
        </select>
      </div>

      <div className="card flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        {([['legend', '附圖例'], ['seniority', '長幼排序（依稱謂、年齡）'], ['color', '情感線彩色'], ['transparent', '透明背景']] as const).map(([k, t]) => (
          <label key={k} className="!mb-0 inline-flex items-center gap-1 font-normal">
            <input type="checkbox" className="!w-auto" checked={o[k]} onChange={(e) => setO((x) => ({ ...x, [k]: e.target.checked }))} />{t}
          </label>
        ))}
        <select className={`${sel} !w-auto`} value={o.age} onChange={(e) => setO((x) => ({ ...x, age: e.target.value as Opts['age'] }))}>
          <option value="age">年齡欄：歲數</option>
          <option value="roc">年齡欄：民國出生年</option>
          <option value="rocToAge">年齡欄：填民國出生年、圖上顯示歲數</option>
        </select>
        <select className={`${sel} !w-auto`} value={o.font} onChange={(e) => setO((x) => ({ ...x, font: e.target.value as Opts['font'] }))}>
          <option value="n">字體：標準</option><option value="l">字體：大</option><option value="xl">字體：特大</option>
        </select>
        <select className={`${sel} !w-auto`} value={o.client} onChange={(e) => setO((x) => ({ ...x, client: e.target.value as Opts['client'] }))}>
          <option value="gray">案主：灰底</option><option value="double">案主：雙框</option><option value="red">案主：紅框</option>
        </select>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4 items-start">
        <div className="space-y-4">
          {tab === 'geno' ? (<>
            <details className="card" open={!!script || undefined}>
              <summary className="cursor-pointer font-bold text-sm">📝 貼逐字稿自動產生</summary>
              <div className="space-y-2 mt-2">
                <p className="text-xs text-[#4e7397]">把訪談逐字稿或個案摘要貼進來，系統抓出家庭成員與關係，填進下面的表格讓你確認、修改。</p>
                <textarea rows={6} className="text-[13px]" value={script} onChange={(e) => setScript(e.target.value)}
                  placeholder={'例如：\n案主 82 歲男性，與案妻（80 歲，有糖尿病）同住。育有長子（55 歲）、長女（52 歲），次子已過世。\n長子與案主關係疏遠，長女每週回來探視，和案主感情很好。'} />
                <div className="flex flex-wrap items-center gap-2">
                  <button className="btn-primary" disabled={!script.trim()} onClick={() => applyDraft(parseLocal(script), '本機解析')}>解析逐字稿（本機、離線、免費）</button>
                </div>
                {parseMsg && <p className="text-xs text-[#0f766e]">{parseMsg}</p>}
                <details className="rounded-lg border border-[#e7edf3] p-3">
                  <summary className="cursor-pointer text-sm font-medium">✨ 用 AI 解析（較準）</summary>
                  <div className="mt-2">
                    <AiRunner build={() => (script.trim().length < 10 ? null : { system: GENO_SYSTEM, user: genoUser(script) })}
                      maxTokens={4000} onResult={aiResult} actionLabel="AI 解析並畫圖" minHint="請先在上面貼上逐字稿（至少 10 字）" />
                  </div>
                </details>
                <p className="text-xs text-[#4e7397]">本機解析完全在你的瀏覽器處理、不外送，但口語或複雜的描述會抓漏；AI 解析會把文字送到你選的 AI 公司。</p>
              </div>
            </details>

            <div className="card space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm">成員</h2>
                <button className="btn-secondary !py-1 !px-2 text-xs" onClick={() => setD((x) => ({ ...x, people: [...x.people, blank()] }))}>＋ 新增成員</button>
              </div>
              {people.map((p) => (
                <div key={p.id} className="rounded-lg border border-[#e7edf3] p-2 space-y-1.5">
                  <div className="grid grid-cols-[4.5rem_1fr_5.5rem_4.5rem] gap-1.5">
                    <input className={sel} placeholder="稱謂" value={p.title} onChange={(e) => { const v = e.target.value; setD((x) => autoLink({ ...x, people: x.people.map((q) => (q.id === p.id ? { ...q, title: v } : q)) }, p.id)); }} />
                    <input className={sel} placeholder="姓名或代號" value={p.name} onChange={(e) => setP(p.id, { name: e.target.value })} />
                    <select className={sel} value={p.sex} onChange={(e) => setP(p.id, { sex: e.target.value as Sex })}>
                      {SEXES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                    </select>
                    <input className={sel} placeholder={o.age === 'age' ? '年齡' : '民國出生年'} value={p.age} onChange={(e) => setP(p.id, { age: e.target.value })} />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    {([['client', '案主'], ['dead', '過世'], ['ill', '身障／慢性病'], ['unknown', '身分不詳（虛線）']] as const).map(([k, t]) => (
                      <label key={k} className="!mb-0 inline-flex items-center gap-1 font-normal">
                        <input type="checkbox" className="!w-auto" checked={p[k]} onChange={(e) => setP(p.id, { [k]: e.target.checked })} />{t}
                      </label>
                    ))}
                    <input className={`${sel} !w-40`} placeholder="疾病或備註（寫在名字下）" value={p.illness} onChange={(e) => setP(p.id, { illness: e.target.value })} />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span>父母：</span>
                    <select className={`${sel} !w-auto`} value={p.parents} onChange={(e) => setP(p.id, { parents: e.target.value })}>
                      <option value="">（無／不畫）</option>
                      {d.unions.filter((u) => u.a !== p.id && u.b !== p.id).map((u) => <option key={u.id} value={u.id}>{unionLabel(u)}</option>)}
                    </select>
                    {p.parents && <>
                      <select className={`${sel} !w-auto`} value={p.kid} onChange={(e) => setP(p.id, { kid: e.target.value as Kid })}>
                        <option value="bio">親生</option><option value="adopted">收養</option><option value="foster">寄養</option>
                      </select>
                      <span>排行</span>
                      <input type="number" min={1} className={`${sel} !w-14`} value={p.order} onChange={(e) => setP(p.id, { order: Number(e.target.value) || 1 })} />
                      <label className="!mb-0 inline-flex items-center gap-1 font-normal">
                        <input type="checkbox" className="!w-auto" checked={p.twin} onChange={(e) => setP(p.id, { twin: e.target.checked })} />與上一位多胞胎
                      </label>
                    </>}
                    <span className="ml-auto">位置</span>
                    <button className="btn-secondary !py-0.5 !px-1.5" onClick={() => setP(p.id, { dx: p.dx - 1 })}>←</button>
                    <button className="btn-secondary !py-0.5 !px-1.5" onClick={() => setP(p.id, { dx: p.dx + 1 })}>→</button>
                    <button className="btn-secondary !py-0.5 !px-1.5 text-red-600" onClick={() => removePerson(p.id)}>刪除</button>
                  </div>
                </div>
              ))}
            </div>

            <div className="card space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm">婚姻／伴侶關係</h2>
                <button className="btn-secondary !py-1 !px-2 text-xs" disabled={!people.length}
                  onClick={() => setD((x) => ({ ...x, unions: [...x.unions, { id: uid(), a: x.people[0].id, b: '', type: 'married' }] }))}>＋ 新增關係</button>
              </div>
              <p className="text-xs text-[#4e7397]">子女要先在這裡建立父母的關係，再到成員的「父母」選；單親或另一方不詳時，第二人選「不詳」。同一人有多段婚姻時，圖上會自動標 1、2…（依這裡的先後順序）。</p>
              {d.unions.map((u) => (
                <div key={u.id} className="grid grid-cols-[1fr_1fr_8rem_auto] gap-1.5 items-center">
                  <select className={sel} value={u.a} onChange={(e) => setU(u.id, { a: e.target.value })}>
                    {people.map((p) => <option key={p.id} value={p.id}>{label(p.id)}</option>)}
                  </select>
                  <select className={sel} value={u.b} onChange={(e) => setU(u.id, { b: e.target.value })}>
                    <option value="">不詳</option>
                    {people.filter((p) => p.id !== u.a).map((p) => <option key={p.id} value={p.id}>{label(p.id)}</option>)}
                  </select>
                  <select className={sel} value={u.type} onChange={(e) => setU(u.id, { type: e.target.value as UType })}>
                    {UTYPES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                  </select>
                  <button className="btn-secondary !py-0.5 !px-1.5 text-xs text-red-600"
                    onClick={() => setD((x) => ({ ...x, unions: x.unions.filter((q) => q.id !== u.id), people: x.people.map((p) => (p.parents === u.id ? { ...p, parents: '' } : p)) }))}>刪除</button>
                </div>
              ))}
            </div>

            <div className="card space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-bold text-sm">情感關係</h2>
                <div className="flex gap-1">
                  <button className={chip(emoView === 'list')} onClick={() => setEmoView('list')}>清單</button>
                  <button className={chip(emoView === 'matrix')} onClick={() => setEmoView('matrix')}>關係矩陣</button>
                </div>
              </div>
              {emoView === 'list' ? (<>
                {d.emotions.map((e) => (
                  <div key={e.id} className="grid grid-cols-[1fr_7rem_1fr_auto] gap-1.5 items-center">
                    <select className={sel} value={e.a} onChange={(ev) => setE(e.id, { a: ev.target.value })}>
                      {people.map((p) => <option key={p.id} value={p.id}>{label(p.id)}</option>)}
                    </select>
                    <select className={sel} value={e.type} onChange={(ev) => setE(e.id, { type: ev.target.value as EType })}>
                      {ETYPES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                    </select>
                    <select className={sel} value={e.b} onChange={(ev) => setE(e.id, { b: ev.target.value })}>
                      {people.filter((p) => p.id !== e.a).map((p) => <option key={p.id} value={p.id}>{label(p.id)}</option>)}
                    </select>
                    <button className="btn-secondary !py-0.5 !px-1.5 text-xs text-red-600" onClick={() => setD((x) => ({ ...x, emotions: x.emotions.filter((q) => q.id !== e.id) }))}>刪除</button>
                  </div>
                ))}
                <button className="btn-secondary !py-1 !px-2 text-xs" disabled={people.length < 2}
                  onClick={() => setD((x) => ({ ...x, emotions: [...x.emotions, { id: uid(), a: x.people[0].id, b: x.people[1].id, type: 'pos' }] }))}>＋ 新增情感連結</button>
              </>) : (
                <div className="overflow-auto">
                  <table className="text-xs border-collapse">
                    <thead><tr><th className="p-1" />{people.map((p) => <th key={p.id} className="p-1 font-medium whitespace-nowrap">{label(p.id)}</th>)}</tr></thead>
                    <tbody>
                      {people.map((r, i) => (
                        <tr key={r.id}>
                          <th className="p-1 font-medium text-right whitespace-nowrap">{label(r.id)}</th>
                          {people.map((c, j) => {
                            if (j >= i) return <td key={c.id} className="bg-[#f1f4f8] border border-white" />;
                            const e = d.emotions.find((q) => (q.a === r.id && q.b === c.id) || (q.a === c.id && q.b === r.id));
                            const u = d.unions.find((q) => (q.a === r.id && q.b === c.id) || (q.a === c.id && q.b === r.id));
                            const kid = (r.parents && d.unions.some((q) => q.id === r.parents && (q.a === c.id || q.b === c.id)))
                              || (c.parents && d.unions.some((q) => q.id === c.parents && (q.a === r.id || q.b === r.id)));
                            return (
                              <td key={c.id} className="border border-[#e7edf3] p-0.5 align-top min-w-[5.5rem]">
                                {u && <div className="text-[11px] text-[#3b6fb6]">{UTYPES.find(([k]) => k === u.type)?.[1]}</div>}
                                {kid && <div className="text-[11px] text-[#2e8b57]">親子</div>}
                                <select className="!text-[11px] !py-0 !px-0.5 w-full" value={e?.type ?? ''} onChange={(ev) => {
                                  const v = ev.target.value as EType | '';
                                  setD((x) => {
                                    const rest = x.emotions.filter((q) => q !== e);
                                    return { ...x, emotions: v ? [...rest, { id: e?.id ?? uid(), a: r.id, b: c.id, type: v }] : rest };
                                  });
                                }}>
                                  <option value="">（情感）</option>
                                  {ETYPES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                                </select>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-xs text-[#4e7397] mt-1">每格代表兩人之間的情感關係；藍字＝婚姻／伴侶、綠字＝親子（在上面設定）。</p>
                </div>
              )}
            </div>

            <div className="card space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm">生活圈（同住／關係密切）</h2>
                <button className="btn-secondary !py-1 !px-2 text-xs" onClick={() => setD((x) => ({ ...x, circles: [...x.circles, { id: uid(), members: [], dashed: false }] }))}>＋ 新增生活圈</button>
              </div>
              <p className="text-xs text-[#4e7397]">點成員加入圈內。長輩在兩個子女家輪住，可以建兩個圈，輪住的圈勾「虛線」。</p>
              {d.circles.map((c, i) => (
                <div key={c.id} className="rounded-lg border border-[#e7edf3] p-2 space-y-1.5">
                  <div className="flex items-center gap-3 text-xs">
                    <span className="font-medium">生活圈 {i + 1}</span>
                    <label className="!mb-0 inline-flex items-center gap-1 font-normal">
                      <input type="checkbox" className="!w-auto" checked={c.dashed} onChange={(e) => setC(c.id, { dashed: e.target.checked })} />虛線（輪住／部分時間同住）
                    </label>
                    <button className="btn-secondary !py-0.5 !px-1.5 text-xs text-red-600 ml-auto" onClick={() => setD((x) => ({ ...x, circles: x.circles.filter((q) => q.id !== c.id) }))}>刪除</button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {people.map((p) => <button key={p.id} className={chip(c.members.includes(p.id))} onClick={() => setC(c.id, { members: toggle(c.members, p.id) })}>{label(p.id)}</button>)}
                  </div>
                </div>
              ))}
            </div>

            <div className="card space-y-1">
              <h2 className="font-bold text-sm">圖上備註（左上角，例如 CMS、福利身份、津貼）</h2>
              <textarea rows={3} className="text-[13px]" value={d.note} onChange={(e) => setD((x) => ({ ...x, note: e.target.value }))} />
            </div>
          </>) : (<>
            <div className="card space-y-2">
              <h2 className="font-bold text-sm">中心家庭</h2>
              <input className="text-[13px]" placeholder="圈的名稱，例如 王家" value={d.ecoTitle} onChange={(e) => setD((x) => ({ ...x, ecoTitle: e.target.value }))} />
              <p className="text-xs text-[#4e7397]">圈內成員（點選加入；成員在「家系圖」分頁新增）</p>
              <div className="flex flex-wrap gap-1">
                {people.map((p) => <button key={p.id} className={chip(d.ecoMembers.includes(p.id))} onClick={() => setD((x) => ({ ...x, ecoMembers: toggle(x.ecoMembers, p.id) }))}>{label(p.id)}</button>)}
              </div>
              {d.circles[0] && <button className="btn-secondary !py-1 !px-2 text-xs" onClick={() => setD((x) => ({ ...x, ecoMembers: [...x.circles[0].members] }))}>↙ 從家系圖的生活圈 1 帶入</button>}
            </div>
            <div className="card space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm">外部系統（資源）</h2>
                <button className="btn-secondary !py-1 !px-2 text-xs" onClick={() => setD((x) => ({ ...x, systems: [...x.systems, { id: uid(), name: '', link: 'normal', energy: 'in', to: [] }] }))}>＋ 新增系統</button>
              </div>
              <p className="text-xs text-[#4e7397]">例如居家服務、醫院、里長、社工、宗教團體、未同住的家人。「連到」不選＝連到整個家庭。</p>
              {d.systems.map((s, i) => (
                <div key={s.id} className="rounded-lg border border-[#e7edf3] p-2 space-y-1.5">
                  <div className="grid grid-cols-[1.5rem_1fr_6rem_7rem_auto] gap-1.5 items-center">
                    <span className="text-xs font-bold text-center">{i + 1}</span>
                    <input className={sel} placeholder="系統名稱" value={s.name} onChange={(e) => setS(s.id, { name: e.target.value })} />
                    <select className={sel} value={s.link} onChange={(e) => setS(s.id, { link: e.target.value as Link })}>
                      {LINKS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                    </select>
                    <select className={sel} value={s.energy} onChange={(e) => setS(s.id, { energy: e.target.value as Energy })}>
                      {ENERGY.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                    </select>
                    <button className="btn-secondary !py-0.5 !px-1.5 text-xs text-red-600" onClick={() => setD((x) => ({ ...x, systems: x.systems.filter((q) => q.id !== s.id) }))}>刪除</button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-xs">
                    <span>連到：</span>
                    {d.ecoMembers.map((id) => <button key={id} className={chip(s.to.includes(id))} onClick={() => setS(s.id, { to: toggle(s.to, id) })}>{label(id)}</button>)}
                  </div>
                </div>
              ))}
            </div>
          </>)}
        </div>

        <div className="card xl:sticky xl:top-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold text-sm">預覽（{tab === 'geno' ? '家系圖' : '生態圖'}）</h2>
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#4e7397]">{tab === 'geno' ? '可直接拖曳人物移動' : '可拖曳資源圓、家庭圓與圈內成員'}</span>
              <button className="btn-secondary !py-1 !px-2 text-xs" onClick={() => setD((x) => (tab === 'geno'
                ? { ...x, people: x.people.map((q) => ({ ...q, dx: 0, mx: 0, my: 0 })) }
                : { ...x, ecoMx: 0, ecoMy: 0, ecoOff: {}, systems: x.systems.map((q) => ({ ...q, mx: 0, my: 0 })) }))}>重新自動排版</button>
            </div>
          </div>
          <div ref={wrap} className="overflow-auto border border-[#e7edf3] rounded-lg max-h-[80vh]"
            style={o.transparent ? { backgroundImage: 'repeating-conic-gradient(#eee 0 25%, #fff 0 50%)', backgroundSize: '16px 16px' } : undefined}>
            {tab === 'geno' ? <Genogram d={dv} pos={pos} o={o} onDrag={startDrag} /> : <Ecomap d={d} o={o} onDrag={startEcoDrag} />}
          </div>
        </div>
      </div>
    </div>
  );
}
