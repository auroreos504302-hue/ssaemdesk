// 누가기록: AI가 먼저 가볍게 물어보고, 선생님이 말하듯 쓰면 날짜·학생·내용을 정리해 쌓아 둡니다.
// 학부모 민원에 대비해 원래 쓴 글(원문)은 그대로 남기고, 정리본은 사실 위주로 씁니다.
'use strict';

const RECORD_TYPES = ['문제행동', '생활지도', '다툼·갈등', '칭찬', '상담', '학부모 연락', '건강·안전', '기타'];
const RECORD_STARTERS = [
  '오늘 학급에서 기억할 만한 일이 있었나요?',
  '오늘 학생들을 혼낸 적이 있나요? 그렇다면 어떤 이유로 혼냈나요?',
  '오늘 학생들끼리 다툼이나 갈등이 있었나요?',
  '수업 중에 따로 지도가 필요했던 학생이 있었나요?',
  '오늘 학부모와 연락한 일이 있었나요?',
  '오늘 칭찬하고 싶은 학생이 있었나요?',
];

const Records = {
  async list() { return DB.get('records', []); },
  // 오늘의 시작 질문: "기억할 만한 일"로 묻고, "혼낸 일"과 매일 바뀌는 질문 하나를 버튼으로
  starters() {
    const t = D.today();
    const k = (t.getFullYear() * 400 + t.getMonth() * 31 + t.getDate()) % (RECORD_STARTERS.length - 2);
    return [RECORD_STARTERS[0], RECORD_STARTERS[1], RECORD_STARTERS[2 + k]];
  },
  text(r) {
    const d = D.parse(r.date);
    return [
      '[' + d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate() + '(' + DAYS[d.getDay()] + ')' + (r.time ? ' ' + r.time : '') + '] ' + r.students.join(', ') + ' · ' + r.type,
      '상황: ' + r.situation,
      r.action ? '지도: ' + r.action : '',
      r.response ? '학생 반응: ' + r.response : '',
      r.parent ? '보호자 연락: ' + r.parent : '',
    ].filter(Boolean).join('\n');
  },
};

