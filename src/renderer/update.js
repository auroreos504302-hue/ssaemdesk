// 자동 업데이트 표시: 설정 → 일반의 "버전" 줄, 새 버전을 다 받으면 알림 한 번
'use strict';

const Updates = {
  last: null,
  text(st) {
    if (!st) return '';
    if (!st.supported) {
      if (st.reason === 'dev') return '시작.bat으로 실행 중이라 자동 업데이트는 꺼져 있어요 (설치 파일로 깔면 켜져요).';
      if (st.reason === 'notset') return '자동 업데이트를 받을 곳이 아직 정해지지 않았어요.';
      return '자동 업데이트를 쓸 수 없어요.';
    }
    return {
      idle: '자동 업데이트 켜짐',
      checking: '새 버전 확인 중…',
      latest: '최신 버전이에요.',
      downloading: '새 버전 ' + (st.version || '') + ' 받는 중… ' + (st.percent || 0) + '%',
      ready: '새 버전 ' + (st.version || '') + '을 받았어요. 프로그램을 끄면 설치돼요.',
      error: '⚠ ' + (st.error || '업데이트 확인 실패'),
    }[st.status] || '';
  },
  // 설정 화면의 버전 줄
  async row() {
    const api = window.api;
    const ver = api ? await api.version() : '-';
    const box = el('div', { class: 'setting-row upd-row' });
    const draw = (st) => {
      box.replaceChildren(
        el('span', {}, '버전'), el('span', { class: 'muted' }, ver),
        st ? el('span', { class: 'small ' + (st.status === 'error' ? 'warn-text' : st.status === 'ready' ? 'ok-text' : 'muted') }, Updates.text(st)) : null,
        el('span', { class: 'spacer' }),
        st && st.supported && st.status === 'ready' ? el('button', { class: 'btn small primary', onclick: () => api.update.install() }, '지금 다시 시작해서 설치') : null,
        st && st.supported && st.status !== 'ready' && st.status !== 'downloading' ? el('button', { class: 'btn small', onclick: async () => draw(await api.update.check()) }, '업데이트 확인') : null);
    };
    draw(api && api.update ? await api.update.status() : null);
    Updates.listeners.add(draw);
    return box;
  },
  listeners: new Set(),
};

if (window.api && window.api.update) {
  window.api.update.onStatus((st) => {
    const was = Updates.last && Updates.last.status;
    Updates.last = st;
    Updates.listeners.forEach((f) => { try { f(st); } catch (e) { /* 화면이 바뀜 */ } });
    if (st.status === 'ready' && was !== 'ready' && typeof UI !== 'undefined' && !document.querySelector('.modal-back')) {
      UI.view({ title: '쌤데스크 새 버전(' + st.version + ')을 받았어요', rows: [['', '프로그램을 끌 때 자동으로 설치돼요. 지금 바로 설치하려면 "다시 시작"을 누르세요.']], editable: false, extra: [{ label: '다시 시작', value: 'go', primary: true }] })
        .then((r) => { if (r === 'go') window.api.update.install(); });
    }
  });
}
