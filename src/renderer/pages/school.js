// 학사일정: 재량휴업일·개교기념일·방학(휴업일)과 운동회·체험학습 같은 학교 행사
// 직접 입력하거나, 학사일정 파일(엑셀·워드·한글 hwpx·PDF·캡처 화면)을 올리면 제미나이가 읽어서 등록합니다.
'use strict';

const SCHOOL_TYPES = ['휴업일', '행사'];

const School = {
  async list() {
    return DB.get('school', []);
  },
  // 그 날짜에 해당하는 학사일정 (기간 포함)
  on(list, key) {
    return list.filter((s) => key >= s.date && key <= (s.end || s.date));
  },
  // 기본 학년도: 3월부터 새 학년도
  defaultYear() {
    const t = D.today();
    return t.getMonth() >= 2 ? t.getFullYear() : t.getFullYear() - 1;
  },
  fmt(s) {
    const a = D.parse(s.date);
    let t = (a.getMonth() + 1) + '/' + a.getDate() + '(' + DAYS[a.getDay()] + ')';
    if (s.end && s.end !== s.date) {
      const b = D.parse(s.end);
      t += ' ~ ' + (b.getMonth() + 1) + '/' + b.getDate() + '(' + DAYS[b.getDay()] + ')';
    }
    return t;
  },
};

// 캘린더에서 학사일정 글씨를 눌렀을 때: 내용 보기 → 수정·삭제. 바뀌었으면 true
async function viewSchoolItem(item) {
  const list = await School.list();
  const r = await UI.view({
    title: item.title,
    rows: [['종류', item.type + (item.type === '휴업일' ? ' (등교하지 않는 날)' : ' (학교 행사)')], ['날짜', School.fmt(item)]],
  });
  if (r === 'delete') {
    if (!(await UI.confirm('학사일정 "' + item.title + '"을(를) 지울까요?'))) return false;
    const i = list.findIndex((x) => x.id === item.id);
    if (i >= 0) list.splice(i, 1);
    await DB.set('school', list);
    return true;
  }
  if (r === 'edit') {
    const f = await UI.form({
      title: '학사일정 수정',
      deletable: true,
      fields: [
        { key: 'title', label: '이름', value: item.title, required: true },
        { key: 'type', label: '종류', type: 'select', options: SCHOOL_TYPES, value: item.type },
        { key: 'date', label: '날짜 (시작)', type: 'date', value: item.date, required: true },
        { key: 'end', label: '끝나는 날 (하루면 비워 두기)', type: 'date', value: item.end },
      ],
    });
    if (f === null) return false;
    const i = list.findIndex((x) => x.id === item.id);
    if (f === 'delete') {
      if (!(await UI.confirm('학사일정 "' + item.title + '"을(를) 지울까요?'))) return false;
      if (i >= 0) list.splice(i, 1);
    } else if (i >= 0) {
      if (f.end && f.end <= f.date) f.end = '';
      Object.assign(list[i], f);
    }
    await DB.set('school', list);
    return true;
  }
  return false;
}