// 글 → 제미나이로 누가기록 정리 (키가 없으면 이름만 찾아서 원문 그대로 저장)
async function analyzeRecord(text, chatHistory, forceRaw) {
  const students = await DB.get('students', []);
  const names = students.map((s) => s.name).filter(Boolean);
  const today = D.today();
  const fallback = () => {
    const found = names.filter((n) => text.includes(n) || (n.length >= 3 && text.includes(n.slice(1))));
    return { reply: '그대로 기록해 두었어요. (제미나이를 쓰지 않아서 원문만 저장했어요)', records: [{ date: D.key(today), students: found.length ? found : ['(학생 미지정)'], type: '기타', situation: text.replace(/^\(질문: [^)]*\)\n/, ''), action: '', response: '', parent: '', time: '', raw: true }] };
  };
  if (forceRaw || !window.api || !window.api.gemini) return fallback();
  if (!(await AI.ready())) return fallback();

  const system = [
    '너는 초등교사의 누가기록(학생 관찰·생활지도 기록)을 정리해 주는 비서다.',
    '기록 목적: 문제 행동이 있는 학생을 꾸준히 기록해 두어, 나중에 학부모 민원이 생겼을 때 사실 근거로 쓸 수 있게 한다.',
    '오늘은 ' + D.key(today) + ' (' + DAYS[today.getDay()] + '요일).',
    '우리 반 학생: ' + (names.length ? names.join(', ') : '(명단 없음)') + '.',
    '',
    '선생님이 쓴 글에서 학생별 기록을 뽑아 records에 넣는다.',
    '- students: 명단에 있는 정확한 이름으로. 성을 빼고 부르면(예: "하늘이") 명단의 이름으로 바꾼다. 누구인지 모르면 ["(학생 미지정)"].',
    '- date: "어제", "지난 금요일" 같은 말은 YYYY-MM-DD로 바꾼다. 말이 없으면 오늘.',
    '- time: "3교시", "점심시간", "오후 2시"처럼 때가 나오면 적고, 없으면 "".',
    '- type: ' + RECORD_TYPES.join(', ') + ' 중 하나.',
    '- situation: 무슨 일이 있었는지 객관적인 사실만, 짧은 문장으로. 감정적 표현·추측·평가("버릇없다", "일부러 그런 듯")는 빼고, 보고 들은 행동과 말로 쓴다. 학생이 한 말은 따옴표로.',
    '- action: 선생님이 한 지도·조치 (예: "개별 면담 후 사과하도록 지도"). 없으면 "".',
    '- response: 학생 반응 (예: "잘못을 인정함"). 없으면 "".',
    '- parent: 보호자 연락 내용 (예: "어머니께 전화로 상황 안내"). 없으면 "".',
    '- 한 사건에 여러 학생이 관련되면 한 기록의 students에 같이 넣는다. 서로 다른 사건은 따로 나눈다.',
    '- 기록할 만한 일이 없다는 말(예: "오늘은 별일 없었어")이면 records는 빈 배열.',
    'reply: 무엇을 기록했는지 한두 문장으로 알린다. 먼저 질문을 늘어놓지 말고, 누구인지 모를 때처럼 꼭 필요할 때만 짧게 하나만 묻는다. 위로나 훈계는 하지 않는다.',
  ].join('\n');

  const contents = chatHistory.slice(-6).concat([{ role: 'user', parts: [{ text }] }]);
  while (contents.length && contents[0].role !== 'user') contents.shift(); // 대화는 선생님 말로 시작해야 함
  const res = await AI.generate({
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: {
      thinkingConfig: { thinkingLevel: 'low' },
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          reply: { type: 'STRING' },
          records: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                date: { type: 'STRING' },
                time: { type: 'STRING' },
                students: { type: 'ARRAY', items: { type: 'STRING' } },
                type: { type: 'STRING', enum: RECORD_TYPES },
                situation: { type: 'STRING' },
                action: { type: 'STRING' },
                response: { type: 'STRING' },
                parent: { type: 'STRING' },
              },
              required: ['date', 'students', 'type', 'situation'],
            },
          },
        },
        required: ['reply', 'records'],
      },
    },
  });
  const out = (((res.candidates || [])[0] || {}).content || { parts: [] }).parts.map((p) => p.text || '').join('');
  let json;
  try { json = JSON.parse(out); } catch (e) { throw new Error('제미나이 답을 읽지 못했어요. 다시 보내 주세요.'); }
  const ok = /^\d{4}-\d{2}-\d{2}$/;
  json.records = (json.records || []).map((r) => ({
    date: ok.test(r.date) ? r.date : D.key(today),
    time: r.time || '',
    students: (r.students && r.students.length ? r.students : ['(학생 미지정)']).map(String),
    type: RECORD_TYPES.includes(r.type) ? r.type : '기타',
    situation: String(r.situation || '').trim(),
    action: r.action || '', response: r.response || '', parent: r.parent || '',
  })).filter((r) => r.situation);
  return json;
}

