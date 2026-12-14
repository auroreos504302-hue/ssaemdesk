// 자동 업데이트 (설치 파일로 깐 쌤데스크만)
// - 켜자마자, 그다음 30분마다, 창으로 돌아올 때(10분에 한 번까지) 새 버전 확인
// - 새 버전은 바로 받아 둠
//   · 켠 지 얼마 안 됐으면(아직 작업 전) 받자마자 설치하고 다시 켬
//   · 쓰는 중이면 "업데이트" 버튼·알림으로 안내하고, 안 눌러도 끌 때 설치
// - 시작.bat(개발 모드)으로 실행할 때는 동작하지 않음
'use strict';

function createUpdater({ app, send, loadUpdater, configured = true, log = () => {}, now = () => Date.now(), autoRestartMs = 120000, canAutoRestart = () => true }) {
  let updater = null;
  const startedAt = now();
  let lastCheck = 0;
  const state = { supported: false, status: 'idle', version: null, current: app.getVersion ? app.getVersion() : null, percent: 0, error: '', checkedAt: null, reason: '' };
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
    updater.on('checking-for-update', () => set({ status: state.status === 'ready' ? 'ready' : 'checking', error: '' }));
    updater.on('update-not-available', () => set({ status: 'latest', checkedAt: new Date(now()).toISOString() }));
    updater.on('update-available', (info) => set({ status: 'downloading', version: info && info.version, percent: 0, checkedAt: new Date(now()).toISOString() }));
    updater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round((p && p.percent) || 0) }));
    updater.on('update-downloaded', (info) => {
      set({ status: 'ready', version: (info && info.version) || state.version, percent: 100 });
      // 켠 지 얼마 안 됐으면 바로 설치하고 다시 켬 (쓰던 내용이 없을 때)
      if (now() - startedAt < autoRestartMs && canAutoRestart()) { set({ status: 'installing' }); setTimeout(() => updater.quitAndInstall(true, true), 1500); }
    });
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
    if (state.status === 'downloading' || state.status === 'installing') return { ...state };
    lastCheck = now();
    try { await updater.checkForUpdates(); } catch (e) { set({ status: 'error', error: friendly(e) }); }
    return { ...state };
  }

  // 창으로 돌아올 때: 10분에 한 번까지만
  function checkSoon(minGap = 10 * 60 * 1000) {
    if (now() - lastCheck >= minGap) check();
  }

  function install() {
    if (!state.supported || state.status !== 'ready') return false;
    set({ status: 'installing' });
    setImmediate(() => updater.quitAndInstall(true, true));
    return true;
  }

  // 켜자마자, 그다음 30분마다
  function schedule(firstDelay = 3000, every = 30 * 60 * 1000) {
    if (!state.supported) return;
    setTimeout(check, firstDelay);
    setInterval(check, every);
  }

  return { init, check, checkSoon, install, schedule, status: () => ({ ...state }) };
}

// 받을 곳(GitHub 아이디)이 정해져 있는지
// - 설치 버전: 설치 파일 만들 때 생기는 resources/app-update.yml을 봄
//   (설치된 프로그램의 package.json에는 build 설정이 빠져 있어서 거기서 찾으면 안 됨)
// - 시작.bat(개발 모드): package.json의 build.publish
function updateSourceSet({ packaged, resourcesPath, devPublish, readFile = (f) => require('fs').readFileSync(f, 'utf8') }) {
  try {
    const text = packaged ? readFile(require('path').join(resourcesPath, 'app-update.yml')) : JSON.stringify(devPublish || '');
    return /owner/.test(text) && !/YOUR-GITHUB-ID/.test(text);
  } catch (e) { return false; }
}

module.exports = { createUpdater, updateSourceSet };
