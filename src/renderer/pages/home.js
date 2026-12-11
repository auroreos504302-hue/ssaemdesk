// 홈: 월 캘린더 + 이번 주 보기 + 다가오는 일정 + 학급 시간표
'use strict';

// 일정 색깔: 배경(연한 색)과 글자(진한 색) 한 쌍
const EVENT_COLORS = {
  파랑: { bg: '#e4ecff', fg: '#2450c7' },
  초록: { bg: '#dcf3e6', fg: '#16704a' },
  주황: { bg: '#ffe9d6', fg: '#a4500f' },
  빨강: { bg: '#fde2e2', fg: '#b42a2a' },
  보라: { bg: '#ece6ff', fg: '#5a3fbf' },
  분홍: { bg: '#fde4ef', fg: '#a8356a' },
  노랑: { bg: '#fdf3c4', fg: '#8a6a00' },
  회색: { bg: '#eceef1', fg: '#4f5560' },
};
const colorOf = (e) => EVENT_COLORS[e.color] || EVENT_COLORS['파랑'];

registerPage('home', {
  async render(root) {
    const today = D.today();
    const state = {
      month: new Date(today.getFullYear(), today.getMonth(), 1),
      selected: today,
      showDone: false,
      events: await DB.get('events', []),
      timetable: await DB.get('timetable', { periods: 6, cells: {} }),
      school: await DB.get('school', []),
      assess: ((await DB.peek('assess')) || {}).items || [],
    };

    // 예전 버전의 "업무"(마감일)를 일정으로 옮김 → 이제 일정 하나로 관리
    const oldTasks = await DB.get('tasks', []);
    if (oldTasks.length) {
      for (const t of oldTasks) {
        state.events.push({ id: t.id || uid(), title: t.title, date: t.due, done: !!t.done, color: '주황', detail: '' });
      }
      await DB.set('events', state.events);
      await DB.set('tasks', []);
    }

    const calBox = el('section', { class: 'card cal-card' });
    const weekBox = el('section', { class: 'card week-card' });
    const upBox = el('section', { class: 'card task-card' });
    const ttBox = el('section', { class: 'card tt-card' });

    root.append(el('div', { class: 'home' },
      el('div', { class: 'home-center' }, calBox, weekBox),
      el('div', { class: 'home-right' }, upBox, ttBox),
    ));

    const saveEvents = () => DB.set('events', state.events);
    const saveTT = () => DB.set('timetable', state.timetable);
    const eventsOn = (key) => state.events.filter((e) => e.date === key)
      .sort((a, b) => (!!a.done - !!b.done));

    // 일정 한 칸(캘린더·이번 주)에 쓰는 모양: 색깔 + 완료면 흐리게 줄 긋기
    function eventStyle(e) {
      const c = colorOf(e);
      return { background: c.bg, color: c.fg };
    }

    // 그 날의 공휴일·학사일정 꼬리표와 쉬는 날 여부
    function dayInfo(key) {
      const holiday = Holidays.name(key);
      const school = School.on(state.school, key);
      const off = !!holiday || school.some((s) => s.type === '휴업일');
      const tags = [];
      if (holiday) tags.push(el('div', { class: 'day-tag holiday', title: holiday + ' (공휴일)' }, holiday));
      school.forEach((s) => tags.push(el('div', {
        class: 'day-tag clickable ' + (s.type === '휴업일' ? 'off' : 'event'),
        title: s.title + ' (' + s.type + ') – 눌러서 수정·삭제',
        onclick: async (ev) => {
          ev.stopPropagation();
          if (await viewSchoolItem(s)) { state.school = await DB.get('school', []); drawAll(); }
        },
        ondblclick: (ev) => ev.stopPropagation(),
      }, s.title)));
      if (typeof Assess !== 'undefined') Assess.on(state.assess, key).forEach((it) => tags.push(el('div', {
        class: 'day-tag clickable assess',
        title: '평가: ' + Assess.label(it) + ' – 눌러서 결과 입력',
        onclick: (ev) => { ev.stopPropagation(); Assess.openId = it.id; Assess.tab = 'list'; go('assess'); },
        ondblclick: (ev) => ev.stopPropagation(),
      }, '📝 ' + it.subject + (it.area ? ' ' + it.area : ''))));
      return { off, tags };
    }

    // 보이는 달의 공휴일이 내장되지 않은 해면 받아 와서 다시 그림
    async function ensureHolidays() {
      const y = state.month.getFullYear();
      const got = await Promise.all([y - 1, y, y + 1].map((x) => Holidays.ensure(x)));
      if (got.some(Boolean) && calBox.isConnected) drawAll();
    }

    // ----- 일정 추가/수정 (더블클릭·+ 버튼·+ 일정 버튼) -----
    async function editEvent(ev, dateKey) {
      const r = await UI.form({
        title: ev ? '일정 수정' : '일정 추가',
        deletable: !!ev,
        fields: [
          { key: 'title', label: '업무명 (캘린더에 표시)', value: ev ? ev.title : '', required: true, placeholder: '3학년 교과협의회' },
          { key: 'date', label: '날짜', type: 'date', value: ev ? ev.date : dateKey, required: true },
          { key: 'color', label: '색깔', type: 'swatch', colors: EVENT_COLORS, value: ev ? (ev.color || '파랑') : '파랑' },
          { key: 'place', label: '장소', value: ev ? ev.place : '', placeholder: '3학년 연구실' },
          { key: 'people', label: '업무 관련자', value: ev ? ev.people : '', placeholder: '학년부장, 3-1·3-2 담임' },
          { key: 'detail', label: '내용', type: 'textarea', rows: 4, value: ev ? ev.detail : '', placeholder: '협의 안건, 준비물 등' },
        ],
      });
      if (r === null) return;
      if (r === 'delete') {
        if (!(await UI.confirm('"' + ev.title + '" 일정을 삭제할까요?'))) return;
        state.events = state.events.filter((x) => x !== ev);
      } else if (ev) Object.assign(ev, r);
      else state.events.push({ id: uid(), done: false, ...r });
      await saveEvents();
      drawAll();
    }

    async function setDone(ev, done) {
      ev.done = done;
      await saveEvents();
      drawAll();
    }

    // ----- 일정 상세 보기 (업무명 클릭) -----
    async function viewEvent(ev) {
      const d = D.parse(ev.date);
      const r = await UI.view({
        title: (ev.done ? '✓ ' : '') + ev.title,
        rows: [
          ['날짜', d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DAYS[d.getDay()] + ')'],
          ['상태', ev.done ? '완료' : ''],
          ['장소', ev.place],
          ['업무 관련자', ev.people],
          ['내용', ev.detail],
        ],
        extra: [ev.done ? { label: '완료 취소', value: 'undone' } : { label: '✓ 완료', value: 'done', primary: true }],
      });
      if (r === 'done') setDone(ev, true);
      if (r === 'undone') setDone(ev, false);
      if (r === 'edit') editEvent(ev);
      if (r === 'delete' && (await UI.confirm('"' + ev.title + '" 일정을 삭제할까요?'))) {
        state.events = state.events.filter((x) => x !== ev);
        await saveEvents();
        drawAll();
      }
    }

    // ----- 월 캘린더 -----
    function drawCalendar() {
      const m = state.month;
      const start = D.addDays(m, -m.getDay()); // 그 달 1일이 있는 주의 일요일
      const cells = [];
      for (let i = 0; i < 42; i++) {
        const d = D.addDays(start, i);
        if (i >= 35 && d.getMonth() !== m.getMonth()) break; // 5주로 끝나는 달
        const key = D.key(d);
        const evs = eventsOn(key);
        const info = dayInfo(key);
        const cls = ['cal-cell'];
        if (info.off) cls.push('off-day');
        if (d.getMonth() !== m.getMonth()) cls.push('other');
        if (key === D.key(today)) cls.push('today');
        if (key === D.key(state.selected)) cls.push('selected');
        const weekday = d.getDay() >= 1 && d.getDay() <= 5;
        if (weekday && D.monday(d).getTime() === D.monday(state.selected).getTime()) cls.push('in-week');
        if (d.getDay() === 0) cls.push('sun');
        if (d.getDay() === 6) cls.push('sat');
        const items = evs.map((e) => el('div', {
          class: 'chip' + (e.done ? ' done' : ''),
          style: eventStyle(e),
          title: e.title + (e.done ? ' (완료)' : ''),
          onclick: (ev) => { ev.stopPropagation(); viewEvent(e); },
          ondblclick: (ev) => ev.stopPropagation(),
        }, e.title));
        const room = Math.max(1, 3 - info.tags.length);
        const shown = items.slice(0, room);
        if (items.length > room) shown.push(el('div', { class: 'more' }, '+' + (items.length - room)));
        cells.push(el('div', {
          class: cls.join(' '),
          onclick: () => { state.selected = d; if (d.getMonth() !== m.getMonth()) state.month = new Date(d.getFullYear(), d.getMonth(), 1); drawAll(); },
          ondblclick: () => editEvent(null, key),
        },
        el('div', { class: 'cal-num' }, d.getDate(),
          el('button', { class: 'add-mini', title: '일정 추가', onclick: (ev) => { ev.stopPropagation(); editEvent(null, key); } }, '+')),
        info.tags,
        shown));
      }
      calBox.replaceChildren(
        el('div', { class: 'card-head' },
          el('h2', {}, m.getFullYear() + '년 ' + (m.getMonth() + 1) + '월'),
          el('div', { class: 'head-actions' },
            el('button', { class: 'btn', title: '휴업일·학교 행사 관리 (파일에서 자동으로 가져오기)', onclick: () => openSchoolManager(async () => { state.school = await DB.get('school', []); drawAll(); }) }, '🏫 학사일정'),
            el('button', { class: 'btn ghost', onclick: () => { state.month = new Date(m.getFullYear(), m.getMonth() - 1, 1); drawCalendar(); ensureHolidays(); } }, '◀'),
            el('button', { class: 'btn ghost', onclick: () => { state.month = new Date(today.getFullYear(), today.getMonth(), 1); state.selected = today; drawAll(); } }, '오늘'),
            el('button', { class: 'btn ghost', onclick: () => { state.month = new Date(m.getFullYear(), m.getMonth() + 1, 1); drawCalendar(); ensureHolidays(); } }, '▶'),
            el('button', { class: 'btn primary', onclick: () => editEvent(null, D.key(state.selected)) }, '+ 일정'),
          ),
        ),
        el('div', { class: 'cal-grid' },
          DAYS.map((n, i) => el('div', { class: 'cal-dow' + (i === 0 ? ' sun' : i === 6 ? ' sat' : '') }, n)),
          cells,
        ),
      );
    }

    // ----- 이번 주(선택한 날짜가 속한 주) -----
    function drawWeek() {
      const mon = D.monday(state.selected);
      const wk = D.weekOfMonth(state.selected);
      const days = [0, 1, 2, 3, 4].map((i) => D.addDays(mon, i));
      weekBox.replaceChildren(
        el('div', { class: 'card-head' },
          el('h2', {}, wk.month + '월 ' + wk.week + '주차 ',
            el('span', { class: 'muted' }, '(' + D.label(days[0]) + ' – ' + D.label(days[4]) + ')')),
          el('div', { class: 'head-actions' },
            el('button', { class: 'btn ghost', onclick: () => { state.selected = D.addDays(state.selected, -7); syncMonth(); drawAll(); } }, '◀ 지난주'),
            el('button', { class: 'btn ghost', onclick: () => { state.selected = D.addDays(state.selected, 7); syncMonth(); drawAll(); } }, '다음주 ▶'),
          ),
        ),
        el('div', { class: 'week-grid' }, days.map((d) => {
          const key = D.key(d);
          const evs = eventsOn(key);
          const info = dayInfo(key);
          const isToday = key === D.key(today);
          return el('div', { class: 'week-day' + (isToday ? ' today' : '') + (info.off ? ' off-day' : ''), ondblclick: () => editEvent(null, key) },
            el('div', { class: 'week-title' }, DAYS[d.getDay()] + ' ' + D.label(d), isToday ? el('span', { class: 'badge' }, '오늘') : null),
            info.tags,
            evs.length === 0 && !info.tags.length ? el('div', { class: 'muted small' }, '일정 없음') : null,
            evs.map((e) => el('div', {
              class: 'week-item' + (e.done ? ' done' : ''),
              style: { borderLeftColor: colorOf(e).fg },
              onclick: () => viewEvent(e),
              ondblclick: (ev) => ev.stopPropagation(),
            },
            el('span', { class: 'week-text' }, e.title),
            e.place ? el('div', { class: 'week-sub' }, '📍 ' + e.place) : null)),
          );
        })),
      );
    }

    function syncMonth() {
      state.month = new Date(state.selected.getFullYear(), state.selected.getMonth(), 1);
    }

    // ----- 다가오는 일정: 오늘 이후 일정 + 지났는데 완료 안 한 일정 -----
    function drawUpcoming() {
      const todayKey = D.key(today);
      const list = state.events
        .filter((e) => (e.done ? state.showDone && e.date >= D.key(D.addDays(today, -14)) : true))
        .filter((e) => e.date >= todayKey || !e.done)
        .sort((a, b) => a.date.localeCompare(b.date) || (!!a.done - !!b.done));
      const overdue = list.filter((e) => !e.done && e.date < todayKey);
      const rest = list.filter((e) => !overdue.includes(e));
      const ordered = overdue.concat(rest);
      upBox.replaceChildren(
        el('div', { class: 'card-head' },
          el('h2', {}, '다가오는 일정'),
          el('div', { class: 'head-actions' },
            el('button', { class: 'btn ghost small', onclick: () => { state.showDone = !state.showDone; drawUpcoming(); } }, state.showDone ? '완료 숨기기' : '완료 보기'),
          ),
        ),
        ordered.length === 0
          ? el('div', { class: 'empty' }, '다가오는 일정이 없어요. 캘린더에서 날짜를 두 번 눌러 일정을 추가해 보세요.')
          : el('ul', { class: 'task-list' }, ordered.map((e) => {
            const dd = D.diff(today, D.parse(e.date));
            const tag = e.done ? '완료' : dd < 0 ? '지남' : dd === 0 ? '오늘' : 'D-' + dd;
            const tone = e.done ? 'done' : dd <= 0 ? 'urgent' : dd <= 3 ? 'soon' : '';
            const cb = el('input', { type: 'checkbox', title: e.done ? '완료 취소' : '완료 표시' });
            cb.checked = !!e.done;
            cb.addEventListener('change', () => setDone(e, cb.checked));
            const d = D.parse(e.date);
            return el('li', { class: 'task-row' + (e.done ? ' is-done' : '') },
              cb,
              el('span', { class: 'dday ' + tone }, tag),
              el('span', { class: 'color-dot', style: { background: colorOf(e).fg } }),
              el('span', { class: 'task-title', onclick: () => viewEvent(e) }, e.title),
              el('span', { class: 'muted small' }, D.label(d) + ' (' + DAYS[d.getDay()] + ')'),
            );
          })),
      );
    }

    // ----- 학급 시간표 -----
    function drawTimetable() {
      const tt = state.timetable;
      const todayIdx = today.getDay() - 1; // 월=0 … 금=4
      const head = el('tr', {}, el('th', {}, ''), ['월', '화', '수', '목', '금'].map((n, i) => el('th', { class: i === todayIdx ? 'today' : '' }, n)));
      const rows = [];
      for (let p = 0; p < tt.periods; p++) {
        rows.push(el('tr', {}, el('th', { class: 'period' }, p + 1),
          [0, 1, 2, 3, 4].map((dIdx) => {
            const k = p + '-' + dIdx;
            const td = el('td', { class: dIdx === todayIdx ? 'today' : '', title: '클릭해서 수정' }, tt.cells[k] || '');
            td.addEventListener('click', () => editCell(td, k));
            return td;
          })));
      }
      ttBox.replaceChildren(
        el('div', { class: 'card-head' },
          el('h2', {}, '학급 시간표'),
          el('div', { class: 'head-actions' },
            el('button', { class: 'btn ghost small', title: '교시 줄이기', onclick: async () => { if (tt.periods > 1) { tt.periods--; await saveTT(); drawTimetable(); } } }, '−'),
            el('span', { class: 'muted small' }, tt.periods + '교시'),
            el('button', { class: 'btn ghost small', title: '교시 늘리기', onclick: async () => { if (tt.periods < 8) { tt.periods++; await saveTT(); drawTimetable(); } } }, '+'),
          ),
        ),
        el('table', { class: 'tt' }, el('thead', {}, head), el('tbody', {}, rows)),
      );
    }

    function editCell(td, k) {
      if (td.querySelector('input')) return;
      const inp = el('input', { class: 'tt-input', maxlength: 10 });
      inp.value = state.timetable.cells[k] || '';
      td.replaceChildren(inp);
      inp.focus();
      inp.select();
      let finished = false;
      const finish = async (save) => {
        if (finished) return;
        finished = true;
        if (save) {
          const v = inp.value.trim();
          if (v) state.timetable.cells[k] = v; else delete state.timetable.cells[k];
          await saveTT();
        }
        drawTimetable();
      };
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      });
      inp.addEventListener('blur', () => finish(true));
    }

    function drawAll() {
      drawCalendar();
      drawWeek();
      drawUpcoming();
      drawTimetable();
    }

    drawAll();
    ensureHolidays();
  },
});
