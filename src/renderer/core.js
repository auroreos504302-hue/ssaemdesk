// 모든 화면이 함께 쓰는 공통 기능 모음
'use strict';

// ---------- 화면 요소 만들기 ----------
// el('div', { class: 'card', onclick: fn }, '글자', 자식요소...)
// append/prepend/replaceChildren에 null·undefined·false가 섞여 들어가도 화면에 "null"이 찍히지 않게
for (const m of ['append', 'prepend', 'replaceChildren']) {
  for (const P of [Element.prototype, DocumentFragment.prototype]) {
    const orig = P[m];
    P[m] = function (...xs) { return orig.apply(this, xs.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false)); };
  }
}

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

// replaceChildren에 null(조건부로 빠진 항목)이나 배열이 섞여 들어와도 안전하게 처리
(() => {
  const original = Element.prototype.replaceChildren;
  Element.prototype.replaceChildren = function (...kids) {
    return original.apply(this, kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  };
})();

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ---------- 데이터 저장 ----------
// Electron 안에서는 window.api(파일 저장), 브라우저에서 미리보기할 때는 localStorage 사용
const DB = {
  cache: {},
  async get(name, fallback) {
    if (name in this.cache) return this.cache[name];
    let value = null;
    if (window.api) value = await window.api.load(name);
    else {
      try { value = JSON.parse(localStorage.getItem('td-' + name)); } catch (e) { value = null; }
    }
    this.cache[name] = value ?? structuredClone(fallback);
    return this.cache[name];
  },
  // 캐시를 건드리지 않고 지금 값만 읽기 (없으면 null)
  async peek(name) {
    if (name in this.cache) return this.cache[name];
    if (window.api) return (await window.api.load(name)) ?? null;
    try { return JSON.parse(localStorage.getItem('td-' + name)); } catch (e) { return null; }
  },
  async set(name, value) {
    this.cache[name] = value;
    if (window.api) await window.api.save(name, value);
    else {
      try { localStorage.setItem('td-' + name, JSON.stringify(value)); } catch (e) { /* 미리보기 전용 */ }
    }
  },
};

// 다른 PC에서 바꾼 내용이 드라이브에서 내려오면 화면을 새로 그림
if (window.api && window.api.onDataChanged) {
  window.api.onDataChanged((names) => {
    names.forEach((n) => { delete DB.cache[n]; });
    if (typeof refreshCurrentPage === 'function') refreshCurrentPage();
  });
}

// 오류 메시지에서 Electron이 붙이는 앞부분 떼기
function cleanError(e) {
  return String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

// ---------- 날짜 도우미 ----------
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const D = {
  key(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  },
  parse(k) {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(y, m - 1, d);
  },
  today() {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), t.getDate());
  },
  addDays(d, n) {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  },
  monday(d) { // 그 주의 월요일
    const day = d.getDay();
    return D.addDays(d, day === 0 ? -6 : 1 - day);
  },
  diff(a, b) { // b - a (일)
    return Math.round((b - a) / 86400000);
  },
  label(d) {
    return (d.getMonth() + 1) + '/' + d.getDate();
  },
  weekOfMonth(d) { // 그 주의 목요일이 속한 달 기준 몇째 주
    const thu = D.addDays(D.monday(d), 3);
    const first = new Date(thu.getFullYear(), thu.getMonth(), 1);
    const firstThu = D.addDays(first, (4 - first.getDay() + 7) % 7);
    return { month: thu.getMonth() + 1, week: Math.floor(D.diff(firstThu, thu) / 7) + 1 };
  },
};

