// PDF에서 글자 읽기 (외부 라이브러리 없이)
// 한글·워드에서 PDF로 저장한 평가 계획·기준안을 hwpx와 같은 모양("칸마다 한 줄, 표 순서대로")으로 바꿔 줍니다.
//  1) PDF 안의 객체·압축 스트림(Flate, 객체 스트림)을 풀고
//  2) 글꼴의 ToUnicode 표로 글자 코드를 한글로 바꾸고
//  3) 글자마다 위치를, 표 테두리(선·얇은 사각형)를 모아서
//  4) 테두리로 칸을 찾아 칸 안 글자를 모으고, 위→아래·왼쪽→오른쪽 순서로 내보냄
'use strict';
const zlib = require('zlib');

class Name { constructor(n) { this.n = n; } }
class Ref { constructor(num, gen) { this.num = num; this.gen = gen; } }
class Str { constructor(b) { this.b = b; } } // b: 바이트를 latin1 글자로 담은 문자열
class Op { constructor(op) { this.op = op; } }

const WS = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIM = new Set('()<>[]{}/%'.split('').map((c) => c.charCodeAt(0)));

// ---------- 낱말 읽기 ----------
class Lexer {
  constructor(s, pos = 0) { this.s = s; this.p = pos; }
  skip() {
    const s = this.s;
    for (;;) {
      const c = s.charCodeAt(this.p);
      if (WS.has(c)) { this.p++; continue; }
      if (c === 0x25) { while (this.p < s.length && s[this.p] !== '\n' && s[this.p] !== '\r') this.p++; continue; }
      break;
    }
  }
  // 값 하나 (배열·사전 포함). 내용 스트림에서는 연산자도 돌려줌
  value() {
    this.skip();
    const s = this.s;
    if (this.p >= s.length) return undefined;
    const c = s[this.p];
    if (c === '/') {
      let j = this.p + 1;
      while (j < s.length && !WS.has(s.charCodeAt(j)) && !DELIM.has(s.charCodeAt(j))) j++;
      const raw = s.slice(this.p + 1, j);
      this.p = j;
      return new Name(raw.replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))));
    }
    if (c === '(') return this.literal();
    if (c === '<') {
      if (s[this.p + 1] === '<') {
        this.p += 2;
        const d = {};
        for (;;) {
          this.skip();
          if (s[this.p] === '>' && s[this.p + 1] === '>') { this.p += 2; break; }
          if (this.p >= s.length) break;
          const k = this.value();
          if (!(k instanceof Name)) { if (k === undefined) break; continue; }
          d[k.n] = this.value();
        }
        return d;
      }
      const j = s.indexOf('>', this.p);
      const hex = s.slice(this.p + 1, j < 0 ? s.length : j).replace(/[^0-9a-fA-F]/g, '');
      this.p = j < 0 ? s.length : j + 1;
      const h = hex.length % 2 ? hex + '0' : hex;
      let b = '';
      for (let i = 0; i < h.length; i += 2) b += String.fromCharCode(parseInt(h.substr(i, 2), 16));
      return new Str(b);
    }
    if (c === '[') {
      this.p++;
      const a = [];
      for (;;) {
        this.skip();
        if (s[this.p] === ']') { this.p++; break; }
        if (this.p >= s.length) break;
        const v = this.value();
        if (v instanceof Op && v.op === 'R' && a.length >= 2 && typeof a[a.length - 1] === 'number' && typeof a[a.length - 2] === 'number') {
          const gen = a.pop(); const num = a.pop(); a.push(new Ref(num, gen));
        } else a.push(v);
      }
      return a;
    }
    if (c === ']' || c === '>' || c === ')' || c === '{' || c === '}') { this.p++; return new Op(c); }
    // 숫자 또는 낱말(true/false/null/연산자)
    let j = this.p;
    while (j < s.length && !WS.has(s.charCodeAt(j)) && !DELIM.has(s.charCodeAt(j))) j++;
    if (j === this.p) j++;
    const tok = s.slice(this.p, j);
    this.p = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) {
      // "n g R" 참조인지 미리 보기
      const save = this.p;
      if (/^\d+$/.test(tok)) {
        const m = /^\s+(\d+)\s+R(?![^\s\/\[\]<>()%])/.exec(s.slice(this.p, this.p + 24));
        if (m) { this.p += m[0].length; return new Ref(+tok, +m[1]); }
      }
      this.p = save;
      return parseFloat(tok);
    }
    if (tok === 'true') return true;
    if (tok === 'false') return false;
    if (tok === 'null') return null;
    return new Op(tok);
  }
  literal() {
    const s = this.s;
    let depth = 0, out = '';
    this.p++;
    while (this.p < s.length) {
      const c = s[this.p++];
      if (c === '\\') {
        const n = s[this.p++];
        if (n === 'n') out += '\n'; else if (n === 'r') out += '\r'; else if (n === 't') out += '\t';
        else if (n === 'b') out += '\b'; else if (n === 'f') out += '\f';
        else if (n === '\r') { if (s[this.p] === '\n') this.p++; }
        else if (n === '\n') { /* 줄 이음 */ }
        else if (n >= '0' && n <= '7') {
          let o = n;
          for (let k = 0; k < 2 && s[this.p] >= '0' && s[this.p] <= '7'; k++) o += s[this.p++];
          out += String.fromCharCode(parseInt(o, 8) & 0xff);
        } else out += n;
      } else if (c === '(') { depth++; out += c; }
      else if (c === ')') { if (depth === 0) break; depth--; out += c; }
      else out += c;
    }
    return new Str(out);
  }
}

