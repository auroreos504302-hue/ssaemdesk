// 구글 포토에서 사진 고르기 (Google Photos Picker API)
//
// 흐름: 고르기 세션 만들기 → 브라우저에서 구글 포토 선택 화면 열기 → 사용자가 고르고 [완료]
//      → 앱이 주기적으로 확인하다가 끝나면 고른 사진 목록을 받아 원본을 내려받음 → 세션 삭제
// 권한: photospicker.mediaitems.readonly (사용자가 고른 사진만 읽음. 보관함 전체는 못 봄)
'use strict';

const BASE = 'https://photospicker.googleapis.com/v1';
const ENABLE_URL = 'https://console.cloud.google.com/apis/library/photospicker.googleapis.com';

function parseSeconds(s, def) {
  const m = /^([\d.]+)s$/.exec(String(s || ''));
  return m ? Math.round(parseFloat(m[1]) * 1000) : def;
}

function createGPhotos({ accessToken, fetch, openExternal, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let current = null; // { id, cancelled }

  async function call(url, opts = {}) {
    const token = await accessToken();
    const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (res.status === 403 && /has not been used|SERVICE_DISABLED|is disabled/i.test(text)) {
        throw new Error('[API_OFF] 구글 클라우드에서 "Photos Picker API"가 아직 꺼져 있어요. 켠 다음 1~2분 뒤에 다시 해 주세요.');
      }
      if (res.status === 403 && /insufficient|scope/i.test(text)) {
        throw new Error('[NEED_LOGIN] 구글 포토 권한이 없어요. 설정에서 구글 로그인을 다시 해 주세요. (로그인할 때 "구글 포토" 체크를 꼭 켜 주세요)');
      }
      throw new Error('구글 포토 요청 실패 (' + res.status + ') ' + text.slice(0, 200));
    }
    return res;
  }

  // 사진 고르기 전체 과정. onStatus({ stage, ... })로 진행 상황을 알림
  async function pick({ onStatus = () => {} } = {}) {
    if (current) cancel();
    const session = await (await call(BASE + '/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })).json();
    const me = { id: session.id, cancelled: false, uri: session.pickerUri + '/autoclose' };
    current = me;
    try {
      await openExternal(me.uri);
      onStatus({ stage: 'picking' });

      const interval = Math.max(2000, parseSeconds(session.pollingConfig && session.pollingConfig.pollInterval, 4000));
      const timeout = Math.min(30 * 60 * 1000, parseSeconds(session.pollingConfig && session.pollingConfig.timeoutIn, 20 * 60 * 1000));
      const until = Date.now() + timeout;
      let s = session;
      while (!s.mediaItemsSet) {
        if (me.cancelled) return { cancelled: true, items: [] };
        if (Date.now() > until) throw new Error('구글 포토에서 고르는 시간이 지났어요. 다시 눌러 주세요.');
        await sleep(interval);
        if (me.cancelled) return { cancelled: true, items: [] };
        s = await (await call(BASE + '/sessions/' + encodeURIComponent(me.id))).json();
      }

      // 고른 사진 목록
      const items = [];
      let pageToken = '';
      do {
        const params = new URLSearchParams({ sessionId: me.id, pageSize: '100' });
        if (pageToken) params.set('pageToken', pageToken);
        const page = await (await call(BASE + '/mediaItems?' + params)).json();
        items.push(...(page.mediaItems || []));
        pageToken = page.nextPageToken || '';
      } while (pageToken);
      return { cancelled: false, items, sessionId: me.id };
    } finally {
      if (current === me) current = null;
    }
  }

  // 고른 사진 한 장의 원본 내려받기 (사진: =d, 동영상: =dv)
  async function download(item) {
    const f = item.mediaFile || {};
    const url = f.baseUrl + (item.type === 'VIDEO' ? '=dv' : '=d');
    const res = await call(url);
    return Buffer.from(await res.arrayBuffer());
  }

  function fileName(item) {
    const f = item.mediaFile || {};
    if (f.filename) return f.filename;
    const ext = /png/.test(f.mimeType) ? '.png' : /heic/.test(f.mimeType) ? '.heic' : item.type === 'VIDEO' ? '.mp4' : '.jpg';
    return 'photo-' + String(item.id || Date.now()).slice(-8) + ext;
  }

  async function cleanup(id) {
    try { await call(BASE + '/sessions/' + encodeURIComponent(id), { method: 'DELETE' }); } catch (e) { /* 지우지 못해도 알아서 만료됨 */ }
  }

  function cancel() {
    if (!current) return false;
    current.cancelled = true;
    cleanup(current.id);
    return true;
  }

  function reopen() {
    if (current) openExternal(current.uri);
    return !!current;
  }

  return { pick, download, fileName, cleanup, cancel, reopen, ENABLE_URL };
}

module.exports = { createGPhotos, ENABLE_URL };