// 파일 → 제미나이로 학사일정 목록 뽑기
async function extractSchoolDays(file, year) {
  if (!window.api || !window.api.gemini) throw new Error('미리보기 모드에서는 쓸 수 없어요.');
  if (!(await AI.ready())) throw new Error((await Privacy.get()).gemini === 'off' ? '파일을 자동으로 읽는 건 제미나이(AI) 기능이에요. 설정 → 학생 개인정보에서 AI를 켜거나, 일정을 직접 입력해 주세요.' : '파일을 자동으로 읽으려면 설정에서 제미나이 API 키를 먼저 넣어 주세요.');
  const name = file.name;
  const ext = (name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parts = [{
    text: [
      '다음은 한국 초등학교의 ' + year + '학년도 학사일정 자료다.',
      year + '학년도는 ' + year + '년 3월 1일부터 ' + (year + 1) + '년 2월 말까지다. 3~12월 날짜는 ' + year + '년, 1~2월 날짜는 ' + (year + 1) + '년으로 본다.',
      '자료에서 날짜가 있는 학사일정을 빠짐없이 뽑아라.',
      '- 기간이면 date에 시작일, end_date에 끝나는 날을 넣는다. 하루면 end_date는 비운다.',
      '- type: 학생이 등교하지 않는 날(재량휴업일, 개교기념일, 방학, 휴업일, 대체휴업일 등)은 "휴업일", 그 밖의 행사(입학식, 개학식, 방학식, 운동회, 체험학습, 수학여행, 학예회, 평가, 졸업식, 상담주간 등)는 "행사".',
      '- 설날·어린이날 같은 법정 공휴일은 빼라.',
      '- title은 자료에 적힌 이름을 짧게 그대로 쓴다.',
      '- 날짜는 YYYY-MM-DD 형식.',
    ].join('\n'),
  }];
  if (['.png', '.jpg', '.jpeg', '.webp', '.pdf'].includes(ext)) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const mime = ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    if (bytes.length > 18e6) throw new Error('파일이 너무 커요(18MB 이하). 필요한 부분만 캡처해서 올려 주세요.');
    parts.push({ inlineData: { mimeType: mime, data: btoa(bin) } });
  } else {
    const text = await window.api.fileText(name, bytes);
    if (!text.trim()) throw new Error('파일에서 글자를 찾지 못했어요. 화면을 캡처해서 올려 보세요.');
    parts.push({ text: '--- 자료 내용 ---\n' + text.slice(0, 60000) });
  }
  const res = await AI.generate({
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            date: { type: 'STRING' },
            end_date: { type: 'STRING' },
            title: { type: 'STRING' },
            type: { type: 'STRING', enum: SCHOOL_TYPES },
          },
          required: ['date', 'title', 'type'],
        },
      },
    },
  });
  const textOut = (((res.candidates || [])[0] || {}).content || { parts: [] }).parts.map((p) => p.text || '').join('');
  let items;
  try { items = JSON.parse(textOut); } catch (e) { throw new Error('제미나이 답을 읽지 못했어요. 다시 시도해 주세요.'); }
  const ok = /^\d{4}-\d{2}-\d{2}$/;
  return (Array.isArray(items) ? items : [])
    .filter((x) => x && ok.test(x.date) && x.title)
    .map((x) => ({ date: x.date, end: ok.test(x.end_date || '') && x.end_date > x.date ? x.end_date : '', title: String(x.title).trim(), type: SCHOOL_TYPES.includes(x.type) ? x.type : '행사' }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// 학사일정 관리 창
async function openSchoolManager(onChange) {
  const modalRoot = document.getElementById('modal-root');
  let list = await School.list();
  let year = School.defaultYear();
  let msg = '';
  let busy = false;
  const save = async () => { await DB.set('school', list); if (onChange) onChange(); };
  const close = () => { modalRoot.innerHTML = ''; };

  const fileInput = el('input', { type: 'file', accept: '.xlsx,.xlsm,.docx,.hwpx,.hwp,.csv,.txt,.pdf,.png,.jpg,.jpeg,.webp', style: { display: 'none' } });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    fileInput.value = '';
    if (!f) return;
    busy = true;
    msg = '"' + f.name + '"을(를) 제미나이가 읽는 중이에요… (10~30초)';
    render();
    try {
      const items = await extractSchoolDays(f, year);
      busy = false;
      msg = '';
      if (!items.length) { msg = '⚠ 파일에서 학사일정을 찾지 못했어요. 다른 파일이나 캡처로 시도해 보세요.'; render(); return; }
      reviewImport(items);
    } catch (e) {
      busy = false;
      msg = '⚠ ' + cleanError(e);
      render();
    }
  });

  async function editItem(item) {
    const r = await UI.form({
      title: item ? '학사일정 수정' : '학사일정 추가',
      deletable: !!item,
      fields: [
        { key: 'title', label: '이름', value: item ? item.title : '', required: true, placeholder: '재량휴업일, 운동회' },
        { key: 'type', label: '종류', type: 'select', options: SCHOOL_TYPES, value: item ? item.type : '휴업일' },
        { key: 'date', label: '날짜 (시작)', type: 'date', value: item ? item.date : D.key(D.today()), required: true },
        { key: 'end', label: '끝나는 날 (하루면 비워 두기)', type: 'date', value: item ? item.end : '' },
      ],
    });
    if (r === 'delete') {
      list = list.filter((x) => x !== item);
    } else if (r) {
      if (r.end && r.end <= r.date) r.end = '';
      if (item) Object.assign(item, r); else list.push({ id: uid(), ...r });
    }
    if (r) await save();
    openAgain();
  }

  // 다른 창(입력 창)을 띄운 뒤 관리 창을 다시 그림
  function openAgain() { render(); }

  // 제미나이가 읽은 결과 확인 후 등록
  function reviewImport(items) {
    const checks = items.map(() => true);
    const exists = (it) => list.some((x) => x.date === it.date && x.title === it.title);
    items.forEach((it, i) => { if (exists(it)) checks[i] = false; });
    function draw() {
      const n = checks.filter(Boolean).length;
      modalRoot.replaceChildren(el('div', { class: 'modal-back' },
        el('div', { class: 'modal wide' },
          el('h3', {}, '읽어 온 학사일정 확인 (' + items.length + '개)'),
          el('p', { class: 'muted small' }, '틀린 곳은 바로 고치고, 넣지 않을 줄은 체크를 해제하세요. 이미 있는 일정은 체크가 꺼져 있어요.'),
          el('div', { class: 'import-table-wrap' }, el('table', { class: 'import-table school-review' },
            el('thead', {}, el('tr', {}, ['', '날짜', '끝나는 날', '이름', '종류'].map((h) => el('th', {}, h)))),
            el('tbody', {}, items.map((it, i) => {
              const cb = el('input', { type: 'checkbox' });
              cb.checked = checks[i];
              cb.addEventListener('change', () => { checks[i] = cb.checked; draw(); });
              const date = el('input', { type: 'date' }); date.value = it.date; date.addEventListener('change', () => { it.date = date.value; });
              const end = el('input', { type: 'date' }); end.value = it.end; end.addEventListener('change', () => { it.end = end.value; });
              const title = el('input', {}); title.value = it.title; title.addEventListener('change', () => { it.title = title.value.trim(); });
              const type = el('select', {}, SCHOOL_TYPES.map((t) => el('option', { value: t }, t))); type.value = it.type; type.addEventListener('change', () => { it.type = type.value; });
              return el('tr', { class: checks[i] ? '' : 'off' }, el('td', {}, cb), el('td', {}, date), el('td', {}, end), el('td', {}, title), el('td', {}, type));
            })))),
          el('div', { class: 'modal-actions' },
            el('button', { class: 'btn ghost small', onclick: () => { checks.fill(true); draw(); } }, '모두 선택'),
            el('span', { class: 'spacer' }),
            el('button', { class: 'btn', onclick: () => render() }, '취소'),
            el('button', {
              class: 'btn primary',
              disabled: !n,
              onclick: async () => {
                items.forEach((it, i) => { if (checks[i] && it.date && it.title) list.push({ id: uid(), date: it.date, end: it.end && it.end > it.date ? it.end : '', title: it.title, type: it.type }); });
                await save();
                msg = n + '개를 캘린더에 등록했어요.';
                render();
              },
            }, n + '개 등록')))));
    }
    draw();
  }

  function render() {
    const yearSel = el('select', {}, [-1, 0, 1].map((d) => {
      const y = School.defaultYear() + d;
      return el('option', { value: String(y) }, y + '학년도');
    }));
    yearSel.value = String(year);
    yearSel.addEventListener('change', () => { year = Number(yearSel.value); render(); });
    const from = year + '-03-01';
    const to = (year + 1) + '-02-29';
    const shown = list.filter((s) => (s.end || s.date) >= from && s.date <= to).sort((a, b) => a.date.localeCompare(b.date));
    const other = list.length - shown.length;
    modalRoot.replaceChildren(el('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === e.currentTarget && !busy) close(); } },
      el('div', { class: 'modal wide' },
        el('div', { class: 'card-head' },
          el('h3', { style: { margin: 0 } }, '학사일정'),
          el('div', { class: 'head-actions' }, yearSel)),
        el('div', { class: 'school-actions' },
          el('button', { class: 'btn primary', disabled: busy, onclick: () => fileInput.click() }, busy ? '읽는 중…' : '파일에서 자동으로 가져오기'),
          el('button', { class: 'btn', disabled: busy, onclick: () => editItem(null) }, '+ 직접 추가'),
          fileInput),
        el('p', { class: 'muted small' }, '학교 학사일정 파일(엑셀·워드·한글 hwpx·PDF)이나 캡처 화면을 올리면 제미나이가 날짜를 읽어 와요. 한글(.hwp)은 PDF로 저장하거나 캡처해서 올려 주세요.'),
        msg ? el('p', { class: msg.startsWith('⚠') ? 'warn-text' : 'ok-text' }, msg) : null,
        shown.length === 0
          ? el('div', { class: 'empty' }, year + '학년도 학사일정이 아직 없어요.')
          : el('div', { class: 'school-list' }, shown.map((s) => el('div', { class: 'school-row', onclick: () => editItem(s) },
            el('span', { class: 'school-type ' + (s.type === '휴업일' ? 'off' : 'event') }, s.type),
            el('span', { class: 'school-date' }, School.fmt(s)),
            el('span', { class: 'school-title' }, s.title)))),
        other ? el('p', { class: 'muted small' }, '다른 학년도 일정 ' + other + '개는 위에서 학년도를 바꾸면 보여요.') : null,
        el('div', { class: 'modal-actions' },
          shown.length ? el('button', {
            class: 'btn ghost small danger',
            onclick: async () => {
              if (!(await UI.confirm(year + '학년도 학사일정 ' + shown.length + '개를 모두 지울까요?', '모두 지우기'))) { render(); return; }
              list = list.filter((x) => !shown.includes(x));
              await save();
              render();
            },
          }, '이 학년도 모두 지우기') : null,
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn', disabled: busy, onclick: close }, '닫기')))));
  }
  render();
}