// ---------- 나이스(NEIS) 누가기록 입력용 문장 ----------
// 나이스는 학생별로 입력하므로, 한 기록에 학생이 여럿이면 학생마다 문장을 따로 만든다.
// 규칙: 그 학생 입장에서 1~2문장, "~함." 끝맺음, 다른 학생 이름은 "친구"로, 날짜·대상 학생 이름은 빼기
const Neis = {
  dateText(key) {
    const d = D.parse(key);
    return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0') + '.';
  },
  // 제미나이 없이 만드는 기본 문장 (이름 뒤 조사까지 맞춰서 바꿈)
  basic(r, student) {
    let t = [r.situation, r.action].filter(Boolean).join(' ');
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const n of r.students) {
      const re = (tail) => new RegExp(esc(n) + '(?:이)?' + tail, 'g');
      if (n === student) {
        // 문장 맨 앞 주어로 나오면 이름을 빼고, 그 밖에는 "해당 학생"으로
        t = t.replace(new RegExp('(^|[.!?]\\s*)' + esc(n) + '(?:이가|가|이는|는|은|이)\\s+', 'g'), '$1');
        t = t.split(n).join('해당 학생');
      } else {
        t = t.replace(re('(가|는)\\s'), '친구$1 ').replace(re('(를|을)\\s'), '친구를 ').replace(re('(에게|의|와|랑|하고)'), '친구$1');
        t = t.replace(new RegExp(esc(n) + '(이|은)\\s', 'g'), '친구가 ').split(n).join('친구');
      }
    }
    t = t.replace(/\s+/g, ' ').trim();
    if (t && !/[.!?]$/.test(t)) t += '.';
    return t;
  },
  done(r, student) { return !!(r.neisDone && r.neisDone[student]); },
  // 여러 (기록, 학생) 쌍의 나이스 문장을 한 번에 준비 (이미 만든 건 다시 안 만듦)
  async prepare(pairs) {
    const todo = pairs.filter(([r, s]) => !(r.neis && r.neis[s]));
    if (!todo.length) return;
    let made = null;
    try {
      if (await AI.ready()) {
        const items = todo.map(([r, s], i) => ({ i, student: s, others: r.students.filter((x) => x !== s), type: r.type, time: r.time, situation: r.situation, action: r.action, response: r.response, parent: r.parent }));
        const res = await AI.generate({
          systemInstruction: { parts: [{ text: [
            '너는 초등교사가 나이스(NEIS) 학생생활 누가기록에 입력할 문장을 다듬는다.',
            '각 항목의 student(대상 학생) 입장에서 나이스 누가기록 "내용" 칸에 넣을 문장을 쓴다.',
            '- 1~2문장, 120자 이내, 개조식 끝맺음("~함.", "~하도록 지도함.").',
            '- 보고 들은 사실과 교사의 지도 내용 위주로 객관적으로. 감정적 표현·낙인 표현(예: 버릇없음, 문제아)은 쓰지 않는다.',
            '- 대상 학생 이름과 날짜는 쓰지 않는다. 다른 학생(others)은 이름 대신 "친구"(여럿이면 "친구들")로 쓴다.',
            '- 시간(교시)이 있으면 앞에 넣는다. 보호자 연락이 있으면 짧게 덧붙인다.',
            '각 항목의 i를 그대로 돌려준다.',
          ].join('\n') }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify(items) }] }],
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'low' },
            responseMimeType: 'application/json',
            responseSchema: { type: 'ARRAY', items: { type: 'OBJECT', properties: { i: { type: 'INTEGER' }, text: { type: 'STRING' } }, required: ['i', 'text'] } },
          },
        });
        const out = (((res.candidates || [])[0] || {}).content || { parts: [] }).parts.map((p) => p.text || '').join('');
        made = JSON.parse(out);
      }
    } catch (e) { made = null; }
    todo.forEach(([r, s], i) => {
      const hit = made && made.find((x) => x.i === i && x.text);
      r.neis = r.neis || {};
      r.neis[s] = hit ? hit.text.trim() : Neis.basic(r, s);
    });
  },
};

