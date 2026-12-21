// 貼逐字稿 → 家系圖草稿
// parseLocal：在瀏覽器用規則抓稱謂、年齡、婚姻、同住、過世、情感關鍵字（不外送、不花點數）
// AI 解析（/api/genogram-parse）回傳同樣的 Draft 格式

export type DSex = 'M' | 'F' | 'U';
export type DUnion = 'married' | 'cohab' | 'dating' | 'divorced' | 'separated' | 'breakup';
export type DEmo = 'pos' | 'close' | 'fused' | 'conflict' | 'closeConflict' | 'worse' | 'cutoff' | 'distant';
export type DraftPerson = {
  id: string; title: string; sex: DSex; age: string;
  client?: boolean; dead?: boolean; ill?: boolean; illness?: string; unknown?: boolean;
};
export type Draft = {
  people: DraftPerson[];
  unions: { a: string; b: string; type: DUnion }[];
  kids: { id: string; a: string; b: string; order?: number }[]; // a、b 是父母 id（b 可空）
  emotions: { a: string; b: string; type: DEmo }[];
  live: string[];
};

// 稱謂 → 角色（同一角色視為同一人）
type Role = { id: string; title: string; sex: DSex; terms: string[] };
const ORD = ['長', '次', '三', '四', '五'];
const ROLES: Role[] = [
  { id: 'C', title: '案主', sex: 'U', terms: ['案主', '個案'] },
  { id: 'S_F', title: '案妻', sex: 'F', terms: ['案妻', '太太', '妻子', '老婆', '案配偶'] },
  { id: 'S_M', title: '案夫', sex: 'M', terms: ['案夫', '先生', '丈夫', '老公'] },
  { id: 'FA', title: '案父', sex: 'M', terms: ['案父', '父親', '爸爸'] },
  { id: 'MO', title: '案母', sex: 'F', terms: ['案母', '母親', '媽媽'] },
  { id: 'GF', title: '祖父', sex: 'M', terms: ['祖父', '爺爺', '阿公'] },
  { id: 'GM', title: '祖母', sex: 'F', terms: ['祖母', '奶奶', '阿嬤'] },
  ...ORD.map((o, i) => ({ id: `SON${i + 1}`, title: `${o}子`, sex: 'M' as DSex, terms: [`${o}子`, ...(i === 0 ? ['大兒子'] : i === 1 ? ['二兒子', '小兒子'] : [])] })),
  { id: 'SON', title: '兒子', sex: 'M', terms: ['兒子'] },
  ...ORD.map((o, i) => ({ id: `DAU${i + 1}`, title: `${o}女`, sex: 'F' as DSex, terms: [`${o}女`, ...(i === 0 ? ['大女兒'] : i === 1 ? ['二女兒', '小女兒'] : [])] })),
  { id: 'DAU', title: '女兒', sex: 'F', terms: ['女兒'] },
  { id: 'DIL', title: '媳婦', sex: 'F', terms: ['媳婦', '案媳'] },
  { id: 'SIL', title: '女婿', sex: 'M', terms: ['女婿'] },
  { id: 'GS', title: '孫子', sex: 'M', terms: ['孫子', '案孫'] },
  { id: 'GD', title: '孫女', sex: 'F', terms: ['孫女'] },
  { id: 'BRO_O', title: '哥哥', sex: 'M', terms: ['哥哥', '案兄'] },
  { id: 'BRO_Y', title: '弟弟', sex: 'M', terms: ['弟弟', '案弟'] },
  { id: 'SIS_O', title: '姊姊', sex: 'F', terms: ['姊姊', '姐姐', '案姊', '案姐'] },
  { id: 'SIS_Y', title: '妹妹', sex: 'F', terms: ['妹妹', '案妹'] },
];
// 長詞優先，避免「大兒子」被「兒子」先吃掉
const TERMS = ROLES.flatMap((r) => r.terms.map((t) => ({ t, r }))).sort((a, b) => b.t.length - a.t.length);

