// 바로가기: 자주 쓰는 사이트를 휴대폰 홈 화면처럼 배치하고, 분류별로 정리
'use strict';

const LINK_COLORS = ['#4F7CFF', '#1D9E75', '#D85A30', '#7F77DD', '#D4537E', '#BA7517', '#378ADD', '#639922'];

// 예전 형식(배열)을 분류가 있는 새 형식으로 바꿈
function normalizeLinks(raw) {
  if (Array.isArray(raw)) {
    const cat = { id: uid(), name: '자주 쓰는 사이트' };
    return { categories: [cat], items: raw.map((l) => ({ ...l, cat: cat.id })) };
  }
  const doc = raw && raw.categories ? raw : { categories: [], items: [] };
  if (!doc.categories.length) doc.categories.push({ id: uid(), name: '자주 쓰는 사이트' });
  const ids = new Set(doc.categories.map((c) => c.id));
  doc.items.forEach((l) => { if (!ids.has(l.cat)) l.cat = doc.categories[0].id; });
  return doc;
}

registerPage('links', {
  async render(root) {
    const first = { id: uid(), name: '업무' };
    const second = { id: uid(), name: '수업 자료' };
    let doc = normalizeLinks(await DB.get('links', {
      categories: [first, second],
      items: [
        { id: uid(), name: '구글 드라이브', url: 'https://drive.google.com', color: LINK_COLORS[3], cat: first.id },
        { id: uid(), name: '에듀넷', url: 'https://www.edunet.net', color: LINK_COLORS[0], cat: second.id },
        { id: uid(), name: '인디스쿨', url: 'https://indischool.com', color: LINK_COLORS[1], cat: second.id },
      ],
    }));
    let editing = false;
    let dragId = null;
    const save = () => DB.set('links', doc);
    const box = el('section', { class: 'card' });
    root.append(box);

    const catName = (id) => (doc.categories.find((c) => c.id === id) || {}).name;
    const catByName = (name) => doc.categories.find((c) => c.name === name);
    const nameTaken = (name, exceptId) => doc.categories.some((c) => c.name === name && c.id !== exceptId);

    async function editLink(link, catId) {
      const r = await UI.form({
        title: link ? '바로가기 수정' : '바로가기 추가',
        deletable: !!link,
        fields: [
          { key: 'name', label: '이름', value: link ? link.name : '', required: true, placeholder: '에듀넷' },
          { key: 'url', label: '주소', value: link ? link.url : 'https://', required: true, placeholder: 'https://www.edunet.net' },
          { key: 'cat', label: '분류', type: 'select', options: doc.categories.map((c) => c.name), value: catName(link ? link.cat : catId) },
        ],
      });
      if (r === null) return;
      if (r === 'delete') {
        doc.items = doc.items.filter((l) => l !== link);
      } else {
        if (!/^https?:\/\//.test(r.url)) r.url = 'https://' + r.url;
        r.cat = (catByName(r.cat) || doc.categories[0]).id;
        if (link) {
          const moved = link.cat !== r.cat;
          const urlChanged = link.url !== r.url;
          Object.assign(link, r);
          if (urlChanged && (!link.icon || link.icon.type === 'logo')) { link.icon = null; link.logoTried = false; }
          if (moved) { doc.items = doc.items.filter((l) => l !== link); doc.items.push(link); }
        } else {
          doc.items.push({ id: uid(), color: LINK_COLORS[doc.items.length % LINK_COLORS.length], ...r });
        }
      }
      await save();
      draw();
      autoLogos();
    }

    async function editCategory(cat) {
      const r = await UI.form({
        title: cat ? '분류 이름 바꾸기' : '분류 추가',
        fields: [{ key: 'name', label: '분류 이름', value: cat ? cat.name : '', required: true, placeholder: '학급 운영' }],
      });
      if (!r || r === 'delete') return;
      if (nameTaken(r.name, cat && cat.id)) {
        await UI.view({ title: '같은 이름의 분류가 있어요', rows: [['', '다른 이름을 입력해 주세요.']], editable: false });
        return;
      }
      if (cat) cat.name = r.name;
      else doc.categories.push({ id: uid(), name: r.name });
      await save();
      draw();
    }

    async function deleteCategory(cat) {
      if (doc.categories.length === 1) {
        await UI.view({ title: '분류를 지울 수 없어요', rows: [['', '분류가 하나는 있어야 해요. 이름을 바꿔서 쓰세요.']], editable: false });
        return;
      }
      const rest = doc.categories.filter((c) => c !== cat);
      const count = doc.items.filter((l) => l.cat === cat.id).length;
      const msg = count
        ? '"' + cat.name + '" 분류를 지우면 안의 바로가기 ' + count + '개는 "' + rest[0].name + '"(으)로 옮겨져요. 지울까요?'
        : '"' + cat.name + '" 분류를 지울까요?';
      if (!(await UI.confirm(msg))) return;
      doc.items.forEach((l) => { if (l.cat === cat.id) l.cat = rest[0].id; });
      doc.categories = rest;
      await save();
      draw();
    }

    async function moveCategory(cat, dir) {
      const i = doc.categories.indexOf(cat);
      const j = i + dir;
      if (j < 0 || j >= doc.categories.length) return;
      [doc.categories[i], doc.categories[j]] = [doc.categories[j], doc.categories[i]];
      await save();
      draw();
    }

    // 끌어다 놓기: 다른 아이콘 위 → 그 앞에, 분류 빈 곳 → 그 분류 맨 뒤에
    async function dropOn(catId, beforeId) {
      const link = doc.items.find((l) => l.id === dragId);
      dragId = null;
      if (!link || link.id === beforeId) return;
      doc.items = doc.items.filter((l) => l !== link);
      link.cat = catId;
      const idx = beforeId ? doc.items.findIndex((l) => l.id === beforeId) : -1;
      if (idx >= 0) doc.items.splice(idx, 0, link);
      else doc.items.push(link);
      await save();
      draw();
    }

    function iconEl(l, big) {
      const ic = l.icon || {};
      if (ic.src) return el('div', { class: 'app-icon img' + (big ? ' big' : '') }, el('img', { src: ic.src, alt: '' }));
      return el('div', { class: 'app-icon' + (big ? ' big' : ''), style: { background: ic.color || l.color || LINK_COLORS[0] } }, ic.text || String(l.name || '?').trim().charAt(0));
    }

    function tile(l) {
      const t = el('div', {
        class: 'app-tile' + (editing ? ' wiggle' : ''),
        draggable: editing ? 'true' : null,
        title: l.url + (editing ? '' : '  (오른쪽 클릭: 아이콘 바꾸기)'),
        onclick: () => (editing ? editLink(l) : window.open(l.url, '_blank')),
        oncontextmenu: (e) => { e.preventDefault(); editIcon(l); },
      },
      iconEl(l),
      editing ? el('button', { class: 'icon-edit-badge', title: '아이콘 바꾸기', onclick: (e) => { e.stopPropagation(); editIcon(l); } }, '✎') : null,
      el('div', { class: 'app-name' }, l.name));
      t.addEventListener('dragstart', (e) => { dragId = l.id; e.dataTransfer.effectAllowed = 'move'; });
      t.addEventListener('dragover', (e) => e.preventDefault());
      t.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); dropOn(l.cat, l.id); });
      return t;
    }

    // ----- 사이트 로고 자동으로 가져오기 -----
    async function fetchLogo(l) {
      if (!window.api || !window.api.favicon) return false;
      try {
        const src = await window.api.favicon(l.url);
        if (src) { l.icon = { type: 'logo', src }; return true; }
      } catch (e) { /* 인터넷이 안 되면 글자 아이콘 유지 */ }
      return false;
    }

    let autoRunning = false;
    async function autoLogos() {
      if (autoRunning || !window.api) return;
      autoRunning = true;
      const todo = doc.items.filter((l) => !l.icon && !l.logoTried);
      for (const l of todo) {
        const ok = await fetchLogo(l);
        if (!ok) l.logoTried = true; // 못 찾은 사이트는 다시 묻지 않음 (아이콘 편집에서 다시 시도 가능)
        await save();
        if (currentPage === 'links' && !document.getElementById('modal-root').children.length) draw();
      }
      autoRunning = false;
    }

    // ----- 아이콘 편집 창 -----
    function editIcon(l) {
      const modalRoot = document.getElementById('modal-root');
      let draft = { ...(l.icon || { type: 'text', text: '', color: l.color }) };
      if (!draft.color) draft.color = l.color;
      let status = '';
      const close = () => { modalRoot.innerHTML = ''; };

      const fileInput = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
      fileInput.addEventListener('change', () => {
        const f = fileInput.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            // 128×128로 줄여서 저장 (가운데 맞춤)
            const c = document.createElement('canvas');
            c.width = c.height = 128;
            const k = Math.min(128 / img.width, 128 / img.height);
            const w = img.width * k;
            const h = img.height * k;
            c.getContext('2d').drawImage(img, (128 - w) / 2, (128 - h) / 2, w, h);
            draft = { type: 'image', src: c.toDataURL('image/png'), color: draft.color };
            status = '이미지를 넣었어요.';
            render();
          };
          img.onerror = () => { status = '⚠ 이 그림 파일은 열 수 없어요.'; render(); };
          img.src = reader.result;
        };
        reader.readAsDataURL(f);
      });

      function render() {
        const preview = { ...l, icon: draft };
        const textInput = el('input', { maxlength: 2, placeholder: l.name.trim().charAt(0), class: 'icon-text-input' });
        textInput.value = draft.src ? '' : (draft.text || '');
        textInput.addEventListener('input', () => { draft = { type: 'text', text: textInput.value.trim(), color: draft.color }; const pv = modalRoot.querySelector('.icon-preview'); if (pv) pv.replaceChildren(iconEl({ ...l, icon: draft }, true)); });
        const colorPick = el('input', { type: 'color', title: '다른 색' });
        colorPick.value = /^#[0-9a-f]{6}$/i.test(draft.color || '') ? draft.color : '#4f7cff';
        colorPick.addEventListener('input', () => { draft = { type: 'text', text: draft.src ? '' : draft.text, color: colorPick.value }; render(); });

        modalRoot.replaceChildren(el('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === e.currentTarget) close(); } },
          el('div', { class: 'modal' },
            el('h3', {}, '아이콘 바꾸기 – ' + l.name),
            el('div', { class: 'icon-preview' }, iconEl(preview, true)),
            el('div', { class: 'icon-opt' },
              el('div', { class: 'icon-opt-title' }, '사이트 로고'),
              el('button', {
                class: 'btn',
                onclick: async (e) => {
                  e.target.disabled = true;
                  status = '로고를 찾는 중…';
                  render();
                  const tmp = { ...l };
                  if (await fetchLogo(tmp)) { draft = { ...tmp.icon, color: draft.color }; status = '사이트 로고를 가져왔어요.'; }
                  else status = '⚠ 이 사이트에서 로고를 찾지 못했어요. 글자나 이미지로 정해 주세요.';
                  render();
                },
              }, '사이트에서 로고 가져오기')),
            el('div', { class: 'icon-opt' },
              el('div', { class: 'icon-opt-title' }, '글자·이모지'),
              textInput,
              el('div', { class: 'swatches' },
                LINK_COLORS.map((c) => el('button', {
                  class: 'swatch' + (!draft.src && draft.color === c ? ' on' : ''),
                  style: { background: c },
                  title: c,
                  onclick: () => { draft = { type: 'text', text: draft.src ? '' : draft.text, color: c }; render(); },
                })),
                colorPick)),
            el('div', { class: 'icon-opt' },
              el('div', { class: 'icon-opt-title' }, '내 이미지'),
              el('button', { class: 'btn', onclick: () => fileInput.click() }, '그림 파일 선택'),
              fileInput),
            status ? el('p', { class: status.startsWith('⚠') ? 'warn-text' : 'ok-text' }, status) : null,
            el('div', { class: 'modal-actions' },
              el('span', { class: 'spacer' }),
              el('button', { class: 'btn', onclick: close }, '취소'),
              el('button', {
                class: 'btn primary',
                onclick: async () => {
                  l.icon = draft.src || draft.text || draft.color !== l.color ? draft : null;
                  if (!l.icon) l.logoTried = true;
                  await save();
                  close();
                  draw();
                },
              }, '저장')))));
      }
      render();
    }

    function section(cat, idx) {
      const items = doc.items.filter((l) => l.cat === cat.id);
      const grid = el('div', { class: 'app-grid' },
        items.map(tile),
        el('div', { class: 'app-tile', onclick: () => editLink(null, cat.id) },
          el('div', { class: 'app-icon add' }, '+'),
          el('div', { class: 'app-name muted' }, '추가')));
      const sec = el('div', { class: 'link-section' + (editing ? ' editing' : '') },
        el('div', { class: 'link-section-head' },
          el('h3', {}, cat.name, el('span', { class: 'muted small' }, '  ' + items.length)),
          editing ? el('div', { class: 'head-actions' },
            el('button', { class: 'btn ghost small', title: '위로', onclick: () => moveCategory(cat, -1), disabled: idx === 0 }, '▲'),
            el('button', { class: 'btn ghost small', title: '아래로', onclick: () => moveCategory(cat, 1), disabled: idx === doc.categories.length - 1 }, '▼'),
            el('button', { class: 'btn ghost small', onclick: () => editCategory(cat) }, '이름 바꾸기'),
            el('button', { class: 'btn ghost small danger', onclick: () => deleteCategory(cat) }, '분류 삭제')) : null),
        grid);
      sec.addEventListener('dragover', (e) => { if (dragId) { e.preventDefault(); sec.classList.add('drop-target'); } });
      sec.addEventListener('dragleave', (e) => { if (!sec.contains(e.relatedTarget)) sec.classList.remove('drop-target'); });
      sec.addEventListener('drop', (e) => { e.preventDefault(); sec.classList.remove('drop-target'); dropOn(cat.id, null); });
      return sec;
    }

    function draw() {
      box.replaceChildren(
        el('div', { class: 'card-head' },
          el('h2', {}, menuLabel('links')),
          el('div', { class: 'head-actions' },
            editing ? el('span', { class: 'muted small' }, '아이콘을 눌러 수정하고, 끌어서 순서나 분류를 옮길 수 있어요') : null,
            editing ? el('button', { class: 'btn', onclick: () => editCategory(null) }, '+ 분류') : null,
            el('button', { class: 'btn' + (editing ? ' primary' : ''), onclick: () => { editing = !editing; draw(); } }, editing ? '완료' : '편집'),
          ),
        ),
        ...doc.categories.map(section),
      );
    }
    draw();
    autoLogos();
  },
});
