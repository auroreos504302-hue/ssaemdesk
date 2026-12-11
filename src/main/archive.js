// 지난 자료 보관: 새 학년도로 바꾸기 직전에 모든 자료를 통째로 보관하고, 실수했을 때 그대로 되돌립니다.
// - PC: 사용자 폴더/archives/ 에 전체 백업(JSON)
// - 구글 드라이브: 쌤데스크/지난 자료/2026학년도/ 에 전체 백업 + 사람이 바로 열어 볼 수 있는 CSV·TXT
const fs = require('fs');
const path = require('path');

const ROOT_FOLDER = '쌤데스크';
const OLD_ROOT_FOLDERS = ['교사업무도우미'];
const ARCHIVE_FOLDER = '지난 자료';
const PRIVATE_DOCS = ['students', 'records', 'assess'];

// ---------- 사람이 읽는 파일 만들기 ----------
const csvCell = (v) => {
  const s = String(v == null ? '' : v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const toCsv = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'); // 엑셀에서 한글이 안 깨지게 BOM
const dataOf = (docs, name, fallback) => (docs[name] && docs[name].data != null ? docs[name].data : fallback);
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const dayLabel = (key) => {
  const [y, m, d] = String(key).split('-').map(Number);
  if (!y) return String(key || '');
  return y + '.' + m + '.' + d + '(' + DAYS[new Date(y, m - 1, d).getDay()] + ')';
};

function readableFiles(docs, { includePrivate }) {
  const files = [];
  const students = (dataOf(docs, 'students', []) || []).slice().sort((a, b) => (Number(a.no) || 999) - (Number(b.no) || 999));
  if (includePrivate && students.length) {
    files.push({ name: '학급명단.csv', mime: 'text/csv', content: toCsv([['번호', '이름', '성별', '학생 연락처', '학부모 연락처', '주소', '특이사항']].concat(students.map((s) => [s.no, s.name, s.gender, s.phone, s.parent, s.address, s.note]))) });
  }
  const records = dataOf(docs, 'records', []) || [];
  if (includePrivate && records.length) {
    const byStudent = {};
    for (const r of records) for (const n of r.students || []) (byStudent[n] = byStudent[n] || []).push(r);
    const out = ['누가기록', ''];
    for (const n of Object.keys(byStudent).sort()) {
      out.push('■ ' + n + ' (' + byStudent[n].length + '건)');
      for (const r of byStudent[n].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
        out.push('  ' + dayLabel(r.date) + (r.time ? ' ' + r.time : '') + ' [' + r.type + '] ' + r.situation
          + (r.action ? ' / 지도: ' + r.action : '') + (r.parent ? ' / 보호자 연락: ' + r.parent : ''));
      }
      out.push('');
    }
    files.push({ name: '누가기록.txt', mime: 'text/plain', content: '﻿' + out.join('\r\n') });
  }
  const homework = dataOf(docs, 'homework', []) || [];
  if (homework.length && students.length) {
    const hws = homework.slice().sort((a, b) => String(a.due).localeCompare(String(b.due)));
    const rows = [['번호', '이름'].concat(hws.map((h) => h.title + ' (' + h.due + ')'))];
    for (const s of students) rows.push([s.no, includePrivate ? s.name : s.no + '번'].concat(hws.map((h) => (h.done && h.done[s.id] ? 'O' : 'X'))));
    files.push({ name: '숙제점검.csv', mime: 'text/csv', content: toCsv(rows) });
  }
  const assess = dataOf(docs, 'assess', null);
  if (includePrivate && assess && (assess.items || []).length && students.length) {
    const items = assess.items.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const rows = [['번호', '이름'].concat(items.map((it) => it.subject + ' ' + (it.area || '') + (it.date ? ' (' + it.date + ')' : '')))];
    for (const s of students) rows.push([s.no, s.name].concat(items.map((it) => (it.results && it.results[s.id]) || '')));
    files.push({ name: '평가결과.csv', mime: 'text/csv', content: toCsv(rows) });
    const neis = assess.neis || {};
    const out = ['교과학습발달상황 (나이스 문장)', ''];
    for (const subj of Object.keys(neis)) {
      out.push('■ ' + subj);
      for (const s of students) { const n = neis[subj][s.id]; if (n && n.text) out.push('  ' + s.no + ' ' + s.name + ': ' + n.text); }
      out.push('');
    }
    if (out.length > 2) files.push({ name: '평가_나이스문장.txt', mime: 'text/plain', content: '\ufeff' + out.join('\r\n') });
  }
  const events = (dataOf(docs, 'events', []) || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (events.length) {
    files.push({ name: '일정.csv', mime: 'text/csv', content: toCsv([['날짜', '업무명', '장소', '업무 관련자', '내용', '완료']].concat(events.map((e) => [e.date, e.title, e.place, e.people, e.detail, e.done ? 'O' : '']))) });
  }
  const school = (dataOf(docs, 'school', []) || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (school.length) {
    files.push({ name: '학사일정.csv', mime: 'text/csv', content: toCsv([['시작', '끝', '이름', '종류']].concat(school.map((s) => [s.date, s.end || '', s.title, s.type]))) });
  }
  const tt = dataOf(docs, 'timetable', null);
  if (tt && tt.cells && Object.keys(tt.cells).length) {
    const rows = [['교시', '월', '화', '수', '목', '금']];
    for (let p = 0; p < (tt.periods || 6); p++) rows.push([p + 1].concat([0, 1, 2, 3, 4].map((d) => tt.cells[p + '-' + d] || '')));
    files.push({ name: '시간표.csv', mime: 'text/csv', content: toCsv(rows) });
  }
  // 패들렛 보드 (업무 메모, 수업자료) → 텍스트
  const boardText = (bd, fallback) => {
    const out = [bd.title || fallback, ''];
    const line = (p) => '  - ' + (p.pinned ? '📌 ' : '') + p.title
      + (p.locked ? ' (잠금 메모: 프로그램에서 비밀번호로 열기)' : p.body ? ': ' + String(p.body).replace(/\n/g, ' / ') : '')
      + (p.links && p.links.length ? '  [' + p.links.map((l) => l.name + ' ' + l.url).join(', ') + ']' : '');
    for (const c of bd.columns || []) {
      out.push('■ ' + c.name);
      for (const p of bd.posts.filter((x) => x.col === c.id)) out.push(line(p));
      out.push('');
    }
    return '\ufeff' + out.join('\r\n');
  };
  const memo = dataOf(docs, 'memo', null);
  if (memo && memo.posts && memo.posts.length) files.push({ name: '업무메모.txt', mime: 'text/plain', content: boardText(memo, '업무 메모') });
  const plans = dataOf(docs, 'plans', null);
  if (plans && plans.posts && plans.posts.length) files.push({ name: '수업자료.txt', mime: 'text/plain', content: boardText(plans, '수업자료') });
  return files;
}

function createArchive({ store, dir, drive, isLoggedIn }) {
  fs.mkdirSync(dir, { recursive: true });
  const indexPath = path.join(dir, 'index.json');
  let index = [];
  try { index = JSON.parse(fs.readFileSync(indexPath, 'utf8')); } catch (e) { index = []; }
  const saveIndex = () => fs.writeFileSync(indexPath, JSON.stringify(index, null, 2), 'utf8');

  // 지금 PC에 있는 모든 자료를 통째로 보관
  function create({ schoolYear, reason }) {
    const docs = {};
    for (const name of store.listNames()) docs[name] = store.loadDoc(name);
    const id = new Date().toISOString().replace(/[:.]/g, '-');
    const bundle = { app: 'teacher-desk', id, createdAt: new Date().toISOString(), schoolYear, reason, docs };
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(bundle), 'utf8');
    const item = { id, createdAt: bundle.createdAt, schoolYear, reason, names: Object.keys(docs), drive: null };
    index.unshift(item);
    saveIndex();
    return item;
  }

  function load(id) {
    return JSON.parse(fs.readFileSync(path.join(dir, id.replace(/[^\w-]/g, '') + '.json'), 'utf8'));
  }

  // 보관본 그대로 되돌리기. 저장 시각을 지금으로 바꿔서, 드라이브 동기화에서도 이 내용이 이기게 함
  function restore(id) {
    const bundle = load(id);
    const now = new Date().toISOString();
    const changed = [];
    const names = new Set([...store.listNames(), ...Object.keys(bundle.docs)]);
    for (const name of names) {
      const doc = bundle.docs[name];
      store.writeDoc(name, doc ? { ...doc, savedAt: now } : { version: 1, savedAt: now, data: null });
      changed.push(name);
    }
    return { changed, schoolYear: bundle.schoolYear };
  }

  // 구글 드라이브 "지난 자료/2026학년도" 폴더에 올리기
  async function upload(id, { includePrivate }) {
    if (!isLoggedIn()) return { skipped: true, reason: '구글에 로그인되어 있지 않아 PC에만 보관했어요.' };
    const item = index.find((x) => x.id === id);
    const bundle = load(id);
    const root = await drive.ensureFolder(ROOT_FOLDER, OLD_ROOT_FOLDERS);
    const arch = await drive.ensureChildFolder(root, ARCHIVE_FOLDER);
    const yearFolder = await drive.ensureChildFolder(arch, bundle.schoolYear + '학년도');
    const stamp = bundle.createdAt.slice(0, 10);
    const full = { ...bundle, docs: { ...bundle.docs } };
    if (!includePrivate) for (const n of PRIVATE_DOCS) delete full.docs[n];
    const sub = await drive.ensureChildFolder(yearFolder, stamp + ' 보관');
    await drive.createFile(sub, '전체백업(프로그램 복원용).json', JSON.stringify(full));
    for (const f of readableFiles(bundle.docs, { includePrivate })) await drive.createFile(sub, f.name, f.content, f.mime);
    const link = 'https://drive.google.com/drive/folders/' + yearFolder;
    if (item) { item.drive = { link, at: new Date().toISOString(), includePrivate }; saveIndex(); }
    return { ok: true, link };
  }

  // 지난번에 로그인이 안 돼서 못 올린 보관본 다시 올리기
  async function uploadPending(includePrivate) {
    if (!isLoggedIn()) return 0;
    let n = 0;
    for (const item of index.filter((x) => !x.drive && x.wantDrive)) {
      try { await upload(item.id, { includePrivate: item.includePrivate ?? includePrivate }); n++; } catch (e) { /* 다음에 다시 */ }
    }
    return n;
  }

  function markWantDrive(id, includePrivate) {
    const item = index.find((x) => x.id === id);
    if (item) { item.wantDrive = true; item.includePrivate = includePrivate; saveIndex(); }
  }

  return { create, restore, upload, uploadPending, markWantDrive, list: () => index.slice() };
}

module.exports = { createArchive, readableFiles, toCsv };
