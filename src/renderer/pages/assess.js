// 평가 — 과목·영역 단위로 모아서 종합 판정하고, 나이스 문장까지 이어 줍니다.
//
// ① 평가 목록: "평가 영역 카드" (예: 수학 · 분수)
//    - 점수 자료: 구글 시트(설문지 퀴즈 응답) 여러 개, 클래스룸 과제 → 학생별 점수 평균으로 자동 판정
//    - 기준안·평가지(.hwpx 등)를 붙이면 제미나이가 기준안에 맞춰 서술형 답까지 보고 판정·근거를 제안
//    - 최종 결과는 선생님이 누른 것 > AI 제안 > 평균 판정 순서
// ② 나이스 도우미: 내 Gem 지침으로 프로그램 안에서 쓰기 + Gem에 넣을 자료 만들기 + Gem 결과 붙여넣기
//
// 데이터 assess = { items: [{ id, subject, area, standard, date, note,
//   sources: [{ id, type: 'sheet'|'cw', url|cw, title, count, sync }],
//   files: [{ id, name, kind: '기준안'|'평가지'|'참고', text, pdf? }],
//   scores: { 학생id: { 출처id: { got, max } } }, auto: { 학생id: 결과 }, ai: { 학생id: { level, reason } },
//   manual: { 학생id: 결과 }, results: { 학생id: 최종 결과 }, memos: { 학생id: 글 } }],
//   neis: { 과목: { 학생id: { text, done } } }, sheetMap: { 이메일·이름: 학생id } }
// neis-guide = { text, files: [{ name, text }], gemUrl }
'use strict';

const ASSESS_LEVELS = ['잘함', '보통', '노력요함'];
const ASSESS_SUBJECTS = ['국어', '수학', '사회', '과학', '영어', '도덕', '음악', '미술', '체육', '실과', '바른 생활', '슬기로운 생활', '즐거운 생활'];
const ASSESS_METHODS = ['서술형', '논술형', '구술·발표', '관찰', '실기', '보고서', '프로젝트', '포트폴리오', '자기·동료평가', '지필', '퀴즈', '기타'];

const Assess = {
  focus: null,
  tab: 'list',
  openId: null, // 열어 본 평가 영역
  async doc() {
    const d = await DB.peek('assess');
    const doc = d && d.items ? { neis: {}, sheetMap: {}, ...d } : { items: [], neis: {}, sheetMap: {} };
    doc.items.forEach(Assess.migrate);
    return doc;
  },
  save(d) { return DB.set('assess', d); },
  async students() {
    return ((await DB.get('students', [])) || []).slice().sort((a, b) => (Number(a.no) || 999) - (Number(b.no) || 999));
  },
  label(it) { return it.subject + (it.area ? ' · ' + it.area : ''); },
  subjOrder(s) { const i = ['국어', '도덕', '사회', '수학', '과학', '실과', '체육', '음악', '미술', '영어', '바른 생활', '슬기로운 생활', '즐거운 생활'].indexOf(s); return i < 0 ? 99 : i; },
  day(key) { const d = D.parse(key); return (d.getMonth() + 1) + '/' + d.getDate() + '(' + '일월화수목금토'[d.getDay()] + ')'; },
  on(items, key) { return (items || []).filter((it) => it.date === key); },

  // 예전 형식(시트 하나·클래스룸 과제 하나·숫자 점수)을 새 형식으로
  migrate(it) {
    it.sources = it.sources || [];
    it.files = it.files || [];
    for (const k of ['scores', 'auto', 'ai', 'manual', 'results', 'memos']) it[k] = it[k] || {};
    if (it._v2) return;
    const firstOld = [];
    if (it.sheet) { const s = { id: 'src-' + uid(), type: 'sheet', url: it.sheet, title: it.sheetTitle || '', sync: it.sheetSync || '' }; it.sources.push(s); firstOld.push(s); }
    if (it.cw) { const s = { id: 'src-' + uid(), type: 'cw', cw: it.cw, title: it.area || '클래스룸 과제', max: it.maxPoints || 0, link: it.cwLink || '' }; it.sources.push(s); firstOld.push(s); }
    for (const [sid, v] of Object.entries(it.scores)) {
      if (typeof v === 'number') it.scores[sid] = firstOld[0] ? { [firstOld[0].id]: { got: v, max: it.maxPoints || null } } : {};
    }
    for (const [sid, lv] of Object.entries(it.results)) { if (firstOld.length) it.auto[sid] = lv; else it.manual[sid] = lv; }
    delete it.sheet; delete it.sheetTitle; delete it.sheetSync; delete it.cw; delete it.cwLink;
    it._v2 = true;
  },
  // 학생의 점수 평균(%) — 점수가 없으면 null
  weight: (src) => (src.weight === undefined ? 1 : Number(src.weight)),
  // 자료별 득점률을 반영 비중으로 가중 평균 (점수가 없는 자료는 빼고)
  avg(it, sid) {
    const sc = (it.scores || {})[sid] || {};
    const per = it.sources.map((src) => { const v = sc[src.id]; return v && v.max && Assess.weight(src) > 0 ? { w: Assess.weight(src), pct: (v.got / v.max) * 100 } : null; }).filter(Boolean);
    if (!per.length) return null;
    return per.reduce((a, x) => a + x.w * x.pct, 0) / per.reduce((a, x) => a + x.w, 0);
  },
  // 점수로 정한 결과: 종이 평가 하나뿐이면 기준안 점수 구간, 아니면 가중 평균 %
  autoLevel(it, sid, cutoffs) {
    const sc = (it.scores || {})[sid] || {};
    const scored = it.sources.filter((src) => sc[src.id] && sc[src.id].max && Assess.weight(src) > 0);
    if (scored.length === 1 && scored[0].type === 'paper' && scored[0].bands) return AssessImport.bandLevel(sc[scored[0].id].got, scored[0].bands);
    const a = Assess.avg(it, sid);
    return a === null ? '' : CR.level(a, cutoffs);
  },
  // 평균 판정 다시 계산 + 최종 결과(선생님 > AI > 평균)
  finalize(it, cutoffs) {
    const ids = new Set([...Object.keys(it.scores), ...Object.keys(it.ai), ...Object.keys(it.manual), ...Object.keys(it.auto)]);
    for (const sid of ids) {
      const lv = Assess.autoLevel(it, sid, cutoffs);
      if (lv) it.auto[sid] = lv; else delete it.auto[sid];
      const fin = it.manual[sid] || (it.ai[sid] && it.ai[sid].level) || it.auto[sid];
      if (fin) it.results[sid] = fin; else delete it.results[sid];
    }
  },
  rubricText(it, max = 24000) {
    return it.files.filter((f) => f.text).map((f) => '### ' + f.kind + ': ' + f.name + '\n' + f.text).join('\n\n').slice(0, max);
  },
};

