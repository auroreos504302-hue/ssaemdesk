// 구글 로그인(OAuth)과 구글 드라이브 읽기/쓰기
//
// - 로그인: 평소 쓰는 인터넷 브라우저에서 구글 로그인 → 이 PC의 프로그램으로 돌아옴 (PKCE 방식)
// - 권한: drive.file → 이 프로그램이 만든 파일만 볼 수 있음
//         photospicker.mediaitems.readonly → 구글 포토에서 사용자가 직접 고른 사진만 읽음
//   (민감 권한이 아니라서 구글 심사·인원 제한 없이 배포 가능)
// - 로그인 정보(갱신 토큰)는 윈도우 암호화(safeStorage)로 잠가서 이 PC에만 저장
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');

const SCOPE_DRIVE = 'https://www.googleapis.com/auth/drive.file';
const SCOPE_PHOTOS = 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly';
const SCOPE = SCOPE_DRIVE + ' ' + SCOPE_PHOTOS;
// 구글 클래스룸 (읽기만): 수업 목록, 학생 명단, 과제·제출·점수. "클래스룸 연결"을 누른 사람만 요청
const SCOPE_CLASSROOM = [
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.rosters.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students.readonly',
].join(' ');
// 구글 시트 (읽기만): 설문지 퀴즈 응답 시트의 점수를 가져올 때. "시트 연결"을 누른 사람만 요청
const SCOPE_SHEETS = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const BUILTIN = require('./config');
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

class NeedLoginError extends Error {}

