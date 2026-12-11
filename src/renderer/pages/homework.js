// 숙제 점검: + 버튼으로 숙제 카드를 만들고, 카드를 누르면 학생 이름 타일을 눌러 제출 체크
'use strict';

const Homework = {
  async list() { return DB.get('homework', []); },
  async students() {
    const s = await DB.get('students', []);
    return s.slice().sort((a, b) => (Number(a.no) || 999) - (Number(b.no) || 999));
  },
  count(hw, students) { return students.filter((s) => hw.done && hw.done[s.id]).length; },
  find(list, key) {
    const k = String(key || '').trim();
    return list.find((h) => h.title === k) || list.slice().reverse().find((h) => h.title.includes(k) || k.includes(h.title));
  },
};

registerPage('homework', {
  async render(root) {
    let list = await Homework.list();
    const students = await Homework.students();
    const save = () => DB.set('homework', list);
    const box = el('section', { class: 'card' });
    root.append(box);
    let showOld = false;

    // ----- 구글 클래스룸 -----
    let crMsg = '';
    const crDoc = typeof CR !== 'undefined' && CR.available() ? await CR.doc() : null;
    const crOn = !!(crDoc && crDoc.courseId);
    async function crRefresh(quiet) {
      if (!quiet) { crMsg = '클래스룸에서 제출 여부를 가져오는 중…'; draw(); }
      const r = await CR.syncHomework();
      list = await Homework.list();
      crMsg = r && r.errors ? '⚠ ' + (CR.lastError || '일부를 가져오지 못했어요') : r && r.n ? '✓ 클래스룸 과제 ' + r.n + '개의 제출 여부를 맞췄어요' : '';
      if (box.isConnected) draw();
    }
    async function crImport() {
      const r = await CR.importHomework();
      if (r === null) { await crRefresh(false); return; } // 새로 가져온 게 없으면 새로 고침만
      list = await Homework.list();
      crMsg = '✓ 가져와서 제출 여부를 맞췄어요';
      draw();
    }

    async function editHomework(hw) {
      const r = await UI.form({
        title: hw ? '숙제 수정' : '새 숙제',
        deletable: !!hw,
        fields: [
          { key: 'title', label: '숙제명', value: hw ? hw.title : '', required: true, placeholder: '수학익힘책 24~25쪽' },
          { key: 'given', label: '내준 날', type: 'date', value: hw ? hw.given : D.key(D.today()), required: true },
          { key: 'due', label: '마감일', type: 'date', value: hw ? hw.due : D.key(D.addDays(D.today(), 1)), required: true },
        ],
      });
      if (r === null) return;
      if (r === 'delete') {
        if (!(await UI.confirm('"' + hw.title + '" 숙제와 점검 기록을 지울까요?'))) return;
        list = list.filter((x) => x !== hw);
      } else if (hw) Object.assign(hw, r);
      else list.push({ id: uid(), ...r, done: {}, createdAt: new Date().toISOString() });
      await save();
      draw();
    }

    // 카드를 누르면 뜨는 점검 창: 학생 이름 타일을 눌러 제출 체크
    function openCheck(hw) {
      const modalRoot = document.getElementById('modal-root');
      const close = () => { modalRoot.innerHTML = ''; document.removeEventListener('keydown', onKey); draw(); };
      const onKey = (e) => { if (e.key === 'Escape' && modalRoot.querySelector('.hw-check')) close(); };
      document.addEventListener('keydown', onKey);

      function render() {
        hw.done = hw.done || {};
        const n = Homework.count(hw, students);
        const missing = students.filter((s) => !hw.done[s.id]);
        modalRoot.replaceChildren(el('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === e.currentTarget) close(); } },
          el('div', { class: 'modal wide hw-check' },
            el('div', { class: 'card-head' },
              el('div', {},
                el('h3', { style: { margin: 0 } }, hw.title),
                el('div', { class: 'muted small' }, '내준 날 ' + D.label(D.parse(hw.given)) + ' · 마감 ' + D.label(D.parse(hw.due)) + ' (' + DAYS[D.parse(hw.due).getDay()] + ')')),
              el('div', { class: 'hw-count' + (n === students.length && n ? ' all' : '') }, n + ' / ' + students.length + '명 제출')),
            students.length === 0
              ? el('div', { class: 'empty' }, '학급 명단이 비어 있어요. 먼저 학급 명단에 학생을 등록해 주세요.')
              : el('div', { class: 'hw-grid' }, students.map((s) => {
                const on = !!hw.done[s.id];
                return el('button', {
                  class: 'hw-tile' + (on ? ' on' : ''),
                  title: on ? '눌러서 제출 취소' : '눌러서 제출 체크',
                  onclick: async () => {
                    if (on) delete hw.done[s.id]; else hw.done[s.id] = new Date().toISOString();
                    await save();
                    render();
                  },
                },
                el('span', { class: 'hw-no' }, s.no),
                el('span', { class: 'hw-name' }, s.name),
                on ? el('span', { class: 'hw-mark' }, '✓') : null);
              })),
            missing.length && students.length
              ? el('p', { class: 'hw-missing' }, '미제출 ' + missing.length + '명: ' + missing.map((s) => s.name).join(', '))
              : (students.length ? el('p', { class: 'ok-text' }, '모두 제출했어요! 🎉') : null),
            el('div', { class: 'modal-actions' },
              el('button', { class: 'btn ghost small', onclick: async () => { students.forEach((s) => { hw.done[s.id] = hw.done[s.id] || new Date().toISOString(); }); await save(); render(); } }, '모두 제출'),
              el('button', { class: 'btn ghost small', onclick: async () => { if (await UI.confirm('"' + hw.title + '"의 체크를 모두 지울까요?', '초기화')) { hw.done = {}; await save(); } render(); } }, '초기화'),
              el('span', { class: 'spacer' }),
              el('button', { class: 'btn', onclick: () => { close(); editHomework(hw); } }, '숙제 수정'),
              el('button', { class: 'btn primary', onclick: close }, '닫기')))));
      }
      render();
    }

    function card(hw) {
      const n = Homework.count(hw, students);
      const total = students.length;
      const dd = D.diff(D.today(), D.parse(hw.due));
      const tag = dd < 0 ? '마감 지남' : dd === 0 ? '오늘 마감' : 'D-' + dd;
      const pct = total ? Math.round((n / total) * 100) : 0;
      return el('div', { class: 'hw-card' + (total && n === total ? ' complete' : ''), onclick: () => openCheck(hw) },
        el('div', { class: 'hw-card-top' },
          el('span', { class: 'dday ' + (dd < 0 ? '' : dd <= 1 ? 'urgent' : dd <= 3 ? 'soon' : '') }, tag),
          el('button', { class: 'icon-btn', title: '숙제 수정', onclick: (e) => { e.stopPropagation(); editHomework(hw); } }, '⋯')),
        el('div', { class: 'hw-card-title' }, hw.cw ? el('span', { class: 'cr-badge', title: '구글 클래스룸 과제 (제출 여부 자동)' }, 'C') : null, hw.title),
        el('div', { class: 'muted small' }, D.label(D.parse(hw.given)) + ' → ' + D.label(D.parse(hw.due))),
        el('div', { class: 'hw-bar' }, el('div', { class: 'hw-bar-fill', style: { width: pct + '%' } })),
        el('div', { class: 'hw-card-count' }, total ? n + ' / ' + total + '명' : '학급 명단 없음'));
    }

    function draw() {
      const todayKey = D.key(D.today());
      const sorted = list.slice().sort((a, b) => b.due.localeCompare(a.due) || String(b.createdAt).localeCompare(String(a.createdAt)));
      // 마감 지나고 모두 제출한 숙제는 "지난 숙제"로 접어 둠
      const isOld = (h) => h.due < todayKey && (!students.length || Homework.count(h, students) === students.length);
      const current = sorted.filter((h) => !isOld(h));
      const old = sorted.filter(isOld);
      box.replaceChildren(
        el('div', { class: 'card-head' },
          el('h2', {}, menuLabel('homework') + ' ', el('span', { class: 'muted' }, current.length + '개')),
          el('div', { class: 'head-actions' },
            crMsg ? el('span', { class: 'small ' + (crMsg.startsWith('⚠') ? 'warn-text' : 'muted') }, crMsg) : null,
            crOn ? el('button', { class: 'btn', title: '클래스룸 과제를 숙제로 가져오기 · 제출 여부 새로 고침', onclick: crImport }, '📥 클래스룸') : null,
            el('button', { class: 'btn primary', onclick: () => editHomework(null) }, '+ 숙제'))),
        list.length === 0
          ? el('div', { class: 'empty' }, '+ 숙제 버튼으로 숙제를 만들어 보세요. 카드를 누르면 학생 이름을 눌러 제출을 체크할 수 있어요.')
          : el('div', { class: 'hw-cards' }, current.map(card)),
        old.length ? el('div', { class: 'hw-old' },
          el('button', { class: 'btn ghost small', onclick: () => { showOld = !showOld; draw(); } }, (showOld ? '▾ ' : '▸ ') + '지난 숙제 ' + old.length + '개 (마감 지남·모두 제출)'),
          showOld ? el('div', { class: 'hw-cards' }, old.map(card)) : null) : null,
      );
    }
    draw();
    // 클래스룸 과제가 있으면 들어올 때마다 제출 여부를 조용히 새로 고침
    if (crOn && list.some((h) => h.cw)) crRefresh(true).catch(() => {});
  },
});
