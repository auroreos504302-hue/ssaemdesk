// 표 파일 읽기: 엑셀(.xlsx), 워드(.docx), CSV/텍스트 → 2차원 배열(행 × 칸)
// 추가 프로그램 없이 직접 읽습니다. (.xlsx와 .docx는 안쪽이 zip + XML 파일)
const zlib = require('zlib');

// ---------- zip ----------
function openZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('파일이 손상되었거나 엑셀/워드 파일이 아니에요.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    entries.set(buf.toString('utf8', p + 46, p + 46 + nameLen), { method, csize, localOff });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    has: (name) => entries.has(name),
    names: () => [...entries.keys()],
    text(name) {
      const e = entries.get(name);
      if (!e) return null;
      const lh = e.localOff;
      const start = lh + 30 + buf.readUInt16LE(lh + 26) + buf.readUInt16LE(lh + 28);
      const data = buf.subarray(start, start + e.csize);
      return (e.method === 0 ? data : zlib.inflateRawSync(data)).toString('utf8');
    },
  };
}

function decodeXml(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

const attr = (tag, name) => {
  const m = tag.match(new RegExp('\\b' + name + '="([^"]*)"'));
  return m ? m[1] : null;
};

// ---------- 엑셀 ----------
function colIndex(ref) {
  const letters = (ref.match(/^[A-Z]+/) || ['A'])[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function readXlsx(buf) {
  const zip = openZip(buf);
  // 첫 번째 시트 찾기
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = zip.text('xl/workbook.xml');
  const rels = zip.text('xl/_rels/workbook.xml.rels');
  if (wb && rels) {
    const firstSheet = (wb.match(/<sheet\b[^>]*>/) || [])[0];
    const rid = firstSheet && (attr(firstSheet, 'r:id') || attr(firstSheet, 'id'));
    const rel = rid && [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => attr(r, 'Id') === rid);
    const target = rel && attr(rel, 'Target');
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  }
  if (!zip.has(sheetPath)) sheetPath = zip.names().find((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n));
  if (!sheetPath) throw new Error('엑셀 파일에서 시트를 찾지 못했어요.');

  const shared = [];
  const sst = zip.text('xl/sharedStrings.xml');
  if (sst) {
    for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      const body = m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
      shared.push([...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => decodeXml(t[1])).join(''));
    }
  }

  const rows = [];
  const xml = zip.text(sheetPath);
  for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const r = Number(attr(rm[1], 'r')) - 1;
    const row = [];
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = cm[1];
      const inner = cm[2] || '';
      const ref = attr(a, 'r');
      const type = attr(a, 't');
      let v = '';
      if (type === 'inlineStr') v = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => decodeXml(t[1])).join('');
      else {
        const vm = inner.match(/<v>([\s\S]*?)<\/v>/);
        v = vm ? decodeXml(vm[1]) : '';
        if (type === 's') v = shared[Number(v)] || '';
      }
      row[ref ? colIndex(ref) : row.length] = v;
    }
    rows[Number.isFinite(r) && r >= 0 ? r : rows.length] = row;
  }
  return rows.filter(Boolean).map((r) => Array.from(r, (x) => (x == null ? '' : String(x).trim())));
}

// ---------- 워드 ----------
// 문단마다 글자(<w:t>)만 모아서 줄바꿈으로 이어 붙임
function docxText(xml) {
  return xml.split(/<\/w:p>/)
    .map((p) => [...p.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\/>/g)].map((m) => (m[1] !== undefined ? m[1] : ' ')).join(''))
    .join('\n');
}

function readDocx(buf) {
  const zip = openZip(buf);
  const xml = zip.text('word/document.xml');
  if (!xml) throw new Error('워드 파일 내용을 찾지 못했어요.');
  const tables = [...xml.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>/g)].map((m) =>
    [...m[1].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].map((tr) =>
      [...tr[1].matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((tc) =>
        decodeXml(docxText(tc[1])).replace(/\s*\n\s*/g, ' ').trim())));
  if (tables.length) return tables.sort((a, b) => b.length - a.length)[0];
  // 표가 없으면 줄 단위로 (탭이나 쉼표로 나눔)
  return decodeXml(docxText(xml)).split('\n').map((l) => l.trim()).filter(Boolean).map(splitLine);
}

// ---------- CSV/텍스트 ----------
function splitLine(line) {
  if (line.includes('\t')) return line.split('\t').map((x) => x.trim());
  if (line.includes(',')) return parseCsv(line)[0];
  return line.split(/\s{2,}/).map((x) => x.trim());
}

function parseCsv(text) {
  const delim = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some((c) => c));
}

function decodeText(buf) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
  const utf = buf.toString('utf8');
  if (!utf.includes('�')) return utf;
  // 한국어 엑셀이 저장한 CSV는 보통 EUC-KR(CP949)
  try { return new TextDecoder('euc-kr').decode(buf); } catch (e) { return utf; }
}

// 한글 hwpx(안쪽이 zip + XML): 문단 글자를 줄 단위로
function readHwpx(buf) {
  const zip = openZip(buf);
  const sections = zip.names().filter((n) => /^Contents\/section\d+\.xml$/i.test(n)).sort();
  if (!sections.length) throw new Error('한글(hwpx) 파일 내용을 찾지 못했어요.');
  const lines = [];
  for (const name of sections) {
    const xml = zip.text(name);
    // 표 칸은 탭으로, 문단은 줄로
    for (const para of xml.split(/<\/hp:p>/)) {
      const t = [...para.matchAll(/<hp:t\b[^>]*>([\s\S]*?)<\/hp:t>/g)].map((m) => decodeXml(m[1].replace(/<[^>]+>/g, ''))).join('');
      if (t.trim()) lines.push(t.trim());
    }
  }
  return lines;
}

// 어떤 파일이든 글자로 (학사일정처럼 제미나이에게 읽힐 때)
function readText(fileName, buf) {
  const ext = (fileName.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  if (ext === '.hwpx') return readHwpx(buf).join('\n');
  if (ext === '.pdf') return require('./pdf').readPdf(buf);
  if (ext === '.hwp') throw new Error('한글(.hwp) 파일은 바로 읽을 수 없어요. 한글에서 "다른 이름으로 저장"으로 .hwpx나 PDF로 저장해서 올려 주세요.');
  if (ext === '.txt') return decodeText(buf);
  return readTable(fileName, buf).map((r) => r.join('\t')).join('\n');
}

function readTable(fileName, buf) {
  const ext = (fileName.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  let rows;
  if (ext === '.xlsx' || ext === '.xlsm') rows = readXlsx(buf);
  else if (ext === '.docx') rows = readDocx(buf);
  else if (ext === '.csv' || ext === '.txt' || ext === '.tsv') rows = parseCsv(decodeText(buf));
  else if (ext === '.xls' || ext === '.doc' || ext === '.hwp' || ext === '.hwpx') {
    throw new Error(ext + ' 파일은 바로 읽을 수 없어요. 엑셀에서 "다른 이름으로 저장 → Excel 통합 문서(.xlsx)"로 저장해서 올려 주세요.'
      + (ext.startsWith('.hwp') ? ' (한글 파일은 표를 엑셀에 복사해 붙여넣은 뒤 저장하면 돼요.)' : ''));
  } else throw new Error('엑셀(.xlsx), 워드(.docx), CSV 파일을 올려 주세요.');
  rows = rows.filter((r) => r.some((c) => String(c).trim()));
  if (!rows.length) throw new Error('파일에서 표 내용을 찾지 못했어요.');
  return rows;
}

module.exports = { readTable, readText, parseCsv };