function createGoogle({ configPath, openExternal, safeStorage, fetch }) {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch (e) { cfg = {}; }
  let access = null; // { token, expiresAt }

  function persist() {
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), 'utf8');
  }

  function setRefreshToken(rt) {
    if (!rt) { delete cfg.refreshToken; delete cfg.refreshTokenEnc; return; }
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      cfg.refreshTokenEnc = safeStorage.encryptString(rt).toString('base64');
      delete cfg.refreshToken;
    } else {
      cfg.refreshToken = rt;
      delete cfg.refreshTokenEnc;
    }
  }

  function getRefreshToken() {
    if (cfg.refreshTokenEnc) {
      try { return safeStorage.decryptString(Buffer.from(cfg.refreshTokenEnc, 'base64')); } catch (e) { return null; }
    }
    return cfg.refreshToken || null;
  }

  // 사용자가 직접 넣은 클라이언트가 없으면 배포용 기본값 사용
  const clientId = () => cfg.clientId || BUILTIN.GOOGLE_CLIENT_ID;
  const clientSecret = () => (cfg.clientId ? cfg.clientSecret : BUILTIN.GOOGLE_CLIENT_SECRET);

  function status() {
    return {
      clientSet: !!(clientId() && clientSecret()),
      builtinClient: !cfg.clientId && !!BUILTIN.GOOGLE_CLIENT_ID,
      clientId: clientId() || '',
      loggedIn: !!getRefreshToken(),
      email: cfg.email || '',
      needRelogin: !!cfg.needRelogin,
      photosReady: !!getRefreshToken() && String(cfg.scope || '').includes('photospicker'),
      sheetsReady: !!getRefreshToken() && (!!cfg.sheetsOk || String(cfg.scope || '').includes('spreadsheets')),
      // 권한 이름은 구글이 다르게 알려 줄 때가 있어서, 실제로 과제를 읽어 본 결과(classroomOk)도 인정
      classroomReady: !!getRefreshToken() && (!!cfg.classroomOk || /classroom\.(coursework\.students|student-submissions\.students)/.test(String(cfg.scope || ''))),
    };
  }

  function setClient(clientId, clientSecret) {
    cfg.clientId = String(clientId || '').trim();
    cfg.clientSecret = String(clientSecret || '').trim();
    setRefreshToken(null);
    access = null;
    persist();
    return status();
  }

  async function tokenRequest(params) {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error('구글 로그인 오류: ' + (json.error_description || json.error || res.status));
      err.code = json.error;
      throw err;
    }
    return json;
  }

  // 브라우저에서 로그인 → 이 PC의 임시 주소(127.0.0.1)로 결과를 받음
  async function login(opts = {}) {
    if (opts.classroom) cfg.wantClassroom = true;
    if (opts.sheets) cfg.wantSheets = true;
    if (!clientId() || !clientSecret()) throw new Error('먼저 클라이언트 ID와 보안 비밀을 입력해 주세요.');
    const verifier = b64url(crypto.randomBytes(32));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(16));

    const server = http.createServer();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const redirectUri = 'http://127.0.0.1:' + server.address().port;

    const codePromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('로그인 시간이 지났어요(5분). 다시 시도해 주세요.')), 5 * 60 * 1000);
      server.on('request', (req, res) => {
        const u = new URL(req.url, redirectUri);
        const code = u.searchParams.get('code');
        const error = u.searchParams.get('error');
        if (u.pathname !== '/' || (!code && !error)) {
          res.writeHead(404);
          res.end();
          return;
        }
        const ok = !!code && u.searchParams.get('state') === state;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;padding:40px;text-align:center">'
          + (ok ? '<h2>로그인 완료</h2><p>이 창을 닫고 쌤데스크로 돌아가세요.</p>'
            : '<h2>로그인하지 못했어요</h2><p>프로그램으로 돌아가 다시 시도해 주세요.</p>')
          + '</body>');
        clearTimeout(timer);
        if (error) reject(new Error('로그인이 취소되었어요 (' + error + ')'));
        else if (!ok) reject(new Error('로그인 확인값이 맞지 않아요. 다시 시도해 주세요.'));
        else resolve(code);
      });
    });

    const url = AUTH_URL + '?' + new URLSearchParams({
      client_id: clientId(),
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: SCOPE + (cfg.wantClassroom ? ' ' + SCOPE_CLASSROOM : '') + (cfg.wantSheets ? ' ' + SCOPE_SHEETS : ''),
      include_granted_scopes: 'true',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent',
      state,
    }).toString();
    await openExternal(url);

    let code;
    try {
      code = await codePromise;
    } finally {
      server.close();
    }

    const tok = await tokenRequest({
      code,
      client_id: clientId(),
      client_secret: clientSecret(),
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    });
    if (!tok.refresh_token) throw new Error('갱신 토큰을 받지 못했어요. 다시 로그인해 주세요.');
    setRefreshToken(tok.refresh_token);
    access = { token: tok.access_token, expiresAt: Date.now() + (tok.expires_in - 60) * 1000 };
    cfg.scope = tok.scope || '';
    delete cfg.needRelogin;
    persist();

    try {
      const about = await (await api(DRIVE + '/about?fields=user(emailAddress)')).json();
      cfg.email = about.user && about.user.emailAddress || '';
      persist();
    } catch (e) { /* 이메일 표시는 없어도 됨 */ }
    return status();
  }

  // 지금 로그인 정보에 실제로 허용된 권한 목록 (구글에 직접 물어봄)
  async function grantedScopes() {
    const token = await accessToken();
    const res = await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token));
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error('권한 확인 실패 (' + res.status + ')');
    if (typeof json.scope === 'string') { cfg.scope = json.scope; persist(); }
    return String(json.scope || '').split(/\s+/).filter(Boolean);
  }

  function logout() {
    setRefreshToken(null);
    delete cfg.classroomOk;
    delete cfg.sheetsOk;
    delete cfg.email;
    delete cfg.needRelogin;
    access = null;
    persist();
    return status();
  }

  async function accessToken() {
    if (access && Date.now() < access.expiresAt) return access.token;
    const rt = getRefreshToken();
    if (!rt) throw new NeedLoginError('구글 로그인이 필요해요.');
    try {
      const tok = await tokenRequest({
        refresh_token: rt,
        client_id: clientId(),
        client_secret: clientSecret(),
        grant_type: 'refresh_token',
      });
      access = { token: tok.access_token, expiresAt: Date.now() + (tok.expires_in - 60) * 1000 };
      return access.token;
    } catch (e) {
      if (e.code === 'invalid_grant') {
        // 로그인 만료(테스트 모드 7일 등) → 다시 로그인 필요
        setRefreshToken(null);
        cfg.needRelogin = true;
        persist();
        throw new NeedLoginError('구글 로그인이 만료되었어요. 설정에서 다시 로그인해 주세요.');
      }
      throw e;
    }
  }

  async function api(url, opts = {}, retried = false) {
    const token = await accessToken();
    const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
    if (res.status === 401 && !retried) {
      access = null;
      return api(url, opts, true);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error('드라이브 요청 실패 (' + res.status + ') ' + text.slice(0, 200));
    }
    return res;
  }

  const q = (s) => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";

  // ---- 드라이브 기능 (sync.js가 사용) ----
  async function findRootFolder(name) {
    const query = 'name = ' + q(name) + " and mimeType = '" + FOLDER_MIME + "' and trashed = false and 'root' in parents";
    const found = await (await api(DRIVE + '/files?' + new URLSearchParams({ q: query, fields: 'files(id)', spaces: 'drive' }))).json();
    return found.files && found.files.length ? found.files[0].id : null;
  }
  // oldNames: 예전 이름의 폴더가 있으면 새 이름으로 바꿔서 그대로 씀
  async function ensureFolder(name, oldNames = []) {
    const id = await findRootFolder(name);
    if (id) return id;
    for (const old of oldNames) {
      const oid = await findRootFolder(old);
      if (!oid) continue;
      try {
        await api(DRIVE + '/files/' + encodeURIComponent(oid) + '?fields=id', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      } catch (e) { /* 이름을 못 바꿔도 예전 폴더를 그대로 씀 */ }
      return oid;
    }
    const made = await (await api(DRIVE + '/files?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME }),
    })).json();
    return made.id;
  }

  async function listFiles(folderId) {
    const out = [];
    let pageToken = '';
    do {
      const params = { q: q(folderId) + ' in parents and trashed = false', fields: 'nextPageToken, files(id,name,modifiedTime)', pageSize: '1000' };
      if (pageToken) params.pageToken = pageToken;
      const json = await (await api(DRIVE + '/files?' + new URLSearchParams(params))).json();
      out.push(...(json.files || []));
      pageToken = json.nextPageToken || '';
    } while (pageToken);
    return out;
  }

  async function download(fileId) {
    return (await api(DRIVE + '/files/' + encodeURIComponent(fileId) + '?alt=media')).text();
  }

  // 폴더 안의 하위 폴더 찾기(없으면 만들기) — 이 프로그램이 만든 폴더 안에서만 동작
  async function ensureChildFolder(parentId, name) {
    const query = 'name = ' + q(name) + " and mimeType = '" + FOLDER_MIME + "' and trashed = false and " + q(parentId) + ' in parents';
    const found = await (await api(DRIVE + '/files?' + new URLSearchParams({ q: query, fields: 'files(id)', spaces: 'drive' }))).json();
    if (found.files && found.files.length) return found.files[0].id;
    const made = await (await api(DRIVE + '/files?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
    })).json();
    return made.id;
  }

  async function createFile(folderId, name, content, mime = 'application/json') {
    const boundary = 'td' + crypto.randomBytes(8).toString('hex');
    const meta = { name, parents: [folderId], mimeType: mime };
    const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta)
      + '\r\n--' + boundary + '\r\nContent-Type: ' + mime + '; charset=UTF-8\r\n\r\n' + content
      + '\r\n--' + boundary + '--';
    return (await api(UPLOAD + '/files?uploadType=multipart&fields=id,modifiedTime', {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body,
    })).json();
  }

  async function updateFile(fileId, content, mime = 'application/json') {
    return (await api(UPLOAD + '/files/' + encodeURIComponent(fileId) + '?uploadType=media&fields=id,modifiedTime', {
      method: 'PATCH',
      headers: { 'Content-Type': mime + '; charset=UTF-8' },
      body: content,
    })).json();
  }

  async function downloadBinary(fileId) {
    const res = await api(DRIVE + '/files/' + encodeURIComponent(fileId) + '?alt=media');
    return Buffer.from(await res.arrayBuffer());
  }



  return {
    status, setClient, login, logout,
    isLoggedIn: () => !!getRefreshToken(),
    ensureFolder, listFiles, download, createFile, updateFile,
    downloadBinary, accessToken, ensureChildFolder, grantedScopes,
    setSheetsOk: (v) => { if (v) cfg.sheetsOk = true; else delete cfg.sheetsOk; persist(); },
    setClassroomOk: (v) => { if (v) cfg.classroomOk = true; else delete cfg.classroomOk; persist(); },
    classroomScopes: () => SCOPE_CLASSROOM.split(' '),
  };
}

module.exports = { createGoogle, NeedLoginError };