// ---------- 입력 창(모달) ----------
// const r = await UI.form({ title, fields: [{ key, label, type, value, options }], deletable })
// r === null → 취소, r === 'delete' → 삭제, 그 외 → 입력값 객체
const UI = {
  form({ title, fields, deletable = false, submitLabel = '저장' }) {
    return new Promise((resolve) => {
      const root = document.getElementById('modal-root');
      const inputs = {};
      const close = (result) => {
        root.innerHTML = '';
        document.removeEventListener('keydown', onKey);
        resolve(result);
      };
      const errorBox = el('div', { class: 'form-error' });
      const submit = () => {
        const out = {};
        for (const f of fields) {
          const inp = inputs[f.key];
          out[f.key] = f.type === 'checkbox' ? inp.checked : inp.value.trim();
          if (f.required && !out[f.key]) {
            errorBox.textContent = f.label + '을(를) 입력해 주세요.';
            inp.focus();
            return;
          }
        }
        close(out);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') close(null);
        if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') submit();
      };
      document.addEventListener('keydown', onKey);

      const body = fields.map((f) => {
        let inp;
        if (f.type === 'swatch') {
          // 색깔 고르기: 동그라미를 눌러 선택 (값은 숨은 칸에 저장)
          inp = el('input', { type: 'hidden' });
          inp.value = f.value || Object.keys(f.colors)[0];
          const dots = Object.entries(f.colors).map(([name, c]) => {
            const b = el('button', {
              type: 'button',
              class: 'swatch-dot' + (name === inp.value ? ' on' : ''),
              title: name,
              style: { background: c.bg, color: c.fg, borderColor: c.fg },
              onclick: () => {
                inp.value = name;
                dots.forEach((x) => x.classList.toggle('on', x === b));
              },
            }, name);
            return b;
          });
          inputs[f.key] = inp;
          return el('div', { class: 'field' }, el('span', {}, f.label), el('div', { class: 'swatch-row' }, dots, inp));
        }
        if (f.type === 'textarea') inp = el('textarea', { rows: f.rows || 4, placeholder: f.placeholder || '' });
        else if (f.type === 'select') inp = el('select', {}, (f.options || []).map((o) => el('option', { value: o }, o)));
        else inp = el('input', { type: f.type || 'text', placeholder: f.placeholder || '' });
        let listEl = null;
        if (f.list && f.list.length) { // 고를 수 있는 보기 + 직접 입력
          const lid = 'dl-' + Math.random().toString(36).slice(2, 8);
          listEl = el('datalist', { id: lid }, f.list.map((o) => el('option', { value: o })));
          inp.setAttribute('list', lid);
        }
        if (f.type === 'checkbox') inp.checked = !!f.value;
        else inp.value = f.value ?? '';
        inp.addEventListener('input', () => { errorBox.textContent = ''; });
        inputs[f.key] = inp;
        return el('label', { class: 'field' + (f.type === 'checkbox' ? ' field-check' : '') }, el('span', {}, f.label), inp, listEl);
      });

      const box = el('div', { class: 'modal' },
        el('h3', {}, title),
        body,
        errorBox,
        el('div', { class: 'modal-actions' },
          deletable ? el('button', { class: 'btn danger', onclick: () => close('delete') }, '삭제') : null,
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn', onclick: () => close(null) }, '취소'),
          el('button', { class: 'btn primary', onclick: submit }, submitLabel),
        ),
      );
      root.append(el('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === e.currentTarget) close(null); } }, box));
      const first = body[0] && body[0].querySelector('input:not([type=hidden]),textarea,select');
      if (first) first.focus();
    });
  },
};

// 내용 보기 창: rows = [[라벨, 값], …]
// 결과: 'edit' | 'delete' | null
// extra = [{ label, value, primary }] → 그 버튼을 누르면 value를 돌려줌
UI.view = function ({ title, rows, editable = true, extra = [] }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const close = (r) => {
      root.innerHTML = '';
      document.removeEventListener('keydown', onKey);
      resolve(r);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    const shown = rows.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '');
    root.append(el('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === e.currentTarget) close(null); } },
      el('div', { class: 'modal' },
        el('h3', {}, title),
        el('dl', { class: 'view-rows' }, shown.map(([k, v]) => [el('dt', {}, k), el('dd', {}, String(v))])),
        el('div', { class: 'modal-actions' },
          editable ? el('button', { class: 'btn danger', onclick: () => close('delete') }, '삭제') : null,
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn', onclick: () => close(null) }, '닫기'),
          editable ? el('button', { class: 'btn' + (extra.some((x) => x.primary) ? '' : ' primary'), onclick: () => close('edit') }, '수정') : null,
          extra.map((x) => el('button', { class: 'btn' + (x.primary ? ' primary' : ''), onclick: () => close(x.value) }, x.label))))));
  });
};

// 확인 창: true / false
UI.confirm = function (message, okLabel = '삭제') {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const close = (r) => { root.innerHTML = ''; document.removeEventListener('keydown', onKey); resolve(r); };
    const onKey = (e) => { if (e.key === 'Escape') close(false); if (e.key === 'Enter') close(true); };
    document.addEventListener('keydown', onKey);
    root.append(el('div', { class: 'modal-back' },
      el('div', { class: 'modal' },
        el('p', { class: 'confirm-text' }, message),
        el('div', { class: 'modal-actions' },
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn', onclick: () => close(false) }, '취소'),
          el('button', { class: 'btn primary', onclick: () => close(true) }, okLabel)))));
  });
};

// ---------- 화면(메뉴) 등록 ----------
const Pages = {};
function registerPage(id, page) {
  Pages[id] = page;
}
