// PC 안의 데이터와 구글 드라이브 '쌤데스크' 폴더(예전 이름 '교사업무도우미')를 맞춰 주는 동기화
//
// 규칙
// - 데이터 종류(일정, 업무, 시간표…)마다 파일 하나씩 따로 맞춥니다.
// - 한쪽만 바뀌었으면 바뀐 쪽을 따릅니다.
// - 양쪽이 모두 바뀌었으면 더 나중에 저장된 쪽을 남깁니다.
// - 인터넷이 끊겨 있으면 PC에만 저장해 두었다가 다음 동기화 때 올립니다.
const fs = require('fs');

const FOLDER_NAME = '쌤데스크';
const OLD_FOLDER_NAMES = ['교사업무도우미'];

function createSync({ store, drive, statePath, canSync, isExcluded, notify }) {
  let state = { folderId: null, files: {} };
  try { state = { folderId: null, files: {}, ...JSON.parse(fs.readFileSync(statePath, 'utf8')) }; } catch (e) { /* 처음 */ }

  let running = null;
  let again = false;
  let timer = null;
  const info = { lastSync: state.lastSync || null, lastError: null, syncing: false };

  function persist() {
    state.lastSync = info.lastSync;
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
  }

  async function folderId() {
    if (!state.folderId) {
      state.folderId = await drive.ensureFolder(FOLDER_NAME, OLD_FOLDER_NAMES);
      persist();
    }
    return state.folderId;
  }

  async function syncOnce() {
    let fid = await folderId();
    let remote;
    try {
      remote = await drive.listFiles(fid);
    } catch (e) {
      // 폴더가 지워졌을 수 있음 → 다시 만들기
      state.folderId = null;
      state.files = {};
      fid = await folderId();
      remote = await drive.listFiles(fid);
    }
    const remoteMap = new Map();
    for (const f of remote) {
      if (!f.name.endsWith('.json')) continue;
      const name = f.name.slice(0, -5);
      if (!store.NAME_RE.test(name)) continue;
      // 같은 이름이 여러 개면 가장 최근 것 사용
      const prev = remoteMap.get(name);
      if (!prev || prev.modifiedTime < f.modifiedTime) remoteMap.set(name, f);
    }

    const names = new Set([...store.listNames(), ...remoteMap.keys()]);
    const changed = [];

    for (const name of names) {
      if (isExcluded(name)) continue;
      const local = store.loadDoc(name);
      const rf = remoteMap.get(name);
      const rec = state.files[name];

      const remoteChanged = !!rf && (!rec || rec.id !== rf.id || rec.remoteModified !== rf.modifiedTime);
      const localChanged = !!local && (!rec || rec.savedAt !== local.savedAt);

      if (remoteChanged) {
        let remoteDoc = null;
        try { remoteDoc = JSON.parse(await drive.download(rf.id)); } catch (e) { remoteDoc = null; }
        const rt = remoteDoc ? Date.parse(remoteDoc.savedAt) || 0 : -1;
        const lt = local ? Date.parse(local.savedAt) || 0 : -1;

        if (remoteDoc && (!localChanged || rt >= lt)) {
          // 드라이브 쪽을 따름
          if (!local || local.savedAt !== remoteDoc.savedAt) {
            store.writeDoc(name, remoteDoc);
            changed.push(name);
          }
          state.files[name] = { id: rf.id, remoteModified: rf.modifiedTime, savedAt: remoteDoc.savedAt };
        } else if (local) {
          // PC 쪽이 더 최근 → 올림
          const up = await drive.updateFile(rf.id, JSON.stringify(local));
          state.files[name] = { id: rf.id, remoteModified: up.modifiedTime, savedAt: local.savedAt };
        }
      } else if (local && (localChanged || !rf)) {
        const up = rf
          ? await drive.updateFile(rf.id, JSON.stringify(local))
          : await drive.createFile(await folderId(), name + '.json', JSON.stringify(local));
        state.files[name] = { id: up.id || rf.id, remoteModified: up.modifiedTime, savedAt: local.savedAt };
      }
      persist();
    }

    info.lastSync = new Date().toISOString();
    info.lastError = null;
    persist();
    if (changed.length) notify(changed);
    return changed;
  }

  // 지금 바로 동기화 (이미 하는 중이면 끝난 뒤 한 번 더)
  async function run() {
    if (!canSync()) return [];
    if (running) {
      again = true;
      return running;
    }
    info.syncing = true;
    running = (async () => {
      try {
        let changed = await syncOnce();
        while (again) {
          again = false;
          changed = changed.concat(await syncOnce());
        }
        return changed;
      } catch (e) {
        info.lastError = e.message;
        return [];
      } finally {
        running = null;
        info.syncing = false;
      }
    })();
    return running;
  }

  // 저장할 때마다 바로 올리지 않고 3초 모았다가 한 번에
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(run, 3000);
  }

  function reset() {
    state = { folderId: null, files: {} };
    info.lastSync = null;
    info.lastError = null;
    persist();
  }

  return { run, schedule, reset, info: () => ({ ...info }) };
}

module.exports = { createSync, FOLDER_NAME };