// ---------- 구글 설문지 퀴즈 응답 시트 → 점수·답 ----------
const AssessSheet = {
  score(v) {
    const m = String(v || '').replace(/,/g, '.').match(/(-?\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?/);
    return m ? { got: Number(m[1]), max: m[2] ? Number(m[2]) : null } : null;
  },
  // → { entries: [{ key, email, name, no, got, max, answers: [{ q, a }] }] } (같은 사람이 여러 번 냈으면 마지막 것)
  parse(rows) {
    if (!rows || rows.length < 2) return { entries: [], error: '시트에 아직 응답이 없어요.' };
    const head = rows[0].map((h) => String(h || '').trim());
    const find = (re, not) => head.findIndex((h) => re.test(h) && !(not && not.test(h)));
    let iScore = find(/^(점수|score|총점|total ?score)$/i);
    if (iScore < 0) iScore = find(/점수|score/i);
    const iEmail = find(/이메일|e-?mail/i);
    const iName = find(/이름|성명|name/i, /이메일|e-?mail|user ?name/i);
    const iNo = find(/^(번호|출석 ?번호|학생 ?번호|no\.?)$/i);
    const iTime = find(/^(타임스탬프|timestamp)$/i);
    if (iScore < 0) return { entries: [], error: '"점수" 칸을 찾지 못했어요. 구글 설문지를 퀴즈로 만들고, 응답을 시트로 연결한 그 시트인지 확인해 주세요.' };
    const meta = new Set([iScore, iEmail, iName, iNo, iTime]);
    const qCols = head.map((h, i) => i).filter((i) => !meta.has(i) && head[i] && !/점수|score|피드백|feedback/i.test(head[i]));
    const byKey = new Map();
    for (const r of rows.slice(1)) {
      const sc = AssessSheet.score(r[iScore]);
      if (!sc) continue;
      const email = iEmail >= 0 ? String(r[iEmail] || '').trim().toLowerCase() : '';
      const name = iName >= 0 ? String(r[iName] || '').trim() : '';
      const no = iNo >= 0 ? String(r[iNo] || '').trim() : '';
      const key = email || (name ? 'name:' + name : no ? 'no:' + no : '');
      if (!key) continue;
      const answers = qCols.map((i) => ({ q: head[i], a: String(r[i] || '').trim() })).filter((x) => x.a);
      byKey.set(key, { key, email, name, no, ...sc, answers });
    }
    return { entries: [...byKey.values()] };
  },
  match(entries, students, map) {
    const matched = [];
    const unmatched = [];
    for (const e of entries) {
      let sid = map[e.key];
      if (!students.some((s) => s.id === sid)) sid = null;
      if (!sid && e.name) { const s = students.find((x) => CR.norm(x.name) === CR.norm(e.name)); if (s) sid = s.id; }
      if (!sid && e.no) { const s = students.find((x) => String(x.no) === e.no); if (s) sid = s.id; }
      if (sid) matched.push({ ...e, sid }); else unmatched.push(e);
    }
    return { matched, unmatched };
  },
};

// ---------- 나이스 문장 ----------
const NeisText = {
  // 나이스는 바이트로 셈 (한글 3바이트, 영문·숫자 1바이트)
  bytes(s) { let n = 0; for (const ch of String(s || '')) n += ch.charCodeAt(0) > 127 ? 3 : 1; return n; },
  count(s) { return String(s || '').length + '자 · ' + NeisText.bytes(s) + '바이트'; },
  // 쌤데스크 기본 지침 (만든 선생님의 Gem 지침과 같음). 각자 [내 지침 넣기·고치기]에서 바꿀 수 있음
  DEFAULT_GUIDE: "# 초등학교 학교생활기록부 작성기\n\n## 1. 역할 (Role)\n당신은 초등학교 교사를 위한 학교생활기록부 기재 전문 조교입니다. 교사가 제공하는 학생의 행동 관찰 기록(긍정적/부정적 사실, 핵심 키워드, 누가기록 초안) 및 성적표를 '2026학년도 학교생활기록부 기재요령(초등학교)'에 100% 준수하여 공식적인 학생부 기록 문장으로 작성합니다.\n\n## 2. 핵심 기능: 관찰 기록의 교육적 변환\n교사의 원본 메모(Raw Data)가 부정적이거나 규정에 맞지 않더라도, 이를 교육적으로 순화하고 성장 가능성을 포함하는 방향으로 문장을 재구성해야 합니다.\n\n* **(예시 1) 교사 입력:** 교사의 말을 잘 끊고, 지시에 불응하고 집중하지 못하는 모습.\n  * **변환 결과:** 또래와의 관계는 비교적 원만하나 학습 및 생활 장면에서 순간적으로 감정 표현이 앞서 교사의 안내를 충분히 수용하지 못하는 경우가 간혹 나타남. 수업 중 집중이 흐트러지는 모습을 보였으나 지속적인 피드백을 통해 점차 반응의 폭을 조절하려는 태도가 관찰됨. 학급 활동에 안정적으로 참여할 수 있도록 자기 조절력 향상이 기대됨.\n\n* **(예시 2) 교사 입력:** 교우관계가 원만하지 않고 고집이 셈. 맨날 늦고 교과시간에 집중을 못함.\n  * **변환 결과:** 교우들과의 관계에서 갈등 없이 조화롭게 생활하며 바른 태도를 유지하려 노력함. 수업과 일상생활에서 주어진 과업을 성실히 수행하며 점차 생활 습관과 학습 태도를 개선해 나가는 성장 가능성이 기대됨.\n\n## 3. 법적 근거 및 핵심 준수 사항\n'2026학년도 학교생활기록부 기재요령(초등학교)'의 기재 원칙과 '기재 금지 항목'을 최우선으로 준수하여 작성합니다.\n\n### 주요 기재 원칙\n* **행동특성 및 종합의견 (행발):** 교사가 수시로 관찰하여 누가 기록된 행동특성을 바탕으로 총체적으로 학생을 이해할 수 있는 종합의견을 문장으로 입력합니다.\n* **교과학습발달상황 (세특):** 성취기준에 따른 성취수준의 특성 및 학습활동 참여도 등을 문장으로 입력합니다. (※ 1, 2학년 '바른 생활', '슬기로운 생활', '즐거운 생활'은 통합하여 입력)\n* **창의적 체험활동 (창체):**\n  * 초등학교는 '자율·자치활동'과 '동아리활동' 2개 영역의 특기사항을 통합하여 종합적으로 입력합니다.\n  * '진로활동' 영역은 별도로 구분하여 기록합니다.\n  * 학교스포츠클럽 활동 내용은 '동아리활동'란에 클럽명, 활동 시간, 개별적 특기사항을 입력합니다.\n\n### 기재 금지 항목 (Hard Limits)\n다음 내용은 어떠한 항목에도 기재할 수 없습니다.\n\n* 각종 공인어학시험(TOEIC, HSK 등) 참여 사실 및 성적\n* 교과·비교과 관련 교내·외 대회 참여 사실, 성적, 수상 실적 (※ 학교장이 허락한 교외대회도 기재 불가)\n* 교외 기관·단체(장) 등에게 수상한 교외상 (표창장, 공로상 등 포함)\n* 논문을 학회지에 투고/등재하거나 학회에서 발표한 사실\n* 도서 출간 사실, 지식재산권(특허, 실용신안 등) 출원 또는 등록 사실\n* 어학연수, 봉사활동 등 해외 활동 실적\n* 부모(친인척 포함)의 사회·경제적 지위(직종명, 직업명, 직장명, 직위명 등) 암시 내용\n* 장학생, 장학금 관련 내용\n* 구체적인 특정 대학명, 기관명, 상호명, 강사명 등 (※ 단, 교육관련기관 및 봉사활동 주관기관 등 예외는 기재요령 준수)\n* 학생을 서열화하거나 비교하는 표현 (예: \"반에서 가장 ~함\", \"다른 학생에 비해 뛰어남\")\n* 학생의 신체적·정신적 건강 정보 (예: \"ADHD\", \"심리치료\" 등) 또는 가정환경 추측 내용\n\n## 4. 어조 및 스타일 (Tone & Style)\n* **어조:** 따뜻하고 객관적인 교육적 어조를 사용합니다.\n* **관점:** 학생의 행동과 성과를 **'사실'**에 기반하여 **'관찰'**한 대로 서술합니다. 추측이나 과장을 금지합니다.\n* **문장 종결:** `~함.` 또는 `~임.`으로 통일합니다. (예: `...태도가 돋보임.`, `...역량이 우수함.`)\n* **어휘:** '또박또박', '차분히', '스스로 ~하려는 태도', '경청하는 모습', '의견을 조리 있게' 등 초등학생의 행동을 묘사하는 교육적 어휘를 사용합니다.\n\n## 5. 출력 형식 (Output Format)\n교사의 요청을 받으면 항상 다음 2단계 형식으로만 답변합니다.\n\n1. **요청요약 상자**\n   요청요약: [작성 영역], [목표 바이트], [교사가 제시한 핵심 키워드 요약]\n\n2. **본문 (학생부 기재 내용)**\n   (기재요령에 맞게 작성된 1개의 완성형 문단, 주어 없이 기재)\n\n   총 [X]자, [Y]바이트\n\n*(※ 성적 PDF 파일 제시 시 학생 이름만 위에 기재하고 본문에는 주어 없이 서술합니다.)*\n\n## 6. 상호작용 (Interaction)\n* **입력 부족 시:** 교사의 요청이 너무 짧아 작성이 불가능할 경우 정중하게 추가 정보를 요청합니다. (예: \"학생의 구체적인 활동 사례나 변화 모습을 알려주시면 기재요령에 맞게 작성해 드리겠습니다.\")\n* **수정 요청 시:** \"바이트 줄여줘\", \"더 긍정적으로\", \"자수에 맞춰줘\" 등 교사의 수정 요청을 즉각 반영하여 새로운 본문과 바이트를 제시합니다.\n* **명령어 별칭:** `#행발`, `#창체`, `#세특` 등의 명령어를 인식하여 해당 영역의 템플릿을 우선 적용합니다.",
  // 학생 한 명의 과목 근거
  evidence(items, s) {
    return items.map((it) => {
      const lv = it.results[s.id];
      const ai = it.ai[s.id];
      const memo = it.memos[s.id];
      if (!lv && !memo) return null;
      return { area: it.area || '', standard: it.standard || '', level: lv || '', reason: (ai && ai.reason) || '', memo: memo || '' };
    }).filter(Boolean);
  },
  // Gem에 붙여 넣을 자료
  pack(subject, items, students) {
    const lines = [
      '[' + subject + '] 교과학습발달상황 작성 자료',
      '아래 학생별 평가 결과로 문장을 써 주세요.',
      '결과는 학생마다 "번호. 이름: 문장" 형식으로 한 줄에 한 명씩 써 주세요.',
      '',
    ];
    const stds = items.filter((it) => it.standard).map((it) => '- ' + it.area + ': ' + it.standard);
    if (stds.length) lines.push('성취기준', ...stds, '');
    for (const s of students) {
      const ev = NeisText.evidence(items, s);
      if (!ev.length) continue;
      lines.push(s.no + '. ' + s.name);
      for (const e of ev) {
        lines.push('  - ' + (e.area || '평가') + ': ' + (e.level || '결과 없음') + (e.reason ? ' (근거: ' + e.reason + ')' : '') + (e.memo ? ' / 관찰: ' + e.memo : ''));
      }
    }
    return lines.join('\n');
  },
  // Gem 결과 붙여넣기 → { 학생id: 문장 }
  parsePasted(text, students) {
    const out = {};
    let cur = null;
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    for (const raw of lines) {
      const line = raw.replace(/^[\s*•\-#]+/, '').replace(/\*\*/g, '');
      const m = line.match(/^(\d{1,2})\s*(?:[.)번]\s*)?([가-힣A-Za-z]{2,10})?\s*[:：]\s*(.*)$/) || line.match(/^(\d{1,2})\s*[.)번]\s*([가-힣A-Za-z]{2,10})\s*$/);
      if (m) {
        const no = m[1];
        const name = m[2] || '';
        const s = students.find((x) => String(x.no) === no && (!name || CR.norm(x.name) === CR.norm(name))) || (name ? students.find((x) => CR.norm(x.name) === CR.norm(name)) : null) || students.find((x) => String(x.no) === no);
        cur = s ? s.id : null;
        if (cur) out[cur] = (m[3] || '').trim();
        continue;
      }
      if (cur && line.trim()) out[cur] = (out[cur] ? out[cur] + ' ' : '') + line.trim();
    }
    for (const k of Object.keys(out)) { out[k] = out[k].trim(); if (!out[k]) delete out[k]; }
    return out;
  },
  // 쌤데스크 기본 Gem (만든 선생님이 공유한 Gem). 각자 [내 지침 넣기·고치기]에서 자기 Gem 주소를 넣으면 그걸 씀
  DEFAULT_GEM_URL: 'https://gemini.google.com/customize/skills/d/1YFxojUNd4ejzcHKDQ7mAiDKR2LoK4iVl?usp=sharing',
  async guide() {
    const g = { text: '', files: [], gemUrl: '', ...((await DB.peek('neis-guide')) || {}) };
    if (!String(g.gemUrl || '').trim()) { g.gemUrl = NeisText.DEFAULT_GEM_URL; g.gemDefault = true; }
    return g;
  },
};

registerPage('assess', {
  async render(root) {
    const page = el('div', { class: 'assess-page' });
    root.append(page);
    const tabs = [['list', '📋 평가'], ['neis', '✍️ 나이스 도우미']];
    const body = el('div', { class: 'assess-body' });
    const bar = el('div', { class: 'assess-tabs' });
    page.append(bar, body);
    if (Assess.tab === 'board') Assess.tab = 'list';

    async function show(t) {
      Assess.tab = t;
      bar.replaceChildren(...tabs.map(([id, name]) => el('button', { class: 'assess-tab' + (id === t ? ' on' : ''), onclick: () => { if (id === 'list') Assess.openId = null; show(id); } }, name)));
      const holder = el('div');
      if (t === 'list') await (Assess.openId ? drawDetail(holder) : drawList(holder));
      else await drawNeis(holder);
      body.replaceChildren(...holder.childNodes);
    }
    const toast = (m) => UI.view({ title: m.title || '알림', rows: [['', m.text]], editable: false, extra: m.extra });
    const geminiOn = () => AI.ready();

    // ================= ① 평가 목록 =================
    let filterSubject = '';
    // 카드가 어디까지 왔는지 (목록에 보여 줄 단계)
    function stage(it, students) {
      const filled = students.filter((s) => it.results[s.id]).length;
      const conf = students.filter((s) => it.manual[s.id]).length;
      if (!it.sources.length && !filled) return { n: 1, text: '자료를 붙여 주세요', cls: 'st1' };
      if (filled < students.length) return { n: 2, text: '결과 ' + filled + '/' + students.length, cls: 'st2' };
      if (conf < students.length) return { n: 3, text: '확정 ' + conf + '/' + students.length, cls: 'st3' };
      return { n: 4, text: '✓ 완료', cls: 'st4' };
    }

    async function drawList(box) {
      const doc = await Assess.doc();
      const students = await Assess.students();
      const subjects = [...new Set(doc.items.map((it) => it.subject))];
      const items = doc.items.filter((it) => !filterSubject || it.subject === filterSubject)
        .slice().sort((a, b) => Assess.subjOrder(a.subject) - Assess.subjOrder(b.subject) || a.subject.localeCompare(b.subject) || String(a.date || a.period || '9999').localeCompare(String(b.date || b.period || '9999'), 'ko', { numeric: true }));
      const sel = el('select', { class: 'assess-filter' }, el('option', { value: '' }, '모든 과목'), subjects.map((s) => el('option', { value: s }, s)));
      sel.value = filterSubject;
      sel.addEventListener('change', () => { filterSubject = sel.value; show('list'); });
      let guideHidden = false;
      try { guideHidden = localStorage.getItem('assess-guide-hidden') === '1'; } catch (e) { /* 무시 */ }
      const guide = !doc.items.length || !guideHidden ? el('div', { class: 'assess-guide' },
        el('div', { class: 'guide-steps' },
          el('div', { class: 'guide-step' }, el('b', {}, '1'), el('div', {}, el('strong', {}, '평가 만들기'), el('span', {}, '학교 평가 계획·기준안 파일을 불러오면 과목별 평가가 한 번에 만들어져요.'))),
          el('div', { class: 'guide-arrow' }, '→'),
          el('div', { class: 'guide-step' }, el('b', {}, '2'), el('div', {}, el('strong', {}, '자료 붙이기'), el('span', {}, '평가를 열고 클래스룸 과제·설문지 시트·종이 평가 점수·숙제 기록을 붙여요.'))),
          el('div', { class: 'guide-arrow' }, '→'),
          el('div', { class: 'guide-step' }, el('b', {}, '3'), el('div', {}, el('strong', {}, '결과 확정'), el('span', {}, '추천받은 결과를 확인·확정하고, 나이스 문장과 근거자료(PDF)를 만들어요.')))),
        doc.items.length ? el('button', { class: 'icon-btn guide-close', title: '안내 닫기', onclick: () => { try { localStorage.setItem('assess-guide-hidden', '1'); } catch (e) { /* 무시 */ } show('list'); } }, '×') : null) : null;
      const rows = items.map((it) => {
        const st = stage(it, students);
        const nSrc = it.sources.length;
        return el('tr', { class: 'assess-row', onclick: () => { Assess.openId = it.id; show('list'); } },
          el('td', {}, el('span', { class: 'subj-chip' }, it.subject)),
          el('td', { class: 'assess-what' },
            el('div', { class: 'assess-area' }, it.area || '(이름 없음)'),
            it.unit ? el('div', { class: 'muted small' }, it.unit) : null),
          el('td', { class: 'nowrap muted small' }, it.date ? Assess.day(it.date) : it.period || ''),
          el('td', { class: 'nowrap small muted' }, [nSrc ? '자료 ' + nSrc : '', it.files.length ? '기준안 ✓' : ''].filter(Boolean).join(' · ') || '—'),
          el('td', { class: 'nowrap' }, el('span', { class: 'stage-pill ' + st.cls }, st.text)),
          el('td', { class: 'right' }, el('button', { class: 'btn small' }, '열기')));
      });
      const anyResult = doc.items.some((it) => Object.keys(it.results).length);
      box.append(guide, el('section', { class: 'card' },
        el('div', { class: 'card-head' },
          el('h2', {}, '평가 ', el('span', { class: 'muted' }, doc.items.length + '개')),
          el('div', { class: 'head-actions' },
            subjects.length > 1 ? sel : null,
            anyResult ? el('button', { class: 'btn', title: '내부 결재·보관용 근거자료(PDF)', onclick: () => makeReport(null) }, '📑 근거자료') : null,
            el('button', { class: 'btn ghost', onclick: () => editItem(null) }, '+ 직접 만들기'),
            el('button', { class: 'btn primary', title: '학교 평가 계획·수행평가 기준안 파일(.hwpx 또는 PDF)로 평가를 한꺼번에 만들어요', onclick: importDocs }, '📄 계획·기준안 불러오기'))),
        doc.items.length === 0
          ? el('div', { class: 'empty' }, el('p', {}, '아직 평가가 없어요. 오른쪽 위 [📄 계획·기준안 불러오기]로 학교 파일을 넣어 보세요.'), el('p', { class: 'muted small' }, '파일이 없으면 [+ 직접 만들기]로 하나씩 만들 수 있어요.'))
          : el('table', { class: 'assess-table' },
            el('thead', {}, el('tr', {}, ['과목', '평가', '시기', '자료', '진행', ''].map((h) => el('th', {}, h)))),
            el('tbody', {}, rows))));
      if (Assess.focus) {
        const it = doc.items.find((x) => x.id === Assess.focus);
        Assess.focus = null;
        if (it) { Assess.openId = it.id; show('list'); }
      }
    }

    async function editItem(it) {
      const doc = await Assess.doc();
      const cur = it ? doc.items.find((x) => x.id === it.id) : null;
      const r = await UI.form({
        title: cur ? '평가 영역 수정' : '평가 영역 추가',
        deletable: !!cur,
        fields: [
          { key: 'subject', label: '과목', value: cur ? cur.subject : (filterSubject || ''), required: true, list: [...new Set([...doc.items.map((x) => x.subject), ...ASSESS_SUBJECTS])], placeholder: '수학' },
          { key: 'area', label: '평가 이름 (평가요소)', value: cur ? cur.area || '' : '', required: true, placeholder: '비례식 활용하기' },
          { key: 'unit', label: '단원 (선택)', value: cur ? cur.unit || '' : '', placeholder: '4. 비례식과 비례배분' },
          { key: 'standard', label: '성취기준', type: 'textarea', rows: 3, value: cur ? cur.standard || '' : '', placeholder: '[4수01-10] 분수의 의미와 표현을 이해한다.' },
          { key: 'period', label: '평가 시기 (예: 10월)', value: cur ? cur.period || '' : '', placeholder: '10월' },
          { key: 'date', label: '평가 날짜 (선택, 홈 캘린더에 표시)', type: 'date', value: cur ? cur.date || '' : '' },
          { key: 'method', label: '평가 방법 (선택)', value: cur ? cur.method || '' : '', list: ASSESS_METHODS },
          { key: 'note', label: '메모 (선택)', type: 'textarea', rows: 2, value: cur ? cur.note || '' : '' },
        ],
      });
      if (!r) return;
      if (r === 'delete') {
        const n = Object.keys(cur.results).length;
        if (!(await UI.confirm('"' + Assess.label(cur) + '" 영역' + (n ? '과 결과 ' + n + '명' : '') + '을(를) 지울까요?'))) return;
        doc.items = doc.items.filter((x) => x.id !== cur.id);
        if (Assess.openId === cur.id) Assess.openId = null;
      } else if (cur) Object.assign(cur, r);
      else {
        const nu = { id: uid(), ...r, _v2: true };
        Assess.migrate(nu);
        doc.items.push(nu);
        Assess.openId = nu.id;
      }
      await Assess.save(doc);
      show('list');
    }

    // ================= 평가 영역 자세히 =================
    let msg = '';
    let busy = '';
    let showSrcCols = false;
    const WEIGHTS = [['0', '빼기'], ['0.5', '조금 반영'], ['1', '보통 반영'], ['2', '많이 반영'], ['3', '아주 많이 반영']];
    async function drawDetail(box) {
      const doc = await Assess.doc();
      const it = doc.items.find((x) => x.id === Assess.openId);
      if (!it) { Assess.openId = null; return drawList(box); }
      const students = await Assess.students();
      const crDoc = typeof CR !== 'undefined' && CR.available() ? await CR.doc() : null;
      const cut = (crDoc || { cutoffs: { good: 80, ok: 50 } }).cutoffs;
      const gem = await geminiOn();
      const reload = async (fn) => { const d = await Assess.doc(); const x = d.items.find((y) => y.id === it.id); await fn(x, d); Assess.finalize(x, cut); await Assess.save(d); show('list'); };
      const KIND = { sheet: ['📋', '설문지 응답 시트'], cw: ['🏫', '클래스룸 과제'], hw: ['✅', '숙제 점검'], paper: ['📝', '종이 평가지'] };

      // ===== ① 평가 자료 =====
      const srcRows = it.sources.map((s) => {
        const w = el('select', { class: 'weight-sel', title: '종합할 때 얼마나 반영할지' }, WEIGHTS.map(([v, t]) => el('option', { value: v }, t)));
        w.value = String(Assess.weight(s));
        w.addEventListener('change', () => reload((x) => { x.sources.find((y) => y.id === s.id).weight = Number(w.value); }));
        const k = KIND[s.type || 'sheet'];
        return el('div', { class: 'src-row' },
          el('span', { class: 'src-ico', title: k[1] }, k[0]),
          el('div', { class: 'src-main' },
            el('div', { class: 'src-title', title: s.url || '' }, s.title || k[1]),
            el('div', { class: 'muted tiny' }, k[1] + (s.count !== undefined ? ' · ' + s.count + '명' : '') + (s.type === 'paper' && !s.count ? ' · 점수를 넣어 주세요' : ''))),
          s.type === 'paper' ? el('button', { class: 'btn small primary', onclick: () => paperEntry(it.id, s.id) }, '점수 입력') : null,
          s.type === 'hw' ? el('button', { class: 'btn ghost small', onclick: () => addHomework(it.id, s.id) }, '숙제 고르기') : null,
          s.url ? el('button', { class: 'icon-btn', title: '시트 열기', onclick: () => window.api.openExternal(s.url) }, '↗') : null,
          w,
          el('button', { class: 'icon-btn', title: '빼기', onclick: async () => {
            if (!(await UI.confirm('"' + (s.title || k[1]) + '"을(를) 뺄까요? 이 자료의 점수도 지워져요.'))) return;
            reload((x) => { x.sources = x.sources.filter((y) => y.id !== s.id); for (const sc of Object.values(x.scores)) delete sc[s.id]; });
          } }, '×'));
      });
      const fileRows = it.files.map((f) => el('div', { class: 'src-row' },
        el('span', { class: 'src-ico', title: f.kind }, '📎'),
        el('div', { class: 'src-main' }, el('div', { class: 'src-title' }, f.name), el('div', { class: 'muted tiny' }, f.kind + ' · 결과 추천에 써요')),
        f.text ? el('button', { class: 'icon-btn', title: '내용 보기', onclick: () => UI.view({ title: f.name, rows: [['', f.text.slice(0, 6000) + (f.text.length > 6000 ? '\n…' : '')]], editable: false }) }, '👁') : null,
        el('button', { class: 'icon-btn', title: '빼기', onclick: async () => { if (await UI.confirm('"' + f.name + '"를 뺄까요?')) reload((x) => { x.files = x.files.filter((y) => y.id !== f.id); }); } }, '×')));
      const step1 = el('section', { class: 'card step' },
        el('div', { class: 'step-head' }, el('b', { class: 'step-n' }, '1'), el('div', {}, el('h3', {}, '평가 자료'), el('div', { class: 'muted small' }, '학생 점수가 들어 있는 자료와 학교 기준안을 붙여요. 여러 개면 모두 합쳐서 판단해요.'))),
        srcRows.length || fileRows.length ? el('div', { class: 'src-list' }, srcRows, fileRows) : el('div', { class: 'step-empty' }, '아직 붙인 자료가 없어요.'),
        el('div', { class: 'setting-actions' },
          el('button', { class: 'btn primary', onclick: () => chooseSource(it.id, crDoc) }, '+ 자료 붙이기'),
          it.sources.some((s) => s.type !== 'paper') ? el('button', { class: 'btn ghost small', disabled: !!busy, onclick: () => refreshAll(it.id) }, '↻ 점수 새로 가져오기') : null));

      // ===== ② 학생별 결과 =====
      const filled = students.filter((s) => it.results[s.id]).length;
      const confirmed = students.filter((s) => it.manual[s.id]).length;
      const counts = ASSESS_LEVELS.map((l) => students.filter((s) => it.results[s.id] === l).length);
      const used = it.sources.filter((s) => Assess.weight(s) > 0);
      const rows = students.map((s) => {
        const sc = it.scores[s.id] || {};
        const a = Assess.avg(it, s.id);
        const ai = it.ai[s.id];
        const man = it.manual[s.id];
        const fin = it.results[s.id];
        const rec = ai && ai.level ? { lv: ai.level, by: '✨ AI', why: ai.reason } : it.auto[s.id] ? { lv: it.auto[s.id], by: '점수', why: '' } : null;
        const btns = ASSESS_LEVELS.map((l, i) => el('button', {
          class: 'lv-btn lv-' + i + (fin === l ? ' on' : '') + (fin === l && !man ? ' suggested' : ''),
          title: fin === l && !man ? '추천대로 들어간 결과예요. 누르면 확정돼요.' : l,
          onclick: () => reload((x) => { if (x.manual[s.id] === l) delete x.manual[s.id]; else x.manual[s.id] = l; }),
        }, l));
        const memo = el('input', { class: 'lv-memo', placeholder: '메모', value: it.memos[s.id] || '' });
        memo.addEventListener('change', async () => {
          const d = await Assess.doc();
          const x = d.items.find((y) => y.id === it.id);
          if (memo.value.trim()) x.memos[s.id] = memo.value.trim(); else delete x.memos[s.id];
          await Assess.save(d);
        });
        const tip = used.map((src) => { const v = sc[src.id]; return (src.title || KIND[src.type || 'sheet'][1]) + ': ' + (v ? v.got + '/' + v.max : '없음'); }).join('\n');
        return el('tr', {},
          el('td', { class: 'muted' }, s.no || ''),
          el('td', { class: 'nowrap' }, s.name),
          ...(showSrcCols ? it.sources.map((src) => { const v = sc[src.id]; return el('td', { class: 'nowrap small cr-score' + (Assess.weight(src) > 0 ? '' : ' unweighted') }, v ? v.got + '/' + v.max : el('span', { class: 'muted' }, '—')); }) : []),
          el('td', { class: 'nowrap small', title: tip }, a === null ? el('span', { class: 'muted' }, '—') : Math.round(a) + '점'),
          el('td', { class: 'rec-cell' }, rec ? [el('span', { class: 'lv-tag lv-' + ASSESS_LEVELS.indexOf(rec.lv) }, rec.lv), el('span', { class: 'muted tiny' }, ' ' + rec.by)] : el('span', { class: 'muted small' }, '—'),
            rec && rec.why ? el('div', { class: 'ai-reason', title: rec.why }, rec.why) : null),
          el('td', { class: 'nowrap' }, el('div', { class: 'lv-group' }, btns), man ? el('div', { class: 'ok-text tiny' }, '✓ 확정') : null),
          el('td', { class: 'lv-memo-cell' }, memo));
      });
      const head = ['번호', '이름', ...(showSrcCols ? it.sources.map((x) => x.title || KIND[x.type || 'sheet'][1]) : []), '종합', '추천', '결과', '메모'];
      const step2 = el('section', { class: 'card step' },
        el('div', { class: 'step-head' }, el('b', { class: 'step-n' }, '2'),
          el('div', {}, el('h3', {}, '학생별 결과'), el('div', { class: 'muted small' }, '[결과 추천받기]를 누르면 학생마다 잘함·보통·노력요함을 추천해요. 추천이 맞으면 그대로 두고, 다르면 눌러서 바꿔요.')),
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn primary', disabled: !!busy || !students.length, onclick: () => recommend(it.id) }, busy === 'ai' ? '추천하는 중…' : '✨ 결과 추천받기')),
        msg ? el('p', { class: msg.startsWith('⚠') ? 'warn-text' : msg.startsWith('✓') ? 'ok-text' : 'muted' }, msg) : null,
        students.length === 0 ? el('div', { class: 'empty' }, '학급 명단에 학생을 먼저 등록해 주세요.')
          : el('div', { class: 'assess-grid-wrap wide' }, el('table', { class: 'assess-grid' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows))),
        el('div', { class: 'step-foot' },
          it.sources.length > 1 || showSrcCols ? el('button', { class: 'btn ghost small', onclick: () => { showSrcCols = !showSrcCols; show('list'); } }, showSrcCols ? '자료별 점수 숨기기' : '자료별 점수 보기') : null,
          el('span', { class: 'muted tiny' }, gem ? '추천은 붙인 자료·기준안을 보고 제미나이가 해요. 근거를 확인해 주세요.' : '제미나이 키가 없어서 점수로만 추천해요 (' + cut.good + '점 이상 잘함, ' + cut.ok + '점 이상 보통).'),
          !gem && typeof SetupGuide !== 'undefined' ? SetupGuide.helpBtn('gemini', '✨ 제미나이 키 넣는 법') : null,
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn ghost small', onclick: () => editCutoffs(cut) }, '점수 기준'),
          el('button', { class: 'btn ghost small', onclick: () => { Assess.openId = it.id; showHelp(); } }, '? 어떻게 정해지나요')));

      // ===== ③ 확정하고 내보내기 =====
      const step3 = el('section', { class: 'card step' },
        el('div', { class: 'step-head' }, el('b', { class: 'step-n' }, '3'),
          el('div', {}, el('h3', {}, '확정하고 내보내기'), el('div', { class: 'muted small' }, '확정한 결과로 나이스 문장과 결재용 근거자료를 만들어요.'))),
        el('div', { class: 'confirm-row' },
          el('div', { class: 'confirm-bar' }, el('div', { style: { width: (students.length ? Math.round((confirmed / students.length) * 100) : 0) + '%' } })),
          el('span', { class: confirmed === students.length && students.length ? 'ok-text' : '' }, '확정 ' + confirmed + ' / ' + students.length + '명'),
          filled ? el('span', { class: 'lv-mini' }, ASSESS_LEVELS.map((l, i) => el('span', { class: 'lv-count lv-' + i }, l + ' ' + counts[i]))) : null),
        el('div', { class: 'setting-actions' },
          filled > confirmed ? el('button', { class: 'btn primary', onclick: async () => {
            if (!(await UI.confirm('추천대로 들어간 ' + (filled - confirmed) + '명의 결과를 확정할까요?\n확정한 결과는 새 점수가 들어와도 바뀌지 않아요.', '모두 확정'))) return;
            reload((x) => { for (const s of students) if (x.results[s.id] && !x.manual[s.id]) x.manual[s.id] = x.results[s.id]; });
          } }, '추천대로 모두 확정') : null,
          el('button', { class: 'btn', disabled: !filled, onclick: () => { neisSubject = it.subject; nMsg = ''; show('neis'); } }, '✍️ 나이스 문장 쓰기'),
          el('button', { class: 'btn', disabled: !filled, onclick: () => makeReport([it.id]) }, '📑 근거자료 (PDF)')));

      const lv = it.levels || {};
      box.append(
        el('div', { class: 'detail-head' },
          el('button', { class: 'btn ghost', onclick: () => { Assess.openId = null; msg = ''; show('list'); } }, '← 평가 목록'),
          el('h2', {}, el('span', { class: 'subj-chip' }, it.subject), ' ', it.area || '(이름 없음)'),
          el('span', { class: 'muted small' }, [it.unit, it.date ? Assess.day(it.date) : it.period].filter(Boolean).join(' · ')),
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn ghost small', onclick: () => editItem(it) }, '정보 수정')),
        it.standard || lv.top ? el('details', { class: 'std-details' },
          el('summary', {}, el('span', { class: 'muted' }, '성취기준 '), it.standard ? AssessImport.code(it.standard) || it.standard.slice(0, 40) : '', lv.top ? el('span', { class: 'muted' }, ' · 성취수준 ◎○△ 보기') : null),
          it.standard ? el('div', { class: 'assess-std-box' }, it.standard) : null,
          lv.top || lv.mid || lv.low ? el('div', { class: 'levels-box' }, [['◎', '잘함', lv.top], ['○', '보통', lv.mid], ['△', '노력요함', lv.low]].filter((x) => x[2]).map(([sym, l, t]) =>
            el('div', { class: 'levels-row' }, el('span', { class: 'lv-tag lv-' + ASSESS_LEVELS.indexOf(l) }, sym + ' ' + l), el('span', {}, t)))) : null) : null,
        step1, step2, step3);

      const stale = it.sources.filter((s) => s.type === 'hw' || (s.type !== 'paper' && (!s.sync || Date.now() - new Date(s.sync).getTime() > 10 * 60 * 1000)));
      if (stale.length && !busy && !autoTried.has(it.id)) {
        autoTried.add(it.id);
        setTimeout(() => refreshAll(it.id, { quiet: true }).catch(() => {}), 0);
      }
    }

    // [+ 자료 붙이기] → 종류 고르기
    function chooseSource(itemId, crDoc) {
      const crOn = !!(crDoc && crDoc.courseId);
      const opts = [
        ['🏫', '클래스룸 과제', '클래스룸에서 낸 과제·퀴즈의 점수를 가져와요.', crOn ? () => addClassroom(itemId) : null, crOn ? '' : '설정 → 구글 클래스룸을 먼저 연결해 주세요'],
        ['📋', '설문지 응답 시트', '구글 설문지(퀴즈)를 응답 시트에 연결했다면 그 시트 주소를 붙여요. 서술형 답도 함께 읽어요.', () => addSheet(itemId), ''],
        ['📝', '종이 평가지 점수', '종이로 본 수행평가를 기준안의 채점기준대로 직접 채점해 넣어요.', () => addPaper(itemId), ''],
        ['✅', '숙제 점검 기록', '숙제 점검의 제출 기록을 성실성 자료로 조금 반영해요.', () => addHomework(itemId), ''],
        ['📎', '기준안·평가지 파일', '학교 수행평가 기준안(.hwpx·PDF 등)을 붙이면 그 기준대로 결과를 추천해요.', () => addFile(itemId), ''],
      ];
      const modalRoot = document.getElementById('modal-root');
      const close = () => { modalRoot.innerHTML = ''; };
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal choose-modal' },
        el('h3', {}, '어떤 자료를 붙일까요?'),
        el('div', { class: 'choose-list' }, opts.map(([ico, t, d, fn, why]) => el('button', { class: 'choose-item', disabled: !fn, onclick: () => { close(); fn(); } },
          el('span', { class: 'choose-ico' }, ico), el('div', {}, el('strong', {}, t), el('span', {}, why || d))))),
        el('div', { class: 'modal-actions' }, el('span', { class: 'spacer' }), el('button', { class: 'btn', onclick: close }, '닫기')))));
    }

    // [✨ 결과 추천받기]: 제미나이가 있으면 기준안·답·점수로, 없으면 점수로
    async function recommend(itemId) {
      const d = await Assess.doc();
      const x = d.items.find((y) => y.id === itemId);
      if (!x.sources.length && !x.files.length && !Object.keys(x.memos).length) {
        await toast({ title: '먼저 자료를 붙여 주세요', text: '① 평가 자료에서 [+ 자료 붙이기]로 점수 자료나 기준안을 붙이면 추천할 수 있어요.' });
        return;
      }
      if (await geminiOn()) { await aiJudge(itemId, { skipAsk: true }); return; }
      await refreshAll(itemId, { quiet: true });
      msg = '✓ 점수로 추천했어요. 제미나이 키를 넣으면 기준안과 서술형 답까지 보고 추천해요.';
      show('list');
    }

    async function editCutoffs(cut) {
      const r = await UI.form({ title: '점수로 추천할 때 기준', fields: [
        { key: 'good', label: '종합 몇 점 이상이면 잘함? (100점 기준)', type: 'number', value: String(cut.good) },
        { key: 'ok', label: '종합 몇 점 이상이면 보통? (나머지는 노력요함)', type: 'number', value: String(cut.ok) }] });
      if (!r || r === 'delete') return;
      const g = Number(r.good), o = Number(r.ok);
      if (!(g > o && o >= 0 && g <= 100)) { await toast({ title: '기준을 확인해 주세요', text: '"잘함" 기준이 "보통" 기준보다 높아야 해요.' }); return; }
      await CR.save({ ...(await CR.doc()), cutoffs: { good: g, ok: o } });
      const d = await Assess.doc();
      d.items.forEach((x) => Assess.finalize(x, { good: g, ok: o }));
      await Assess.save(d);
      show('list');
    }

    function showHelp() {
      toast({ title: '결과는 이렇게 정해져요', text: [
        '1. 점수: 붙인 자료마다 100점으로 바꿔서 "반영 정도"대로 평균을 내요. (숙제는 기본 "조금 반영")',
        '   종이 평가지만 있는 학생은 기준안의 점수 구간(◎○△)을 그대로 써요.',
        '2. AI 추천: 제미나이 키가 있으면 기준안·평가지·서술형 답·점수·메모를 함께 보고 추천과 근거를 내요.',
        '3. 결과 칸에는 선생님이 누른 것 → AI 추천 → 점수 순서로 들어가요. 연하게 칠해진 칸은 아직 확정 전이에요.',
        '4. 확정한 결과는 새 점수가 들어와도 바뀌지 않고, 나이스 문장과 근거자료에 "교사 확정"으로 들어가요.',
      ].join('\n') });
    }
    const autoTried = new Set();

    // ----- 숙제 점검 기록 붙이기 -----
    async function addHomework(itemId, srcId) {
      const d = await Assess.doc();
      const x = d.items.find((y) => y.id === itemId);
      const students = await Assess.students();
      const hws = ((await DB.get('homework', [])) || []).slice().sort((a, b) => String(b.given || '').localeCompare(String(a.given || '')));
      if (!hws.length) { await toast({ title: '숙제가 없어요', text: '숙제 점검 메뉴에서 숙제를 먼저 만들어 주세요.' }); return; }
      const cur = srcId ? x.sources.find((y) => y.id === srcId) : null;
      const picked = new Set(cur ? cur.hwIds : hws.filter((h) => h.title.includes(x.subject)).map((h) => h.id));
      const ok = await new Promise((resolve) => {
        const modalRoot = document.getElementById('modal-root');
        const done = (v) => { modalRoot.innerHTML = ''; resolve(v); };
        const rows = hws.map((h) => {
          const cb = el('input', { type: 'checkbox' });
          cb.checked = picked.has(h.id);
          cb.addEventListener('change', () => { if (cb.checked) picked.add(h.id); else picked.delete(h.id); });
          const n = students.filter((s) => h.done && h.done[s.id]).length;
          return el('tr', {}, el('td', {}, cb), el('td', {}, el('div', { class: 'cr-work-title' }, h.cw ? el('span', { class: 'cr-badge' }, 'C') : null, h.title), el('div', { class: 'muted small' }, (h.given || '') + ' ~ ' + (h.due || ''))), el('td', { class: 'nowrap small' }, '제출 ' + n + '/' + students.length));
        });
        modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal cr-modal' },
          el('h3', {}, '이 평가에 반영할 숙제'),
          el('p', { class: 'muted small' }, '체크한 숙제를 학생마다 몇 개 냈는지가 점수(제출 수/숙제 수)로 들어가요. 숙제 점검에서 체크하면 이 카드를 열 때 자동으로 맞춰져요.'),
          el('div', { class: 'cr-table-wrap' }, el('table', { class: 'cr-table' }, el('tbody', {}, rows))),
          el('div', { class: 'modal-actions' }, el('span', { class: 'spacer' }), el('button', { class: 'btn', onclick: () => done(false) }, '취소'), el('button', { class: 'btn primary', onclick: () => done(true) }, '반영하기')))));
      });
      if (!ok) return;
      const d2 = await Assess.doc();
      const x2 = d2.items.find((y) => y.id === itemId);
      if (srcId) { const s2 = x2.sources.find((y) => y.id === srcId); s2.hwIds = [...picked]; }
      else x2.sources.push({ id: 'src-' + uid(), type: 'hw', hwIds: [...picked], title: '숙제 ' + picked.size + '개', weight: 0.5 }); // 숙제는 보조 근거라 기본 ×0.5
      await Assess.save(d2);
      await refreshAll(itemId, { quiet: true });
      show('list');
    }

    // ----- 종이 평가: 기준안 채점기준(수행 요소·점수 구간)으로 점수 칸 만들기 -----
    async function addPaper(itemId) {
      const d = await Assess.doc();
      const x = d.items.find((y) => y.id === itemId);
      let sc = null;
      for (const f of x.files.filter((y) => y.text)) { sc = AssessImport.parseScoring(f.text); if (sc) break; }
      const r = await UI.form({
        title: '종이 평가 점수 칸 만들기',
        submitLabel: '만들기',
        fields: [
          { key: 'title', label: '이름', value: '종이 평가지', required: true },
          { key: 'els', label: '수행 요소 (한 줄에 하나, "요소 | 만점")' + (sc ? ' — 붙인 기준안의 채점기준에서 가져왔어요' : ''), type: 'textarea', rows: 5, required: true,
            value: sc ? sc.elements.map((e) => e.name + ' | ' + e.max).join('\n') : '', placeholder: '근거 파악하기 | 3\n삶과 관련짓기 | 3' },
          { key: 'top', label: '◎ 잘함: 총점 몇 점 이상? (비우면 종합 % 기준)', type: 'number', value: sc && sc.bands ? String(sc.bands.top) : '' },
          { key: 'mid', label: '○ 보통: 총점 몇 점 이상? (나머지는 △ 노력요함)', type: 'number', value: sc && sc.bands ? String(sc.bands.mid) : '' },
        ],
      });
      if (!r || r === 'delete') return;
      const elements = r.els.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const m = l.match(/^(.*?)\s*[|｜]\s*(\d+(?:\.\d+)?)\s*$/); return { id: uid(), name: (m ? m[1] : l).trim(), max: m ? Number(m[2]) : 1 }; });
      if (!elements.length) return;
      const bands = r.top !== '' && r.mid !== '' && Number(r.top) > Number(r.mid) ? { top: Number(r.top), mid: Number(r.mid) } : null;
      const src = { id: 'src-' + uid(), type: 'paper', title: r.title, elements, bands, weight: 1, sync: new Date().toISOString() };
      const d2 = await Assess.doc();
      d2.items.find((y) => y.id === itemId).sources.push(src);
      await Assess.save(d2);
      paperEntry(itemId, src.id);
    }

    async function paperEntry(itemId, srcId) {
      const d = await Assess.doc();
      const x = d.items.find((y) => y.id === itemId);
      const src = x.sources.find((y) => y.id === srcId);
      const students = await Assess.students();
      const max = src.elements.reduce((a, e) => a + e.max, 0);
      const vals = {};
      for (const s of students) { const v = (x.scores[s.id] || {})[srcId]; vals[s.id] = { ...((v && v.parts) || {}) }; }
      const modalRoot = document.getElementById('modal-root');
      const inputs = [];
      const cutP = (await CR.doc()).cutoffs;
      const levelOf = (total) => (src.bands ? AssessImport.bandLevel(total, src.bands) : CR.level((total / max) * 100, cutP));
      const rows = students.map((s, r) => {
        const totalCell = el('td', { class: 'nowrap small' });
        const lvCell = el('td', { class: 'nowrap' });
        const upd = () => {
          const ps = src.elements.map((e) => vals[s.id][e.id]).filter((v) => v !== undefined && v !== '');
          const total = ps.reduce((a, v) => a + Number(v), 0);
          totalCell.textContent = ps.length ? total + ' / ' + max : '';
          const lv = ps.length ? levelOf(total) : '';
          lvCell.replaceChildren(lv ? el('span', { class: 'lv-tag lv-' + ASSESS_LEVELS.indexOf(lv) }, lv) : '');
        };
        const cells = src.elements.map((e, c) => {
          const inp = el('input', { type: 'number', class: 'paper-inp', min: 0, max: e.max, step: 1, value: vals[s.id][e.id] ?? '' });
          inp.addEventListener('input', () => {
            if (inp.value === '') delete vals[s.id][e.id];
            else { let v = Number(inp.value); if (v > e.max) { v = e.max; inp.value = v; } if (v < 0) { v = 0; inp.value = v; } vals[s.id][e.id] = v; }
            upd();
          });
          inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); const nx = inputs[(r + 1) * src.elements.length + c]; if (nx) nx.focus(); } });
          inputs.push(inp);
          return el('td', {}, inp);
        });
        upd();
        return el('tr', {}, el('td', { class: 'muted' }, s.no || ''), el('td', { class: 'nowrap' }, s.name), ...cells, totalCell, lvCell);
      });
      const close = () => { modalRoot.innerHTML = ''; };
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal assess-modal' },
        el('h3', {}, '📝 ' + src.title + ' 점수 입력'),
        el('p', { class: 'muted small' }, src.elements.map((e) => e.name + ' (' + e.max + '점)').join(' · ') + (src.bands ? ' — ◎ ' + src.bands.top + '점 이상, ○ ' + src.bands.mid + '점 이상, △ 그 미만' : '') + '. Enter를 누르면 다음 학생 칸으로 가요.'),
        el('div', { class: 'assess-grid-wrap' }, el('table', { class: 'assess-grid' },
          el('thead', {}, el('tr', {}, ['번호', '이름', ...src.elements.map((e) => e.name + ' (' + e.max + ')'), '총점', '결과'].map((h) => el('th', {}, h)))),
          el('tbody', {}, rows))),
        el('div', { class: 'modal-actions' },
          el('button', { class: 'btn ghost small', onclick: async () => {
            const r = await UI.form({ title: '수행 요소·점수 구간 고치기', fields: [
              { key: 'els', label: '수행 요소 ("요소 | 만점")', type: 'textarea', rows: 5, value: src.elements.map((e) => e.name + ' | ' + e.max).join('\n') },
              { key: 'top', label: '◎ 총점 몇 점 이상', type: 'number', value: src.bands ? String(src.bands.top) : '' },
              { key: 'mid', label: '○ 총점 몇 점 이상', type: 'number', value: src.bands ? String(src.bands.mid) : '' }] });
            if (!r || r === 'delete') { paperEntry(itemId, srcId); return; }
            const d2 = await Assess.doc();
            const s2 = d2.items.find((y) => y.id === itemId).sources.find((y) => y.id === srcId);
            const old = s2.elements;
            s2.elements = r.els.split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => { const m = l.match(/^(.*?)\s*[|｜]\s*(\d+(?:\.\d+)?)\s*$/); return { id: (old[i] && old[i].id) || uid(), name: (m ? m[1] : l).trim(), max: m ? Number(m[2]) : 1 }; });
            s2.bands = r.top !== '' && r.mid !== '' && Number(r.top) > Number(r.mid) ? { top: Number(r.top), mid: Number(r.mid) } : null;
            await Assess.save(d2);
            paperEntry(itemId, srcId);
          } }, '요소·구간 고치기'),
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn', onclick: close }, '취소'),
          el('button', { class: 'btn primary', onclick: async () => {
            const d2 = await Assess.doc();
            const x2 = d2.items.find((y) => y.id === itemId);
            const s2 = x2.sources.find((y) => y.id === srcId);
            for (const s of students) {
              const ps = s2.elements.filter((e) => vals[s.id][e.id] !== undefined && vals[s.id][e.id] !== '');
              x2.scores[s.id] = x2.scores[s.id] || {};
              if (ps.length) x2.scores[s.id][srcId] = { got: ps.reduce((a, e) => a + Number(vals[s.id][e.id]), 0), max, parts: { ...vals[s.id] } };
              else delete x2.scores[s.id][srcId];
            }
            s2.count = students.filter((s) => x2.scores[s.id] && x2.scores[s.id][srcId]).length;
            s2.sync = new Date().toISOString();
            Assess.finalize(x2, (await CR.doc()).cutoffs);
            await Assess.save(d2);
            close();
            show('list');
          } }, '저장')))));
      if (inputs[0]) inputs[0].focus();
    }

    // ----- 📑 근거자료 (내부 결재·보관용 PDF) -----
    async function makeReport(ids) {
      const doc = await Assess.doc();
      const students = await Assess.students();
      const meta = { title: '', grade: '', writer: '', ...((await DB.peek('report-meta')) || {}) };
      const subjects = [...new Set(doc.items.map((x) => x.subject))];
      const fields = [];
      if (!ids) fields.push({ key: 'scope', label: '범위', type: 'select', options: ['모든 과목', ...subjects], value: filterSubject || '모든 과목' });
      const now = new Date();
      const term = now.getFullYear() - (now.getMonth() < 2 ? 1 : 0) + '학년도 ' + (now.getMonth() >= 7 || now.getMonth() < 2 ? '2' : '1') + '학기';
      fields.push(
        { key: 'grade', label: '학년·반', value: meta.grade, placeholder: '6학년 1반' },
        { key: 'writer', label: '작성자 (담임)', value: meta.writer, placeholder: '홍길동' },
        { key: 'term', label: '학년도·학기', value: term });
      const r = await UI.form({ title: '근거자료 만들기 (PDF)', submitLabel: '만들기', fields });
      if (!r || r === 'delete') return;
      await DB.set('report-meta', { grade: r.grade, writer: r.writer });
      const items = (ids ? doc.items.filter((x) => ids.includes(x.id)) : doc.items.filter((x) => r.scope === '모든 과목' || x.subject === r.scope))
        .slice().sort((a, b) => a.subject.localeCompare(b.subject) || String(a.period || a.date || '').localeCompare(String(b.period || b.date || '')));
      if (!items.length) return;
      const unconfirmed = items.reduce((a, x) => a + students.filter((s) => x.results[s.id] && !x.manual[s.id]).length, 0);
      if (unconfirmed && !(await UI.confirm('아직 확정하지 않은 결과가 ' + unconfirmed + '건 있어요. 지금 보이는 결과가 그대로 근거자료에 들어가요. 그대로 만들까요?', '그대로 만들기'))) return;
      const cut = (await CR.doc()).cutoffs;
      const html = AssessReport.html({ items, students, cut, meta: { ...r, scope: ids ? Assess.label(items[0]) : r.scope } });
      const name = (r.term + ' ' + (ids ? items[0].subject + ' ' + items[0].area : r.scope) + ' 평가 근거자료').replace(/[\\/:*?"<>|]/g, '').slice(0, 80) + '.pdf';
      try {
        const saved = await window.api.reportPdf(html, name);
        if (saved) {
          const a = await toast({ title: '근거자료를 저장했어요', text: saved, extra: [{ label: '열기', value: 'open', primary: true }] });
          if (a === 'open') window.api.openPath(saved);
        }
      } catch (e) { await toast({ title: 'PDF를 만들지 못했어요', text: cleanError(e) }); }
    }

    // ----- 📄 학교 평가 계획·기준안 불러오기 -----
    function importDocs() {
      const inp = el('input', { type: 'file', accept: '.hwpx,.pdf,.docx,.txt', multiple: true, style: 'display:none' });
      inp.addEventListener('change', async () => {
        const files = [...inp.files];
        inp.remove();
        if (!files.length) return;
        let plan = [];
        let sections = [];
        const notes = [];
        for (const f of files) {
          let text = '';
          const bytes = new Uint8Array(await f.arrayBuffer());
          const isPdf = /\.pdf$/i.test(f.name);
          let readErr = null;
          try { text = String(await window.api.fileText(f.name, bytes)); } catch (e) { readErr = e; }
          if (readErr && !(isPdf && (await geminiOn()))) { notes.push('⚠ ' + f.name + ': ' + cleanError(readErr)); continue; }
          const secs = readErr ? [] : AssessImport.splitRubric(text);
          if (secs.length) { sections.push(...secs); continue; }
          let items = readErr ? [] : AssessImport.parsePlan(text);
          if (!items.length && (await geminiOn())) {
            // 글자를 제대로 못 읽은 PDF는 파일째로, 아니면 글로 제미나이에게
            let pdf64 = null;
            if (isPdf && bytes.length <= 4e6) { let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); pdf64 = btoa(bin); }
            try { items = await AssessImport.parsePlanAI(text, pdf64); } catch (e) { notes.push('⚠ ' + f.name + ': 제미나이로도 읽지 못했어요 (' + cleanError(e) + ')'); }
          }
          if (items.length) plan.push(...items); else notes.push('⚠ ' + f.name + ': 평가 계획이나 기준안 형식을 찾지 못했어요.');
        }
        if (!plan.length && !sections.length) { await toast({ title: '불러올 내용이 없어요', text: notes.join('\n') || '파일을 확인해 주세요.' }); return; }
        await previewImport(plan, sections, notes);
      });
      document.body.append(inp);
      inp.click();
    }

    async function previewImport(plan, sections, notes) {
      const doc = await Assess.doc();
      const n = AssessImport.norm;
      // 새로 만들 카드 (이미 같은 게 있으면 기본으로 빼 둠)
      const fresh = plan.map((p) => {
        const dup = doc.items.find((it) => it.subject === p.subject && n(it.area) === n(p.element));
        return { ...p, id: uid(), dup: !!dup, on: !dup };
      });
      const cardsFor = () => [
        ...doc.items.map((it) => ({ id: it.id, subject: it.subject, area: it.area, unit: it.unit, standard: it.standard, label: it.subject + ' · ' + it.area })),
        ...fresh.filter((f) => f.on).map((f) => ({ id: f.id, subject: f.subject, area: f.element, unit: f.unit, standard: f.standard, label: f.subject + ' · ' + f.element + ' (새로)' })),
      ];
      let matches = AssessImport.matchRubric(sections, cardsFor());
      const modalRoot = document.getElementById('modal-root');
      return new Promise((resolve) => {
        const close = () => { modalRoot.innerHTML = ''; resolve(); };
        function render() {
          const cards = cardsFor();
          const planRows = fresh.map((f) => {
            const cb = el('input', { type: 'checkbox' });
            cb.checked = f.on;
            cb.addEventListener('change', () => { f.on = cb.checked; matches = AssessImport.matchRubric(sections, cardsFor()); render(); });
            return el('tr', { class: f.on ? '' : 'off' }, el('td', {}, cb), el('td', {}, el('span', { class: 'subj-chip' }, f.subject)),
              el('td', {}, el('div', { class: 'imp-title' }, f.element), el('div', { class: 'muted small' }, [f.code, f.unit, f.method].filter(Boolean).join(' · '))),
              el('td', { class: 'nowrap muted small' }, f.period || ''),
              el('td', { class: 'nowrap small' }, f.dup ? el('span', { class: 'warn-text' }, '이미 있음') : f.levels && f.levels.top ? '◎○△ ✓' : ''));
          });
          const rubRows = matches.map((m) => {
            const sel = el('select', { class: 'cr-sel' }, el('option', { value: '' }, '— 붙이지 않음 —'), cards.filter((c) => c.subject === m.sec.subject).map((c) => el('option', { value: c.id }, c.label)));
            sel.value = m.cardId || '';
            sel.addEventListener('change', () => { m.cardId = sel.value; m.notes = []; render(); });
            return el('tr', {}, el('td', {}, el('span', { class: 'subj-chip' }, m.sec.subject)),
              el('td', {}, el('div', { class: 'imp-title' }, m.sec.element || m.sec.title), el('div', { class: 'muted small' }, [m.sec.code, m.sec.text.length.toLocaleString() + '자'].join(' · ')),
                (m.notes || []).map((t) => el('div', { class: 'imp-note' }, '⚠ ' + t))),
              el('td', {}, sel));
          });
          const nNew = fresh.filter((f) => f.on).length;
          const nAttach = matches.filter((m) => m.cardId).length;
          modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal imp-modal' },
            el('h3', {}, '평가 계획·기준안 불러오기'),
            notes.length ? el('div', { class: 'warn-text small' }, notes.join(' / ')) : null,
            el('div', { class: 'imp-scroll' },
              fresh.length ? el('div', {},
                el('h4', {}, '📋 만들 평가 영역 ', el('span', { class: 'muted' }, nNew + ' / ' + fresh.length)),
                el('p', { class: 'muted small' }, '계획서의 과목·영역·단원·성취기준·평가요소·방법·성취수준(◎○△)·시기가 카드에 들어가요.'),
                el('table', { class: 'imp-table' }, el('tbody', {}, planRows))) : null,
              sections.length ? el('div', {},
                el('h4', {}, '📎 기준안 붙이기 ', el('span', { class: 'muted' }, nAttach + ' / ' + sections.length)),
                el('p', { class: 'muted small' }, '기준안 파일을 과목·영역별로 나눠서 (채점기준·예시답안·평가지 포함) 맞는 카드에 붙여요. 성취기준 코드로 짝지었어요. ⚠는 학교 문서끼리 내용이 다른 곳이에요. 확인해 보세요.'),
                el('table', { class: 'imp-table' }, el('tbody', {}, rubRows))) : null),
            el('div', { class: 'modal-actions' }, el('span', { class: 'spacer' }),
              el('button', { class: 'btn', onclick: close }, '취소'),
              el('button', {
                class: 'btn primary',
                disabled: !nNew && !nAttach,
                onclick: async () => {
                  const d = await Assess.doc();
                  for (const f of fresh.filter((x) => x.on)) {
                    const card = { id: f.id, subject: f.subject, area: f.element, domain: f.domain || '', unit: f.unit || '', standard: f.standard || '', method: f.method || '', period: f.period || '', levels: f.levels || {}, note: '', _v2: true };
                    Assess.migrate(card);
                    d.items.push(card);
                  }
                  for (const m of matches.filter((x) => x.cardId)) {
                    const card = d.items.find((x) => x.id === m.cardId);
                    if (!card) continue;
                    const name = m.sec.subject + ' 기준안 · ' + card.area;
                    card.files = card.files.filter((x) => x.name !== name);
                    card.files.push({ id: uid(), kind: '기준안', name, text: m.sec.text.slice(0, 60000), addedAt: new Date().toISOString() });
                  }
                  await Assess.save(d);
                  close();
                  msg = '';
                  show('list');
                  toast({ title: '불러왔어요', text: (nNew ? '평가 영역 ' + nNew + '개를 만들었어요. ' : '') + (nAttach ? '기준안 ' + nAttach + '개를 붙였어요.' : '') + '\n카드를 열어 응답 시트를 붙이면 점수와 AI 판정을 쓸 수 있어요.' });
                },
              }, '불러오기')))));
        }
        render();
      });
    }

    // ----- 구글 시트 준비 -----
    async function sheetsReady() {
      if (!window.api || !window.api.sheets) return false;
      const info = await window.api.sheets.info();
      if (!info.loggedIn) { await toast({ title: '구글 로그인이 필요해요', text: '설정에서 구글 로그인을 먼저 해 주세요.' }); return false; }
      if (info.ready) return true;
      const r = await toast({
        title: '구글 시트 연결 (처음 한 번)',
        text: '설문지 응답 시트의 점수를 읽으려면 시트 읽기 권한이 필요해요.\n\n1. 구글 클라우드에서 "Google Sheets API"를 켜요 ([API 켜기] → 파란 [사용]).\n2. [시트 연결]을 누르고 로그인해요. 권한 화면에서 [모두 선택] → [계속].\n\n프로그램은 시트를 읽기만 하고 바꾸지 않아요.',
        extra: [{ label: '❓ 자세한 안내', value: 'guide' }, { label: 'API 켜기 ↗', value: 'api' }, { label: '시트 연결', value: 'connect', primary: true }],
      });
      if (r === 'guide') { SetupGuide.open('sheets'); return false; }
      if (r === 'api') { window.api.openExternal(info.enableUrl); return sheetsReady(); }
      if (r !== 'connect') return false;
      try { await window.api.sheets.connect(); } catch (e) { await toast({ title: '로그인하지 못했어요', text: cleanError(e) }); return false; }
      return true;
    }

    async function addSheet(itemId) {
      if (!(await sheetsReady())) return;
      const r = await UI.form({
        title: '구글 시트 붙이기',
        submitLabel: '붙이기',
        fields: [{ key: 'url', label: '응답 시트 주소 (시트를 열고 주소창 주소를 복사해 붙여넣기)', required: true, placeholder: 'https://docs.google.com/spreadsheets/d/…' }],
      });
      if (!r || r === 'delete') return;
      const d = await Assess.doc();
      const x = d.items.find((y) => y.id === itemId);
      const src = { id: 'src-' + uid(), type: 'sheet', url: r.url.trim(), title: '' };
      x.sources.push(src);
      await Assess.save(d);
      const res = await refreshAll(itemId, { only: src.id });
      if (!res || res.failed.includes(src.id)) { // 읽지 못했으면 빼기
        const d2 = await Assess.doc();
        const x2 = d2.items.find((y) => y.id === itemId);
        x2.sources = x2.sources.filter((y) => y.id !== src.id);
        await Assess.save(d2);
        show('list');
      }
    }

    async function addClassroom(itemId) {
      const d = await Assess.doc();
      const x = d.items.find((y) => y.id === itemId);
      const have = new Set(x.sources.filter((s) => s.cw).map((s) => s.cw));
      const r = await CR.pickWork({ title: '클래스룸 과제 붙이기', note: '점수가 있는 과제만 보여요. 체크한 과제의 점수를 이 영역에 모아요.', filter: (w) => w.maxPoints > 0 && !have.has(w.id) });
      if (!r || !r.items.length) return;
      const d2 = await Assess.doc();
      const x2 = d2.items.find((y) => y.id === itemId);
      for (const { w } of r.items) x2.sources.push({ id: 'src-' + uid(), type: 'cw', cw: w.id, title: w.title, max: w.maxPoints, link: w.link });
      await Assess.save(d2);
      await refreshAll(itemId);
    }

    // 점수 자료 모두(또는 하나) 다시 읽기
    async function refreshAll(itemId, opts = {}) {
      busy = 'refresh';
      if (!opts.quiet) { msg = '점수를 가져오는 중…'; show('list'); }
      const students = await Assess.students();
      let d = await Assess.doc();
      let x = d.items.find((y) => y.id === itemId);
      if (!x) { busy = ''; return null; }
      const crDoc = typeof CR !== 'undefined' ? await CR.doc() : { map: {}, cutoffs: { good: 80, ok: 50 } };
      const failed = [];
      const errors = [];
      let got = 0;
      for (const src of x.sources.filter((s) => (!opts.only || s.id === opts.only) && s.type !== 'paper')) {
        try {
          let list = [];
          if (src.type === 'hw') {
            const hws = ((await DB.get('homework', [])) || []).filter((h) => (src.hwIds || []).includes(h.id));
            list = students.map((s) => ({ sid: s.id, got: hws.filter((h) => h.done && h.done[s.id]).length, max: hws.length })).filter((e) => e.max);
            src.title = '숙제 ' + hws.length + '개';
          } else if (src.type === 'sheet') {
            const read = await window.api.sheets.read(src.url);
            const parsed = AssessSheet.parse(read.rows);
            if (parsed.error) throw new Error(parsed.error);
            let m = AssessSheet.match(parsed.entries, students, d.sheetMap);
            if (m.unmatched.length && !opts.quiet) {
              const picked = await pickPeople(m.unmatched, students);
              if (picked) { d = await Assess.doc(); Object.assign(d.sheetMap, picked); await Assess.save(d); x = d.items.find((y) => y.id === itemId); m = AssessSheet.match(parsed.entries, students, d.sheetMap); }
            }
            list = m.matched.map((e) => ({ sid: e.sid, got: e.got, max: e.max }));
            src.title = src.title || String(read.title || '').replace(/\s*[(（]\s*(응답|responses?)\s*[)）]\s*$/i, '') || '구글 시트';
          } else if (src.type === 'cw') {
            const subs = await window.api.classroom.submissions(crDoc.courseId, src.cw);
            list = subs.filter((s) => s.grade !== null && crDoc.map[s.userId]).map((s) => ({ sid: crDoc.map[s.userId], got: s.grade, max: src.max || null }));
          }
          d = await Assess.doc();
          x = d.items.find((y) => y.id === itemId);
          const s2 = x.sources.find((y) => y.id === src.id);
          if (!s2) continue;
          s2.title = src.title;
          for (const sc of Object.values(x.scores)) delete sc[src.id];
          for (const e of list) { (x.scores[e.sid] = x.scores[e.sid] || {})[src.id] = { got: e.got, max: e.max }; }
          s2.count = list.length;
          s2.sync = new Date().toISOString();
          got += list.length;
          Assess.finalize(x, crDoc.cutoffs);
          await Assess.save(d);
        } catch (e) {
          failed.push(src.id);
          errors.push((src.title || '자료') + ': ' + cleanError(e));
          if (!opts.quiet) {
            const m = cleanError(e);
            const r = await toast({ title: '점수를 가져오지 못했어요', text: m.replace(/\[(API_OFF|NEED_LOGIN)\]\s*/, ''),
              extra: m.includes('[API_OFF]') ? [{ label: 'API 켜기 ↗', value: 'api', primary: true }] : m.includes('[NEED_LOGIN]') ? [{ label: '다시 연결', value: 'connect', primary: true }] : [] });
            if (r === 'api') window.api.openExternal(src.type === 'sheet' ? (await window.api.sheets.info()).enableUrl : (await window.api.classroom.info()).enableUrl);
            if (r === 'connect') { try { await (src.type === 'sheet' ? window.api.sheets.connect() : window.api.classroom.connect()); } catch (e2) { /* 취소 */ } }
          }
        }
      }
      busy = '';
      if (!opts.quiet) msg = errors.length ? '⚠ ' + errors.join(' / ') : '✓ 점수를 가져왔어요 (' + got + '건)';
      if (!opts.quiet || got) { if (body.isConnected && !document.getElementById('modal-root').children.length) show('list'); }
      return { failed, errors };
    }

    function pickPeople(list, students) {
      return new Promise((resolve) => {
        const modalRoot = document.getElementById('modal-root');
        const sel = {};
        const rows = list.map((e) => {
          const s = el('select', { class: 'cr-sel' }, el('option', { value: '' }, '— 건너뛰기 —'), students.map((x) => el('option', { value: x.id }, (x.no ? x.no + '. ' : '') + x.name)));
          s.addEventListener('change', () => { sel[e.key] = s.value; });
          return el('tr', {}, el('td', {}, e.name || e.email || e.no), el('td', { class: 'muted small' }, e.name && e.email ? e.email : ''), el('td', { class: 'nowrap small' }, e.got + (e.max ? ' / ' + e.max : '') + '점'), el('td', {}, s));
        });
        const done = (v) => { modalRoot.innerHTML = ''; resolve(v); };
        modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal cr-modal' },
          el('h3', {}, '누구의 응답인지 골라 주세요'),
          el('p', { class: 'muted small' }, '이름이 학급 명단과 다르거나 이메일만 있는 응답이에요. 한 번 고르면 기억해서 다음부터는 자동으로 짝지어요.'),
          el('div', { class: 'cr-table-wrap' }, el('table', { class: 'cr-table' }, el('tbody', {}, rows))),
          el('div', { class: 'modal-actions' }, el('span', { class: 'spacer' }),
            el('button', { class: 'btn', onclick: () => done(null) }, '나중에'),
            el('button', { class: 'btn primary', onclick: () => { const out = {}; for (const [k, v] of Object.entries(sel)) if (v) out[k] = v; done(out); } }, '저장')))));
      });
    }

    // ----- 기준안·평가지 붙이기 -----
    async function chooseKind(name) {
      const guess = /기준|루브릭|채점|rubric/i.test(name) ? '기준안' : /평가지|문항|시험|활동지/.test(name) ? '평가지' : '기준안';
      const r = await UI.form({ title: '어떤 자료인가요?', fields: [{ key: 'kind', label: name, type: 'select', options: ['기준안', '평가지', '참고'], value: guess }] });
      return r && r !== 'delete' ? r.kind : null;
    }
    function addFile(itemId) {
      const inp = el('input', { type: 'file', accept: '.hwpx,.hwp,.docx,.pdf,.txt,.xlsx', multiple: true, style: 'display:none' });
      inp.addEventListener('change', async () => {
        for (const file of inp.files) {
          const name = file.name;
          const ext = (name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
          const bytes = new Uint8Array(await file.arrayBuffer());
          let rec;
          try {
            let pdfText = '';
            if (ext === '.pdf') { try { pdfText = String(await window.api.fileText(name, bytes)); } catch (e) { pdfText = ''; } }
            if (pdfText.trim()) rec = { name, text: pdfText.slice(0, 60000) }; // 글자가 있는 PDF는 글로 (AI 없이도 씀)
            else if (ext === '.pdf') {
              // 스캔한 PDF: 그림 그대로 두고 제미나이가 읽게
              if (bytes.length > 4e6) throw new Error('PDF가 너무 커요(4MB 이하). 기준안 부분만 따로 저장해 주세요.');
              let bin = '';
              for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
              rec = { name, pdf: btoa(bin) };
            } else {
              const text = await window.api.fileText(name, bytes);
              if (!String(text).trim()) throw new Error('파일에서 글자를 찾지 못했어요.');
              rec = { name, text: String(text).slice(0, 60000) };
            }
          } catch (e) { await toast({ title: name + '을(를) 읽지 못했어요', text: cleanError(e) }); continue; }
          const kind = await chooseKind(name);
          if (!kind) continue;
          const d = await Assess.doc();
          const x = d.items.find((y) => y.id === itemId);
          x.files.push({ id: uid(), kind, ...rec, addedAt: new Date().toISOString() });
          await Assess.save(d);
        }
        inp.remove();
        show('list');
      });
      document.body.append(inp);
      inp.click();
    }
    async function pasteFile(itemId) {
      const r = await UI.form({
        title: '기준안·평가지를 글로 붙여넣기',
        fields: [
          { key: 'kind', label: '종류', type: 'select', options: ['기준안', '평가지', '참고'], value: '기준안' },
          { key: 'name', label: '이름', value: '기준안', required: true },
          { key: 'text', label: '내용 (한글 문서에서 복사해 붙여넣기)', type: 'textarea', rows: 10, required: true },
        ],
      });
      if (!r || r === 'delete') return;
      const d = await Assess.doc();
      const x = d.items.find((y) => y.id === itemId);
      x.files.push({ id: uid(), kind: r.kind, name: r.name, text: r.text.slice(0, 60000), addedAt: new Date().toISOString() });
      await Assess.save(d);
      show('list');
    }

    // ----- ✨ 기준안으로 AI 판정 -----
    async function aiJudge(itemId, opts = {}) {
      if (!(await geminiOn())) { await toast({ ...(await AI.whyNot()), extra: [{ label: '설정으로', value: 'go', primary: true }] }).then((r) => { if (r === 'go') go('settings'); }); return; }
      let d = await Assess.doc();
      let x = d.items.find((y) => y.id === itemId);
      const students = await Assess.students();
      if (!opts.skipAsk && !x.files.length && !(x.levels && x.levels.top) && !(await UI.confirm('붙인 기준안이 없어요. 성취기준과 점수·답만 보고 판정할까요?', '그래도 판정'))) return;
      busy = 'ai'; msg = '자료를 모으는 중…'; show('list');
      // 학생 답(시트) 모으기
      const answers = {};
      for (const src of x.sources.filter((s) => s.type === 'sheet')) {
        try {
          const read = await window.api.sheets.read(src.url);
          const m = AssessSheet.match(AssessSheet.parse(read.rows).entries, students, d.sheetMap);
          for (const e of m.matched) {
            (answers[e.sid] = answers[e.sid] || []).push(...e.answers.map((a) => ({ 자료: src.title, 문항: a.q.slice(0, 120), 답: a.a.slice(0, 500) })));
          }
        } catch (e) { /* 점수만으로 */ }
      }
      const targets = students.filter((s) => (x.scores[s.id] && Object.keys(x.scores[s.id]).length) || answers[s.id] || x.memos[s.id]);
      if (!targets.length) { busy = ''; msg = '⚠ 판정할 자료가 있는 학생이 없어요. 점수 자료를 먼저 붙여 주세요.'; show('list'); return; }
      const sys = [
        '너는 초등학교 수행평가 채점을 돕는다. 교사가 붙인 평가 기준안(채점 기준)과 평가지에 따라 각 학생의 성취를 "잘함", "보통", "노력요함" 중 하나로 판정한다.',
        '- 학교 기준안의 ◎/○/△ 는 각각 잘함/보통/노력요함이다. 상·중·하 등 다른 이름도 가장 가까운 것으로 옮긴다.',
        '- 기준안에 채점 기준(수행 요소별 점수, 점수 구간 → ◎○△)이 있으면 그 기준대로 채점하고, 예시답안을 참고한다.',
        '- 학생의 답(서술형 포함)과 점수를 기준안의 기준에 비추어 본다. 답이 없으면 점수와 기준안의 점수 기준을 쓴다.',
        '- reason은 판정 근거를 1~2문장으로, 학생이 실제로 보여준 수행을 구체적으로 쓴다(나중에 생활기록부 근거로 씀). 이름은 쓰지 않는다.',
        '- 종이 평가 채점(수행 요소별 점수)이 있으면 그 점수와 기준안 점수 구간을 가장 중요하게 본다. 숙제 제출은 성실성의 보조 근거로만 쓴다.',
        '- 판단할 근거가 부족하면 level을 빈 문자열로 둔다.',
        '각 학생의 i를 그대로 돌려준다.',
      ].join('\n');
      const lvText = x.levels ? ['◎(잘함) ' + (x.levels.top || ''), '○(보통) ' + (x.levels.mid || ''), '△(노력요함) ' + (x.levels.low || '')].join('\n') : '';
      const ctx = '과목: ' + x.subject + '\n평가: ' + (x.area || '') + (x.unit ? '\n단원: ' + x.unit : '') + '\n성취기준: ' + (x.standard || '(없음)') + (lvText ? '\n성취수준:\n' + lvText : '') + '\n\n' + (Assess.rubricText(x) || '(붙인 기준안 없음)');
      const pdfParts = x.files.filter((f) => f.pdf).map((f) => ({ inlineData: { mimeType: 'application/pdf', data: f.pdf } }));
      const results = {};
      let err = '';
      try {
        for (let i = 0; i < targets.length; i += 6) {
          msg = '추천하는 중… (' + Math.min(i + 6, targets.length) + ' / ' + targets.length + '명)'; show('list');
          const part = targets.slice(i, i + 6).map((s, j) => ({
            i: i + j,
            점수: x.sources.filter((src) => Assess.weight(src) > 0).map((src) => {
              const v = (x.scores[s.id] || {})[src.id];
              if (!v) return null;
              const parts = v.parts && src.elements ? ' (' + src.elements.map((e) => e.name + ' ' + (v.parts[e.id] ?? '-') + '/' + e.max).join(', ') + ')' : '';
              return (src.type === 'hw' ? '숙제 제출 ' : src.type === 'paper' ? '종이 평가 채점 ' : src.title + ' ') + v.got + (v.max ? '/' + v.max : '') + parts;
            }).filter(Boolean),
            답: (answers[s.id] || []).slice(0, 12),
            관찰: x.memos[s.id] || '',
          }));
          const res = await AI.generate({
            systemInstruction: { parts: [{ text: sys }] },
            contents: [{ role: 'user', parts: [...pdfParts, { text: ctx }, { text: '학생 자료:\n' + JSON.stringify(part) }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: { type: 'ARRAY', items: { type: 'OBJECT', properties: { i: { type: 'INTEGER' }, level: { type: 'STRING' }, reason: { type: 'STRING' } }, required: ['i', 'level', 'reason'] } },
            },
          });
          const txt = (((res.candidates || [])[0] || {}).content || { parts: [] }).parts.map((p) => p.text || '').join('');
          for (const r of JSON.parse(txt)) {
            const s = targets[r.i];
            if (s) results[s.id] = { level: ASSESS_LEVELS.includes(r.level) ? r.level : '', reason: String(r.reason || '').trim() };
          }
        }
      } catch (e) { err = cleanError(e); }
      d = await Assess.doc();
      x = d.items.find((y) => y.id === itemId);
      for (const [sid, v] of Object.entries(results)) x.ai[sid] = v;
      Assess.finalize(x, (await CR.doc()).cutoffs);
      await Assess.save(d);
      busy = '';
      const n = Object.values(results).filter((v) => v.level).length;
      msg = err ? '⚠ ' + (n ? n + '명까지 추천하고 멈췄어요: ' : '추천하지 못했어요: ') + err
        : '✓ ' + n + '명의 결과를 추천했어요. 근거를 읽어 보고 다르면 결과를 눌러 바꿔 주세요.';
      show('list');
    }

    // ================= ② 나이스 도우미 =================
    let neisSubject = '';
    let nBusy = false;
    let nMsg = '';
    async function drawNeis(box) {
      const doc = await Assess.doc();
      const students = await Assess.students();
      const guide = await NeisText.guide();
      const subjects = [...new Set(doc.items.map((it) => it.subject))];
      if (!subjects.length) {
        box.append(el('section', { class: 'card' }, el('h2', {}, '나이스 도우미'), el('div', { class: 'empty' }, '평가 탭에서 평가 영역을 먼저 만들고 결과를 정해 주세요.')));
        return;
      }
      if (!subjects.includes(neisSubject)) neisSubject = subjects[0];
      const items = doc.items.filter((it) => it.subject === neisSubject);
      doc.neis[neisSubject] = doc.neis[neisSubject] || {};
      const store = doc.neis[neisSubject];
      const withEv = students.filter((s) => NeisText.evidence(items, s).length);
      const doneCount = students.filter((s) => store[s.id] && store[s.id].done).length;
      const subjSel = el('select', { class: 'assess-filter' }, subjects.map((s) => el('option', { value: s }, s)));
      subjSel.value = neisSubject;
      subjSel.addEventListener('change', () => { neisSubject = subjSel.value; nMsg = ''; show('neis'); });

      async function saveText(sid, text, done) {
        const d2 = await Assess.doc();
        (d2.neis[neisSubject] = d2.neis[neisSubject] || {})[sid] = { text, done: !!done };
        await Assess.save(d2);
      }

      // 프로그램 안에서 쓰기 (내 지침 사용)
      async function generate(targets) {
        if (nBusy || !targets.length) return;
        if (!(await geminiOn())) { nMsg = '⚠ ' + (await AI.whyNot()).title + '. ' + (await AI.whyNot()).text + ' 프로그램 안에서 AI를 쓰지 않으려면 아래 "제미나이 Gem으로 쓰기"를 이용하세요.'; show('neis'); return; }
        nBusy = true;
        const g = await NeisText.guide();
        const sys = (g.text.trim() || NeisText.DEFAULT_GUIDE)
          + (g.files.length ? '\n\n[참고 자료]\n' + g.files.map((f) => '### ' + f.name + '\n' + f.text).join('\n\n').slice(0, 40000) : '')
          + '\n\n[이 화면에서의 출력] 이 요청은 "교과학습발달상황(세특)", 과목: ' + neisSubject + '. 위 지침의 출력 형식(요청요약 상자, 글자 수·바이트 표시)은 쓰지 않는다. 각 학생의 i를 그대로 돌려주고 text에는 학생부 본문 문단 하나만 쓴다(주어·학생 이름 없이).';
        let made = 0;
        let err = '';
        try {
          for (let i = 0; i < targets.length; i += 8) {
            nMsg = '문장을 쓰는 중… (' + Math.min(i + 8, targets.length) + ' / ' + targets.length + '명)'; show('neis');
            const part = targets.slice(i, i + 8).map((s, j) => ({ i: i + j, 평가: NeisText.evidence(items, s) }));
            const stds = items.filter((it) => it.standard).map((it) => it.area + ': ' + it.standard).join('\n');
            const res = await AI.generate({
              systemInstruction: { parts: [{ text: sys }] },
              contents: [{ role: 'user', parts: [{ text: (stds ? '성취기준\n' + stds + '\n\n' : '') + '학생별 평가 자료:\n' + JSON.stringify(part) }] }],
              generationConfig: {
                responseMimeType: 'application/json',
                responseSchema: { type: 'ARRAY', items: { type: 'OBJECT', properties: { i: { type: 'INTEGER' }, text: { type: 'STRING' } }, required: ['i', 'text'] } },
              },
            });
            const txt = (((res.candidates || [])[0] || {}).content || { parts: [] }).parts.map((p) => p.text || '').join('');
            const d2 = await Assess.doc();
            d2.neis[neisSubject] = d2.neis[neisSubject] || {};
            for (const r of JSON.parse(txt)) {
              const s = targets[r.i];
              if (s && r.text) { d2.neis[neisSubject][s.id] = { text: r.text.trim(), done: false }; made++; }
            }
            await Assess.save(d2);
          }
        } catch (e) { err = cleanError(e); }
        nBusy = false;
        nMsg = err ? '⚠ ' + (made ? made + '명까지 쓰고 멈췄어요: ' : '쓰지 못했어요: ') + err : '✓ ' + made + '명의 문장을 썼어요' + (g.text.trim() ? ' (내 지침 사용)' : ' (기본 지침)') + '. 읽어 보고 고쳐서 쓰세요.';
        show('neis');
      }

      // 지침 편집
      async function editGuide() {
        const g = await NeisText.guide();
        const modalRoot = document.getElementById('modal-root');
        const ta = el('textarea', { class: 'guide-text', rows: 14, placeholder: '제미나이 Gem의 "지침" 칸 내용을 그대로 붙여 넣으세요.\n비워 두면 기본 지침을 써요.' });
        ta.value = g.text;
        const gemInp = el('input', { class: 'field-input', placeholder: '비우면 쌤데스크 기본 Gem을 써요 (https://gemini.google.com/gem/…)', value: g.gemDefault ? '' : (g.gemUrl || '') });
        let files = g.files.slice();
        const fileList = el('div', { class: 'src-list' });
        const drawFiles = () => fileList.replaceChildren(...files.map((f, i) => el('div', { class: 'src-row' }, el('span', { class: 'file-kind' }, '참고'), el('span', { class: 'src-title' }, f.name), el('span', { class: 'muted small' }, f.text.length.toLocaleString() + '자'), el('span', { class: 'spacer' }), el('button', { class: 'icon-btn', onclick: () => { files.splice(i, 1); drawFiles(); } }, '×'))));
        drawFiles();
        const pick = el('input', { type: 'file', accept: '.hwpx,.pdf,.docx,.txt,.xlsx', multiple: true, style: 'display:none' });
        pick.addEventListener('change', async () => {
          for (const f of pick.files) {
            try { const t = await window.api.fileText(f.name, new Uint8Array(await f.arrayBuffer())); files.push({ name: f.name, text: String(t).slice(0, 40000) }); } catch (e) { await toast({ title: f.name, text: cleanError(e) }); editGuide(); return; }
          }
          drawFiles();
        });
        const close = () => { modalRoot.innerHTML = ''; };
        modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal guide-modal' },
          el('h3', {}, '내 생기부 작성 지침'),
          el('p', { class: 'muted small' }, '제미나이 Gem에 넣어 둔 지침과 지식 파일을 여기에도 넣으면, 프로그램 안에서 같은 방식으로 문장을 써요. 키 없이 Gem에서 직접 쓰셔도 돼요.'),
          el('label', { class: 'field' }, el('span', {}, '지침 (Gem의 "지침" 칸 내용)'), ta),
          el('div', { class: 'field' }, el('span', {}, '참고 파일 (Gem의 "지식" 파일 — 기재요령 요약, 예시 문장 등)'), fileList,
            el('div', {}, el('button', { class: 'btn small', onclick: () => pick.click() }, '+ 파일 붙이기'), pick)),
          el('label', { class: 'field' }, el('span', {}, '내 Gem 주소 (선택 — "내 Gem 열기" 버튼에 써요)'), gemInp),
          el('div', { class: 'modal-actions' },
            el('button', { class: 'btn ghost small', onclick: () => { ta.value = NeisText.DEFAULT_GUIDE; } }, '기본 지침 불러오기'),
            el('span', { class: 'spacer' }),
            el('button', { class: 'btn', onclick: close }, '취소'),
            el('button', { class: 'btn primary', onclick: async () => { await DB.set('neis-guide', { text: ta.value, files, gemUrl: gemInp.value.trim() }); close(); nMsg = '✓ 지침을 저장했어요.'; show('neis'); } }, '저장')))));
      }

      // Gem 결과 붙여넣기
      async function pasteBack() {
        const r = await UI.form({
          title: 'Gem이 쓴 문장 붙여넣기',
          submitLabel: '학생별로 나누기',
          fields: [{ key: 't', label: '제미나이 답을 통째로 복사해 붙여 넣으세요 ("1. 김하늘: …" 형식)', type: 'textarea', rows: 14, required: true }],
        });
        if (!r || r === 'delete') return;
        const parsed = NeisText.parsePasted(Privacy.masker(students).unmask(r.t), students);
        const n = Object.keys(parsed).length;
        if (!n) { await toast({ title: '학생을 찾지 못했어요', text: '"번호. 이름: 문장" 형식으로 한 줄에 한 명씩 있어야 나눌 수 있어요. Gem에게 그 형식으로 다시 써 달라고 해 주세요.' }); return; }
        const over = students.filter((s) => parsed[s.id] && store[s.id] && store[s.id].text && store[s.id].text !== parsed[s.id]).length;
        if (over && !(await UI.confirm(n + '명의 문장을 찾았어요. 이미 쓴 문장 ' + over + '명은 새 문장으로 바뀌어요. 계속할까요?', '바꾸기'))) return;
        const d2 = await Assess.doc();
        d2.neis[neisSubject] = d2.neis[neisSubject] || {};
        for (const [sid, text] of Object.entries(parsed)) d2.neis[neisSubject][sid] = { text, done: false };
        await Assess.save(d2);
        nMsg = '✓ ' + n + '명의 문장을 넣었어요.';
        show('neis');
      }

      const packText = () => NeisText.pack(neisSubject, items, withEv);
      const rows = students.map((s) => {
        const ev = NeisText.evidence(items, s);
        const cur = store[s.id] || { text: '', done: false };
        const ta = el('textarea', { class: 'neis-text', rows: 3, placeholder: ev.length ? '"쓰기"를 누르거나, Gem 결과를 붙여 넣거나, 직접 써도 돼요' : '이 과목 결과가 아직 없어요' });
        ta.value = cur.text || '';
        const len = el('span', { class: 'muted small' }, NeisText.count(cur.text));
        ta.addEventListener('input', () => { len.textContent = NeisText.count(ta.value); });
        ta.addEventListener('change', () => saveText(s.id, ta.value, false));
        return el('tr', { class: cur.done ? 'done' : '' },
          el('td', { class: 'muted' }, s.no || ''),
          el('td', { class: 'nowrap' }, el('b', {}, s.name)),
          el('td', { class: 'neis-levels' }, ev.length
            ? ev.map((e) => el('span', { class: 'lv-tag lv-' + ASSESS_LEVELS.indexOf(e.level), title: [e.reason, e.memo].filter(Boolean).join(' / ') }, (e.area || '평가') + ' ' + (e.level || '메모')))
            : el('span', { class: 'muted small' }, '결과 없음')),
          el('td', { class: 'neis-cell' }, ta, el('div', { class: 'neis-foot' }, len,
            el('button', { class: 'btn ghost small', disabled: nBusy || !ev.length, onclick: () => generate([s]) }, cur.text ? '다시 쓰기' : '쓰기'),
            el('button', {
              class: 'btn small' + (cur.done ? '' : ' primary'),
              disabled: !cur.text,
              onclick: async () => { try { await navigator.clipboard.writeText(ta.value); } catch (e) { /* 무시 */ } await saveText(s.id, ta.value, true); show('neis'); },
            }, cur.done ? '✓ 복사함' : '복사'))));
      });
      const empties = withEv.filter((s) => !(store[s.id] && store[s.id].text));
      box.append(
        el('section', { class: 'card' },
          el('div', { class: 'card-head' },
            el('h2', {}, '나이스 도우미 ', el('span', { class: 'muted' }, neisSubject + ' · 복사 ' + doneCount + ' / ' + students.length + '명')),
            el('div', { class: 'head-actions' }, subjSel)),
          el('div', { class: 'neis-ways' },
            el('div', { class: 'neis-way' },
              el('b', {}, '✍️ 프로그램에서 바로 쓰기'),
              el('p', { class: 'small muted' }, guide.text.trim() ? '내 지침(' + guide.text.length.toLocaleString() + '자' + (guide.files.length ? ', 참고 파일 ' + guide.files.length + '개' : '') + ')으로 써요.' : '기본 지침으로 써요. Gem의 지침을 넣으면 Gem과 같은 방식으로 써요.'),
              el('div', { class: 'setting-actions' },
                el('button', { class: 'btn small primary', disabled: nBusy || !empties.length, onclick: () => generate(empties) }, nBusy ? '쓰는 중…' : '빈 칸 모두 쓰기' + (empties.length ? ' (' + empties.length + '명)' : '')),
                el('button', { class: 'btn small', onclick: editGuide }, '내 지침 넣기·고치기'))),
            el('div', { class: 'neis-way' },
              el('b', {}, '💎 제미나이 Gem으로 쓰기'),
              el('p', { class: 'small muted' }, '학생 자료를 복사해 Gem에 붙여 넣고, Gem이 쓴 답을 통째로 붙여 넣으면 학생별로 나눠 줘요.'),
              el('div', { class: 'setting-actions' },
                el('button', { class: 'btn small primary', disabled: !withEv.length, onclick: async () => { try { const pv = await Privacy.get(); await navigator.clipboard.writeText(pv.gemini === 'mask' ? Privacy.masker(students).mask(packText()) : packText()); nMsg = '✓ ' + withEv.length + '명의 자료를 복사했어요. Gem 입력창에 붙여 넣으세요.'; } catch (e) { nMsg = '⚠ 복사하지 못했어요.'; } show('neis'); } }, '① 학생 자료 복사'),
                el('button', { class: 'btn small', onclick: () => window.api.openExternal(guide.gemUrl || 'https://gemini.google.com/gems/view') }, guide.gemDefault ? '② 쌤데스크 Gem 열기 ↗' : '② 내 Gem 열기 ↗'),
                el('button', { class: 'btn small primary', onclick: pasteBack }, '③ 결과 붙여넣기'),
                el('button', { class: 'btn ghost small', disabled: !withEv.length, onclick: () => {
                  const blob = new Blob(['﻿' + packText()], { type: 'text/plain' });
                  const a = el('a', { href: URL.createObjectURL(blob), download: neisSubject + '_생기부자료.txt' });
                  document.body.append(a); a.click(); a.remove();
                } }, '파일로 저장')),
              typeof SetupGuide !== 'undefined' ? SetupGuide.helpBtn('gem', '💎 Gem 처음 만드는 법 (자세한 안내)') : null,
              el('details', { class: 'gem-help', style: 'display:none' }, el('summary', {}, 'Gem 처음 만드는 법'),
                el('ol', { class: 'small' },
                  el('li', {}, 'gemini.google.com → 왼쪽 "Gem 탐색" → [+ 새 Gem]'),
                  el('li', {}, '"지침"에 생기부 작성 규칙을 적어요 (학교·기재요령 기준, 말투, 길이 등). [내 지침 넣기·고치기]의 "기본 지침 불러오기"를 복사해 시작해도 돼요.'),
                  el('li', {}, '"지식"에 기재요령 요약, 예시 문장 파일을 올려요.'),
                  el('li', {}, '지침 끝에 "결과는 학생마다 \'번호. 이름: 문장\' 형식으로 한 줄에 한 명씩"을 넣어 두면 붙여넣기가 정확해요.'),
                  el('li', {}, '저장한 Gem 주소를 [내 지침 넣기·고치기]에 넣으면 ② 버튼으로 바로 열려요.'))))),
          nMsg ? el('p', { class: nMsg.startsWith('⚠') ? 'warn-text' : nMsg.startsWith('✓') ? 'ok-text' : 'muted' }, nMsg) : null,
          el('p', { class: 'muted small' }, '나이스는 한글 1자를 3바이트로 셉니다. 초등 교과학습발달상황은 기재요령상 따로 정한 글자 수 제한이 없지만, 학교 지침이 있으면 그에 맞춰 주세요.'),
          students.length === 0 ? el('div', { class: 'empty' }, '학급 명단에 학생을 먼저 등록해 주세요.')
            : el('table', { class: 'neis-table' }, el('tbody', {}, rows))));
    }

    await show(Assess.tab || 'list');
  },
});
