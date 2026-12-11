// 학생 개인정보 설정 + 제미나이로 보내는 모든 요청이 거쳐 가는 곳
// privacy 데이터 = { gemini: 'names' | 'mask' | 'off' }
//  - names: 학생 이름을 그대로 보냄
//  - mask : 보내기 전에 학생 이름을 "학생#3" 같은 가명으로 바꾸고, 받은 답에서 다시 실제 이름으로 되돌림
//  - off  : 제미나이 기능을 쓰지 않음
'use strict';

const Privacy = {
  MODES: [
    { key: 'mask', label: '이름을 가려서 보내기 (추천)', desc: '보내기 전에 학생 이름을 "학생#3" 같은 가명으로 바꾸고, 결과가 오면 프로그램 안에서 실제 이름으로 되돌려요. 구글에는 이름이 가지 않아요.' },
    { key: 'names', label: '이름 그대로 보내기', desc: '가장 정확하게 정리돼요. 학교·교육청 지침에서 허용할 때만 고르세요.' },
    { key: 'off', label: '제미나이(AI) 기능 쓰지 않기', desc: '누가기록 정리, 평가 결과 추천, 나이스 문장 쓰기 같은 AI 기능을 끄고 직접 입력해요.' },
  ],
  async get() { return { gemini: 'names', ...((await DB.peek('privacy')) || {}) }; },
  async set(patch) { await DB.set('privacy', { ...(await Privacy.get()), ...patch, setAt: new Date().toISOString() }); },
  label(mode) { const m = Privacy.MODES.find((x) => x.key === mode); return m ? m.label.replace(' (추천)', '') : mode; },

  // 학생 이름 ↔ 가명
  masker(students) {
    const hasBatchim = (ch) => { const c = ch.charCodeAt(0) - 0xac00; return c >= 0 && c <= 11171 && c % 28 !== 0; };
    const list = (students || []).map((s, i) => ({ name: String(s.name || '').trim(), token: '학생#' + (i + 1) })).filter((x) => x.name.length >= 2);
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rules = [];
    list.slice().sort((a, b) => b.name.length - a.name.length).forEach((x) => {
      rules.push([new RegExp(esc(x.name), 'g'), x.token]);
    });
    // "하늘이가"처럼 성을 빼고 부르는 이름 (받침 있는 이름 + 이)
    list.forEach((x) => {
      const given = x.name.length === 3 ? x.name.slice(1) : null;
      if (given && hasBatchim(given.slice(-1))) rules.push([new RegExp(esc(given) + '(?=이)', 'g'), x.token]);
    });
    const byToken = Object.fromEntries(list.map((x) => [x.token, x.name]));
    return {
      mask: (t) => rules.reduce((s, [re, tok]) => s.replace(re, tok), String(t)),
      unmask: (t) => String(t).replace(/학생\s?#\s?(\d+)/g, (m, n) => byToken['학생#' + n] || m),
    };
  },
};

const AI = {
  // 키가 있고, 선생님이 AI를 끄지 않았을 때만 true
  async ready() {
    if (!window.api || !window.api.gemini) return false;
    if ((await Privacy.get()).gemini === 'off') return false;
    return !!(await window.api.gemini.status()).hasKey;
  },
  async generate(body) {
    const p = await Privacy.get();
    if (p.gemini === 'off') throw new Error('제미나이(AI) 기능을 쓰지 않도록 설정되어 있어요. 설정 → 학생 개인정보에서 바꿀 수 있어요.');
    if (p.gemini !== 'mask') return window.api.gemini.generate(body);
    const m = Privacy.masker((await DB.peek('students')) || []);
    const b = JSON.parse(JSON.stringify(body));
    const maskParts = (c) => (c && c.parts || []).forEach((part) => { if (typeof part.text === 'string') part.text = m.mask(part.text); });
    (b.contents || []).forEach(maskParts);
    if (b.systemInstruction) maskParts(b.systemInstruction);
    if (b.system_instruction) maskParts(b.system_instruction);
    const res = await window.api.gemini.generate(b);
    (res && res.candidates || []).forEach((c) => (c.content && c.content.parts || []).forEach((part) => { if (typeof part.text === 'string') part.text = m.unmask(part.text); }));
    return res;
  },

  // AI를 못 쓸 때 보여 줄 안내
  async whyNot() {
    return (await Privacy.get()).gemini === 'off'
      ? { title: '제미나이(AI) 기능이 꺼져 있어요', text: '설정 → 학생 개인정보에서 켤 수 있어요.' }
      : { title: '제미나이 키가 필요해요', text: '설정 → 제미나이에서 API 키를 넣어 주세요.' };
  },

  // 설정 화면·처음 안내에서 쓰는 고르기 칸
  modePicker(current, onPick) {
    return el('div', { class: 'pv-modes' }, Privacy.MODES.map((m) => {
      const r = el('input', { type: 'radio', name: 'pv-gemini' });
      r.checked = current === m.key;
      r.addEventListener('change', () => onPick(m.key));
      return el('label', { class: 'pv-mode' + (current === m.key ? ' on' : '') }, r,
        el('div', {}, el('b', {}, m.label), el('div', { class: 'muted small' }, m.desc)));
    }));
  },
};
