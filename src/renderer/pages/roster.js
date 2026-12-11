// 학급 명단: 엑셀·워드 파일에서 가져오기, 학생·학부모 연락처, 주소, 특이사항
// 숙제 점검·행동발달 기록이 이 명단을 함께 씁니다.
'use strict';

const STUDENT_FIELDS = [
  { key: 'no', label: '번호' },
  { key: 'name', label: '이름' },
  { key: 'gender', label: '성별' },
  { key: 'phone', label: '학생 연락처' },
  { key: 'parent', label: '학부모 연락처' },
  { key: 'address', label: '주소' },
  { key: 'note', label: '특이사항' },
];

// 전화번호 정리: 엑셀이 앞의 0을 지운 1012345678 → 010-1234-5678
function formatPhone(v) {
  let s = String(v || '').trim();
  if (/^1\d{9}$/.test(s)) s = '0' + s;
  if (/^01\d{8,9}$/.test(s)) return s.replace(/^(01\d)(\d{3,4})(\d{4})$/, '$1-$2-$3');
  return s;
}

// 머리글 글자로 어떤 항목인지 추측
function guessField(header) {
  const h = String(header || '').replace(/\s/g, '');
  if (!h) return '';
  const parentWord = /학부모|보호자|부모|어머니|아버지|엄마|아빠|모연락|부연락|가정/.test(h);
  if (parentWord) return 'parent';
  if (/특이|비고|메모|참고|건강|알레르기/.test(h)) return 'note';
  if (/주소|거주/.test(h)) return 'address';
  if (/성별|남녀/.test(h)) return 'gender';
  if (/연락|전화|휴대|핸드폰|폰/.test(h)) return 'phone';
  if (/이름|성명|학생명/.test(h)) return 'name';
  if (/^(번호|번|출석번호|학번|no\.?)$/i.test(h) || /번호$/.test(h)) return 'no';
  return '';
}

