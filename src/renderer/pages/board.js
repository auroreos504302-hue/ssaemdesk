// 패들렛(Padlet) 선반형 보드 — 업무 메모와 수업자료가 함께 씁니다.
// - 섹션(세로 열)마다 카드를 붙이고 끌어서 옮기기
// - 📌 위에 고정: 고정한 카드는 보드 맨 위 줄에 모여서 늘 보임
// - 크기 조절: 섹션은 오른쪽 끝, 카드는 오른쪽 아래 모서리를 끌어서 (두 번 누르면 원래대로)
// - 사이트 링크: 카드마다 자주 가는 사이트를 로고 버튼으로 붙일 수 있음
// - 잠금 카드(업무 메모만): 마스터 비밀번호로 암호화해서 저장
'use strict';

const MEMO_COLORS = {
  흰색: '#ffffff', 빨강: '#fde2e1', 주황: '#ffe8cc', 노랑: '#fff6bf', 초록: '#dcf5e3', 파랑: '#dde9ff', 보라: '#ece4ff',
};

// ---------- 잠금 카드 암호화 (AES-GCM, 비밀번호 → PBKDF2 키) ----------
const MemoLock = {
  key: null, // 프로그램을 켜 둔 동안만 기억
  b64: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))),
  unb64: (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
  async derive(password, saltB64) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: this.unb64(saltB64), iterations: 210000, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  },
  async encrypt(text, key = this.key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
    return { iv: this.b64(iv), ct: this.b64(ct) };
  },
  async decrypt(obj, key = this.key) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: this.unb64(obj.iv) }, key, this.unb64(obj.ct));
    return new TextDecoder().decode(pt);
  },
};

// 사이트 로고 (한 번 받은 것은 기억)
const BoardIcons = {
  cache: {},
  async get(url) {
    let host;
    try { host = new URL(url).host; } catch (e) { return null; }
    if (host in this.cache) return this.cache[host];
    this.cache[host] = null;
    if (window.api && window.api.favicon) {
      try { this.cache[host] = (await window.api.favicon(url)) || null; } catch (e) { /* 글자 아이콘 */ }
    }
    return this.cache[host];
  },
};

// "이름 | 주소" 또는 "주소" 한 줄씩 → [{name, url}]
function parseBoardLinks(text) {
  return String(text || '').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^(.*?)\s*[|｜]\s*(\S+)$/);
    let name = m ? m[1].trim() : '';
    let url = m ? m[2] : line;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
    if (!name) { try { name = new URL(url).host.replace(/^www\./, ''); } catch (e) { name = url; } }
    return { name, url };
  });
}
const boardLinksText = (links) => (links || []).map((l) => l.name + ' | ' + l.url).join('\n');

