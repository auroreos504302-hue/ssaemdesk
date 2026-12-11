// 글씨체·글자 크기 (PC마다 설치된 글꼴이 달라서 이 PC에만 저장)
'use strict';

const UIFont = {
  KEY: 'ui-font',
  SAMPLE: '가나다라 쌤데스크 ABC abc 123',
  SIZES: [['작게', 0.9], ['보통', 1], ['크게', 1.1], ['아주 크게', 1.25]],
  // 학교 PC에 많이 깔려 있는 한글 글꼴 (설치된 것만 보여 줌)
  COMMON: ['맑은 고딕', '나눔고딕', '나눔바른고딕', '나눔스퀘어', '나눔스퀘어라운드', '나눔명조', '나눔손글씨 펜', 'Pretendard', 'Noto Sans KR', '본고딕', 'KoPub돋움체 Medium', 'KoPubWorld돋움체 Medium', '에스코어 드림 4 Regular', 'S-Core Dream 4 Regular', '함초롬돋움', '함초롬바탕', '굴림', '돋움', '바탕', '궁서', '한컴 말랑말랑 Regular', 'Gmarket Sans TTF Medium', '카페24 써라운드', 'IBM Plex Sans KR', '배달의민족 주아', 'BM JUA_TTF'],
  get() {
    try { return JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch (e) { return {}; }
  },
  async set(patch) {
    const v = { ...this.get(), ...patch };
    for (const k of Object.keys(v)) if (v[k] === null || v[k] === '') delete v[k];
    try { localStorage.setItem(this.KEY, JSON.stringify(v)); } catch (e) { /* 저장 못 해도 지금은 적용 */ }
    await this.apply();
  },
  quote: (f) => '"' + String(f).replace(/["\\]/g, '') + '"',
  loaded: new Set(),
  async apply() {
    const p = this.get();
    const root = document.documentElement;
    if (p.file && window.api && window.api.fonts && !this.loaded.has(p.file)) {
      try {
        const bytes = await window.api.fonts.readFile(p.file);
        if (bytes) {
          const face = new FontFace(p.family, bytes);
          await face.load();
          document.fonts.add(face);
          this.loaded.add(p.file);
        }
      } catch (e) { /* 파일이 없거나 깨졌으면 기본 글꼴 */ }
    }
    if (p.family) root.style.setProperty('--app-font', this.quote(p.family));
    else root.style.removeProperty('--app-font');
    if (window.api && window.api.setZoom) window.api.setZoom(p.zoom || 1);
  },
  // 설치돼 있는지: 기본 글꼴과 글자 폭이 달라지는지로 판단
  installed(name) {
    const c = (this._c = this._c || document.createElement('canvas').getContext('2d'));
    const text = '가나다라마바사 abcdefgWMi 0123';
    return ['monospace', 'serif', 'sans-serif'].some((base) => {
      c.font = '40px ' + base;
      const w0 = c.measureText(text).width;
      c.font = '40px ' + this.quote(name) + ', ' + base;
      return c.measureText(text).width !== w0;
    });
  },
  common() { return this.COMMON.filter((f) => this.installed(f)); },
  // 이 PC의 모든 글꼴
  async all() {
    let list = [];
    if (window.queryLocalFonts) {
      try { list = [...new Set((await window.queryLocalFonts()).map((f) => f.family))]; } catch (e) { /* 권한 없음 → 윈도우에 물어봄 */ }
    }
    if (!list.length && window.api && window.api.fonts) list = await window.api.fonts.list();
    const ko = (s) => /[가-힣]/.test(s);
    return list.filter(Boolean).sort((a, b) => (ko(b) - ko(a)) || a.localeCompare(b, 'ko'));
  },

  // 모든 글꼴에서 고르기 창 (글꼴마다 그 글씨로 보여 줌)
  async pick() {
    const modalRoot = document.getElementById('modal-root');
    const listBox = el('div', { class: 'font-list' }, el('p', { class: 'muted center' }, '글꼴 목록을 읽는 중…'));
    const search = el('input', { class: 'field-input', placeholder: '글꼴 이름 찾기 (예: 나눔)' });
    return new Promise(async (resolve) => {
      const done = (v) => { modalRoot.innerHTML = ''; resolve(v); };
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal font-modal' },
        el('h3', {}, '글씨체 고르기'),
        search,
        listBox,
        el('div', { class: 'modal-actions' }, el('span', { class: 'muted small' }, '눌러서 고르면 바로 바뀌어요'), el('span', { class: 'spacer' }), el('button', { class: 'btn', onclick: () => done(null) }, '닫기')))));
      const fonts = await UIFont.all();
      const cur = UIFont.get().family || '';
      const draw = () => {
        const q = search.value.trim().toLowerCase();
        const shown = fonts.filter((f) => !q || f.toLowerCase().includes(q)).slice(0, 300);
        listBox.replaceChildren(...(shown.length ? shown.map((f) => el('button', { class: 'font-item' + (f === cur ? ' on' : ''), onclick: () => done(f) },
          el('span', { class: 'font-name' }, f),
          el('span', { class: 'font-sample', style: { fontFamily: UIFont.quote(f) + ', sans-serif' } }, UIFont.SAMPLE)))
          : [el('p', { class: 'muted center' }, fonts.length ? '찾는 글꼴이 없어요.' : '글꼴 목록을 읽지 못했어요. 글꼴 파일을 직접 넣어 주세요.')]));
      };
      search.addEventListener('input', draw);
      draw();
      search.focus();
    });
  },

  // 글꼴 파일 넣기 → 글꼴 이름을 물어보고 적용
  addFile() {
    return new Promise((resolve) => {
      const inp = el('input', { type: 'file', accept: '.ttf,.otf,.woff,.woff2', style: 'display:none' });
      inp.addEventListener('change', async () => {
        const f = inp.files[0];
        inp.remove();
        if (!f) return resolve(null);
        try {
          const bytes = new Uint8Array(await f.arrayBuffer());
          const family = 'app-font-' + f.name.replace(/\.[^.]+$/, '');
          const face = new FontFace(family, bytes); // 먼저 읽히는지 확인
          await face.load();
          document.fonts.add(face);
          const saved = await window.api.fonts.saveFile(f.name, bytes);
          UIFont.loaded.add(saved);
          resolve({ family, file: saved, label: f.name.replace(/\.[^.]+$/, '') });
        } catch (e) {
          await UI.view({ title: '글꼴 파일을 쓸 수 없어요', rows: [['', '이 파일은 글꼴로 읽히지 않아요. .ttf / .otf / .woff2 파일인지 확인해 주세요.']], editable: false });
          resolve(null);
        }
      });
      document.body.append(inp);
      inp.click();
    });
  },

  // 설정 → 일반에 들어가는 줄들
  settingsRows(redraw) {
    const p = UIFont.get();
    const commons = UIFont.common();
    const curLabel = p.label || p.family || '';
    const sel = el('select', { class: 'cr-sel font-sel' },
      el('option', { value: '' }, '기본 (맑은 고딕)'),
      commons.map((f) => el('option', { value: f, style: { fontFamily: UIFont.quote(f) } }, f)),
      p.family && !commons.includes(p.family) ? el('option', { value: p.family }, curLabel) : null);
    sel.value = p.family || '';
    sel.addEventListener('change', async () => { await UIFont.set({ family: sel.value || null, file: sel.value === p.family ? p.file : null, label: sel.value === p.family ? p.label : null }); redraw(); });
    const size = el('select', { class: 'cr-sel' }, UIFont.SIZES.map(([n, v]) => el('option', { value: String(v) }, n + (v === 1 ? '' : ' (' + Math.round(v * 100) + '%)'))));
    size.value = String(p.zoom || 1);
    size.addEventListener('change', async () => { await UIFont.set({ zoom: Number(size.value) === 1 ? null : Number(size.value) }); redraw(); });
    return [
      el('div', { class: 'setting-row' }, el('span', {}, '글씨체'), sel,
        el('button', { class: 'btn small', onclick: async () => { const f = await UIFont.pick(); if (f) { await UIFont.set({ family: f, file: null, label: null }); redraw(); } } }, '모든 글꼴에서 고르기…'),
        window.api && window.api.fonts ? el('button', { class: 'btn ghost small', title: '설치하지 않은 글꼴 파일(.ttf, .otf)을 이 프로그램에서만 써요', onclick: async () => { const r = await UIFont.addFile(); if (r) { await UIFont.set(r); redraw(); } } }, '글꼴 파일 넣기…') : null),
      el('div', { class: 'setting-row' }, el('span', {}, '미리보기'), el('span', { class: 'font-preview' }, UIFont.SAMPLE)),
      el('div', { class: 'setting-row' }, el('span', {}, '글자 크기'), size, el('span', { class: 'muted small' }, '화면 전체가 함께 커지거나 작아져요')),
    ];
  },
};

UIFont.apply();
