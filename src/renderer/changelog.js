// 버전마다 달라진 점 — 새 버전을 낼 때 맨 위에 한 덩어리를 추가하세요.
// 업데이트 후 처음 켜면 "쌤데스크가 새로워졌어요" 창에 보여 줘요. (선생님이 읽는 글이라 쉽고 다정하게)
'use strict';

const CHANGELOG = [
  {
    version: '0.26.3',
    date: '2026-12-14',
    items: ['🔧 설치한 쌤데스크에서 자동 업데이트가 꺼져 있던 문제를 고쳤어요. 이제부터는 새 버전이 나오면 알아서 받아요.'],
  },
  {
    version: '0.26.2',
    date: '2026-12-11',
    items: ['⚡ 설정 화면이 바로 열려요. 구글 연결·업데이트 확인은 화면을 연 뒤에 칸마다 채워져요.'],
  },
  {
    version: '0.26.1',
    date: '2026-12-11',
    items: ['💬 문의·건의의 이메일 칸에 "답장 받을 내 연락처" 이름표를 달았어요.'],
  },
  {
    version: '0.26.0',
    date: '2026-12-11',
    items: [
      '🫥 창 닫기(X)를 누르면 완전히 끌지, 시계 옆 트레이로 숨길지 고를 수 있어요. 숨겨 두면 아이콘을 눌러 바로 다시 열리고, 동기화·업데이트도 계속돼요.',
      '🌅 윈도우 시작 때 자동으로 켜질 때, 창을 띄우지 않고 트레이에 숨긴 채로 켤 수 있어요. (설정 → 일반)',
    ],
  },
  {
    version: '0.25.0',
    date: '2026-12-11',
    items: [
      '🔄 새 버전이 나오면 훨씬 빨리 받아요. 켤 때·30분마다·창으로 돌아올 때 확인하고, 켜자마자 받은 업데이트는 바로 설치돼요.',
      '⚙️ 설정 맨 위에서 지금 최신 버전인지 확인하고, 아니면 [업데이트] 버튼으로 바로 업데이트할 수 있어요.',
      '📰 업데이트 후 처음 켜면 이렇게 달라진 점을 알려 드려요. 설정에서 [달라진 점 보기]로 언제든 다시 볼 수 있어요.',
    ],
  },
  {
    version: '0.24.0',
    date: '2026-12-11',
    items: [
      '💬 왼쪽 메뉴 아래에 "문의·건의"가 생겼어요. 궁금한 점, 바라는 기능, 이상한 점을 만든 선생님께 바로 보낼 수 있어요.',
      '✍️ 나이스 도우미에 학교생활기록부 작성 지침과 쌤데스크 Gem이 기본으로 들어갔어요.',
    ],
  },
  {
    version: '0.23.1',
    date: '2026-12-10',
    items: [
      '🏷️ 이름이 "쌤데스크"로 바뀌고 아이콘이 생겼어요. 예전 자료는 그대로예요.',
      '📄 평가 계획·기준안을 PDF로도 불러올 수 있어요.',
      '🔒 학생 정보를 어디에 저장하고 AI에 어떻게 보낼지 설정 → 학생 개인정보에서 정할 수 있어요.',
    ],
  },
];

const WhatsNew = {
  KEY: 'ssaem-seen-version',
  // 버전 비교: '0.25.0' > '0.24.1'
  cmp(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    return 0;
  },
  seen() { try { return localStorage.getItem(WhatsNew.KEY); } catch (e) { return null; } },
  markSeen(v) { try { localStorage.setItem(WhatsNew.KEY, v); } catch (e) { /* 무시 */ } },
  // from보다 새롭고 to까지인 기록 (from이 없으면 to 하나만)
  between(from, to) {
    const list = CHANGELOG.filter((c) => WhatsNew.cmp(c.version, to) <= 0);
    if (!from) return list.slice(0, 1);
    return list.filter((c) => WhatsNew.cmp(c.version, from) > 0);
  },
  // 업데이트 후 처음 켰을 때 한 번 보여 줌. 처음 설치(안내 화면을 보는 중)면 표시만 해 둠
  async checkOnStart(current, firstRun) {
    const seen = WhatsNew.seen();
    if (firstRun || !current) { if (current) WhatsNew.markSeen(current); return false; }
    if (seen && WhatsNew.cmp(current, seen) <= 0) return false;
    const list = WhatsNew.between(seen, current);
    WhatsNew.markSeen(current);
    if (!list.length) return false;
    // 다른 창(새 학년도 안내 등)이 떠 있으면 닫힐 때까지 기다림
    for (let i = 0; i < 120 && document.getElementById('modal-root').children.length; i++) await new Promise((r) => setTimeout(r, 500));
    await WhatsNew.show(list, true);
    return true;
  },
  show(list, fresh) {
    return new Promise((resolve) => {
      const modalRoot = document.getElementById('modal-root');
      const close = () => { modalRoot.innerHTML = ''; resolve(); };
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal wn-modal' },
        el('div', { class: 'wn-head' },
          el('img', { src: 'icon.png', alt: '' }),
          el('div', {},
            el('h3', {}, fresh ? '쌤데스크가 새로워졌어요 ✨' : '달라진 점'),
            fresh ? el('div', { class: 'muted small' }, '선생님들 의견 덕분에 조금씩 나아지고 있어요. 고맙습니다!') : null)),
        el('div', { class: 'wn-list' }, list.map((c) => el('section', { class: 'wn-ver' },
          el('div', { class: 'wn-ver-head' }, el('b', {}, 'v' + c.version), el('span', { class: 'muted small' }, c.date || '')),
          el('ul', {}, c.items.map((t) => el('li', {}, t)))))),
        el('div', { class: 'wn-foot muted small' }, '불편한 점이나 바라는 기능은 왼쪽 아래 💬 문의·건의로 알려 주세요.'),
        el('div', { class: 'modal-actions' }, el('span', { class: 'spacer' }), el('button', { class: 'btn primary', onclick: close }, '확인')))));
    });
  },
  showAll() { return WhatsNew.show(CHANGELOG, false); },
};