// cfg: { docName, defaults(), lockable, addLabel, itemName, hint, withLinks }
function renderPadBoard(root, cfg) {
  return (async () => {
    const doc = await DB.get(cfg.docName, cfg.defaults());
    const save = () => { doc.updatedAt = new Date().toISOString(); return DB.set(cfg.docName, doc); };
    const box = el('section', { class: 'padlet' });
    root.append(box);
    let drag = null;
    const item = cfg.itemName || '메모';

    // ----- 마스터 비밀번호 (잠금 카드) -----
    async function ensureUnlocked() {
      if (MemoLock.key) return true;
      if (!doc.lock) {
        const r = await UI.form({
          title: '잠금 비밀번호 만들기',
          submitLabel: '만들기',
          fields: [
            { key: 'pw', label: '잠금 카드에 쓸 비밀번호 (6자 이상)', type: 'password', required: true },
            { key: 'pw2', label: '한 번 더 입력', type: 'password', required: true },
            { key: 'ok', label: '이 비밀번호를 잊으면 잠금 카드 내용을 되살릴 수 없다는 것을 확인했어요', type: 'checkbox' },
          ],
        });
        if (!r || r === 'delete') return false;
        if (r.pw.length < 6 || r.pw !== r.pw2 || !r.ok) {
          await UI.view({ title: '비밀번호를 만들지 못했어요', rows: [['', r.pw !== r.pw2 ? '두 비밀번호가 달라요.' : r.pw.length < 6 ? '6자 이상으로 정해 주세요.' : '확인 칸에 체크해 주세요.']], editable: false });
          return false;
        }
        const salt = MemoLock.b64(crypto.getRandomValues(new Uint8Array(16)));
        const key = await MemoLock.derive(r.pw, salt);
        doc.lock = { salt, check: await MemoLock.encrypt('teacher-desk-ok', key) };
        MemoLock.key = key;
        await save();
        return true;
      }
      const r = await UI.form({ title: '잠금 풀기', submitLabel: '열기', fields: [{ key: 'pw', label: '잠금 비밀번호', type: 'password', required: true }] });
      if (!r || r === 'delete') return false;
      const key = await MemoLock.derive(r.pw, doc.lock.salt);
      try {
        if ((await MemoLock.decrypt(doc.lock.check, key)) !== 'teacher-desk-ok') throw new Error();
      } catch (e) {
        await UI.view({ title: '비밀번호가 맞지 않아요', rows: [['', '다시 시도해 주세요.']], editable: false });
        return false;
      }
      MemoLock.key = key;
      draw();
      return true;
    }

    // ----- 카드 쓰기/수정 -----
    async function editPost(post, colId, pinned) {
      let body = post ? post.body : '';
      if (post && post.locked) {
        if (!(await ensureUnlocked())) return;
        body = await MemoLock.decrypt(post.enc);
      }
      const fields = [
        { key: 'title', label: '제목', value: post ? post.title : '', required: true, placeholder: cfg.titlePlaceholder || '' },
        { key: 'body', label: '내용', type: 'textarea', rows: 6, value: body, placeholder: '자유롭게 적어 주세요. 주소(https://…)는 누르면 열려요.' },
      ];
      if (cfg.withLinks) {
        fields.push({ key: 'links', label: '사이트 링크 (한 줄에 하나, "이름 | 주소" 또는 주소만)', type: 'textarea', rows: 3, value: boardLinksText(post && post.links), placeholder: '에듀넷 | https://www.edunet.net\nhttps://www.youtube.com' });
      }
      fields.push(
        { key: 'color', label: '카드 색', type: 'select', options: Object.keys(MEMO_COLORS), value: post ? post.color : '흰색' },
        { key: 'col', label: '섹션', type: 'select', options: doc.columns.map((c) => c.name), value: (doc.columns.find((c) => c.id === (post ? post.col : colId)) || doc.columns[0]).name },
        { key: 'pinned', label: '📌 보드 맨 위에 고정', type: 'checkbox', value: post ? !!post.pinned : !!pinned },
      );
      if (cfg.lockable) fields.push({ key: 'locked', label: '🔒 잠금 카드 (계정·비밀번호용, 내용을 암호화해서 저장)', type: 'checkbox', value: post ? post.locked : false });
      const r = await UI.form({ title: post ? item + ' 수정' : item + ' 추가', deletable: !!post, fields });
      if (r === null) return;
      if (r === 'delete') {
        if (!(await UI.confirm('"' + post.title + '" ' + item + '를 지울까요?'))) return;
        doc.posts = doc.posts.filter((p) => p !== post);
      } else {
        if (r.locked && !(await ensureUnlocked())) return;
        const col = (doc.columns.find((c) => c.name === r.col) || doc.columns[0]).id;
        const next = { title: r.title, color: r.color, col, pinned: !!r.pinned, locked: !!r.locked, updatedAt: new Date().toISOString() };
        if (cfg.withLinks) next.links = parseBoardLinks(r.links);
        if (r.locked) { next.enc = await MemoLock.encrypt(r.body); next.body = ''; } else { next.body = r.body; next.enc = null; }
        if (post) {
          const moved = post.col !== col;
          Object.assign(post, next);
          if (moved) { doc.posts = doc.posts.filter((p) => p !== post); doc.posts.push(post); }
        } else doc.posts.push({ id: uid(), ...next });
      }
      await save();
      draw();
    }

    async function openPost(post) {
      if (!post.locked) return editPost(post);
      if (!(await ensureUnlocked())) return;
      const text = await MemoLock.decrypt(post.enc);
      const r = await UI.view({ title: '🔒 ' + post.title, rows: [['내용', text]] });
      if (r === 'edit') editPost(post);
      if (r === 'delete' && (await UI.confirm('"' + post.title + '" ' + item + '를 지울까요?'))) {
        doc.posts = doc.posts.filter((p) => p !== post);
        await save();
        draw();
      }
    }

    async function togglePin(post) {
      post.pinned = !post.pinned;
      await save();
      draw();
    }

    // ----- 섹션 -----
    async function editColumn(col) {
      const r = await UI.form({ title: col ? '섹션 이름 바꾸기' : '섹션 추가', fields: [{ key: 'name', label: '섹션 이름', value: col ? col.name : '', required: true, placeholder: cfg.sectionPlaceholder || '' }] });
      if (!r || r === 'delete') return;
      if (doc.columns.some((c) => c.name === r.name && c !== col)) {
        await UI.view({ title: '같은 이름의 섹션이 있어요', rows: [['', '다른 이름을 입력해 주세요.']], editable: false });
        return;
      }
      if (col) col.name = r.name; else doc.columns.push({ id: uid(), name: r.name });
      await save();
      draw();
    }

    async function deleteColumn(col) {
      const n = doc.posts.filter((p) => p.col === col.id).length;
      if (doc.columns.length === 1) {
        await UI.view({ title: '섹션을 지울 수 없어요', rows: [['', '섹션이 하나는 있어야 해요.']], editable: false });
        return;
      }
      if (!(await UI.confirm('"' + col.name + '" 섹션' + (n ? '과 안의 ' + item + ' ' + n + '개' : '') + '를 지울까요?'))) return;
      doc.posts = doc.posts.filter((p) => p.col !== col.id);
      doc.columns = doc.columns.filter((c) => c !== col);
      await save();
      draw();
    }

    async function moveColumn(col, dir) {
      const i = doc.columns.indexOf(col);
      const j = i + dir;
      if (j < 0 || j >= doc.columns.length) return;
      [doc.columns[i], doc.columns[j]] = [doc.columns[j], doc.columns[i]];
      await save();
      draw();
    }

    // colId === null → 고정 줄로
    async function dropPost(colId, beforeId, toPinned) {
      const post = doc.posts.find((p) => p.id === drag);
      drag = null;
      if (!post || post.id === beforeId) return;
      doc.posts = doc.posts.filter((p) => p !== post);
      post.pinned = !!toPinned;
      if (colId) post.col = colId;
      const idx = beforeId ? doc.posts.findIndex((p) => p.id === beforeId) : -1;
      if (idx >= 0) doc.posts.splice(idx, 0, post); else doc.posts.push(post);
      await save();
      draw();
    }

    // 글 속 주소를 누를 수 있는 링크로
    function linkify(text) {
      const parts = String(text || '').split(/(https?:\/\/[^\s]+)/g);
      return parts.map((p) => (/^https?:\/\//.test(p)
        ? el('a', { href: '#', onclick: (e) => { e.preventDefault(); e.stopPropagation(); window.open(p, '_blank'); } }, p)
        : p));
    }

    function fmtDate(iso) {
      const d = new Date(iso);
      return isNaN(d) ? '' : (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
    }

    function linkChip(l) {
      const letter = el('span', { class: 'pad-link-ico txt' }, (l.name || '?').trim().charAt(0));
      const chip = el('a', {
        class: 'pad-link', href: '#', title: l.url,
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); window.open(l.url, '_blank'); },
      }, letter, el('span', { class: 'pad-link-name' }, l.name));
      BoardIcons.get(l.url).then((src) => { if (src) letter.replaceWith(el('img', { class: 'pad-link-ico', src, alt: '' })); });
      return chip;
    }

    // 크기 조절 손잡이 (카드 오른쪽 아래). 섹션 안에서는 높이만, 고정 줄에서는 너비·높이 모두
    function sizeGrip(c, post, both) {
      const grip = el('div', { class: 'pad-card-resize', title: '끌어서 크기 조절 (두 번 누르면 원래대로)' });
      grip.addEventListener('click', (e) => e.stopPropagation());
      grip.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        c.draggable = false;
        const r0 = c.getBoundingClientRect();
        const sx = e.clientX, sy = e.clientY;
        document.body.classList.add('resizing-card');
        const move = (ev) => {
          c.style.height = Math.min(900, Math.max(70, r0.height + ev.clientY - sy)) + 'px';
          if (both) c.style.width = Math.min(900, Math.max(180, r0.width + ev.clientX - sx)) + 'px';
        };
        const up = async () => {
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', up);
          document.body.classList.remove('resizing-card');
          c.draggable = true;
          if (c.style.height) post.h = Math.round(parseFloat(c.style.height));
          if (both && c.style.width) post.w = Math.round(parseFloat(c.style.width));
          await save();
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
      });
      grip.addEventListener('dblclick', async (e) => {
        e.stopPropagation();
        delete post.h;
        if (both) delete post.w;
        await save();
        draw();
      });
      return grip;
    }

    function card(post, inPins) {
      const links = post.links && post.links.length ? el('div', { class: 'pad-links' }, post.links.map(linkChip)) : null;
      const c = el('div', {
        class: 'pad-card' + (post.locked ? ' locked' : '') + (post.h ? ' sized' : '') + (post.pinned ? ' pinned' : ''),
        draggable: 'true',
        style: { background: MEMO_COLORS[post.color] || '#fff' },
        onclick: () => openPost(post),
      },
      el('div', { class: 'pad-card-top' },
        el('div', { class: 'pad-title' }, post.locked ? '🔒 ' : '', post.title),
        el('button', {
          class: 'pad-pin' + (post.pinned ? ' on' : ''),
          title: post.pinned ? '고정 풀기' : '보드 맨 위에 고정',
          onclick: (e) => { e.stopPropagation(); togglePin(post); },
        }, '📌')),
      el('div', { class: 'pad-scroll' },
        post.locked
          ? el('div', { class: 'pad-body muted' }, '잠긴 ' + item + '예요. 눌러서 보기')
          : (post.body ? el('div', { class: 'pad-body' }, linkify(post.body)) : null),
        links),
      el('div', { class: 'pad-foot' }, fmtDate(post.updatedAt)));
      if (post.h) c.style.height = post.h + 'px';
      if (inPins && post.w) c.style.width = post.w + 'px';
      c.append(sizeGrip(c, post, inPins));
      c.addEventListener('dragstart', (e) => { drag = post.id; e.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); });
      c.addEventListener('dragend', () => c.classList.remove('dragging'));
      c.addEventListener('dragover', (e) => e.preventDefault());
      c.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); dropPost(inPins ? null : post.col, post.id, inPins); });
      return c;
    }

    function pinStrip() {
      const pins = doc.posts.filter((p) => p.pinned);
      const strip = el('div', { class: 'pad-pins' + (pins.length ? '' : ' empty') },
        el('div', { class: 'pad-pins-head' }, '📌 고정', pins.length ? el('span', { class: 'muted small' }, pins.length) : null),
        pins.length
          ? el('div', { class: 'pad-pins-row' }, pins.map((p) => card(p, true)))
          : el('div', { class: 'pad-pins-hint' }, '카드의 📌를 누르거나 여기로 끌어 놓으면 늘 보이게 고정돼요'));
      strip.addEventListener('dragover', (e) => { if (drag) { e.preventDefault(); strip.classList.add('drop-target'); } });
      strip.addEventListener('dragleave', (e) => { if (!strip.contains(e.relatedTarget)) strip.classList.remove('drop-target'); });
      strip.addEventListener('drop', (e) => { e.preventDefault(); strip.classList.remove('drop-target'); dropPost(null, null, true); });
      return strip;
    }

    function column(col, i) {
      const posts = doc.posts.filter((p) => p.col === col.id && !p.pinned);
      const colEl = el('div', { class: 'pad-col' },
        el('div', { class: 'pad-col-head' },
          el('span', { class: 'pad-col-name', title: '눌러서 이름 바꾸기', onclick: () => editColumn(col) }, col.name),
          el('span', { class: 'muted small' }, posts.length),
          el('span', { class: 'spacer' }),
          el('button', { class: 'icon-btn', title: '왼쪽으로', disabled: i === 0, onclick: () => moveColumn(col, -1) }, '‹'),
          el('button', { class: 'icon-btn', title: '오른쪽으로', disabled: i === doc.columns.length - 1, onclick: () => moveColumn(col, 1) }, '›'),
          el('button', { class: 'icon-btn', title: '섹션 삭제', onclick: () => deleteColumn(col) }, '×')),
        el('button', { class: 'pad-add', title: item + ' 추가', onclick: () => editPost(null, col.id) }, '+'),
        el('div', { class: 'pad-cards' }, posts.map((p) => card(p, false))));
      // 섹션 너비: 오른쪽 끝 손잡이를 끌어서 조절 (두 번 누르면 기본 너비)
      colEl.style.flexBasis = (col.width || 280) + 'px';
      const grip = el('div', { class: 'pad-col-resize', title: '끌어서 섹션 너비 조절 (두 번 누르면 원래대로)' });
      grip.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startW = colEl.getBoundingClientRect().width;
        document.body.classList.add('resizing');
        const move = (ev) => { colEl.style.flexBasis = Math.min(800, Math.max(180, startW + ev.clientX - startX)) + 'px'; };
        const up = async () => {
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', up);
          document.body.classList.remove('resizing');
          col.width = Math.round(parseFloat(colEl.style.flexBasis));
          await save();
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
      });
      grip.addEventListener('dblclick', async () => { delete col.width; await save(); draw(); });
      colEl.append(grip);
      colEl.addEventListener('dragover', (e) => { if (drag) { e.preventDefault(); colEl.classList.add('drop-target'); } });
      colEl.addEventListener('dragleave', (e) => { if (!colEl.contains(e.relatedTarget)) colEl.classList.remove('drop-target'); });
      colEl.addEventListener('drop', (e) => { e.preventDefault(); colEl.classList.remove('drop-target'); dropPost(col.id, null, false); });
      return colEl;
    }

    function draw() {
      box.replaceChildren(
        el('div', { class: 'pad-header' },
          el('div', { class: 'pad-header-text' },
            el('h2', { class: 'pad-board-title', title: '눌러서 이름 바꾸기', onclick: async () => {
              const r = await UI.form({ title: '보드 이름', fields: [{ key: 't', label: '이름', value: doc.title, required: true }] });
              if (r && r !== 'delete') { doc.title = r.t; await save(); draw(); }
            } }, doc.title),
            el('div', { class: 'muted small' }, cfg.hint || '카드를 끌어서 옮기고, 오른쪽 아래 모서리를 끌어 크기를 바꿀 수 있어요')),
          el('div', { class: 'head-actions' },
            cfg.lockable && doc.lock ? el('button', { class: 'btn', onclick: () => { if (MemoLock.key) { MemoLock.key = null; draw(); } else ensureUnlocked(); } },
              MemoLock.key ? '🔓 잠금 카드 다시 잠그기' : '🔒 잠금 풀기') : null,
            el('button', { class: 'btn', onclick: () => editColumn(null) }, '+ 섹션'),
            el('button', { class: 'btn primary', onclick: () => editPost(null, doc.columns[0].id) }, '+ ' + item))),
        pinStrip(),
        el('div', { class: 'pad-board' },
          doc.columns.map(column)),
      );
    }
    draw();
  })();
}