// ---------- 스트림 풀기 ----------
function inflate(bin) {
  const buf = Buffer.from(bin, 'latin1');
  try { return zlib.inflateSync(buf); } catch (e) { /* 끝이 잘린 스트림 */ }
  try { return zlib.inflateSync(buf, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch (e) { /* raw */ }
  try { return zlib.inflateRawSync(buf, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch (e) { return Buffer.alloc(0); }
}
function unpredict(buf, parms) {
  const pred = parms && parms.Predictor;
  if (!pred || pred < 10) return buf;
  const colors = parms.Colors || 1, bpc = parms.BitsPerComponent || 8, cols = parms.Columns || 1;
  const bpp = Math.max(1, Math.ceil(colors * bpc / 8)), row = Math.ceil(colors * bpc * cols / 8);
  const out = Buffer.alloc(Math.floor(buf.length / (row + 1)) * row);
  let prev = Buffer.alloc(row);
  for (let r = 0, i = 0; i + row < buf.length + 1 && r * row < out.length; r++) {
    const type = buf[i++];
    const cur = Buffer.from(buf.subarray(i, i + row)); i += row;
    for (let x = 0; x < row; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      if (type === 1) cur[x] = (cur[x] + a) & 255;
      else if (type === 2) cur[x] = (cur[x] + b) & 255;
      else if (type === 3) cur[x] = (cur[x] + ((a + b) >> 1)) & 255;
      else if (type === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); cur[x] = (cur[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
    }
    cur.copy(out, r * row);
    prev = cur;
  }
  return out;
}
function ascii85(bin) {
  const s = bin.replace(/\s/g, '').replace(/^<~/, '').replace(/~>.*$/, '');
  const out = [];
  let grp = [];
  for (const ch of s) {
    if (ch === 'z' && !grp.length) { out.push(0, 0, 0, 0); continue; }
    grp.push(ch.charCodeAt(0) - 33);
    if (grp.length === 5) { let v = 0; for (const g of grp) v = v * 85 + g; out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); grp = []; }
  }
  if (grp.length) { const n = grp.length; while (grp.length < 5) grp.push(84); let v = 0; for (const g of grp) v = v * 85 + g; const b = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; out.push(...b.slice(0, n - 1)); }
  return Buffer.from(out);
}

// ---------- 문서 ----------
class Doc {
  constructor(buf) {
    this.s = buf.toString('latin1');
    this.objs = new Map(); // num -> { off } 또는 { val }
    const re = /(\d+)\s+(\d+)\s+obj\b/g;
    let m;
    while ((m = re.exec(this.s))) this.objs.set(+m[1], { off: m.index + m[0].length });
    this.cache = new Map();
    // 객체 스트림 안의 객체
    for (const [num] of [...this.objs]) {
      const o = this.get(num);
      if (o && o.dict && o.dict.Type instanceof Name && o.dict.Type.n === 'ObjStm') {
        const data = this.decode(o).toString('latin1');
        const n = o.dict.N | 0, first = o.dict.First | 0;
        const lx = new Lexer(data);
        const pairs = [];
        for (let i = 0; i < n; i++) pairs.push([lx.value(), lx.value()]);
        for (const [onum, off] of pairs) {
          if (this.objs.has(onum)) continue;
          this.objs.set(onum, { val: new Lexer(data, first + off).value() });
        }
      }
    }
    this.trailer = this.findTrailer();
  }
  findTrailer() {
    const t = {};
    const re = /trailer\s*<</g;
    let m;
    while ((m = re.exec(this.s))) Object.assign(t, new Lexer(this.s, m.index + 7).value());
    if (!t.Root) {
      for (const [num] of this.objs) {
        const o = this.get(num);
        if (o && o.dict && o.dict.Type instanceof Name && o.dict.Type.n === 'XRef') { if (o.dict.Root) t.Root = o.dict.Root; if (o.dict.Encrypt) t.Encrypt = o.dict.Encrypt; }
      }
    }
    if (!t.Root) {
      for (const [num] of this.objs) {
        const v = this.get(num);
        if (v && v.Type instanceof Name && v.Type.n === 'Catalog') { t.Root = new Ref(num, 0); break; }
      }
    }
    return t;
  }
  // 객체 읽기: 사전/값, 스트림이면 { dict, start, end }
  get(num) {
    if (this.cache.has(num)) return this.cache.get(num);
    const e = this.objs.get(num);
    let v = null;
    if (e && 'val' in e) v = e.val;
    else if (e) {
      const lx = new Lexer(this.s, e.off);
      v = lx.value();
      if (v && typeof v === 'object' && !(v instanceof Name) && !Array.isArray(v)) {
        lx.skip();
        if (this.s.startsWith('stream', lx.p)) {
          let start = lx.p + 6;
          if (this.s[start] === '\r') start++;
          if (this.s[start] === '\n') start++;
          let len = this.resolve(v.Length);
          let end = typeof len === 'number' ? start + len : -1;
          if (end < 0 || !/^\s*endstream/.test(this.s.slice(end, end + 20))) {
            end = this.s.indexOf('endstream', start);
            if (end < 0) end = this.s.length;
            while (end > start && (this.s[end - 1] === '\n' || this.s[end - 1] === '\r')) end--;
          }
          v = { dict: v, start, end };
        }
      }
    }
    this.cache.set(num, v);
    return v;
  }
  resolve(v) {
    let guard = 0;
    while (v instanceof Ref && guard++ < 20) {
      const o = this.get(v.num);
      v = o && o.dict && 'start' in o ? o : o;
    }
    return v;
  }
  decode(stream) {
    if (!stream || !stream.dict) return Buffer.alloc(0);
    let data = Buffer.from(this.s.slice(stream.start, stream.end), 'latin1');
    let filters = this.resolve(stream.dict.Filter);
    let parms = this.resolve(stream.dict.DecodeParms);
    if (!filters) return data;
    if (!Array.isArray(filters)) { filters = [filters]; parms = [parms]; }
    filters.forEach((f, i) => {
      const n = f instanceof Name ? f.n : '';
      const p = Array.isArray(parms) ? this.resolve(parms[i]) : parms;
      if (n === 'FlateDecode' || n === 'Fl') data = unpredict(inflate(data.toString('latin1')), p);
      else if (n === 'ASCIIHexDecode' || n === 'AHx') data = Buffer.from(data.toString('latin1').replace(/[^0-9a-fA-F]/g, ''), 'hex');
      else if (n === 'ASCII85Decode' || n === 'A85') data = ascii85(data.toString('latin1'));
      else data = Buffer.alloc(0); // 그림 등은 필요 없음
    });
    return data;
  }
  // 스트림 하나 또는 여러 개(배열)
  contentOf(v) {
    v = this.resolve(v);
    if (Array.isArray(v)) return v.map((x) => this.contentOf(x)).join('\n');
    return v && v.dict ? this.decode(v).toString('latin1') : '';
  }
  pages() {
    const root = this.resolve(this.trailer.Root);
    const out = [];
    const walk = (node, inherited, depth) => {
      node = this.resolve(node);
      if (!node || depth > 50) return;
      const d = node.dict || node;
      const res = d.Resources ? this.resolve(d.Resources) : inherited;
      const type = d.Type instanceof Name ? d.Type.n : (d.Kids ? 'Pages' : 'Page');
      if (type === 'Pages' || d.Kids) (this.resolve(d.Kids) || []).forEach((k) => walk(k, res, depth + 1));
      else out.push({ dict: d, res: res || {} });
    };
    if (root) walk(root.Pages, null, 0);
    return out;
  }
}

// ---------- 글꼴 ----------
function parseCMap(text) {
  const map = new Map();
  let bytes = 0;
  const cs = /begincodespacerange([\s\S]*?)endcodespacerange/g;
  let m;
  while ((m = cs.exec(text))) { const h = /<([0-9a-fA-F]+)>/.exec(m[1]); if (h) bytes = Math.max(bytes, h[1].length / 2); }
  const hex2str = (h) => { let s = ''; for (let i = 0; i + 4 <= h.length; i += 4) s += String.fromCharCode(parseInt(h.substr(i, 4), 16)); if (h.length % 4 === 2) s += String.fromCharCode(parseInt(h.slice(-2), 16)); return s; };
  const bc = /beginbfchar([\s\S]*?)endbfchar/g;
  while ((m = bc.exec(text))) {
    const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g;
    let p;
    while ((p = re.exec(m[1]))) { map.set(parseInt(p[1], 16), hex2str(p[2])); if (!bytes) bytes = p[1].length / 2; }
  }
  const br = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = br.exec(text))) {
    const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g;
    let p;
    while ((p = re.exec(m[1]))) {
      const lo = parseInt(p[1], 16), hi = parseInt(p[2], 16);
      if (!bytes) bytes = p[1].length / 2;
      if (hi - lo > 65535) continue;
      if (p[3][0] === '[') {
        const arr = [...p[3].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => x[1]);
        for (let c = lo; c <= hi && c - lo < arr.length; c++) map.set(c, hex2str(arr[c - lo]));
      } else {
        const h = p[3].slice(1, -1);
        const base = hex2str(h);
        const last = base.charCodeAt(base.length - 1);
        for (let c = lo; c <= hi; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(last + (c - lo)));
      }
    }
  }
  return { map, bytes };
}

function loadFont(doc, ref) {
  const f = doc.resolve(ref) || {};
  const d = f.dict || f;
  const sub = d.Subtype instanceof Name ? d.Subtype.n : '';
  const font = { type0: sub === 'Type0', bytes: sub === 'Type0' ? 2 : 1, map: null, widths: new Map(), dw: sub === 'Type0' ? 1000 : 500, ucs2: false };
  const enc = doc.resolve(d.Encoding);
  if (font.type0 && enc instanceof Name && /^Uni.*UCS2|^UniKS-UCS2|UTF16/.test(enc.n)) font.ucs2 = true;
  const tu = doc.resolve(d.ToUnicode);
  if (tu && tu.dict) {
    const cm = parseCMap(doc.decode(tu).toString('latin1'));
    font.map = cm.map;
    if (cm.bytes && !font.type0) font.bytes = cm.bytes;
  }
  if (font.type0) {
    const desc = doc.resolve((doc.resolve(d.DescendantFonts) || [])[0]) || {};
    const dd = desc.dict || desc;
    if (typeof dd.DW === 'number') font.dw = dd.DW;
    const W = doc.resolve(dd.W) || [];
    for (let i = 0; i < W.length;) {
      const a = doc.resolve(W[i]);
      const b = doc.resolve(W[i + 1]);
      if (Array.isArray(b)) { b.forEach((w, k) => font.widths.set(a + k, doc.resolve(w))); i += 2; }
      else { const w = doc.resolve(W[i + 2]); for (let c = a; c <= b; c++) font.widths.set(c, w); i += 3; }
    }
  } else {
    const first = doc.resolve(d.FirstChar) || 0;
    (doc.resolve(d.Widths) || []).forEach((w, k) => font.widths.set(first + k, doc.resolve(w)));
    const fd = doc.resolve(d.FontDescriptor);
    const mw = fd && (fd.dict || fd).MissingWidth;
    if (typeof mw === 'number' && mw) font.dw = mw;
  }
  return font;
}

function decodeChars(font, bin) {
  const out = [];
  const n = font.bytes;
  for (let i = 0; i + n <= bin.length; i += n) {
    let code = 0;
    for (let k = 0; k < n; k++) code = code * 256 + bin.charCodeAt(i + k);
    let ch;
    if (font.map && font.map.has(code)) ch = font.map.get(code);
    else if (font.ucs2) ch = String.fromCharCode(code);
    else if (!font.type0) ch = String.fromCharCode(code);
    else ch = '';
    out.push({ code, ch, w: (font.widths.has(code) ? font.widths.get(code) : font.dw) / 1000 });
  }
  return out;
}

// ---------- 페이지 그리기 명령 따라가기 ----------
const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function runPage(doc, page) {
  const glyphs = [];
  const segs = [];
  const fontCache = new Map();
  const getFont = (res, name) => {
    const fonts = doc.resolve(res && res.Font) || {};
    const ref = fonts[name];
    const key = ref instanceof Ref ? 'r' + ref.num : name + Math.random();
    if (!fontCache.has(key)) fontCache.set(key, loadFont(doc, ref));
    return fontCache.get(key);
  };

  function exec(content, res, ctm0, depth) {
    if (depth > 8) return;
    const lx = new Lexer(content);
    let ctm = ctm0;
    const gstack = [];
    let ts = { font: null, size: 10, Tc: 0, Tw: 0, Th: 1, TL: 0, Ts: 0 };
    let tm = [1, 0, 0, 1, 0, 0], tlm = tm;
    let path = [], cur = null, subStart = null, curved = false;
    const ops = [];
    const showText = (bin) => {
      const f = ts.font;
      if (!f) return;
      for (const g of decodeChars(f, bin)) {
        const trm = mul([ts.size * ts.Th, 0, 0, ts.size, 0, ts.Ts], mul(tm, ctm));
        const [x, y] = [trm[4], trm[5]];
        const size = Math.hypot(trm[2], trm[3]) || ts.size;
        const tx = (g.w * ts.size + ts.Tc + (f.bytes === 1 && g.code === 32 ? ts.Tw : 0)) * ts.Th;
        const after = mul([1, 0, 0, 1, tx, 0], tm);
        const [x2] = apply(mul(after, ctm), 0, 0);
        if (g.ch) glyphs.push({ x, y, x2, size, ch: g.ch });
        tm = after;
      }
    };
    const addSeg = (a, b) => segs.push([a[0], a[1], b[0], b[1]]);
    const paint = (stroke, fill) => {
      // 직선 조각 → 테두리 후보
      for (const sp of path) {
        if (sp.curved) continue;
        const pts = sp.pts;
        if (stroke) {
          for (let i = 1; i < pts.length; i++) addSeg(pts[i - 1], pts[i]);
          if (sp.closed && pts.length > 2) addSeg(pts[pts.length - 1], pts[0]);
        }
        if (fill && pts.length >= 4) {
          const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
          const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
          const axis = pts.every((p, i) => { const q = pts[(i + 1) % pts.length]; return Math.abs(p[0] - q[0]) < 0.6 || Math.abs(p[1] - q[1]) < 0.6; });
          if (!axis) continue;
          if (h <= 3 && w > h) { const y = (Math.max(...ys) + Math.min(...ys)) / 2; addSeg([Math.min(...xs), y], [Math.max(...xs), y]); }
          else if (w <= 3 && h > w) { const x = (Math.max(...xs) + Math.min(...xs)) / 2; addSeg([x, Math.min(...ys)], [x, Math.max(...ys)]); }
        }
      }
      path = []; cur = null; subStart = null;
    };
    const sub = () => path[path.length - 1];
    for (;;) {
      const v = lx.value();
      if (v === undefined) break;
      if (!(v instanceof Op)) { ops.push(v); continue; }
      const op = v.op;
      const A = ops.splice(0);
      const n = (i) => (typeof A[i] === 'number' ? A[i] : 0);
      switch (op) {
        case 'q': gstack.push({ ctm, ts: { ...ts } }); break;
        case 'Q': { const g = gstack.pop(); if (g) { ctm = g.ctm; ts = g.ts; } break; }
        case 'cm': ctm = mul([n(0), n(1), n(2), n(3), n(4), n(5)], ctm); break;
        case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm; break;
        case 'Tf': ts.font = A[0] instanceof Name ? getFont(res, A[0].n) : null; ts.size = n(1); break;
        case 'Tc': ts.Tc = n(0); break;
        case 'Tw': ts.Tw = n(0); break;
        case 'Tz': ts.Th = n(0) / 100; break;
        case 'TL': ts.TL = n(0); break;
        case 'Ts': ts.Ts = n(0); break;
        case 'Td': tlm = mul([1, 0, 0, 1, n(0), n(1)], tlm); tm = tlm; break;
        case 'TD': ts.TL = -n(1); tlm = mul([1, 0, 0, 1, n(0), n(1)], tlm); tm = tlm; break;
        case 'Tm': tlm = [n(0), n(1), n(2), n(3), n(4), n(5)]; tm = tlm; break;
        case 'T*': tlm = mul([1, 0, 0, 1, 0, -ts.TL], tlm); tm = tlm; break;
        case 'Tj': if (A[0] instanceof Str) showText(A[0].b); break;
        case "'": tlm = mul([1, 0, 0, 1, 0, -ts.TL], tlm); tm = tlm; if (A[0] instanceof Str) showText(A[0].b); break;
        case '"': ts.Tw = n(0); ts.Tc = n(1); tlm = mul([1, 0, 0, 1, 0, -ts.TL], tlm); tm = tlm; if (A[2] instanceof Str) showText(A[2].b); break;
        case 'TJ':
          for (const x of (Array.isArray(A[0]) ? A[0] : [])) {
            if (x instanceof Str) showText(x.b);
            else if (typeof x === 'number') tm = mul([1, 0, 0, 1, -x / 1000 * ts.size * ts.Th, 0], tm);
          }
          break;
        case 'm': cur = apply(ctm, n(0), n(1)); subStart = cur; path.push({ pts: [cur], closed: false, curved: false }); break;
        case 'l': { const p = apply(ctm, n(0), n(1)); if (!sub()) path.push({ pts: [cur || p], closed: false, curved: false }); sub().pts.push(p); cur = p; break; }
        case 'c': case 'v': case 'y': { const k = op === 'c' ? 4 : 2; cur = apply(ctm, n(k), n(k + 1)); if (sub()) sub().curved = true; break; }
        case 'h': if (sub()) { sub().closed = true; cur = subStart; } break;
        case 're': {
          const x = n(0), y = n(1), w = n(2), h = n(3);
          const pts = [apply(ctm, x, y), apply(ctm, x + w, y), apply(ctm, x + w, y + h), apply(ctm, x, y + h)];
          path.push({ pts, closed: true, curved: false }); cur = pts[0]; subStart = cur; break;
        }
        case 'S': paint(true, false); break;
        case 's': if (sub()) sub().closed = true; paint(true, false); break;
        case 'f': case 'F': case 'f*': paint(false, true); break;
        case 'B': case 'B*': paint(true, true); break;
        case 'b': case 'b*': if (sub()) sub().closed = true; paint(true, true); break;
        case 'n': path = []; cur = null; break; // 자르기(W n)용 경로는 테두리가 아님
        case 'Do': {
          const xo = doc.resolve(res && res.XObject) || {};
          const x = A[0] instanceof Name ? doc.resolve(xo[A[0].n]) : null;
          if (x && x.dict && x.dict.Subtype instanceof Name && x.dict.Subtype.n === 'Form') {
            const M = doc.resolve(x.dict.Matrix) || [1, 0, 0, 1, 0, 0];
            const sres = doc.resolve(x.dict.Resources) || res;
            exec(doc.decode(x).toString('latin1'), sres, mul(M.map((z) => doc.resolve(z)), ctm), depth + 1);
          }
          break;
        }
        case 'BI': {
          const id = content.indexOf('ID', lx.p);
          const ei = id < 0 ? -1 : content.slice(id + 3).search(/\sEI(\s|$)/);
          lx.p = ei < 0 ? content.length : id + 3 + ei + 3;
          break;
        }
        default: break;
      }
    }
  }
  const box = doc.resolve(page.dict.MediaBox) || [0, 0, 595, 842];
  exec(doc.contentOf(page.dict.Contents), page.res, [1, 0, 0, 1, 0, 0], 0);
  return { glyphs, segs, height: box[3] };
}

// ---------- 칸 찾기와 순서 ----------
function mergeSegs(list) {
  // [위치, 시작, 끝] — 위치가 거의 같은 것끼리 묶은 뒤, 묶음 안에서 이어진 조각을 합침
  list.sort((a, b) => a[0] - b[0]);
  const groups = [];
  for (const s of list) {
    const g = groups[groups.length - 1];
    if (g && s[0] - g.last <= 1.2) { g.items.push(s); g.last = s[0]; } else groups.push({ last: s[0], items: [s] });
  }
  const out = [];
  for (const g of groups) {
    const pos = g.items.reduce((a, s) => a + s[0], 0) / g.items.length;
    g.items.sort((a, b) => a[1] - b[1]);
    let cur = null;
    for (const s of g.items) {
      if (cur && s[1] <= cur[2] + 1.5) cur[2] = Math.max(cur[2], s[2]);
      else { cur = [pos, s[1], s[2]]; out.push(cur); }
    }
  }
  return out.filter((s) => s[2] - s[1] >= 4);
}

const BULLET = /^([□■◎○△●•▪◆◇※☐☑▶▷➀-➉①-⑳-]|\d+[.)]\s|\(\d+\)|[가-하]\.\s)/;

function layoutPage({ glyphs, segs }) {
  const H = [], V = [];
  for (const [x1, y1, x2, y2] of segs) {
    if (Math.abs(y1 - y2) < 1) H.push([(y1 + y2) / 2, Math.min(x1, x2), Math.max(x1, x2)]);
    else if (Math.abs(x1 - x2) < 1) V.push([(x1 + x2) / 2, Math.min(y1, y2), Math.max(y1, y2)]);
  }
  const hs = mergeSegs(H), vs = mergeSegs(V);
  const tol = 1.5;
  const cells = new Map();
  for (const g of glyphs) {
    const cx = (g.x + Math.max(g.x2, g.x + g.size * 0.3)) / 2;
    const cy = g.y + g.size * 0.35;
    let L = null, R = null, T = null, B = null;
    for (const v of vs) {
      if (cy < v[1] - tol || cy > v[2] + tol) continue;
      if (v[0] <= cx && (L === null || v[0] > L)) L = v[0];
      if (v[0] >= cx && (R === null || v[0] < R)) R = v[0];
    }
    for (const h of hs) {
      if (cx < h[1] - tol || cx > h[2] + tol) continue;
      if (h[0] >= cy && (T === null || h[0] < T)) T = h[0];
      if (h[0] <= cy && (B === null || h[0] > B)) B = h[0];
    }
    let key, top, left;
    // 쪽 끝에서 잘린 행: 위나 아래 테두리 하나만 없으면 쪽 끝을 테두리로 봄
    if (L !== null && R !== null && (T === null) !== (B === null)) { if (T === null) T = 1e6; else B = -1e6; }
    if (L !== null && R !== null && T !== null && B !== null) { key = [L, T, R, B].map((z) => Math.round(z)).join(','); top = T; left = L; }
    else { key = 'free:' + Math.round(g.y / 2); top = g.y + g.size; left = 0; }
    if (!cells.has(key)) cells.set(key, { top, left, L, R, B, glyphs: [], free: key.startsWith('free') });
    const c = cells.get(key);
    if (c.free) c.left = Math.min(c.left || g.x, g.x);
    c.glyphs.push(g);
  }
  const textOf = (gl, cell) => {
    // 줄 나누기 (기준선 y)
    const lines = [];
    gl.slice().sort((a, b) => b.y - a.y || a.x - b.x).forEach((g) => {
      const ln = lines.find((l) => Math.abs(l.y - g.y) <= Math.max(1.5, g.size * 0.4));
      if (ln) ln.g.push(g); else lines.push({ y: g.y, g: [g] });
    });
    lines.sort((a, b) => b.y - a.y);
    const info = lines.map((l) => {
      l.g.sort((a, b) => a.x - b.x);
      let s = '', end = null, firstW = null;
      for (const g of l.g) {
        if (end !== null && g.x - end > g.size * 0.22 && !s.endsWith(' ') && g.ch !== ' ') { s += ' '; if (firstW === null) firstW = end - l.g[0].x; }
        if (g.ch === ' ' && firstW === null && s) firstW = (end || g.x) - l.g[0].x;
        s += g.ch;
        end = Math.max(g.x2, g.x);
      }
      const x0 = l.g[0].x;
      const cw = l.g.reduce((a, g) => a + g.size, 0) / l.g.length; // 글자 폭 대략(한글은 글자 크기와 비슷)
      return { s: s.replace(/\s+/g, ' ').trim(), x0, end, cw, firstW: firstW === null ? end - x0 : firstW };
    }).filter((l) => l.s);
    if (!info.length) return [];
    if (cell.free) return info.map((l) => l.s);
    const right = Math.max(...info.map((l) => l.end));
    const left = Math.min(...info.map((l) => l.x0));
    const narrow = (cell.R - cell.L) < 8 * info[0].cw;
    // 칸 안 줄 잇기
    //  - 글머리(□, ◎, 1.)로 시작하면 새 줄
    //  - 앞 줄 끝에 다음 줄 첫 낱말이 들어갈 자리가 있었으면 (줄을 일부러 바꾼 것) 새 줄
    //  - 아니면 자리가 모자라 넘어간 줄: 좁은 칸은 글자 단위로 넘어가니 붙이고, 넓은 칸은 띄어서 이음
    const out = [];
    info.forEach((l, i) => {
      if (!i) { out.push(l.s); return; }
      const p = info[i - 1];
      const room = right - p.end;
      // 좁은 칸은 글자 단위로 넘어가므로 "다음 글자 하나가 들어갈 자리"가 있었으면 일부러 바꾼 줄
      const forced = narrow ? room > 1.3 * l.cw : room > l.firstW + 0.6 * l.cw && room > 2 * l.cw;
      if (BULLET.test(l.s) || forced || /[.?!]$/.test(p.s) && !narrow) out.push(l.s);
      else out[out.length - 1] += (narrow ? '' : ' ') + l.s;
    });
    return out;
  };
  // 테두리 없이 잘린 쪽 끝은 그 쪽 글자의 맨 위·맨 아래로 (한 행의 칸들이 같은 높이로 맞춰지게)
  const pageTop = Math.max(...glyphs.map((g) => g.y + g.size)) + 2;
  const pageBottom = Math.min(...glyphs.map((g) => g.y)) - 2;
  return [...cells.values()]
    .map((c) => {
      if (c.top > 1e5) { c.top = pageTop; c.cutT = true; }
      if (c.B < -1e5) { c.B = pageBottom; c.cutB = true; }
      return c;
    })
    .sort((a, b) => (Math.abs(a.top - b.top) > 2 ? b.top - a.top : a.left - b.left))
    .map((c) => ({ free: c.free, cutT: !!c.cutT, cutB: !!c.cutB, T: c.top, B: c.B, L: c.L, R: c.R, lastY: Math.min(...c.glyphs.map((g) => g.y)), size: c.glyphs[0].size, lines: textOf(c.glyphs, c) }))
    .filter((c) => c.lines.length);
}

// 쪽이 바뀌며 한 줄(행)이 둘로 나뉜 표: 앞 쪽 마지막 행의 긴 글이 문장 중간에서 끊겼으면 다음 쪽 첫 행을 같은 칸에 이어 붙임
const ENDED = /([.?!)\]」』]|다|요|기|함|음|임)$/;
function joinSplitRows(prev, next) {
  const tp = prev.filter((c) => !c.free), tn = next.filter((c) => !c.free);
  if (!tp.length || !tn.length) return;
  const bottom = Math.min(...tp.map((c) => c.B));
  const top = Math.max(...tn.map((c) => c.T));
  const last = tp.filter((c) => c.B - bottom < 3);
  const first = tn.filter((c) => top - c.T < 3);
  const pairs = first.map((c) => [c, last.find((p) => Math.abs(p.L - c.L) < 3 && Math.abs(p.R - c.R) < 3)]).filter((x) => x[1]);
  if (!pairs.length) return;
  // 다음 쪽 첫 행이 표 왼쪽 끝 칸부터 시작하지 않으면, 앞 행(묶음)이 이어지는 중
  const partial = Math.min(...first.map((c) => c.L)) > Math.min(...last.map((c) => c.L)) + 3;
  // 긴 글이 문장 중간에 칸 아래까지 꽉 차서 끊긴 칸이 있으면 그 행 전체가 쪽에서 나뉜 것
  const cutText = (p) => { const t = p.lines.join(' '); return t.length >= 15 && !ENDED.test(t) && p.lastY - p.B < 1.8 * p.size; };
  const rowSplit = pairs.some(([, p]) => p.lines.length && cutText(p));
  for (const [c, p] of pairs) {
    if (!c.lines.length || !p.lines.length || BULLET.test(c.lines[0])) continue;
    const pt = p.lines.join(' '), ct = c.lines.join(' ');
    // 칸마다: 앞 쪽 칸 아래 테두리가 없음(잘림) / 행 전체가 나뉨 / 이어지는 행 묶음의 짧은 조각
    const frag = partial && ct.length <= 4 && !ENDED.test(pt);
    if (!(p.cutB || rowSplit || frag)) continue;
    const a = p.lines.pop();
    const b = c.lines.shift();
    p.lines.push((a + (/[가-힣]$/.test(a) && /^[가-힣]/.test(b) && (frag || p.R - p.L < 60) ? '' : ' ') + b).trim(), ...c.lines);
    c.lines = [];
  }
}

function readPdf(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.subarray(0, 1024).toString('latin1').indexOf('%PDF') < 0) throw new Error('PDF 파일이 아니에요.');
  const doc = new Doc(buf);
  if (doc.trailer.Encrypt) throw new Error('암호가 걸린 PDF는 읽을 수 없어요. 암호를 풀고 다시 저장하거나, 한글(.hwpx) 파일을 올려 주세요.');
  const pages = doc.pages();
  if (!pages.length) throw new Error('PDF에서 쪽을 찾지 못했어요.');
  let chars = 0;
  const laid = pages.map((p) => { const r = runPage(doc, p); chars += r.glyphs.length; return layoutPage(r); });
  for (let i = 1; i < laid.length; i++) joinSplitRows(laid[i - 1], laid[i]);
  const lines = laid.flatMap((cells) => cells.flatMap((c) => c.lines));
  if (!chars) throw new Error('이 PDF에는 글자가 없어요 (스캔한 그림 PDF). 한글(.hwpx) 파일이나 한글에서 "PDF로 저장"한 파일을 올려 주세요.');
  return lines.join('\n');
}

module.exports = { readPdf, _internal: { parseCMap, Lexer, Doc, runPage, layoutPage } };
