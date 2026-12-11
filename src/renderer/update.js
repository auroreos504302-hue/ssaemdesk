// 자동 업데이트 표시
// - 설정 맨 위 "🔄 쌤데스크 버전" 카드: 최신인지, 받는 중인지, [업데이트] 버튼
// - 쓰는 중에 새 버전을 다 받으면 알림 한 번 (켜자마자 받은 건 알아서 설치되고 다시 켜짐)
'use strict';

const Updates = {
  last: null,
  listeners: new Set(),

  view(st, ver) {
    if (!st) return { icon: 'ℹ️', text: '버전 ' + ver, cls: 'muted' };
    if (!st.supported) {
      if (st.reason === 'dev') return { icon: 'ℹ️', text: '시작.bat으로 실행 중이라 자동 업데이트는 꺼져 있어요. 설치 파일로 깔면 켜져요.', cls: 'muted' };
      if (st.reason === 'notset') return { icon: 'ℹ️', text: '자동 업데이트를 받을 곳이 아직 정해지지 않았어요.', cls: 'muted' };
      return { icon: 'ℹ️', text: '자동 업데이트를 쓸 수 없어요.', cls: 'muted' };
    }
    return {
      idle: { icon: '🔍', text: '아직 확인하지 않았어요.', cls: 'muted' },
      checking: { icon: '🔍', text: '새 버전이 있는지 확인하는 중…', cls: 'muted' },
      latest: { icon: '✅', text: '최신 버전이에요.', cls: 'ok-text' },
      downloading: { icon: '⬇️', text: '새 버전 ' + (st.version || '') + '을 받는 중… ' + (st.percent || 0) + '%', cls: '' },
      ready: { icon: '🎁', text: '새 버전 ' + (st.version || '') + '이 준비됐어요. [업데이트]를 누르면 잠깐 껐다가 새 버전으로 켜져요. (안 눌러도 끌 때 설치돼요)', cls: 'ok-text' },
      installing: { icon: '🔄', text: '업데이트하는 중… 잠깐 뒤에 다시 켜져요.', cls: '' },
      error: { icon: '⚠️', text: st.error || '업데이트를 확인하지 못했어요.', cls: 'warn-text' },
    }[st.status] || { icon: 'ℹ️', text: '', cls: 'muted' };
  },

  async card() {
    const api = window.api;
    const ver = api ? await api.version() : '-';
    const box = el('section', { class: 'card settings upd-card' });
    const draw = (st) => {
      const v = Updates.view(st, ver);
      const can = st && st.supported;
      box.replaceChildren(
        el('div', { class: 'upd-top' },
          el('img', { src: 'icon.png', alt: '' }),
          el('div', { class: 'upd-main' },
            el('h2', {}, '쌤데스크 ', el('span', { class: 'upd-ver' }, 'v' + ver)),
            el('div', { class: 'upd-status ' + v.cls }, v.icon + ' ' + v.text),
            st && st.status === 'downloading' ? el('div', { class: 'upd-bar' }, el('i', { style: { width: (st.percent || 0) + '%' } })) : null),
          el('div', { class: 'upd-btns' },
            can && st.status === 'ready' ? el('button', { class: 'btn primary', onclick: async () => { await api.update.install(); } }, '업데이트') : null,
            can && ['idle', 'latest', 'error'].includes(st.status) ? el('button', { class: 'btn', onclick: async () => { draw({ ...st, status: 'checking' }); draw(await api.update.check()); } }, st.status === 'idle' ? '최신 버전 확인' : '다시 확인') : null,
            el('button', { class: 'btn ghost', onclick: () => WhatsNew.showAll() }, '달라진 점 보기'))));
    };
    draw(api && api.update ? await api.update.status() : null);
    Updates.listeners.add(draw);
    return box;
  },
};

if (window.api && window.api.update) {
  window.api.update.onStatus((st) => {
    const was = Updates.last && Updates.last.status;
    Updates.last = st;
    Updates.listeners.forEach((f) => { try { f(st); } catch (e) { /* 화면이 바뀜 */ } });
    if (st.status === 'ready' && was !== 'ready' && typeof UI !== 'undefined' && !document.querySelector('.modal-back')) {
      UI.view({ title: '쌤데스크 새 버전(' + st.version + ')이 나왔어요 🎁', rows: [['', '[업데이트]를 누르면 잠깐 껐다가 새 버전으로 다시 켜져요. 쓰던 내용은 모두 저장돼 있어요. 나중에 하셔도 프로그램을 끌 때 자동으로 설치돼요.']], editable: false, extra: [{ label: '업데이트', value: 'go', primary: true }] })
        .then((r) => { if (r === 'go') window.api.update.install(); });
    }
  });
}