function findHeader(rows) {
  let best = -1;
  let bestScore = 0;
  rows.slice(0, 10).forEach((r, i) => {
    const fields = r.map(guessField).filter(Boolean);
    const score = new Set(fields).size + (fields.includes('name') ? 2 : 0);
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return bestScore >= 3 ? best : -1;
}

registerPage('roster', {
  async render(root) {
    let students = await DB.get('students', []);
    const save = () => DB.set('students', students);
    const box = el('section', { class: 'card roster-card' });
    root.append(box);

    const sorted = () => students.slice().sort((a, b) => (Number(a.no) || 999) - (Number(b.no) || 999) || String(a.name).localeCompare(String(b.name)));

    async function edit(s) {
      const r = await UI.form({
        title: s ? '학생 정보 수정' : '학생 추가',
        deletable: !!s,
        fields: [
          { key: 'no', label: '번호', type: 'number', value: s ? s.no : students.length + 1, required: true },
          { key: 'name', label: '이름', value: s ? s.name : '', required: true },
          { key: 'gender', label: '성별', type: 'select', options: ['', '남', '여'], value: s ? s.gender : '' },
          { key: 'phone', label: '학생 연락처', value: s ? s.phone : '', placeholder: '010-0000-0000' },
          { key: 'parent', label: '학부모 연락처', value: s ? s.parent : '', placeholder: '어머니 010-0000-0000' },
          { key: 'address', label: '주소', value: s ? s.address : '' },
          { key: 'note', label: '특이사항', type: 'textarea', rows: 3, value: s ? s.note : '', placeholder: '알레르기, 상담 내용 등' },
        ],
      });
      if (r === null) return;
      if (r === 'delete') {
        if (!(await UI.confirm(s.name + ' 학생을 명단에서 지울까요?'))) return;
        students = students.filter((x) => x !== s);
      } else {
        r.phone = formatPhone(r.phone);
        if (s) Object.assign(s, r);
        else students.push({ id: uid(), ...r });
      }
      await save();
      draw();
    }

    async function view(s) {
      const r = await UI.view({ title: s.no + '번 ' + s.name, rows: STUDENT_FIELDS.slice(2).map((f) => [f.label, s[f.key]]) });
      if (r === 'edit') edit(s);
      if (r === 'delete' && (await UI.confirm(s.name + ' 학생을 명단에서 지울까요?'))) {
        students = students.filter((x) => x !== s);
        await save();
        draw();
      }
    }

    // ----- 파일에서 가져오기 -----
    async function importFrom(getter) {
      let table;
      try {
        table = await getter();
      } catch (e) {
        await UI.view({ title: '파일을 읽지 못했어요', rows: [['', cleanError(e)]], editable: false });
        return;
      }
      if (table) showImport(table);
    }

    function showImport({ fileName, rows }) {
      const modalRoot = document.getElementById('modal-root');
      const width = Math.max(...rows.map((r) => r.length));
      let headerIdx = findHeader(rows);
      let mapping = [];
      let mode = students.length ? 'merge' : 'replace';
      const close = () => { modalRoot.innerHTML = ''; };

      function autoMap() {
        if (headerIdx >= 0) mapping = Array.from({ length: width }, (_, c) => guessField(rows[headerIdx][c]));
        else {
          // 머리글이 없으면: 첫 칸이 숫자면 번호, 다음 칸은 이름
          const firstNum = rows.every((r) => /^\d+$/.test(String(r[0] || '').trim()));
          mapping = Array.from({ length: width }, (_, c) => (firstNum ? ['no', 'name'][c] || '' : c === 0 ? 'name' : ''));
        }
        // 이름 칸이 여러 개로 잡히면 첫 번째만
        let seenName = false;
        mapping = mapping.map((f) => { if (f === 'name') { if (seenName) return ''; seenName = true; } return f; });
      }
      autoMap();

      const dataRows = () => rows.slice(headerIdx + 1).filter((r) => {
        const ni = mapping.indexOf('name');
        return ni >= 0 && String(r[ni] || '').trim() && guessField(r[ni]) !== 'name';
      });

      function build() {
        return dataRows().map((r) => {
          const s = { no: '', name: '', gender: '', phone: '', parent: '', address: '', note: '' };
          mapping.forEach((f, c) => {
            const v = String(r[c] || '').trim();
            if (!f || !v) return;
            const val = (f === 'phone' || f === 'parent') ? formatPhone(v) : v;
            s[f] = s[f] ? s[f] + ' ' + val : val; // 같은 항목 칸이 여러 개면 이어 붙임 (예: 보호자 성명 + 연락처)
          });
          if (s.gender) s.gender = /여|f/i.test(s.gender) ? '여' : /남|m/i.test(s.gender) ? '남' : s.gender;
          return s;
        });
      }

      function render() {
        const preview = build();
        const selects = Array.from({ length: width }, (_, c) => {
          const sel = el('select', { class: 'map-select' },
            el('option', { value: '' }, '(가져오지 않음)'),
            STUDENT_FIELDS.map((f) => el('option', { value: f.key }, f.label)));
          sel.value = mapping[c] || '';
          sel.addEventListener('change', () => { mapping[c] = sel.value; render(); });
          return el('th', {}, sel);
        });
        const headerSel = el('select', {},
          el('option', { value: '-1' }, '머리글 없음 (첫 줄부터 학생)'),
          rows.slice(0, 10).map((r, i) => el('option', { value: String(i) }, (i + 1) + '번째 줄: ' + r.filter(Boolean).join(' · ').slice(0, 40))));
        headerSel.value = String(headerIdx);
        headerSel.addEventListener('change', () => { headerIdx = Number(headerSel.value); autoMap(); render(); });

        const modeSel = el('select', {},
          el('option', { value: 'merge' }, '지금 명단에 합치기 (같은 이름은 정보 갱신)'),
          el('option', { value: 'replace' }, '지금 명단을 지우고 새로 등록'));
        modeSel.value = mode;
        modeSel.addEventListener('change', () => { mode = modeSel.value; });

        const sample = rows.slice(headerIdx + 1, headerIdx + 9);
        const hasName = mapping.includes('name');
        modalRoot.replaceChildren(el('div', { class: 'modal-back' },
          el('div', { class: 'modal wide' },
            el('h3', {}, '명단 가져오기 – ' + fileName),
            el('div', { class: 'import-opts' },
              el('label', { class: 'field' }, el('span', {}, '머리글(항목 이름) 줄'), headerSel),
              el('label', { class: 'field' }, el('span', {}, '등록 방식'), modeSel)),
            el('p', { class: 'muted small' }, '각 칸이 어떤 항목인지 자동으로 맞춰 두었어요. 틀린 곳은 위쪽 선택 상자에서 바꿔 주세요.'),
            el('div', { class: 'import-table-wrap' },
              el('table', { class: 'import-table' },
                el('thead', {},
                  el('tr', {}, selects),
                  headerIdx >= 0 ? el('tr', { class: 'orig-head' }, Array.from({ length: width }, (_, c) => el('th', {}, rows[headerIdx][c] || ''))) : null),
                el('tbody', {}, sample.map((r) => el('tr', {}, Array.from({ length: width }, (_, c) => el('td', { class: mapping[c] ? '' : 'skip' }, r[c] || ''))))))),
            !hasName ? el('p', { class: 'warn-text' }, '"이름" 칸을 하나 골라 주세요.') : el('p', { class: 'ok-text' }, preview.length + '명을 가져와요.' + (rows.length - headerIdx - 1 > 8 ? ' (위 표는 앞부분 미리보기)' : '')),
            el('div', { class: 'modal-actions' },
              el('span', { class: 'spacer' }),
              el('button', { class: 'btn', onclick: close }, '취소'),
              el('button', { class: 'btn primary', disabled: !hasName || !preview.length, onclick: () => apply(preview) }, '등록')))));
      }

      async function apply(list) {
        if (mode === 'replace') {
          if (students.length && !(await UI.confirm('지금 명단(' + students.length + '명)을 지우고 ' + list.length + '명으로 새로 등록할까요?', '새로 등록'))) { render(); return; }
          students = [];
        }
        let no = students.reduce((m, s) => Math.max(m, Number(s.no) || 0), 0);
        let added = 0;
        let updated = 0;
        for (const s of list) {
          const same = students.find((x) => x.name === s.name && (!s.no || !x.no || String(x.no) === String(s.no)));
          if (same) {
            for (const f of STUDENT_FIELDS) if (s[f.key]) same[f.key] = s[f.key];
            updated++;
          } else {
            students.push({ id: uid(), ...s, no: s.no || String(++no) });
            added++;
          }
        }
        await save();
        close();
        draw('가져오기 완료: 새로 ' + added + '명' + (updated ? ', 정보 갱신 ' + updated + '명' : ''));
      }

      render();
    }

    // ----- 표에서 바로 입력 -----
    // 칸을 눌러 바로 고치고, 맨 아래 빈 줄에 쓰면 새 학생이 추가돼요.
    // 엑셀에서 여러 칸을 복사해 붙여넣으면 그 자리부터 채워져요.
    const KEYS = STUDENT_FIELDS.map((f) => f.key);
    let lastCreated = null;

    function cleanValue(key, v) {
      v = String(v || '').trim();
      if (key === 'phone' || key === 'parent') return formatPhone(v);
      if (key === 'gender') return /^(여|여자|f)$/i.test(v) ? '여' : /^(남|남자|m)$/i.test(v) ? '남' : v;
      return v;
    }

    function newStudent() {
      const no = students.reduce((m, x) => Math.max(m, Number(x.no) || 0), 0) + 1;
      const st = { id: uid(), no: String(no), name: '', gender: '', phone: '', parent: '', address: '', note: '' };
      students.push(st);
      return st;
    }

    // 다시 그린 뒤에도 입력하던 칸으로 커서를 돌려놓음
    function redrawKeepFocus() {
      setTimeout(() => {
        const a = document.activeElement;
        let target = a && a.dataset && a.dataset.key ? { id: a.dataset.id, key: a.dataset.key } : null;
        if (target && target.id === 'new' && lastCreated) target.id = lastCreated;
        lastCreated = null;
        draw();
        if (target) {
          const inp = box.querySelector('input.cell[data-id="' + target.id + '"][data-key="' + target.key + '"]');
          if (inp) inp.focus();
        }
      }, 0);
    }

    async function commit(inp, key) {
      const v = cleanValue(key, inp.value);
      if (inp.value !== v) inp.value = v;
      let st = inp._student;
      if (!st) {
        if (!v) return;
        st = newStudent(); // 빈 줄에 처음 쓴 순간 새 학생 (한 칸에서 두 번 만들어지지 않게 바로 기억)
        inp._student = st;
        lastCreated = st.id;
      }
      if ((st[key] || '') === v) return;
      st[key] = v;
      await save();
      if (key === 'no' || lastCreated) redrawKeepFocus();
      else { const c = box.querySelector('.roster-count'); if (c) c.textContent = students.length + '명'; }
    }

    async function pasteGrid(startSt, startKey, text) {
      const lines = text.replace(/\r/g, '').split('\n');
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      const grid = lines.map((l) => l.split('\t'));
      const list = sorted();
      let rowIdx = startSt ? list.indexOf(startSt) : list.length;
      const col0 = KEYS.indexOf(startKey);
      grid.forEach((cells, r) => {
        let st = list[rowIdx + r];
        if (!st) {
          if (!cells.some((c) => c.trim())) return;
          st = newStudent();
          list.push(st);
        }
        cells.forEach((c, k) => {
          const key = KEYS[col0 + k];
          if (key) st[key] = cleanValue(key, c);
        });
      });
      await save();
      draw('붙여넣기 완료: ' + grid.length + '줄');
    }

    function moveFocus(inp, dir) {
      const all = [...box.querySelectorAll('input.cell[data-key="' + inp.dataset.key + '"]')];
      const next = all[all.indexOf(inp) + dir];
      if (next) { next.focus(); next.select(); }
    }

    function cell(st, f) {
      const inp = el('input', {
        class: 'cell',
        'data-id': st ? st.id : 'new',
        'data-key': f.key,
        placeholder: st ? '' : (f.key === 'name' ? '새 학생 이름' : f.key === 'no' ? '+' : ''),
        inputmode: f.key === 'no' ? 'numeric' : null,
      });
      inp.value = st ? (st[f.key] || '') : '';
      inp.title = inp.value;
      inp._student = st;
      inp.addEventListener('change', () => commit(inp, f.key));
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); inp.dispatchEvent(new Event('change')); moveFocus(inp, 1); }
        if (e.key === 'ArrowUp') { e.preventDefault(); inp.dispatchEvent(new Event('change')); moveFocus(inp, -1); }
        if (e.key === 'Escape') { inp.value = st ? (st[f.key] || '') : ''; inp.blur(); }
      });
      inp.addEventListener('paste', (e) => {
        const t = e.clipboardData.getData('text');
        if (/[\t\n]/.test(t.trim())) { e.preventDefault(); pasteGrid(st, f.key, t); }
      });
      return el('td', { class: 'col-' + f.key }, inp);
    }

    async function removeStudent(st) {
      if (!(await UI.confirm((st.name || '이름 없는') + ' 학생을 명단에서 지울까요?'))) return;
      students = students.filter((x) => x !== st);
      await save();
      draw();
    }

    function draw(notice) {
      const list = sorted();
      const dropZone = el('div', { class: 'drop-zone' }, '엑셀(.xlsx)·워드(.docx)·CSV 파일을 여기에 끌어다 놓거나 ',
        el('button', { class: 'btn small', onclick: () => importFrom(() => window.api && window.api.roster.pick()) }, '파일 선택'));
      dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('over'); });
      dropZone.addEventListener('dragleave', () => dropZone.classList.remove('over'));
      dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('over');
        const f = e.dataTransfer.files[0];
        if (f && window.api) importFrom(async () => window.api.roster.parse(f.name, new Uint8Array(await f.arrayBuffer())));
      });

      box.replaceChildren(
        el('div', { class: 'card-head' },
          el('h2', {}, menuLabel('roster') + ' ', el('span', { class: 'muted roster-count' }, list.length + '명')),
          el('div', { class: 'head-actions' },
            list.length ? el('button', { class: 'btn', onclick: () => importFrom(() => window.api && window.api.roster.pick()) }, '파일에서 가져오기') : null,
            el('button', {
              class: 'btn primary',
              onclick: () => { const n = box.querySelector('input.cell[data-id="new"][data-key="name"]'); if (n) n.focus(); },
            }, '+ 학생'),
          ),
        ),
        el('p', { class: 'muted small roster-tip' }, '칸을 눌러 바로 입력하세요. Enter는 아래 칸으로, Tab은 옆 칸으로 가요. 맨 아래 줄에 쓰면 새 학생이 추가되고, 엑셀에서 여러 칸을 복사해 붙여넣을 수도 있어요.'),
        notice ? el('p', { class: 'ok-text' }, notice) : null,
        el('div', { class: 'roster-table-wrap' }, el('table', { class: 'list-table roster-table sheet' },
          el('thead', {}, el('tr', {}, STUDENT_FIELDS.map((f) => el('th', { class: 'col-' + f.key }, f.label)), el('th', { class: 'col-act' }, ''))),
          el('tbody', {},
            list.map((st) => el('tr', {},
              STUDENT_FIELDS.map((f) => cell(st, f)),
              el('td', { class: 'col-act' },
                el('button', { class: 'icon-btn', title: '자세히 보기·수정', onclick: () => view(st) }, '⋯'),
                el('button', { class: 'icon-btn', title: '삭제', onclick: () => removeStudent(st) }, '×')))),
            el('tr', { class: 'new-row' }, STUDENT_FIELDS.map((f) => cell(null, f)), el('td', { class: 'col-act' }))))),
        list.length ? null : dropZone,
        el('p', { class: 'muted small notice' }, '학생 개인정보가 담기는 화면이에요. 설정의 "학생 명단은 이 PC에만 저장"이 켜져 있으면(기본값) 드라이브에 올라가지 않아요.'),
      );
    }
    draw();
  },
});