registerPage('behavior', {
  async render(root) {
    let list = await Records.list();
    const save = () => DB.set('records', list);
    const chat = []; // 화면용 { who, text, recs }
    const history = []; // 제미나이용 최근 대화
    let busy = false;
    let pendingQ = Records.starters()[0]; // 방금 AI가 던진 질문 (답을 이해하는 데 씀)
    let filterStudent = '';
    let filterType = '';
    let onlyPending = false; // 나이스에 아직 안 옮긴 기록만

    const chatList = el('div', { class: 'rec-chat-list' });
    const input = el('textarea', { rows: 3, placeholder: '편하게 적어 주세요. 예) 3교시에 하늘이가 바다 필통을 던져서 둘이 다퉜음. 둘 다 불러서 사과하게 했고, 하늘이 어머니께 전화드림.' });
    const listBox = el('section', { class: 'card rec-list-card' });

    root.append(el('div', { class: 'rec-wrap' },
      el('section', { class: 'card rec-chat-card' },
        el('div', { class: 'card-head' },
          el('h2', {}, menuLabel('behavior')),
          el('span', { class: 'muted small' }, '말하듯 쓰면 날짜·학생·내용으로 정리해서 저장해요')),
        chatList,
        el('div', { class: 'rec-input' },
          input,
          el('button', { class: 'btn primary', onclick: () => send() }, '기록하기'))),
      listBox));

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });

    function recMini(r) {
      return el('div', { class: 'rec-mini', onclick: () => editRecord(r) },
        el('span', { class: 'rec-type t-' + RECORD_TYPES.indexOf(r.type) }, r.type),
        el('b', {}, r.students.join(', ')),
        el('span', { class: 'muted small' }, ' ' + D.label(D.parse(r.date)) + (r.time ? ' ' + r.time : '')),
        el('div', { class: 'rec-mini-text' }, r.situation));
    }

    function drawChat() {
      const starters = Records.starters();
      chatList.replaceChildren(
        el('div', { class: 'ai-msg ai' }, starters[0]),
        el('div', { class: 'rec-starters' }, starters.slice(1).map((q) => el('button', { class: 'ai-suggest', onclick: () => { chat.push({ who: 'ai', text: q }); pendingQ = q; drawChat(); input.focus(); } }, q))),
        chat.map((m) => (m.who === 'user'
          ? el('div', { class: 'ai-msg user' }, m.text)
          : m.who === 'error'
            ? el('div', { class: 'ai-msg error' }, '⚠ ' + m.text)
            : el('div', { class: 'rec-ai' },
              el('div', { class: 'ai-msg ai' }, m.text),
              (m.recs || []).filter((r) => list.includes(r)).map(recMini)))),
        busy ? el('div', { class: 'ai-msg ai thinking' }, '정리하는 중…') : null,
      );
      chatList.scrollTop = chatList.scrollHeight;
    }

    async function send() {
      const text = input.value.trim();
      if (!text || busy) return;
      input.value = '';
      chat.push({ who: 'user', text });
      busy = true;
      drawChat();
      try {
        const asked = pendingQ ? '(질문: ' + pendingQ + ')\n' : '';
        pendingQ = '';
        const res = await analyzeRecord(asked + text, history);
        const now = new Date().toISOString();
        const recs = res.records.map((r) => ({ id: uid(), ...r, original: text, createdAt: now }));
        list.push(...recs);
        await save();
        history.push({ role: 'user', parts: [{ text }] }, { role: 'model', parts: [{ text: res.reply || '기록했어요.' }] });
        chat.push({ who: 'ai', text: res.reply || (recs.length ? recs.length + '건을 기록했어요.' : '기록할 내용은 없었어요.'), recs });
      } catch (e) {
        // 제미나이가 안 되면 원문 그대로라도 저장해 두고, 나중에 "다시 정리"로 정리
        const raw = await analyzeRecord(text, history, true);
        const recs = raw.records.map((r) => ({ id: uid(), ...r, original: text, createdAt: new Date().toISOString() }));
        list.push(...recs);
        await save();
        chat.push({ who: 'error', text: cleanError(e) });
        chat.push({ who: 'ai', text: '잃어버리지 않게 쓴 글을 그대로 저장해 두었어요. 나중에 오른쪽 기록의 "다시 정리"를 누르면 정리돼요.', recs });
      }
      busy = false;
      drawChat();
      drawList();
      input.focus();
    }

    async function editRecord(r) {
      const res = await UI.form({
        title: '누가기록 수정',
        deletable: true,
        fields: [
          { key: 'date', label: '날짜', type: 'date', value: r.date, required: true },
          { key: 'time', label: '때 (교시·시간)', value: r.time },
          { key: 'students', label: '학생 (쉼표로 구분)', value: r.students.join(', '), required: true },
          { key: 'type', label: '유형', type: 'select', options: RECORD_TYPES, value: r.type },
          { key: 'situation', label: '상황 (사실)', type: 'textarea', rows: 3, value: r.situation, required: true },
          { key: 'action', label: '교사 지도·조치', type: 'textarea', rows: 2, value: r.action },
          { key: 'response', label: '학생 반응', value: r.response },
          { key: 'parent', label: '보호자 연락', value: r.parent },
        ],
      });
      if (res === null) return;
      if (res === 'delete') {
        if (!(await UI.confirm('이 누가기록을 지울까요?'))) return;
        list = list.filter((x) => x !== r);
      } else {
        Object.assign(r, res, { students: res.students.split(',').map((x) => x.trim()).filter(Boolean), editedAt: new Date().toISOString() });
        delete r.neis; // 내용이 바뀌었으니 나이스 문장은 다시 만듦
      }
      await save();
      drawChat();
      drawList();
    }

    // 원문만 저장된 기록을 제미나이로 다시 정리
    async function reanalyze(r, btn) {
      btn.disabled = true;
      btn.textContent = '정리 중…';
      try {
        const res = await analyzeRecord(r.original, []);
        if (!res.records.length || res.records.every((x) => x.raw)) throw new Error('제미나이 연결이 필요해요.');
        const recs = res.records.map((x) => ({ id: uid(), ...x, original: r.original, createdAt: r.createdAt }));
        list.splice(list.indexOf(r), 1, ...recs);
        await save();
      } catch (e) {
        await UI.view({ title: '아직 정리하지 못했어요', rows: [['', cleanError(e)]], editable: false });
      }
      drawChat();
      drawList();
    }

    // 나이스 기록 창: (기록, 학생) 쌍마다 일자·내용을 따로 복사, 입력 완료 체크
    async function openNeis(pairs, title) {
      const modalRoot = document.getElementById('modal-root');
      const close = () => { modalRoot.innerHTML = ''; drawList(); };
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal wide' }, el('h3', {}, title), el('p', { class: 'muted' }, '나이스 입력 문장으로 바꾸는 중…'))));
      await Neis.prepare(pairs);
      await save();
      let toast = '';
      const copy = async (text, what) => {
        try { await navigator.clipboard.writeText(text); toast = what + ' 복사했어요. 나이스 칸에 Ctrl+V로 붙여 넣으세요.'; } catch (e) { toast = '복사하지 못했어요.'; }
        render();
      };
      function render() {
        const left = pairs.filter(([r, s]) => !Neis.done(r, s)).length;
        modalRoot.replaceChildren(el('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === e.currentTarget) close(); } },
          el('div', { class: 'modal wide neis-modal' },
            el('div', { class: 'card-head' },
              el('h3', { style: { margin: 0 } }, title),
              el('span', { class: 'muted small' }, '남은 입력 ' + left + '건 / 전체 ' + pairs.length + '건')),
            el('p', { class: 'muted small' }, '나이스 → 학생생활 → 누가기록에서 일자와 내용을 각각 붙여 넣으세요. 문장은 바로 고칠 수 있어요. 입력한 뒤 "입력 완료"를 누르면 표시가 남아요.'),
            toast ? el('p', { class: 'ok-text small' }, toast) : null,
            el('div', { class: 'neis-list' }, pairs.map(([r, s]) => {
              const done = Neis.done(r, s);
              const ta = el('textarea', { rows: 2, class: 'neis-text' });
              ta.value = r.neis[s];
              ta.addEventListener('change', async () => { r.neis[s] = ta.value.trim(); await save(); });
              return el('div', { class: 'neis-row' + (done ? ' done' : '') },
                el('div', { class: 'neis-meta' },
                  el('b', {}, s),
                  el('span', { class: 'rec-type t-' + RECORD_TYPES.indexOf(r.type) }, r.type),
                  el('span', { class: 'spacer' }),
                  el('button', { class: 'btn small', title: '일자 복사', onclick: () => copy(Neis.dateText(r.date), '일자를') }, '일자 ' + Neis.dateText(r.date)),
                  el('button', { class: 'btn small primary', onclick: () => copy(ta.value.trim(), '내용을') }, '내용 복사'),
                  el('button', {
                    class: 'btn small' + (done ? ' neis-done-btn' : ''),
                    onclick: async () => {
                      r.neisDone = r.neisDone || {};
                      if (done) delete r.neisDone[s]; else r.neisDone[s] = new Date().toISOString();
                      await save();
                      toast = '';
                      render();
                    },
                  }, done ? '✓ 입력 완료' : '입력 완료')),
                ta);
            })),
            el('div', { class: 'modal-actions' },
              el('button', { class: 'btn ghost small', title: '모든 문장을 "일자 내용" 줄로 한꺼번에 복사', onclick: () => copy(pairs.map(([r, s]) => Neis.dateText(r.date) + '\t' + r.neis[s]).join('\n'), '전체를') }, '전체 한꺼번에 복사'),
              el('button', { class: 'btn ghost small', title: '문장을 다시 만듦', onclick: async () => { pairs.forEach(([r, s]) => { if (r.neis) delete r.neis[s]; }); await openNeis(pairs, title); } }, '문장 다시 만들기'),
              el('span', { class: 'spacer' }),
              el('button', { class: 'btn primary', onclick: close }, '닫기')))));
      }
      render();
    }

    async function showOriginal(r) {
      await UI.view({ title: '원문 (처음 쓴 글)', rows: [['쓴 때', new Date(r.createdAt).toLocaleString('ko-KR')], ['원문', r.original], ['수정', r.editedAt ? new Date(r.editedAt).toLocaleString('ko-KR') + '에 정리본을 고침' : '']], editable: false });
    }

    function drawList() {
      const allStudents = [...new Set(list.flatMap((r) => r.students))].sort((a, b) => a.localeCompare(b));
      const shown = list
        .filter((r) => (!filterStudent || r.students.includes(filterStudent)) && (!filterType || r.type === filterType)
          && (!onlyPending || (filterStudent ? [filterStudent] : r.students).some((n) => !Neis.done(r, n))))
        .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)));
      const stuSel = el('select', {}, el('option', { value: '' }, '모든 학생'), allStudents.map((n) => el('option', { value: n }, n)));
      stuSel.value = filterStudent;
      stuSel.addEventListener('change', () => { filterStudent = stuSel.value; drawList(); });
      const typeSel = el('select', {}, el('option', { value: '' }, '모든 유형'), RECORD_TYPES.map((t) => el('option', { value: t }, t)));
      typeSel.value = filterType;
      typeSel.addEventListener('change', () => { filterType = typeSel.value; drawList(); });
      const copyMsg = el('span', { class: 'ok-text small' });

      // 날짜별로 묶기
      const groups = [];
      for (const r of shown) {
        const g = groups[groups.length - 1];
        if (g && g.date === r.date) g.items.push(r); else groups.push({ date: r.date, items: [r] });
      }
      listBox.replaceChildren(
        el('div', { class: 'card-head' },
          el('h2', {}, '기록 모아 보기 ', el('span', { class: 'muted' }, shown.length + '건')),
          el('div', { class: 'head-actions' },
            stuSel, typeSel,
            el('label', { class: 'small pending-label' }, (() => { const c = el('input', { type: 'checkbox' }); c.checked = onlyPending; c.addEventListener('change', () => { onlyPending = c.checked; drawList(); }); return c; })(), ' 나이스 미입력만'),
            el('button', {
              class: 'btn small primary',
              title: '보이는 기록 중 나이스에 아직 안 옮긴 것을 한꺼번에',
              disabled: !shown.length,
              onclick: () => {
                const pairs = shown.slice().reverse().flatMap((r) => (filterStudent ? [filterStudent] : r.students).filter((n) => !Neis.done(r, n)).map((n) => [r, n]));
                if (!pairs.length) { UI.view({ title: '모두 입력했어요', rows: [['', '보이는 기록은 모두 나이스 입력 완료로 표시되어 있어요.']], editable: false }); return; }
                pairs.sort((x, y) => x[1].localeCompare(y[1]) || x[0].date.localeCompare(y[0].date));
                openNeis(pairs, '나이스 기록' + (filterStudent ? ' – ' + filterStudent : ' – 학생별'));
              },
            }, '나이스 기록'),
            el('button', {
              class: 'btn small',
              title: '지금 보이는 기록을 글로 복사 (민원 대응·상담 자료용)',
              disabled: !shown.length,
              onclick: async () => {
                const head = (filterStudent ? filterStudent + ' 학생 ' : '') + '누가기록 (' + shown.length + '건)';
                const body = shown.slice().reverse().map(Records.text).join('\n\n');
                try { await navigator.clipboard.writeText(head + '\n\n' + body); copyMsg.textContent = '복사했어요'; } catch (e) { copyMsg.textContent = '복사하지 못했어요'; }
              },
            }, '글로 복사'),
            copyMsg)),
        shown.length === 0
          ? el('div', { class: 'empty' }, list.length ? '조건에 맞는 기록이 없어요.' : '아직 기록이 없어요. 왼쪽에 오늘 있었던 일을 편하게 적어 보세요.')
          : el('div', { class: 'rec-groups' }, groups.map((g) => {
            const d = D.parse(g.date);
            return el('div', { class: 'rec-group' },
              el('div', { class: 'rec-date' }, (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DAYS[d.getDay()] + ')'),
              g.items.map((r) => el('div', { class: 'rec-item' },
                el('div', { class: 'rec-item-head' },
                  el('span', { class: 'rec-type t-' + RECORD_TYPES.indexOf(r.type) }, r.type),
                  el('b', {}, r.students.join(', ')),
                  r.time ? el('span', { class: 'muted small' }, r.time) : null,
                  el('span', { class: 'spacer' }),
                  r.raw ? el('button', { class: 'btn small primary', title: '제미나이로 날짜·학생·내용 정리', onclick: (e) => reanalyze(r, e.target) }, '다시 정리') : null,
                  el('button', {
                    class: 'btn small neis-btn' + (r.students.every((n) => Neis.done(r, n)) ? ' all-done' : ''),
                    title: '나이스 누가기록 형식으로 바꿔서 복사',
                    onclick: () => openNeis((filterStudent ? [filterStudent] : r.students).map((n) => [r, n]), '나이스 기록 – ' + D.label(D.parse(r.date)) + ' ' + r.type),
                  }, r.students.every((n) => Neis.done(r, n)) ? '✓ 나이스' : '나이스 기록'),
                  el('button', { class: 'btn ghost small', title: '처음 쓴 글 보기', onclick: () => showOriginal(r) }, '원문'),
                  el('button', { class: 'btn ghost small', onclick: () => editRecord(r) }, '수정')),
                el('div', { class: 'rec-line' }, r.situation),
                r.action ? el('div', { class: 'rec-line sub' }, '지도: ' + r.action) : null,
                r.response ? el('div', { class: 'rec-line sub' }, '반응: ' + r.response) : null,
                r.parent ? el('div', { class: 'rec-line sub' }, '보호자 연락: ' + r.parent) : null)));
          })),
      );
    }

    drawChat();
    drawList();
    setTimeout(() => input.focus(), 0); // 화면에 붙은 뒤 입력 칸에 커서
  },
});
