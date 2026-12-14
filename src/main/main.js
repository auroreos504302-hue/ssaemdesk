// 메인 프로세스: 창을 만들고, 데이터 저장·동기화·자동 실행 같은 PC 기능을 담당합니다.
const { app, BrowserWindow, ipcMain, shell, safeStorage, net, dialog, nativeImage, Tray, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const { createGoogle } = require('./google');
const { createSync } = require('./sync');
const { createPhotos } = require('./photos');
const { createPhoneLink } = require('./phonelink');
const { createGPhotos, ENABLE_URL: PHOTOS_ENABLE_URL } = require('./gphotos');
const { createClassroom } = require('./classroom');
const { createSheets } = require('./sheets');
const { createArchive } = require('./archive');
const { readTable, readText } = require('./importer');
const { createHolidays } = require('./holidays');
const { fetchFavicon } = require('./favicon');
const { createGemini } = require('./gemini');
const { createUpdater, updateSourceSet } = require('./updater');
const { createFeedback } = require('./feedback');
const { createTrayManager } = require('./tray');

// 이름을 "교사 업무 도우미" → "쌤데스크"로 바꿨어요. 예전 자료 폴더가 있으면 그대로 써요(자료 유지).
const LEGACY_NAME = '교사 업무 도우미';
try {
  const legacy = path.join(app.getPath('appData'), LEGACY_NAME);
  if (fs.existsSync(path.join(legacy, 'data'))) app.setPath('userData', legacy);
} catch (e) { /* 기본 폴더 사용 */ }

// 시작할 때 난 오류를 창으로 보여 주기 (아무 창도 안 뜨고 멈추는 일 방지)
function showFatal(where, err) {
  const msg = (err && (err.stack || err.message)) || String(err);
  console.error('[Teacher Desk] ERROR: ' + msg);
  try { dialog.showErrorBox('쌤데스크 - 오류', where + '\n\n' + msg + '\n\n이 창을 캡처해서 보내 주세요.'); } catch (e) { /* 창을 못 띄우면 검은 창에만 표시 */ }
}
process.on('uncaughtException', (e) => showFatal('예상하지 못한 오류', e));
process.on('unhandledRejection', (e) => showFatal('처리되지 않은 오류', e));

// 프로그램이 두 번 실행되지 않도록 막기
if (!app.requestSingleInstanceLock()) {
  console.log('[Teacher Desk] Already running - bringing the existing window to front.');
  app.quit();
}
console.log('[Teacher Desk] Starting...');

// 드라이브에 올리지 않고 이 PC에만 둘 수 있는 개인정보 데이터
const PRIVATE_DATA = ['students', 'records', 'assess'];

let win = null;
let trayMgr = null; // 트레이·창 닫기 동작

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 1100,
    minHeight: 700,
    title: '쌤데스크',
    show: false,
    icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // 바로가기 링크는 프로그램 안이 아니라 평소 쓰는 인터넷 브라우저로 열기
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    // 윈도우 시작 때 자동으로 켜졌고 "숨긴 채로 켜기"를 골랐으면 트레이에만
    if (trayMgr && trayMgr.startedHidden(process.argv)) { trayMgr.ensureTray(); return; }
    win.show(); win.focus();
  });
  win.center();
}

app.on('second-instance', () => {
  if (trayMgr) { trayMgr.show(); return; }
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
});

app.whenReady().then(() => {
  try {
    startApp();
  } catch (e) {
    showFatal('시작 중 오류', e);
  }
});

