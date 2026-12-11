// 왼쪽 메뉴: 새 메뉴는 여기에 한 줄 추가하면 됩니다.
// 순서와 숨기기는 사용자가 정한 값(menu 데이터)을 따르고, 목록에 없는 새 메뉴는 맨 뒤에 붙습니다.
'use strict';

const MENU = [
  { id: 'home',     icon: '🏠', label: '홈' },
  { id: 'links',    icon: '🔗', label: '바로가기' },
  { id: 'photos',   icon: '📷', label: '사진 가져오기' },
  { id: 'plans',    icon: '📚', label: '수업자료' },
  { id: 'assess',   icon: '📊', label: '평가' },
  { id: 'roster',   icon: '👥', label: '학급 명단' },
  { id: 'memo',     icon: '🗂️', label: '업무 메모' },
  { id: 'behavior', icon: '📝', label: '누가기록' },
  { id: 'homework', icon: '✅', label: '숙제 점검' },
  { id: 'feedback', icon: '💬', label: '문의·건의', bottom: true },
  { id: 'settings', icon: '⚙️', label: '설정', bottom: true },
];

let currentPage = null;
let menuPrefs = { order: [], hidden: [], labels: {} };
let menuDragId = null;

// 사용자가 바꾼 메뉴 이름 (없으면 기본 이름)
function menuLabel(id) {
  const m = MENU.find((x) => x.id === id);
  return (menuPrefs.labels && menuPrefs.labels[id]) || (m ? m.label : id);
}

// 사용자가 정한 순서대로 정렬한 메뉴 (설정 제외)
function orderedMenu() {
  const rest = new Map(MENU.filter((m) => !m.bottom).map((m) => [m.id, m]));
  const out = [];
  for (const id of menuPrefs.order) {
    if (rest.has(id)) { out.push(rest.get(id)); rest.delete(id); }
  }
  // 새로 생긴 메뉴는 원래 목록에서 바로 앞 메뉴 뒤에 끼워 넣음
  for (const m of rest.values()) {
    const prev = MENU[MENU.indexOf(m) - 1];
    const at = prev ? out.findIndex((x) => x.id === prev.id) : -1;
    if (at >= 0) out.splice(at + 1, 0, m); else out.push(m);
  }
  return out;
}

async function saveMenuPrefs() {
  await DB.set('menu', menuPrefs);
  buildSidebar();
}

async function moveMenu(id, beforeId) {
  const ids = orderedMenu().map((m) => m.id).filter((x) => x !== id);
  const idx = beforeId ? ids.indexOf(beforeId) : -1;
  if (idx >= 0) ids.splice(idx, 0, id); else ids.push(id);
  menuPrefs.order = ids;
  await saveMenuPrefs();
}

function buildSidebar() {
  const side = document.getElementById('sidebar');
  side.innerHTML = '';
  side.append(el('div', { class: 'brand' }, el('img', { src: 'icon.png', alt: '' }), el('span', {}, '쌤데스크')));

  const item = (m, draggable) => {
    const b = el('button', {
      class: 'nav-item' + (m.id === currentPage ? ' active' : ''),
      title: menuLabel(m.id) + (draggable ? ' (끌어서 순서 바꾸기)' : ''),
      draggable: draggable ? 'true' : null,
      onclick: () => go(m.id),
    }, el('span', { class: 'nav-icon' }, m.icon), el('span', { class: 'nav-label' }, menuLabel(m.id)));
    if (draggable) {
      b.addEventListener('dragstart', (e) => { menuDragId = m.id; e.dataTransfer.effectAllowed = 'move'; b.classList.add('dragging'); });
      b.addEventListener('dragend', () => { menuDragId = null; b.classList.remove('dragging'); side.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after')); });
      b.addEventListener('dragover', (e) => {
        if (!menuDragId || menuDragId === m.id) return;
        e.preventDefault();
        const after = e.offsetY > b.offsetHeight / 2;
        b.classList.toggle('drop-after', after);
        b.classList.toggle('drop-before', !after);
      });
      b.addEventListener('dragleave', () => b.classList.remove('drop-before', 'drop-after'));
      b.addEventListener('drop', (e) => {
        e.preventDefault();
        const after = b.classList.contains('drop-after');
        b.classList.remove('drop-before', 'drop-after');
        if (!menuDragId || menuDragId === m.id) return;
        const list = orderedMenu().map((x) => x.id).filter((x) => x !== menuDragId);
        const beforeId = after ? list[list.indexOf(m.id) + 1] : m.id;
        moveMenu(menuDragId, beforeId || null);
      });
    }
    return b;
  };

  const visible = orderedMenu().filter((m) => !menuPrefs.hidden.includes(m.id) || m.id === currentPage);
  side.append(...visible.map((m) => item(m, true)));
  side.append(el('div', { class: 'spacer' }));
  side.append(...MENU.filter((m) => m.bottom).map((m) => item(m, false)));
}

let goSeq = 0;
async function go(id) {
  currentPage = id;
  buildSidebar();
  const seq = ++goSeq;
  const content = document.getElementById('content');
  const page = Pages[id];
  if (!page) {
    content.replaceChildren(el('div', { class: 'card' }, '화면을 찾을 수 없어요: ' + id));
    return;
  }
  // 화면을 따로 다 그린 다음 한 번에 바꿔 끼움 → 새로 고침이 겹쳐도 화면이 두 번 그려지지 않음
  const holder = document.createElement('div');
  await page.render(holder);
  if (seq !== goSeq) return; // 그 사이에 다른 화면 그리기가 시작됐으면 버림
  content.replaceChildren(...holder.childNodes);
}

// 드라이브에서 새 내용을 받았을 때: 입력 창이 열려 있지 않으면 지금 화면을 다시 그림
function refreshCurrentPage() {
  if (document.getElementById('modal-root').children.length) return;
  if (document.activeElement && document.activeElement.classList.contains('tt-input')) return;
  if (currentPage) {
    DB.get('menu', { order: [], hidden: [] }).then((p) => { menuPrefs = { order: [], hidden: [], labels: {}, ...p }; go(currentPage); });
  }
}

(async () => {
  try {
    menuPrefs = { order: [], hidden: [], labels: {}, ...(await DB.get('menu', { order: [], hidden: [] })) };
  } catch (e) { /* 기본 순서 사용 */ }
  go('home');
})();
