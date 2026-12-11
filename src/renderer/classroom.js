// 구글 클래스룸 연결 (읽기만): 숙제 점검·평가에 제출 상태와 점수를 가져옵니다.
// 데이터 classroom = { courseId, courseName, map: { 클래스룸 userId: 학급 명단 학생 id }, cutoffs: { good, ok }, lastSync }
'use strict';

const CR = {
  async doc() {
    const d = await DB.peek('classroom');
    return { map: {}, cutoffs: { good: 80, ok: 50 }, ...(d || {}) };
  },
  save(d) { return DB.set('classroom', d); },
  available() { return !!(window.api && window.api.classroom); },
  err(e) { return cleanError(e).replace(/\[(API_OFF|NEED_LOGIN)\]\s*/, ''); },
  // 점수(%) → 잘함·보통·노력요함
  level(pct, cutoffs) {
    const c = cutoffs || { good: 80, ok: 50 };
    return pct >= c.good ? '잘함' : pct >= c.ok ? '보통' : '노력요함';
  },
  async students() {
    return ((await DB.get('students', [])) || []).slice().sort((a, b) => (Number(a.no) || 999) - (Number(b.no) || 999));
  },
  // 이름으로 학급 명단과 짝짓기 (띄어쓰기·성 이름 순서가 달라도)
  norm: (s) => String(s || '').replace(/\s+/g, '').toLowerCase(),
  autoMatch(crStudents, students, map) {
    const out = { ...(map || {}) };
    const taken = new Set(Object.values(out));
    for (const c of crStudents) {
      if (out[c.userId] && students.some((s) => s.id === out[c.userId])) continue;
      const names = [c.name, c.family + c.given, c.given + c.family].map(CR.norm).filter(Boolean);
      const hit = students.find((s) => !taken.has(s.id) && names.includes(CR.norm(s.name)));
      if (hit) { out[c.userId] = hit.id; taken.add(hit.id); }
    }
    return out;
  },

  // ----- 준비 상태 확인: 안 됐으면 무엇을 해야 하는지 알려 주고 false -----
  async ready() {
    if (!CR.available()) { await UI.view({ title: '클래스룸', rows: [['', '미리보기 모드에서는 쓸 수 없어요.']], editable: false }); return null; }
    const info = await window.api.classroom.info();
    const doc = await CR.doc();
    if (!info.loggedIn || !info.ready || !doc.courseId) {
      const r = await UI.view({
        title: '클래스룸 연결이 필요해요',
        rows: [['', !info.loggedIn ? '먼저 설정에서 구글 로그인을 해 주세요.' : !info.ready ? '설정 → 구글 클래스룸에서 "클래스룸 연결"을 먼저 해 주세요.' : '설정 → 구글 클래스룸에서 수업을 골라 주세요.']],
        editable: false,
        extra: [{ label: '설정으로 가기', value: 'go' }],
      });
      if (r === 'go') go('settings');
      return null;
    }
    return doc;
  },

  // ----- 학생 짝짓기 창 -----
  async openMatch(after) {
    const doc = await CR.doc();
    if (!doc.courseId) return;
    let crStudents;
    try { crStudents = await window.api.classroom.students(doc.courseId); } catch (e) { await UI.view({ title: '학생 목록을 못 가져왔어요', rows: [['', CR.err(e)]], editable: false }); return; }
    let students = await CR.students();
    doc.map = CR.autoMatch(crStudents, students, doc.map);
    const modalRoot = document.getElementById('modal-root');
    const close = () => { modalRoot.innerHTML = ''; if (after) after(); };
    function render() {
      const matched = crStudents.filter((c) => doc.map[c.userId]).length;
      const rows = crStudents.map((c) => {
        const sel = el('select', { class: 'cr-sel' },
          el('option', { value: '' }, '— 연결 안 함 —'),
          students.map((s) => el('option', { value: s.id }, (s.no ? s.no + '. ' : '') + s.name)),
          el('option', { value: '__new' }, '+ 학급 명단에 새로 추가'));
        sel.value = doc.map[c.userId] || '';
        sel.addEventListener('change', async () => {
          if (sel.value === '__new') {
            const no = String(Math.max(0, ...students.map((s) => Number(s.no) || 0)) + 1);
            const s = { id: uid(), no, name: c.name || c.given || '학생' };
            students.push(s);
            await DB.set('students', students);
            doc.map[c.userId] = s.id;
          } else if (sel.value) {
            for (const k of Object.keys(doc.map)) if (doc.map[k] === sel.value) delete doc.map[k]; // 한 학생에 한 명만
            doc.map[c.userId] = sel.value;
          } else delete doc.map[c.userId];
          render();
        });
        return el('tr', { class: doc.map[c.userId] ? '' : 'cr-unmatched' }, el('td', {}, c.name || '(이름 없음)'), el('td', { class: 'muted' }, '→'), el('td', {}, sel));
      });
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal cr-modal' },
        el('h3', {}, '클래스룸 학생 ↔ 학급 명단'),
        el('p', { class: 'muted small' }, '이름이 같은 학생은 자동으로 짝지었어요. 다르게 등록된 학생만 골라 주세요. 연결된 학생만 숙제·점수를 가져와요.'),
        el('div', { class: 'cr-count' }, '연결 ', el('b', {}, matched + ' / ' + crStudents.length), '명'),
        crStudents.length ? el('div', { class: 'cr-table-wrap' }, el('table', { class: 'cr-table' }, el('tbody', {}, rows)))
          : el('div', { class: 'empty' }, '이 수업에 아직 학생이 없어요. 클래스룸에서 학생을 초대해 주세요.'),
        el('div', { class: 'modal-actions' }, el('span', { class: 'spacer' }),
          el('button', { class: 'btn primary', onclick: async () => { await CR.save(doc); close(); } }, '저장')))));
    }
    render();
  },

  // ----- 클래스룸 과제 고르기 창 (가져올 것 체크) -----
  async pickWork({ title, note, filter, extraField }) {
    const doc = await CR.ready();
    if (!doc) return null;
    let works;
    try { works = await window.api.classroom.courseWork(doc.courseId); } catch (e) { await UI.view({ title: '과제를 못 가져왔어요', rows: [['', CR.err(e)]], editable: false }); return null; }
    works = works.filter(filter || (() => true)).sort((a, b) => String(b.due || b.created).localeCompare(String(a.due || a.created)));
    return new Promise((resolve) => {
      const modalRoot = document.getElementById('modal-root');
      const picked = new Map();
      const done = (v) => { modalRoot.innerHTML = ''; resolve(v); };
      const rows = works.map((w) => {
        const cb = el('input', { type: 'checkbox' });
        const extra = extraField ? extraField(w) : null;
        cb.addEventListener('change', () => { if (cb.checked) picked.set(w.id, { w, extra }); else picked.delete(w.id); });
        return el('tr', {},
          el('td', {}, cb),
          el('td', {}, el('div', { class: 'cr-work-title' }, w.isQuiz ? '📝 ' : '📄 ', w.title),
            el('div', { class: 'muted small' }, [w.due ? '마감 ' + w.due : '게시 ' + w.created, w.maxPoints ? w.maxPoints + '점 만점' : '점수 없음'].join(' · '))),
          extra ? el('td', {}, extra.el) : null);
      });
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal cr-modal' },
        el('h3', {}, title),
        el('p', { class: 'muted small' }, note + ' (수업: ' + (doc.courseName || '') + ')'),
        works.length ? el('div', { class: 'cr-table-wrap' }, el('table', { class: 'cr-table' }, el('tbody', {}, rows)))
          : el('div', { class: 'empty' }, '가져올 과제가 없어요.'),
        el('div', { class: 'modal-actions' }, el('span', { class: 'spacer' }),
          el('button', { class: 'btn', onclick: () => done(null) }, '취소'),
          el('button', { class: 'btn primary', onclick: () => done({ doc, items: [...picked.values()] }) }, '가져오기')))));
    });
  },

  // ----- 숙제: 클래스룸 과제를 숙제 카드로 가져오기 + 제출 상태 맞추기 -----
  async importHomework() {
    const list = (await DB.get('homework', [])) || [];
    const linked = new Set(list.map((h) => h.cw).filter(Boolean));
    const r = await CR.pickWork({ title: '클래스룸 과제 가져오기', note: '체크한 과제가 숙제 카드로 만들어지고, 학생 제출 여부가 자동으로 체크돼요.', filter: (w) => !linked.has(w.id) });
    if (!r || !r.items.length) return null;
    for (const { w } of r.items) {
      list.push({ id: uid(), title: w.title, given: w.created || D.key(D.today()), due: w.due || w.created || D.key(D.today()), done: {}, cw: w.id, cwLink: w.link, createdAt: new Date().toISOString() });
    }
    await DB.set('homework', list);
    return CR.syncHomework();
  },
  async syncHomework() {
    const doc = await CR.doc();
    if (!CR.available() || !doc.courseId) return null;
    const list = (await DB.get('homework', [])) || [];
    let n = 0;
    let errors = 0;
    for (const hw of list.filter((h) => h.cw)) {
      try {
        const subs = await window.api.classroom.submissions(doc.courseId, hw.cw);
        hw.done = hw.done || {};
        hw.crDone = hw.crDone || {};
        for (const s of subs) {
          const sid = doc.map[s.userId];
          if (!sid) continue;
          if (s.turnedIn && !hw.done[sid]) { hw.done[sid] = new Date().toISOString(); hw.crDone[sid] = true; }
          if (!s.turnedIn && hw.crDone[sid]) { delete hw.done[sid]; delete hw.crDone[sid]; } // 클래스룸에서 제출 취소
        }
        n++;
      } catch (e) { errors++; CR.lastError = CR.err(e); }
    }
    await DB.set('homework', list);
    doc.lastSync = new Date().toISOString();
    await CR.save(doc);
    return { n, errors };
  },

  // ----- 설정 화면 칸 -----
  async settingsCard() {
    const box = el('section', { class: 'card settings' });
    let msg = '';
    let diag = null;
    // 연결 점검 결과 상자
    function diagBox() {
      if (!diag) return null;
      const missing = diag.workError || diag.apiError ? diag.scopes.filter((x) => !x.ok) : [];
      const apiOff = /\[API_OFF\]/.test(diag.apiError);
      return el('div', { class: 'cr-diag' },
        el('b', {}, '연결 점검 결과'),
        el('ul', {},
          diag.scopes.map((x) => el('li', { class: x.ok ? 'ok-text' : 'warn-text' }, (x.ok ? '✓ ' : '✗ ') + '권한: ' + x.name)),
          el('li', { class: diag.apiError ? 'warn-text' : 'ok-text' }, diag.apiError
            ? '✗ 수업 목록 불러오기: ' + CR.err(new Error(diag.apiError))
            : '✓ 수업 목록 불러오기 (' + diag.courses + '개)'),
          diag.apiError ? null : diag.courses === 0
            ? el('li', { class: 'muted' }, '– 과제 읽기: 수업이 없어서 확인할 수 없어요 (클래스룸에서 수업을 만든 뒤 다시 점검)')
            : el('li', { class: diag.workError ? 'warn-text' : 'ok-text' }, diag.workError
              ? '✗ 과제 목록 읽기: ' + CR.err(new Error(diag.workError))
              : '✓ 과제 목록 읽기 (' + diag.work + '개)')),
        diag.granted ? el('div', { class: 'muted small' }, '구글이 알려 준 클래스룸 권한: ' + (diag.granted.join(', ') || '없음')) : null,
        missing.length ? el('div', { class: 'small cr-fix' },
          el('p', {}, '👉 구글 권한 화면에 체크 상자가 있으면 ', el('b', {}, '[모두 선택]'), ' 후 [계속]을 눌러 주세요.'),
          el('p', {}, '체크 상자 없이 "이미 일부 액세스 권한이 있음"만 나온다면, 구글이 예전 허락을 그대로 쓰고 있는 거예요. 한 번 지우고 새로 받아야 해요:'),
          el('ol', {},
            el('li', {}, el('button', { class: 'btn ghost small gp-link', onclick: () => window.api.openExternal('https://myaccount.google.com/connections') }, '구글 계정의 연결된 앱 열기 ↗'), ' → "쌤데스크"(예전에 만들었다면 "교사 업무 도우미")를 눌러 ', el('b', {}, '연결 삭제(액세스 권한 삭제)'), '를 눌러요.'),
            el('li', {}, '이 프로그램 설정 맨 위 구글 드라이브 연동에서 ', el('b', {}, '로그아웃 → 구글 로그인'), '을 다시 해요. (드라이브 자료는 그대로예요)'),
            el('li', {}, '여기서 ', el('b', {}, '[클래스룸 연결]'), '을 누르면 이번에는 체크 상자가 모두 나와요. [모두 선택] → [계속].'))) : null,
        apiOff ? el('p', { class: 'small' }, '👉 Classroom API가 꺼져 있어요. ', el('button', { class: 'btn ghost small gp-link', onclick: () => window.api.openExternal(diag.enableUrl) }, 'Google Classroom API 켜기 ↗'), ' 켠 뒤 1~2분 기다렸다가 [다시 점검]을 눌러 주세요.') : null);
    }
    async function runDiag() {
      const d = await window.api.classroom.diagnose();
      const info = await window.api.classroom.info();
      diag = { ...d, enableUrl: info.enableUrl };
      if (info.ready) { msg = '✓ 클래스룸을 실제로 읽어 보니 잘 돼요. 수업을 골라 주세요.'; diag = null; }
    }
    async function draw() {
      if (!CR.available()) { box.replaceChildren(el('h2', {}, '구글 클래스룸'), el('p', { class: 'muted' }, '미리보기 모드에서는 쓸 수 없어요.')); return; }
      const info = await window.api.classroom.info();
      const doc = await CR.doc();
      const rows = [el('h2', {}, '구글 클래스룸 ', el('span', { class: 'muted small' }, '(읽기만 해요)'))];
      const say = msg ? el('p', { class: msg.startsWith('⚠') ? 'warn-text' : 'ok-text' }, msg) : null;
      if (!info.loggedIn) {
        rows.push(el('p', { class: 'muted small' }, '위의 구글 드라이브 연동에서 먼저 구글 로그인을 해 주세요.'));
      } else if (!info.ready) {
        rows.push(
          el('p', { class: 'small' }, '클래스룸 과제의 제출 여부와 퀴즈 점수를 숙제 점검·평가로 자동으로 가져와요. 클래스룸 쪽 내용은 바꾸지 않아요. 처음 한 번만:'),
          el('ol', { class: 'small cr-steps' },
            el('li', {}, '구글 클라우드에서 ', el('b', {}, 'Google Classroom API'), '를 켜요 (파란 [사용] 버튼). ',
              el('button', { class: 'btn ghost small gp-link', onclick: () => window.api.openExternal(info.enableUrl) }, '켜기 화면 열기 ↗')),
            el('li', {}, '아래 [클래스룸 연결]을 누르고 로그인해요. 권한 화면에서 ', el('b', {}, '[모두 선택]'), '을 눌러 클래스룸 항목을 모두 체크한 뒤 [계속]을 눌러요.', el('br'),
              el('span', { class: 'muted' }, '"확인되지 않은 앱" 화면이 나오면 [고급] → [(앱 이름)(으)로 이동]을 누르면 돼요. 선생님이 직접 만든 앱이라 나오는 안내예요.'))),
          el('div', { class: 'setting-actions' }, el('button', {
            class: 'btn primary',
            onclick: async (ev) => {
              ev.target.disabled = true; ev.target.textContent = '브라우저에서 로그인해 주세요…';
              try {
                await window.api.classroom.connect();
                const i2 = await window.api.classroom.info();
                if (i2.ready) { msg = '✓ 클래스룸과 연결했어요. 수업을 골라 주세요.'; diag = null; } else { msg = ''; await runDiag(); }
              } catch (e) { msg = '⚠ 로그인하지 못했어요: ' + CR.err(e); }
              draw();
            },
          }, '클래스룸 연결'),
          typeof SetupGuide !== 'undefined' ? SetupGuide.helpBtn('classroom') : null,
          el('button', { class: 'btn small', onclick: async (ev) => { ev.target.disabled = true; ev.target.textContent = '점검 중…'; msg = ''; await runDiag(); draw(); } }, diag ? '다시 점검' : '연결 상태 점검')),
          diagBox());
      } else {
        let courses = null;
        let cErr = '';
        try { courses = await window.api.classroom.courses(); } catch (e) { cErr = cleanError(e); }
        const apiOff = cErr.includes('[API_OFF]');
        const sel = el('select', { class: 'cr-sel' }, el('option', { value: '' }, '— 수업 고르기 —'), (courses || []).map((c) => el('option', { value: c.id }, c.name + (c.section ? ' (' + c.section + ')' : ''))));
        sel.value = doc.courseId || '';
        sel.addEventListener('change', async () => {
          const c = (courses || []).find((x) => x.id === sel.value);
          const d2 = { ...doc, courseId: c ? c.id : '', courseName: c ? c.name : '', map: c && c.id === doc.courseId ? doc.map : {} };
          await CR.save(d2);
          msg = '';
          if (c) await CR.openMatch(draw); else draw();
        });
        if (cErr) {
          rows.push(el('p', { class: 'warn-text' }, '⚠ ' + CR.err(new Error(cErr))),
            el('div', { class: 'setting-actions' },
              el('button', { class: 'btn small', onclick: async () => { await runDiag(); draw(); } }, '연결 상태 점검'),
              cErr.includes('[NEED_LOGIN]') ? el('button', { class: 'btn small primary', onclick: async () => { try { await window.api.classroom.connect(); } catch (e) { msg = '⚠ ' + CR.err(e); } diag = null; draw(); } }, '클래스룸 다시 연결') : null),
            diagBox(),
            apiOff ? el('button', { class: 'btn ghost small gp-link', onclick: () => window.api.openExternal(info.enableUrl) }, 'Google Classroom API 켜기 ↗') : null);
        } else {
          rows.push(
            el('div', { class: 'setting-row' }, el('span', {}, '수업'), sel,
              courses && !courses.length ? el('span', { class: 'muted small' }, '선생님으로 있는 수업이 없어요') : null),
            doc.courseId ? el('div', { class: 'setting-row' }, el('span', {}, '학생 연결'),
              el('span', {}, Object.keys(doc.map).length + '명'),
              el('button', { class: 'btn small', onclick: () => CR.openMatch(draw) }, '학생 짝짓기')) : null,
            el('p', { class: 'muted small' }, '숙제 점검의 [📥 클래스룸]으로 과제 제출 여부를, 평가 카드의 [+ 자료 붙이기]로 점수를 가져와요. 잘함·보통 점수 기준은 평가 카드의 [점수 기준]에서 바꿔요.'));
        }
      }
      if (say) rows.push(say);
      box.replaceChildren(...rows.filter(Boolean));
    }
    await draw();
    return box;
  },
};
