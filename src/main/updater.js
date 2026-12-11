// 자동 업데이트 (설치 파일로 깐 쌤데스크만)
// - GitHub Releases에 새 버전이 올라오면 켤 때·6시간마다 확인 → 몰래 받아 두고 → 프로그램을 끌 때 설치
// - "지금 다시 시작"을 누르면 바로 설치
// - 시작.bat(개발 모드)으로 실행할 때는 동작하지 않음
'use strict';

function createUpdater({ app, send, loadUpdater, configured = true, log = () => {} }) {
  let updater = null;
  const state = { supported: false, status: 'idle', version: null, percent: 0, error: '', checkedAt: null, reason: '' };
  const emit = () => { try { send({ ...state }); } catch (e) { /* 창이 없을 때 */ } };
  const set = (patch) => { Object.assign(state, patch); emit(); };

  function init() {
    if (!app.isPackaged) { state.reason = 'dev'; return state; }
    if (!configured) { state.reason = 'notset'; return state; }
    try { updater = loadUpdater(); } catch (e) { state.reason = 'missing'; log('electron-updater 없음: ' + e.message); return state; }
    if (!updater) { state.reason = 'missing'; return state; }
    state.supported = true;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.on('checking-for-update', () => set({ status: 'checking', error: '' }));
    updater.on('update-not-available', () => set({ status: 'latest', checkedAt: new Date().toISOString() }));
    updater.on('update-available', (info) => set({ status: 'downloading', version: info && info.version, percent: 0, checkedAt: new Date().toISOString() }));
    updater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round((p && p.percent) || 0) }));
    updater.on('update-downloaded', (info) => set({ status: 'ready', version: (info && info.version) || state.version, percent: 100 }));
    updater.on('error', (e) => set({ status: 'error', error: friendly(e) }));
    return state;
  }

  function friendly(e) {
    const m = String((e && e.message) || e || '');
    if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|net::|EAI_AGAIN/i.test(m)) return '인터넷에 연결되지 않아 업데이트를 확인하지 못했어요.';
    if (/404|latest\.yml/i.test(m)) return '업데이트 정보를 찾지 못했어요. (배포한 곳에 새 버전이 아직 없어요)';
    return '업데이트 중 문제가 생겼어요: ' + m.slice(0, 120);
  }

  async function check() {
    if (!state.supported) return { ...state };
    try { await updater.checkForUpdates(); } catch (e) { set({ status: 'error', error: friendly(e) }); }
    return { ...state };
  }

  function install() {
    if (!state.supported || state.status !== 'ready') return false;
    setImmediate(() => updater.quitAndInstall(false, true));
    return true;
  }

  // 켠 뒤 잠깐 있다가, 그다음엔 6시간마다
  function schedule(firstDelay = 15000, every = 6 * 3600 * 1000) {
    if (!state.supported) return;
    setTimeout(check, firstDelay);
    setInterval(check, every);
  }

  return { init, check, install, schedule, status: () => ({ ...state }) };
}

module.exports = { createUpdater };
