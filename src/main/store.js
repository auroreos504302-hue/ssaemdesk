// 데이터 저장소: 프로그램 파일과 분리된 사용자 폴더에 JSON으로 저장합니다.
// 이 폴더는 "PC 안의 사본" 역할을 하고, sync.js가 구글 드라이브와 맞춰 줍니다.
// 그래서 인터넷이 끊겨도 프로그램은 그대로 쓸 수 있습니다.
const fs = require('fs');
const path = require('path');

// 데이터 형식이 바뀔 때마다 숫자를 올리고 migrate()에 변환 코드를 추가합니다.
const SCHEMA_VERSION = 1;
const NAME_RE = /^[a-z0-9-]+$/;

let dataDir = null;
let onSavedHook = null;

function init(dirPath) {
  dataDir = dirPath;
  fs.mkdirSync(dataDir, { recursive: true });
}

function fileOf(name) {
  if (!NAME_RE.test(name)) throw new Error('잘못된 데이터 이름: ' + name);
  return path.join(dataDir, name + '.json');
}

function migrate(name, doc) {
  // 예) if (doc.version < 2) { ...예전 형식을 새 형식으로 변환...; doc.version = 2; }
  return doc;
}

function writeAtomic(file, text) {
  // 임시 파일에 먼저 쓰고 바꿔치기 → 저장 중 꺼져도 파일이 깨지지 않음
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

// 저장 형식 전체 { version, savedAt, data } 읽기
function loadDoc(name) {
  const file = fileOf(name);
  if (!fs.existsSync(file)) return null;
  try {
    return migrate(name, JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (err) {
    // 파일이 깨졌으면 백업해 두고 없는 것으로 처리
    fs.copyFileSync(file, file + '.broken-' + Date.now());
    fs.unlinkSync(file);
    return null;
  }
}

// 드라이브에서 받아온 문서를 그대로 쓰기 (동기화 전용)
function writeDoc(name, doc) {
  writeAtomic(fileOf(name), JSON.stringify(doc, null, 2));
}

function load(name) {
  const doc = loadDoc(name);
  return doc ? doc.data : null;
}

function save(name, data) {
  const doc = { version: SCHEMA_VERSION, savedAt: new Date().toISOString(), data };
  writeDoc(name, doc);
  if (onSavedHook) onSavedHook(name);
  return true;
}

function listNames() {
  return fs.readdirSync(dataDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
    .filter((n) => NAME_RE.test(n));
}

function onSaved(fn) {
  onSavedHook = fn;
}

function folder() {
  return dataDir;
}

module.exports = { init, load, save, loadDoc, writeDoc, listNames, onSaved, folder, NAME_RE };