function startApp() {
  const userData = app.getPath('userData');
  console.log('[Teacher Desk] Data folder: ' + userData);
  store.init(path.join(userData, 'data'));

  // 프로그램 설정 (이 PC 전용, 드라이브에 올리지 않음)
  const configPath = path.join(userData, 'app-config.json');
  let config = { privateLocalOnly: true };
  try { config = { ...config, ...JSON.parse(fs.readFileSync(configPath, 'utf8')) }; } catch (e) { /* 처음 */ }
  const saveConfig = () => fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');

  const google = createGoogle({
    configPath: path.join(userData, 'google-auth.json'),
    openExternal: (url) => shell.openExternal(url),
    safeStorage,
    fetch: (url, opts) => net.fetch(url, opts), // 학교 프록시 설정을 따르는 크롬 네트워크 사용
  });

  const sync = createSync({
    store,
    drive: google,
    statePath: path.join(userData, 'sync-state.json'),
    canSync: () => google.isLoggedIn(),
    isExcluded: (name) => config.privateLocalOnly && PRIVATE_DATA.includes(name),
    notify: (names) => { if (win) win.webContents.send('data:changed', names); },
  });
  store.onSaved(() => sync.schedule());

  const gphotos = createGPhotos({
    accessToken: () => google.accessToken(),
    fetch: (url, opts) => net.fetch(url, opts),
    openExternal: (url) => shell.openExternal(url),
  });
  const classroom = createClassroom({
    accessToken: () => google.accessToken(),
    fetch: (url, opts) => net.fetch(url, opts),
  });
  const sheets = createSheets({
    accessToken: () => google.accessToken(),
    fetch: (url, opts) => net.fetch(url, opts),
  });
  const photos = createPhotos({
    statePath: path.join(userData, 'photos-state.json'),
    defaultSaveDir: fs.existsSync(path.join(app.getPath('pictures'), '교사업무도우미')) ? path.join(app.getPath('pictures'), '교사업무도우미') : path.join(app.getPath('pictures'), '쌤데스크'),
  });
  // 휴대폰 → 와이파이 → PC (받을 때마다 화면에 알림)
  const phone = createPhoneLink({
    getSaveDir: () => photos.saveDir(),
    onReceived: (f) => { if (win) win.webContents.send('photos:received', f); },
  });
  app.on('before-quit', () => phone.stop());


  const fullStatus = () => ({ ...google.status(), ...sync.info(), privateLocalOnly: config.privateLocalOnly });

  // 데이터 읽기/쓰기 (화면 쪽에서 window.api.load / save 로 호출)
  ipcMain.handle('data:load', (_e, name) => store.load(name));
  ipcMain.handle('data:save', (_e, name, value) => store.save(name, value));
  ipcMain.handle('data:folder', () => store.folder());

  // 구글 드라이브
  ipcMain.handle('google:status', () => fullStatus());
  ipcMain.handle('google:setClient', (_e, id, secret) => { google.setClient(id, secret); sync.reset(); return fullStatus(); });
  ipcMain.handle('google:login', async (_e, opts) => {
    await google.login(opts || {});
    sync.reset();
    await sync.run();
    return fullStatus();
  });
  ipcMain.handle('google:logout', () => { google.logout(); sync.reset(); return fullStatus(); });

  // 사진 가져오기
  ipcMain.handle('photos:info', () => ({
    saveDir: photos.saveDir(),
    loggedIn: google.isLoggedIn(),
    photosReady: google.status().photosReady,
    email: google.status().email,
    enableUrl: PHOTOS_ENABLE_URL,
    phone: phone.status(),
  }));
  ipcMain.handle('photos:phoneStart', () => phone.start());
  ipcMain.handle('photos:phoneStop', () => phone.stop());
  ipcMain.handle('photos:pickPhotos', async () => {
    const send = (st) => { if (win) win.webContents.send('photos:pickStatus', st); };
    const r = await gphotos.pick({ onStatus: send });
    if (r.cancelled || !r.items.length) {
      if (r.sessionId) gphotos.cleanup(r.sessionId);
      return { done: [], failed: [], saveDir: photos.saveDir(), cancelled: true };
    }
    send({ stage: 'downloading', n: 0, total: r.items.length });
    const docs = r.items.map((it) => ({ name: gphotos.fileName(it), fetch: () => gphotos.download(it) }));
    const out = await photos.downloadPicked(docs, (n, total) => send({ stage: 'downloading', n, total }));
    gphotos.cleanup(r.sessionId);
    return out;
  });
  ipcMain.handle('photos:cancelPick', () => gphotos.cancel());
  // 구글 시트 (읽기만)
  ipcMain.handle('sheets:info', async () => {
    const out = { ready: google.status().sheetsReady, loggedIn: google.isLoggedIn(), enableUrl: sheets.ENABLE_URL };
    if (out.loggedIn && !out.ready) { try { await google.grantedScopes(); out.ready = google.status().sheetsReady; } catch (e) { /* 인터넷 안 됨 */ } }
    return out;
  });
  ipcMain.handle('sheets:read', async (_e, url) => {
    const r = await sheets.read(url);
    google.setSheetsOk(true); // 실제로 읽혔으면 권한 있음
    return r;
  });
  // 구글 클래스룸 (읽기만)
  // 클래스룸을 실제로 읽어 봐서 되는지 확인 (권한 이름 대신 결과로 판단)
  async function classroomProbe() {
    const out = { courses: null, work: null, apiError: '', workError: '' };
    let list = [];
    try { list = await classroom.courses(); out.courses = list.length; } catch (e) { out.apiError = e.message; return out; }
    if (!list.length) return out; // 수업이 없으면 과제는 확인할 수 없음
    try { out.work = (await classroom.courseWork(list[0].id)).length; } catch (e) { out.workError = e.message; }
    return out;
  }
  ipcMain.handle('classroom:info', async () => {
    const out = { ready: google.status().classroomReady, loggedIn: google.isLoggedIn(), enableUrl: classroom.ENABLE_URL };
    if (out.loggedIn && !out.ready) {
      try {
        const granted = await google.grantedScopes();
        out.ready = google.status().classroomReady;
        if (!out.ready && granted.some((sc) => sc.includes('classroom'))) {
          const p = await classroomProbe();
          if (!p.apiError && !p.workError) { google.setClassroomOk(true); out.ready = true; }
        }
      } catch (e) { /* 인터넷 안 됨 */ }
    }
    return out;
  });
  // 연결 진단: 권한 목록 + 실제로 수업·과제를 읽어 봄
  ipcMain.handle('classroom:diagnose', async () => {
    const names = {
      'classroom.courses.readonly': '수업 목록 보기',
      'classroom.rosters.readonly': '학생 명단 보기',
      'classroom.coursework.students.readonly': '과제·제출·점수 보기',
    };
    let granted = [];
    const out = {};
    try { granted = await google.grantedScopes(); } catch (e) { out.scopeError = e.message; }
    out.granted = granted.filter((sc) => sc.includes('classroom')).map((sc) => sc.replace('https://www.googleapis.com/auth/', ''));
    const p = await classroomProbe();
    Object.assign(out, p);
    const workOk = p.work !== null && !p.workError;
    if (!p.apiError && !p.workError && p.courses !== null) google.setClassroomOk(true);
    out.scopes = google.classroomScopes().map((sc) => {
      const short = sc.replace('https://www.googleapis.com/auth/', '');
      // 과제 권한은 이름이 달라도 실제로 읽히면 된 것으로
      // 과제 권한은 예전 이름(student-submissions)으로 알려 줄 때도 있음
      const alias = short.includes('coursework') && granted.some((g) => /classroom\.(coursework\.students|student-submissions\.students)/.test(g));
      const ok = granted.includes(sc) || alias || (short.includes('coursework') && workOk);
      return { name: names[short] || short, ok };
    });
    return out;
  });
  ipcMain.handle('classroom:courses', () => classroom.courses());
  ipcMain.handle('classroom:students', (_e, courseId) => classroom.students(courseId));
  ipcMain.handle('classroom:courseWork', (_e, courseId) => classroom.courseWork(courseId));
  ipcMain.handle('classroom:submissions', (_e, courseId, workId) => classroom.submissions(courseId, workId));
  ipcMain.handle('photos:reopenPick', () => gphotos.reopen());
  ipcMain.handle('photos:chooseDir', async () => {
    const r = await dialog.showOpenDialog(win, { title: '사진을 저장할 폴더 선택', properties: ['openDirectory', 'createDirectory'], defaultPath: photos.saveDir() });
    if (!r.canceled && r.filePaths[0]) photos.setSaveDir(r.filePaths[0]);
    return photos.saveDir();
  });
  ipcMain.handle('photos:openDir', async () => {
    fs.mkdirSync(photos.saveDir(), { recursive: true });
    return shell.openPath(photos.saveDir());
  });
  ipcMain.handle('photos:showFile', (_e, p) => shell.showItemInFolder(p));
  ipcMain.handle('open:external', (_e, url) => { if (/^https:\/\//.test(url) || /^mailto:[^\s]+$/.test(url)) shell.openExternal(url); });

  // 제미나이 채팅
  const gemini = createGemini({
    configPath: path.join(userData, 'gemini.json'),
    safeStorage,
    fetch: (u, o) => net.fetch(u, o),
  });
  ipcMain.handle('gemini:status', () => gemini.status());
  ipcMain.handle('gemini:setKey', (_e, key, model) => gemini.setKey(key, model));
  ipcMain.handle('gemini:generate', (_e, body) => gemini.generate(body));

  // 공휴일 (내장되지 않은 해)
  const holidays = createHolidays({ cachePath: path.join(userData, 'holidays-cache.json'), fetch: (u, o) => net.fetch(u, o) });
  ipcMain.handle('holidays:get', (_e, year) => holidays.get(year));
  // 파일 → 글자 (학사일정 가져오기)
  // ----- 근거자료 PDF -----
  ipcMain.handle('report:pdf', async (_e, html, defaultName) => {
    const tmp = path.join(app.getPath('temp'), 'teacher-report-' + Date.now() + '.html');
    fs.writeFileSync(tmp, html, 'utf8');
    const w = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
    try {
      await w.loadFile(tmp);
      const pdf = await w.webContents.printToPDF({ landscape: true, pageSize: 'A4', printBackground: true, preferCSSPageSize: true });
      const r = await dialog.showSaveDialog(win, {
        title: '근거자료 저장',
        defaultPath: path.join(app.getPath('documents'), String(defaultName || '근거자료.pdf').replace(/[\\/:*?"<>|]/g, '')),
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (r.canceled || !r.filePath) return null;
      fs.writeFileSync(r.filePath, pdf);
      return r.filePath;
    } finally {
      w.destroy();
      fs.unlink(tmp, () => {});
    }
  });
  ipcMain.handle('open:path', (_e, p) => shell.openPath(String(p)));

  // ----- 글씨체 -----
  // 설치된 글꼴 이름 목록 (윈도우에 물어봄 — 한글 이름이 깨지지 않게 UTF-8로)
  let fontCache = null;
  ipcMain.handle('fonts:list', async () => {
    if (fontCache) return fontCache;
    if (process.platform !== 'win32') return [];
    const { execFile } = require('child_process');
    const ps = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }';
    const out = await new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : stdout)));
    fontCache = [...new Set(String(out).split(/\r?\n/).map((s) => s.trim()).filter(Boolean))];
    return fontCache;
  });
  // 설치하지 않은 글꼴 파일(.ttf/.otf/.woff2)을 프로그램 안에만 넣어 두기
  const fontDir = path.join(userData, 'fonts');
  const safeFontName = (n) => path.basename(String(n)).replace(/[^\w.\-가-힣 ]/g, '_');
  ipcMain.handle('fonts:saveFile', (_e, name, bytes) => {
    const n = safeFontName(name);
    if (!/\.(ttf|otf|woff2?|ttc)$/i.test(n)) throw new Error('글꼴 파일(.ttf, .otf, .woff2)만 넣을 수 있어요.');
    fs.mkdirSync(fontDir, { recursive: true });
    fs.writeFileSync(path.join(fontDir, n), Buffer.from(bytes));
    return n;
  });
  ipcMain.handle('fonts:readFile', (_e, name) => {
    const p = path.join(fontDir, safeFontName(name));
    return fs.existsSync(p) ? fs.readFileSync(p) : null;
  });

  ipcMain.handle('file:text', (_e, fileName, bytes) => readText(fileName, Buffer.from(bytes)));

  // 바로가기 사이트 로고
  ipcMain.handle('links:favicon', (_e, url) => fetchFavicon(url, (u, o) => net.fetch(u, o)));

  // 학급 명단 파일 읽기 (파일 선택 창 / 끌어다 놓기)
  ipcMain.handle('roster:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '학급 명단 파일 선택',
      properties: ['openFile'],
      filters: [{ name: '엑셀·워드·CSV', extensions: ['xlsx', 'xlsm', 'docx', 'csv', 'txt', 'xls', 'doc', 'hwp', 'hwpx'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    return { fileName: path.basename(file), rows: readTable(file, fs.readFileSync(file)) };
  });
  ipcMain.handle('roster:parse', (_e, fileName, bytes) => ({ fileName, rows: readTable(fileName, Buffer.from(bytes)) }));
  ipcMain.handle('sync:now', async () => { await sync.run(); return fullStatus(); });
  ipcMain.handle('config:setPrivateLocalOnly', async (_e, on) => {
    config.privateLocalOnly = !!on;
    saveConfig();
    await sync.run();
    return fullStatus();
  });

  // 새 학년도: 지난 자료 보관·되돌리기
  const archive = createArchive({ store, dir: path.join(userData, 'archives'), drive: google, isLoggedIn: () => google.isLoggedIn() });
  ipcMain.handle('archive:create', (_e, opts) => archive.create(opts || {}));
  ipcMain.handle('archive:list', () => archive.list());
  ipcMain.handle('archive:restore', async (_e, id) => {
    const r = archive.restore(id);
    sync.schedule();
    return r;
  });
  ipcMain.handle('archive:upload', async (_e, id, includePrivate) => {
    archive.markWantDrive(id, includePrivate);
    return archive.upload(id, { includePrivate });
  });
  ipcMain.handle('sync:wait', async () => { await sync.run(); return sync.info(); });
  setTimeout(() => archive.uploadPending(true).catch(() => {}), 15000);

  // 처음 실행 안내 (이 PC에서 한 번)
  ipcMain.handle('config:onboarded', () => !!config.onboarded);
  ipcMain.handle('config:setOnboarded', (_e, on) => { config.onboarded = !!on; saveConfig(); return config.onboarded; });

  // 윈도우 시작 시 자동 실행
  // 자동 실행은 --hidden 표시를 붙여 등록 (트레이에 숨긴 채로 켜기를 골랐을 때만 숨김)
  const LOGIN_ARGS = ['--hidden'];
  ipcMain.handle('autostart:get', () => app.getLoginItemSettings({ args: LOGIN_ARGS }).openAtLogin || app.getLoginItemSettings().openAtLogin);
  ipcMain.handle('autostart:set', (_e, enabled) => {
    app.setLoginItemSettings({ openAtLogin: false }); // 예전 방식(표시 없음) 등록 지우기
    app.setLoginItemSettings({ openAtLogin: !!enabled, args: LOGIN_ARGS });
    return app.getLoginItemSettings({ args: LOGIN_ARGS }).openAtLogin;
  });

  ipcMain.handle('app:version', () => app.getVersion());

  // 자동 업데이트 (설치 파일 버전만)
  const updater = createUpdater({
    app,
    send: (st) => { if (win) win.webContents.send('update:status', st); },
    loadUpdater: () => require('electron-updater').autoUpdater,
    canAutoRestart: () => !!(win && win.isVisible()), // 트레이에 숨겨 켰으면 다시 켜지 않고 끌 때 설치
    // package.json의 build.publish에 GitHub 아이디를 넣어야 동작 (README "자동 업데이트" 참고)
    configured: updateSourceSet({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, devPublish: (() => { try { return require('../../package.json').build.publish; } catch (e) { return null; } })() }),
    log: (m) => console.log('[update] ' + m),
  });
  updater.init();
  updater.schedule();
  app.on('browser-window-focus', () => updater.checkSoon());
  ipcMain.handle('update:status', () => updater.status());

  // 💬 문의·건의
  const feedback = createFeedback({ config: require('./feedback-config') });
  ipcMain.handle('feedback:info', () => ({ ...feedback.info(), version: app.getVersion(), os: process.platform + ' ' + require('os').release() }));
  ipcMain.handle('feedback:send', (_e, data) => feedback.send(data));
  ipcMain.handle('update:check', () => updater.check());
  ipcMain.handle('update:install', () => updater.install());

  trayMgr = createTrayManager({
    app, Tray, Menu, nativeImage, dialog,
    iconPath: path.join(__dirname, '..', 'renderer', 'icon.png'),
    getWin: () => win, config, saveConfig,
  });
  ipcMain.handle('window:prefs', () => trayMgr.prefs());
  ipcMain.handle('window:setPrefs', (_e, p) => trayMgr.setPrefs(p || {}));
  ipcMain.handle('window:hide', () => trayMgr.hideToTray());

  createWindow();
  trayMgr.attach(win);

  // 켤 때 한 번, 그 뒤 5분마다, 창으로 돌아올 때 동기화
  win.webContents.once('did-finish-load', () => { sync.run(); });
  setInterval(() => { sync.run(); }, 5 * 60 * 1000);
  win.on('focus', () => { sync.schedule(); });
  win.webContents.once('did-finish-load', () => console.log('[Teacher Desk] Window is ready.'));
  win.webContents.on('render-process-gone', (_e, d) => showFatal('화면 프로그램이 멈췄어요', d.reason));
  win.webContents.on('did-fail-load', (_e, code, desc) => showFatal('화면을 불러오지 못했어요', code + ' ' + desc));
}

app.on('window-all-closed', () => app.quit());
