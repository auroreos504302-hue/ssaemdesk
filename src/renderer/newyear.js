// 새 학년도: 지난 자료를 보관하고(PC + 구글 드라이브 연도 폴더) 새 학년도 자료로 초기화합니다.
// - 자동: 새 학년도 시작일(기본 3월 2일)이 지나 처음 켤 때 자동으로 보관·초기화하고, 되돌리기 버튼이 있는 알림을 띄움
// - 수동: 설정 → 새 학년도에서 언제든지 (경고를 두 번 확인)
// - 되돌리기: 보관본으로 초기화 직전 상태를 그대로 복원
// - 여러 PC를 쓸 때: 학년도 정보(yearState)가 드라이브로 동기화되므로 두 번 초기화되지 않음
'use strict';

const NewYear = (() => {
  // 초기화할 수 있는 항목 (기본으로 비울지)
  const ITEMS = [
    { key: 'students', label: '학급 명단', on: true },
    { key: 'timetable', label: '학급 시간표', on: true },
    { key: 'homework', label: '숙제 점검', on: true },
    { key: 'records', label: '누가기록', on: true },
    { key: 'events', label: '지난 일정 (새 학년도 일정은 남김)', on: true },
    { key: 'school', label: '지난 학사일정 (새 학년도 학사일정은 남김)', on: true },
    { key: 'assess', label: '평가 (평가 영역·결과·나이스 문장)', on: true },
    { key: 'plans', label: '수업자료', on: false },
    { key: 'memo', label: '업무 메모 (학교를 옮기면 비우세요)', on: false },
    { key: 'links', label: '바로가기', on: false },
  ];
  const DEFAULT_STATE = { year: null, auto: true, startMD: '03-02' };

  async function state() {
    const s = await DB.peek('year-state');
    return { ...DEFAULT_STATE, ...(s || {}) };
  }
  async function saveState(s) { await DB.set('year-state', s); }

  function startDate(year, startMD) { return D.parse(year + '-' + (startMD || '03-02')); }
  // 그 날짜가 속한 학년도 (3월 2일부터 다음 해 3월 1일까지)
  function yearOf(date, startMD) {
    const y = date.getFullYear();
    return date >= startDate(y, startMD) ? y : y - 1;
  }

  async function hasData() {
    for (const n of ['students', 'records', 'homework', 'events', 'timetable']) {
      const v = await DB.peek(n);
      if (Array.isArray(v) ? v.length : v && v.cells ? Object.keys(v.cells).length : false) return true;
    }
    return false;
  }

  // 보관 → 초기화. 돌려주는 값: { archiveId, upload(Promise) }
  async function run({ fromYear, toYear, keys, includePrivateInDrive, reason }) {
    if (!window.api || !window.api.archive) throw new Error('미리보기 모드에서는 쓸 수 없어요.');
    const st = await state();
    const item = await window.api.archive.create({ schoolYear: fromYear, reason });

    const today = D.today();
    const newStart = startDate(toYear, st.startMD);
    const cutoff = D.key(today < newStart ? today : newStart); // 이 날짜 이전 일정만 지움
    for (const k of keys) {
      if (k === 'students' || k === 'homework' || k === 'records') await DB.set(k, []);
      if (k === 'students') { // 새 반이면 클래스룸 수업·학생 연결도 다시 (점수 기준은 그대로)
        const cr = await DB.peek('classroom');
        if (cr && cr.courseId) await DB.set('classroom', { cutoffs: cr.cutoffs, map: {} });
      }
      else if (k === 'timetable') await DB.set('timetable', { periods: 6, cells: {} });
      else if (k === 'events') await DB.set('events', ((await DB.peek('events')) || []).filter((e) => e.date >= cutoff));
      else if (k === 'school') await DB.set('school', ((await DB.peek('school')) || []).filter((s) => (s.end || s.date) >= cutoff));
      else if (['memo', 'links', 'plans', 'assess', 'assess-board'].includes(k)) { await DB.set(k, null); delete DB.cache[k]; }
    }
    await saveState({ ...st, year: toYear, startedAt: new Date().toISOString(), lastArchive: item.id, declined: null });
    const upload = window.api.archive.upload(item.id, !!includePrivateInDrive).catch((e) => ({ error: cleanError(e) }));
    if (typeof refreshCurrentPage === 'function') refreshCurrentPage();
    return { archiveId: item.id, upload };
  }

  // 보관하지 않고 지우기 (학년도는 그대로). 시험 삼아 넣은 자료를 정리할 때
  const WIPE = [
    { key: 'students', label: '학급 명단', on: true },
    { key: 'timetable', label: '학급 시간표', on: true },
    { key: 'homework', label: '숙제 점검', on: true },
    { key: 'records', label: '누가기록', on: true },
    { key: 'events', label: '일정 (모두)', on: true },
    { key: 'school', label: '학사일정 (모두)', on: true },
    { key: 'assess', label: '평가 (평가 영역·결과·나이스 문장)', on: true },
    { key: 'classroom', label: '클래스룸 연결 (수업·학생 짝 맞춤)', on: true },
    { key: 'plans', label: '수업자료', on: true },
    { key: 'memo', label: '업무 메모', on: true },
    { key: 'tasks', label: '할 일', on: true },
    { key: 'links', label: '바로가기', on: false },
  ];
  async function wipe(keys) {
    for (const k of keys) {
      if (['students', 'homework', 'records', 'events', 'school', 'tasks'].includes(k)) await DB.set(k, []);
      else if (k === 'timetable') await DB.set('timetable', { periods: 6, cells: {} });
      else if (k === 'classroom') {
        const cr = await DB.peek('classroom');
        await DB.set('classroom', cr && cr.cutoffs ? { cutoffs: cr.cutoffs, map: {} } : { map: {} });
      } else { await DB.set(k, null); delete DB.cache[k]; }
      if (k === 'assess') { await DB.set('report-meta', null); delete DB.cache['report-meta']; }
    }
    if (typeof refreshCurrentPage === 'function') refreshCurrentPage();
  }

  async function openWipe() {
    const st = await state();
    const cur = st.year || yearOf(D.today(), st.startMD);
    const picked = Object.fromEntries(WIPE.map((i) => [i.key, i.on]));
    const modalRoot = document.getElementById('modal-root');
    const close = () => { modalRoot.innerHTML = ''; };
    function render() {
      const n = Object.values(picked).filter(Boolean).length;
      const typed = el('input', { type: 'text', class: 'ny-type', placeholder: '지우기' });
      const go = el('button', { class: 'btn danger', disabled: true }, '보관하지 않고 지우기');
      typed.addEventListener('input', () => { go.disabled = !n || typed.value.trim() !== '지우기'; });
      go.addEventListener('click', async () => {
        try {
          await wipe(WIPE.filter((i) => picked[i.key]).map((i) => i.key));
          close();
          UI.view({ title: '지웠어요', rows: [['', cur + '학년도 그대로, 고른 항목을 깨끗하게 비웠어요.']], editable: false });
        } catch (e) { UI.view({ title: '지우지 못했어요', rows: [['', cleanError(e)]], editable: false }); }
      });
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal' },
        el('h3', {}, '이번 학년도 자료 지우기'),
        el('p', { class: 'muted small' }, '시험 삼아 넣은 자료를 정리할 때 써요. 학년도는 ' + cur + '학년도 그대로이고, 보관본을 만들지 않아요.'),
        el('div', { class: 'ny-items' }, WIPE.map((i) => {
          const cb = el('input', { type: 'checkbox' });
          cb.checked = picked[i.key];
          cb.addEventListener('change', () => { picked[i.key] = cb.checked; render(); });
          return el('label', { class: 'ny-item' }, cb, ' ', i.label);
        })),
        el('div', { class: 'ny-warn' }, '⚠ 보관본이 없어서 되돌릴 수 없어요. 구글 드라이브의 자료도 빈 상태로 바뀌어요. (로그인·API 키·글꼴 같은 설정은 그대로예요.)'),
        el('label', { class: 'setting-row' }, el('span', {}, '확인하려면 "지우기"라고 입력하세요'), typed),
        el('div', { class: 'modal-actions' },
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn', onclick: close }, '취소'),
          go))));
    }
    render();
  }

  // 보관본으로 되돌리기 (자동 전환이 다시 일어나지 않게 그 학년도는 "취소함"으로 표시)
  async function undo(archiveId, cancelledYear) {
    const r = await window.api.archive.restore(archiveId);
    DB.cache = {};
    const st = await state();
    await saveState({ ...st, declined: cancelledYear || st.declined || null });
    if (typeof refreshCurrentPage === 'function') refreshCurrentPage();
    return r;
  }

  function yearRange(y, startMD) {
    const a = startDate(y, startMD);
    const b = D.addDays(startDate(y + 1, startMD), -1);
    return a.getFullYear() + '.' + (a.getMonth() + 1) + '.' + a.getDate() + ' ~ ' + b.getFullYear() + '.' + (b.getMonth() + 1) + '.' + b.getDate();
  }

  // 끝난 뒤 알림 (되돌리기 버튼)
  function showResult({ toYear, fromYear, archiveId, upload, auto }) {
    const modalRoot = document.getElementById('modal-root');
    let driveText = '구글 드라이브에 올리는 중…';
    const close = () => { modalRoot.innerHTML = ''; };
    function render() {
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal ny-result' },
        el('div', { class: 'ob-hero' }, '🌱'),
        el('h3', { class: 'center' }, toYear + '학년도를 시작했어요'),
        el('p', { class: 'center muted' }, (auto ? '새 학년도 시작일이 지나서 ' : '') + fromYear + '학년도 자료를 보관하고 새로 시작했어요.'),
        el('ul', { class: 'ny-list' },
          el('li', {}, '✓ PC에 전체 보관본 저장'),
          el('li', {}, driveText.startsWith('✓') || driveText.startsWith('⚠') ? driveText : '… ' + driveText)),
        el('p', { class: 'muted small center' }, '잘못 초기화했다면 아래 "되돌리기"를 누르세요. 설정 → 새 학년도에서도 언제든 되돌릴 수 있어요.'),
        el('div', { class: 'modal-actions' },
          el('button', {
            class: 'btn danger',
            onclick: async () => {
              if (!(await UI.confirm('초기화하기 직전 상태로 모두 되돌릴까요?', '되돌리기'))) { render(); return; }
              await undo(archiveId, toYear);
              close();
              UI.view({ title: '되돌렸어요', rows: [['', fromYear + '학년도 자료로 돌아왔어요. 자동 전환은 이번 학년도에는 다시 일어나지 않아요. 준비되면 설정 → 새 학년도에서 직접 시작하세요.']], editable: false });
            },
          }, '되돌리기'),
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn primary', onclick: close }, '확인')))));
    }
    render();
    upload.then((r) => {
      driveText = r && r.ok ? '✓ 구글 드라이브 "지난 자료/' + fromYear + '학년도" 폴더에 보관' : '⚠ ' + ((r && (r.reason || r.error)) || '드라이브에는 올리지 못했어요. 다음에 로그인하면 다시 올려요.');
      if (modalRoot.querySelector('.ny-result')) render();
    });
  }

  // 수동: 초기화 창
  async function openManual() {
    const st = await state();
    const today = D.today();
    const cur = st.year || yearOf(today, st.startMD);
    const toYear = cur + 1 > yearOf(today, st.startMD) ? cur + 1 : yearOf(today, st.startMD);
    const picked = Object.fromEntries(ITEMS.map((i) => [i.key, i.on]));
    let includePrivate = true;
    const modalRoot = document.getElementById('modal-root');
    const close = () => { modalRoot.innerHTML = ''; };
    function render() {
      const n = Object.values(picked).filter(Boolean).length;
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal' },
        el('h3', {}, toYear + '학년도 시작하기'),
        el('p', { class: 'muted small' }, cur + '학년도 자료를 모두 보관한 다음, 아래에서 고른 항목을 비워요.'),
        el('div', { class: 'ny-items' }, ITEMS.map((i) => {
          const cb = el('input', { type: 'checkbox' });
          cb.checked = picked[i.key];
          cb.addEventListener('change', () => { picked[i.key] = cb.checked; render(); });
          return el('label', { class: 'ny-item' }, cb, ' ', i.label);
        })),
        (() => {
          const cb = el('input', { type: 'checkbox' });
          cb.checked = includePrivate;
          cb.addEventListener('change', () => { includePrivate = cb.checked; });
          return el('label', { class: 'ny-item ny-private' }, cb, ' 학생 명단·누가기록·평가 결과도 구글 드라이브 보관 폴더에 저장');
        })(),
        el('div', { class: 'ny-warn' }, '⚠ 고른 항목은 화면에서 지워져요. 보관본이 남아 있어서 언제든 되돌릴 수 있지만, 확인하고 진행해 주세요.'),
        el('div', { class: 'modal-actions' },
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn', onclick: close }, '취소'),
          el('button', {
            class: 'btn danger',
            disabled: !n,
            onclick: async () => {
              const names = ITEMS.filter((i) => picked[i.key]).map((i) => i.label.split(' (')[0]).join(', ');
              if (!(await UI.confirm('정말 ' + toYear + '학년도로 바꿀까요?\n비워지는 항목: ' + names, '보관하고 초기화'))) { render(); return; }
              try {
                const r = await run({ fromYear: cur, toYear, keys: ITEMS.filter((i) => picked[i.key]).map((i) => i.key), includePrivateInDrive: includePrivate, reason: '직접 초기화' });
                showResult({ toYear, fromYear: cur, archiveId: r.archiveId, upload: r.upload, auto: false });
              } catch (e) {
                UI.view({ title: '초기화하지 못했어요', rows: [['', cleanError(e)]], editable: false });
              }
            },
          }, '보관하고 초기화')))));
    }
    render();
  }

  // 자동: 프로그램을 켤 때 확인
  async function autoCheck() {
    if (!window.api || !window.api.archive) return;
    // 다른 PC에서 이미 바꿨을 수 있으니, 드라이브와 먼저 맞춤 (최대 10초)
    if (window.api.syncWait) {
      try { await Promise.race([window.api.syncWait(), new Promise((r) => setTimeout(r, 10000))]); } catch (e) { /* 인터넷이 안 돼도 진행 */ }
      DB.cache = {};
    }
    const st = await state();
    const target = yearOf(D.today(), st.startMD);
    if (!st.year) { await saveState({ ...st, year: target }); return; } // 처음 쓰는 사람: 지금 학년도로 표시만
    if (st.year >= target || st.auto === false || st.declined === target) return;
    if (!(await hasData())) { await saveState({ ...st, year: target }); return; }
    if (document.getElementById('modal-root').children.length || document.querySelector('.ob-back')) {
      setTimeout(autoCheck, 5000); // 다른 창이 떠 있으면 조금 뒤에
      return;
    }
    const r = await run({ fromYear: st.year, toYear: target, keys: ITEMS.filter((i) => i.on).map((i) => i.key), includePrivateInDrive: true, reason: '새 학년도 자동 전환' });
    showResult({ toYear: target, fromYear: st.year, archiveId: r.archiveId, upload: r.upload, auto: true });
  }

  // 설정 화면에 들어가는 칸
  async function settingsCard() {
    const box = el('section', { class: 'card settings' });
    async function draw() {
      const st = await state();
      const cur = st.year || yearOf(D.today(), st.startMD);
      const list = window.api && window.api.archive ? await window.api.archive.list() : [];
      const auto = el('input', { type: 'checkbox' });
      auto.checked = st.auto !== false;
      auto.addEventListener('change', async () => { await saveState({ ...st, auto: auto.checked }); draw(); });
      const md = el('input', { type: 'text', class: 'ny-md', value: st.startMD.replace('-', '/'), title: '월/일' });
      md.addEventListener('change', async () => {
        const m = md.value.match(/^(\d{1,2})\D+(\d{1,2})$/);
        if (m) await saveState({ ...st, startMD: String(m[1]).padStart(2, '0') + '-' + String(m[2]).padStart(2, '0') });
        draw();
      });
      box.replaceChildren(
        el('h2', {}, '새 학년도'),
        el('div', { class: 'setting-row' }, el('span', {}, '지금 학년도'), el('b', {}, cur + '학년도'), el('span', { class: 'muted small' }, yearRange(cur, st.startMD))),
        el('label', { class: 'setting-row' }, auto, el('span', {}, '새 학년도 시작일'), md, el('span', {}, '이 지나 처음 켤 때 자동으로 보관하고 초기화')),
        el('div', { class: 'setting-actions' },
          el('button', { class: 'btn danger', onclick: () => openManual().then(() => {}) }, '지금 새 학년도 시작하기…'),
          el('button', { class: 'btn', onclick: () => openWipe() }, '이번 학년도 자료 지우기 (보관 안 함)…')),
        el('p', { class: 'muted small' }, '초기화하기 전 자료는 PC와 구글 드라이브 "쌤데스크/지난 자료/(학년도)" 폴더에 보관돼요. 드라이브에는 엑셀로 열 수 있는 명단·숙제·일정 파일도 함께 저장돼요.'),
        list.length ? el('div', { class: 'ny-archives' },
          el('div', { class: 'muted small' }, '보관본 (최근 순)'),
          list.slice(0, 10).map((a) => el('div', { class: 'ny-arch' },
            el('span', {}, new Date(a.createdAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })),
            el('span', { class: 'muted small' }, a.schoolYear + '학년도 · ' + (a.reason || '')),
            el('span', { class: 'spacer' }),
            a.drive ? el('button', { class: 'btn ghost small', onclick: () => window.api.openExternal(a.drive.link) }, '드라이브에서 보기') : el('span', { class: 'muted small' }, 'PC에만'),
            el('button', {
              class: 'btn small',
              onclick: async () => {
                if (!(await UI.confirm('이 보관본(' + a.schoolYear + '학년도) 상태로 모든 자료를 되돌릴까요? 지금 자료는 되돌리기 전에 따로 보관돼요.', '되돌리기'))) return;
                const now = await window.api.archive.create({ schoolYear: cur, reason: '되돌리기 전 자동 보관' });
                const nowYear = yearOf(D.today(), st.startMD);
                await undo(a.id, a.schoolYear < nowYear ? nowYear : null);
                await saveState({ ...(await state()), lastArchive: now.id });
                UI.view({ title: '되돌렸어요', rows: [['', '보관본 상태로 돌아왔어요. 방금 전 자료도 보관본으로 남겨 두었어요.']], editable: false });
                draw();
              },
            }, '이 상태로 되돌리기')))) : null,
      );
    }
    await draw();
    return box;
  }

  return { autoCheck, openManual, openWipe, wipe, settingsCard, yearOf, undo, run, state };
})();

setTimeout(() => NewYear.autoCheck(), 1500);