const ILL = ['中風', '失智', '洗腎', '身障', '慢性病', '糖尿病', '高血壓', '癌症', '癌', '巴金森', '帕金森', '心臟病', '精神疾病', '憂鬱症', '思覺失調', '肢障', '視障', '聽障', '智能障礙', '臥床'];
const EMO: [RegExp, DEmo][] = [
  [/又愛又恨|衝突又親密/, 'closeConflict'],
  [/斷絕|不聯絡|失聯|不往來|沒有聯絡/, 'cutoff'],
  [/衝突|不合|吵架|爭執|關係差|關係不好/, 'conflict'],
  [/疏遠|少聯絡|很少聯絡|冷淡/, 'distant'],
  [/過度依賴|過度親密|黏/, 'fused'],
  [/惡化|越來越差/, 'worse'],
  [/親密|很親|感情好|感情很好|關係好|關係良好|關係緊密/, 'close'],
  [/關係尚可|互動正常|正向/, 'pos'],
];

type Hit = { r: Role; at: number; end: number };
function hits(clause: string): Hit[] {
  const out: Hit[] = [];
  const used = new Array(clause.length).fill(false);
  for (const { t, r } of TERMS) {
    let i = clause.indexOf(t);
    while (i >= 0) {
      if (!used.slice(i, i + t.length).some(Boolean)) {
        // 「案主的先生」這類用法照收；「先生」當稱呼時誤判可接受，表格可修
        out.push({ r, at: i, end: i + t.length });
        for (let k = i; k < i + t.length; k++) used[k] = true;
      }
      i = clause.indexOf(t, i + t.length);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export function parseLocal(text: string): Draft {
  const found: Record<string, DraftPerson> = {};
  const unions: Record<string, DUnion> = {};
  const emotions: Draft['emotions'] = [];
  const live = new Set<string>();
  let alone = false;
  const get = (r: Role) => (found[r.id] ??= { id: r.id, title: r.title, sex: r.sex, age: '' });
  found.C = { id: 'C', title: '案主', sex: 'U', age: '', client: true };

  // 以句號、分號、換行切句；句內用逗號再切成小段找年齡
  const sentences = text.replace(/\r/g, '').split(/[。；;！!？?\n]+/).map((s) => s.trim()).filter(Boolean);
  for (const sen of sentences) {
    const hs = hits(sen);
    if (!hs.length) continue;
    hs.forEach((h, i) => {
      const p = get(h.r);
      const seg = sen.slice(h.end, i + 1 < hs.length ? hs[i + 1].at : sen.length);
      const near = seg.slice(0, 18);
      const m = near.match(/(\d{1,3})\s*(歲|y)/);
      if (m && !p.age) p.age = m[1];
      if (/^[（(]?\s*(已)?(過世|往生|歿|已故|去世|逝世)/.test(seg.replace(/^[，、\s]+/, '')) || /(已|早已)(過世|往生|去世|逝世)|已故/.test(near)) p.dead = true;
      const ill = ILL.filter((w) => near.includes(w));
      if (ill.length) { p.ill = true; p.illness = Array.from(new Set([...(p.illness ? p.illness.split('、') : []), ...ill])).join('、'); }
      if (h.r.id === 'C') {
        const sx = sen.slice(h.end, h.end + 12);
        if (/男|先生/.test(sx.slice(0, 4))) p.sex = 'M';
        else if (/女|太太|女士/.test(sx.slice(0, 4))) p.sex = 'F';
      }
    });
    // 婚姻狀態
    const ids = hs.map((h) => h.r.id);
    const ut: DUnion | null = /離婚|離異/.test(sen) ? 'divorced' : /分居/.test(sen) ? 'separated' : /同居/.test(sen) ? 'cohab' : /分手/.test(sen) ? 'breakup' : /交往|男友|女友/.test(sen) ? 'dating' : null;
    if (ut) {
      if (ids.includes('FA') || ids.includes('MO')) unions['FA|MO'] = ut;
      if (ids.some((x) => x.startsWith('S_')) || (ids.length === 1 && ids[0] === 'C')) unions['C|S'] = ut;
    }
    // 同住、獨居、情感：以逗號小句判斷（括號內的逗號不切）；小句沒有人時沿用前一個主詞
    if (/獨居|一個人住|自己住/.test(sen) && ids.includes('C')) alone = true;
    const prot = sen.replace(/[（(][^）)]*[）)]/g, (m) => m.replace(/[，,、]/g, '\u0001'));
    let subject = '';
    for (const cl of prot.split(/[，,]/)) {
      const cids = Array.from(new Set(hits(cl.replace(/\u0001/g, '，')).map((h) => h.r.id)));
      if (/同住|住在一起|一起住|住一起/.test(cl)) {
        (cids.length ? cids : subject ? [subject] : []).forEach((x) => live.add(x));
        live.add('C');
      }
      let pair: string[] | null = null;
      if (cids.length >= 2) pair = [cids[0], cids[1]];
      else if (cids.length === 1) pair = subject && subject !== cids[0] ? [subject, cids[0]] : cids[0] !== 'C' ? ['C', cids[0]] : null;
      else if (subject && subject !== 'C') pair = ['C', subject];
      if (pair) for (const [re, t] of EMO) if (re.test(cl)) { emotions.push({ a: pair[0], b: pair[1], type: t }); break; }
      if (cids.length) subject = cids[0];
    }
  }

  // 配偶性別：有案妻→案主男；有案夫→案主女
  if (found.S_F && found.C.sex === 'U') found.C.sex = 'M';
  if (found.S_M && found.C.sex === 'U') found.C.sex = 'F';
  if (found.C.sex === 'U') found.C.sex = 'M';
  const spouse = found.S_F ?? found.S_M;
  // 兄弟姊妹或祖父母存在但父母沒提到：補上身分不詳的父母
  const sib = ['BRO_O', 'BRO_Y', 'SIS_O', 'SIS_Y'].filter((k) => found[k]);
  if ((sib.length || found.GF || found.GM) && !found.FA && !found.MO) {
    found.FA = { id: 'FA', title: '案父', sex: 'M', age: '', unknown: true };
    found.MO = { id: 'MO', title: '案母', sex: 'F', age: '', unknown: true };
  }
  if ((found.GF || found.GM) && !found.FA) found.FA = { id: 'FA', title: '案父', sex: 'M', age: '', unknown: true };

  const U: Draft['unions'] = [];
  const kids: Draft['kids'] = [];
  if (spouse) U.push({ a: 'C', b: spouse.id, type: unions['C|S'] ?? 'married' });
  if (found.FA || found.MO) {
    if (found.FA && found.MO) U.push({ a: 'FA', b: 'MO', type: unions['FA|MO'] ?? 'married' });
    const [a, b] = found.FA ? ['FA', found.MO ? 'MO' : ''] : ['MO', ''];
    const sibs = [['BRO_O', -1], ['SIS_O', -1], ['C', 0], ['BRO_Y', 1], ['SIS_Y', 1]] as const;
    sibs.forEach(([k], i) => { if (found[k]) kids.push({ id: k, a, b, order: i + 1 }); });
  }
  if (found.GF || found.GM) {
    if (found.GF && found.GM) U.push({ a: 'GF', b: 'GM', type: 'married' });
    kids.push({ id: 'FA', a: found.GF ? 'GF' : 'GM', b: found.GF && found.GM ? 'GM' : '' });
  }
  // 子女
  const ch = ['SON1', 'DAU1', 'SON2', 'DAU2', 'SON3', 'DAU3', 'SON4', 'DAU4', 'SON5', 'DAU5', 'SON', 'DAU'].filter((k) => found[k]);
  const ordOf = (k: string) => {
    const n = Number(k.replace(/\D/g, '')) || 9;
    const age = Number(found[k].age) || 0;
    return age ? -age : n * 2 + (k.startsWith('DAU') ? 1 : 0);
  };
  ch.sort((x, y) => ordOf(x) - ordOf(y)).forEach((k, i) => kids.push({ id: k, a: 'C', b: spouse?.id ?? '', order: i + 1 }));
  // 媳婦、女婿配給第一個兒子／女兒；孫子女掛在那對夫妻下
  const firstSon = ch.find((k) => k.startsWith('SON'));
  const firstDau = ch.find((k) => k.startsWith('DAU'));
  if (found.DIL && firstSon) U.push({ a: firstSon, b: 'DIL', type: 'married' });
  if (found.SIL && firstDau) U.push({ a: 'SIL', b: firstDau, type: 'married' });
  const gpar = firstSon ?? firstDau;
  ['GS', 'GD'].forEach((k, i) => {
    if (!found[k]) return;
    if (gpar) {
      const sp = gpar === firstSon ? (found.DIL ? 'DIL' : '') : (found.SIL ? 'SIL' : '');
      kids.push({ id: k, a: gpar, b: sp, order: i + 1 });
    }
  });

  const people = Object.values(found);
  const ok = new Set(people.map((p) => p.id));
  const liveArr = alone ? ['C'] : Array.from(live).filter((x) => ok.has(x));
  return {
    people, unions: U, kids,
    emotions: emotions.filter((e) => ok.has(e.a) && ok.has(e.b) && e.a !== e.b),
    live: liveArr.length > 1 || alone ? liveArr : [],
  };
}

// AI 解析用的指令（三家模型通用；回傳同樣的 Draft JSON）
export const GENO_SYSTEM = `你是台灣社工，負責從訪談逐字稿或個案摘要整理家系圖資料。只輸出一個 JSON（不要其他文字、不要程式碼區塊標記）：
{"people":[{"id":"p1","title":"案主","sex":"M","age":"","client":true,"dead":false,"ill":false,"illness":"","unknown":false}],
 "unions":[{"a":"p1","b":"p2","type":"married"}],
 "kids":[{"id":"p3","a":"p1","b":"p2","order":1}],
 "emotions":[{"a":"p1","b":"p3","type":"conflict"}],
 "live":["p1","p2"]}
規則：
- people：每位家人一筆。id 用 p1、p2…；title 用社工慣用稱謂（案主、案妻、案夫、案父、案母、長子、次女、媳婦、孫子…），不要寫真實姓名；sex 用 M、F，可從稱謂推斷（長子、案父、案夫＝M；長女、案母、案妻＝F；案主有案妻＝M），真的看不出來才用 U；age 只填數字（歲數），沒提到留空；只有案主 client=true；過世 dead=true；有身障、慢性病、失智、中風等 ill=true，illness 寫病名（簡短，頓號分隔）；文中提到但身分不明（例如「另一位前妻」）unknown=true。
- unions：婚姻或伴侶。type 只能用 married、cohab（同居）、dating（交往／未婚生子）、divorced、separated、breakup（分手）。
- kids：子女與父母的連結，a、b 是父母的 id（只知道一方時 b 留空字串），order 是排行（由長到幼從 1 起）。子女的父母若文中沒提到但需要畫出來（例如兄弟姊妹），請在 people 補一位父或母，unknown=true。
- emotions：只寫文中明確提到的情感關係。type 只能用 pos（正向）、close（親密）、fused（過度親密）、conflict（衝突）、closeConflict（衝突又親密）、worse（關係惡化）、cutoff（溝通中斷／斷絕往來）、distant（疏遠）。
- live：與案主同住者的 id（含案主）；案主獨居就只放案主；沒提到就空陣列。
- 不要推測文中沒有的人或關係；刪除身分證字號、電話、地址。`;
export const genoUser = (text: string) => `以下是逐字稿或個案摘要：\n\n${text}`;
