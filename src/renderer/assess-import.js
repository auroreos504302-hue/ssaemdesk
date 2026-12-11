// 학교 평가 계획·수행평가 기준안(.hwpx) 읽기
// - 평가 계획: 과목별 표(평가 영역·단원·성취기준·평가요소·방법·성취수준 ◎○△·시기) → 평가 영역 카드
// - 기준안: 한 파일에 전 과목 "OO과 수행평가 기준안"이 이어져 있음 → 과목·영역별로 잘라 맞는 카드에 붙임
'use strict';

const AssessImport = {
  // 성취기준 코드 [6국05-01] → 과목
  CODE_SUBJECT: { 국: '국어', 도: '도덕', 사: '사회', 수: '수학', 과: '과학', 실: '실과', 체: '체육', 음: '음악', 미: '미술', 영: '영어', 바: '바른 생활', 슬: '슬기로운 생활', 즐: '즐거운 생활' },
  CODE_RE: /\[\s*\d\s*([가-힣])\s*\d{2}\s*-\s*\d{2}\s*\]/,
  code(s) { const m = String(s || '').match(/\[\s*(\d)\s*([가-힣])\s*(\d{2})\s*-\s*(\d{2})\s*\]/); return m ? '[' + m[1] + m[2] + m[3] + '-' + m[4] + ']' : ''; },
  subjectOfCode(s) { const m = String(s || '').match(AssessImport.CODE_RE); return m ? AssessImport.CODE_SUBJECT[m[1]] || '' : ''; },
  norm: (s) => String(s || '').replace(/[\s·･・.,()]/g, '').toLowerCase(),
  // 끊긴 줄 잇기: "1." + "깊이 있게 감상" + "해요" → "1. 깊이 있게 감상해요"
  joinBroken(parts) {
    let out = '';
    for (const p of parts) out += !out ? p : /[.:)]$/.test(out) ? ' ' + p : p;
    return out.trim();
  },
  HEADER: /^(평가\s*영역|영역|단원명?|성취\s*기준|평가\s*요소|\(내용\)|평가\s*방법|성취\s*수준|시기|수업.?평가\s*방법\s*및|평가의\s*주안점|성취기준별\s*성취수준.*|[가-하]\.\s*\S+|\d+\.\s*교과학습.*|교과학습\s*발달\s*상황.*|.*수행평가\s*운영\s*계획|.*초등학교)$/,
  // 띄어쓰기·줄바꿈이 달라도 머리글로 알아보기 (PDF는 좁은 칸에서 글자가 붙거나 나뉨)
  HEADER2: /^(평가영역|영역|단원명?|성취기준|평가요소(\(내용\))?|\(내용\)|평가방법|성취수준|시기|수업.?평가방법및(평가의주안점)?|평가의주안점|수업.?평가|방법및|성취기준별성취수준.*)+$/,
  isHeader(l) { return AssessImport.HEADER.test(l) || AssessImport.HEADER2.test(String(l).replace(/\s/g, '')); },
  // 평가 방법 정리: "서·, 논술형평가" "동료평가실기평가" → "서·논술형 평가" "동료평가, 실기평가"
  METHOD_WORDS: ['서·논술형 평가', '서술형 평가', '논술형 평가', '관찰평가', '자기평가', '동료평가', '실기평가', '구술평가', '지필평가', '실험평가', '실습평가', '면접평가', '토의평가', '토론평가', '발표평가', '포트폴리오', '프로젝트', '보고서평가', '체크리스트'],
  normMethods(list) {
    const raw = list.join('');
    const flat = raw.replace(/[\s,･·・]/g, '');
    if (!flat) return list.join(', ');
    const words = AssessImport.METHOD_WORDS.map((w) => [w, w.replace(/[\s·]/g, '')]).sort((a, b) => b[1].length - a[1].length);
    const out = [];
    let rest = flat;
    while (rest) {
      const hit = words.find(([, k]) => rest.startsWith(k));
      if (!hit) return list.join(', '); // 모르는 방법이 섞여 있으면 원래대로
      out.push(raw.includes('･') && hit[0].includes('·') ? hit[0].replace('·', '･') : hit[0]);
      rest = rest.slice(hit[1].length);
    }
    return out.join(', ');
  },
  METHOD_RE: /평가$|^자기\s*평가$|^동료\s*평가$|관찰|구술|실기|서.?논술|실험|프로젝트|포트폴리오|토의|토론/,

  // ===== 평가 계획 =====
  parsePlan(text) {
    const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const items = [];
    let blockStart = 0; // 이번 영역 줄이 시작하는 곳 (앞 영역의 △ 설명 다음)
    for (let i = 0; i < lines.length; i++) {
      if (/창의적\s*체험활동/.test(lines[i]) && /계획|평가/.test(lines[i])) break;
      if (!AssessImport.CODE_RE.test(lines[i])) continue;
      const ci = i; // 성취기준 줄
      const subject = AssessImport.subjectOfCode(lines[ci]);
      // 앞쪽: 평가 영역 + 단원 (표 머리글은 건너뜀)
      const pre = lines.slice(blockStart, ci).filter((l) => !AssessImport.isHeader(l));
      const domain = pre[0] || '';
      const unit = AssessImport.joinBroken(pre.slice(1));
      // 뒤쪽: 평가요소, 방법…, ◎ 설명, (시기), ○ 설명, △ 설명
      let j = ci + 1;
      const isSym = (l) => /^[◎○△]$/.test(l);
      const isMonth = (l) => /^\d{1,2}\s*월$/.test(l);
      const element = lines[j] && !isSym(lines[j]) ? lines[j++] : '';
      const methods = [];
      while (j < lines.length && !isSym(lines[j]) && methods.length < 4) methods.push(lines[j++]);
      const lv = { top: '', mid: '', low: '' };
      let period = '';
      for (let k = 0; k < 3 && j < lines.length && isSym(lines[j]); k++) {
        const sym = lines[j++];
        const parts = [];
        while (j < lines.length && !isSym(lines[j]) && !isMonth(lines[j]) && !AssessImport.CODE_RE.test(lines[j]) && parts.length < 3) {
          parts.push(lines[j++]);
          if (/[.다]$/.test(parts[parts.length - 1])) break;
        }
        const desc = parts.join(' ');
        if (sym === '◎') lv.top = desc; else if (sym === '○') lv.mid = desc; else lv.low = desc;
        if (j < lines.length && isMonth(lines[j])) period = lines[j++].replace(/\s/g, '');
      }
      blockStart = j;
      i = j - 1;
      items.push({ subject: subject || '기타', domain, unit, standard: lines[ci], code: AssessImport.code(lines[ci]), element, method: AssessImport.normMethods(methods), period, levels: lv });
    }
    return items.filter((x) => x.element || x.standard);
  },

  // ===== 수행평가 기준안 (전 과목이 한 파일) =====
  splitRubric(text) {
    const lines = String(text || '').split('\n');
    const starts = [];
    lines.forEach((l, i) => { if (/^\s*(\S{1,6}?)과?\s*수행\s*평가\s*기준안\s*$/.test(l)) starts.push(i); });
    return starts.map((s, n) => {
      const body = lines.slice(s, starts[n + 1] === undefined ? lines.length : starts[n + 1]);
      const head = body[0].trim();
      let subject = (head.match(/^(\S+?)과?\s*수행/) || [])[1] || '';
      if (subject.endsWith('과') && subject.length > 2) subject = subject.slice(0, -1);
      const after = (label) => { const k = body.findIndex((l) => new RegExp('^\\s*' + label + '\\s*$').test(l)); return k >= 0 ? (body[k + 1] || '').trim() : ''; };
      const codeLine = body.find((l) => AssessImport.CODE_RE.test(l)) || '';
      const unitIdx = body.findIndex((l) => /단원\s*$/.test(l.trim()));
      return {
        subject: AssessImport.CODE_SUBJECT[(codeLine.match(AssessImport.CODE_RE) || [])[1]] || subject,
        code: AssessImport.code(codeLine),
        element: after('평가\\s*내용'),
        unit: unitIdx >= 0 ? (body[unitIdx + 1] || '').trim() : '',
        title: after('평가\\s*내용') || head,
        text: body.join('\n').trim(),
      };
    });
  },

  // 기준안 조각 ↔ 카드 짝짓기: 같은 과목에서 성취기준 코드 → 평가 내용(평가요소) → 단원 순서로
  // (학교 문서는 복사해 고치다 평가 내용이 안 바뀐 경우가 많아서 코드를 먼저 믿음)
  matchRubric(sections, cards) {
    const used = new Set();
    const n = AssessImport.norm;
    const out = sections.map((sec) => ({ sec, cardId: '', how: '' }));
    const pass = (how, test) => {
      for (const m of out) {
        if (m.cardId) continue;
        const hit = cards.find((c) => !used.has(c.id) && c.subject === m.sec.subject && test(c, m.sec));
        if (hit) { m.cardId = hit.id; m.how = how; used.add(hit.id); }
      }
    };
    pass('성취기준 코드', (c, sec) => sec.code && AssessImport.code(c.standard) === sec.code && (!sec.element || n(c.area) === n(sec.element) || true));
    pass('평가 내용', (c, sec) => sec.element && (n(c.area) === n(sec.element) || n(c.element || '') === n(sec.element)));
    pass('단원', (c, sec) => sec.unit && n(c.unit || '').slice(0, 8) === n(sec.unit).slice(0, 8));
    for (const m of out) {
      const c = cards.find((x) => x.id === m.cardId);
      if (!c) continue;
      const notes = [];
      const pc = AssessImport.code(c.standard);
      if (m.sec.code && pc && pc !== m.sec.code) notes.push('성취기준 코드가 달라요 (계획서 ' + pc + ', 기준안 ' + m.sec.code + ')');
      if (m.sec.element && n(m.sec.element) !== n(c.area)) notes.push('기준안의 평가 내용이 "' + m.sec.element + '"(으)로 적혀 있어요');
      m.notes = notes;
    }
    return out;
  },

  // 기준안의 채점기준 → { elements: [{ name, max }], bands: { top, mid } }  (종이 평가 점수 입력용)
  parseScoring(text) {
    const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const start = lines.findIndex((l) => /척도별\s*수행\s*특성/.test(l));
    if (start < 0) return null;
    const SCALE = /^\(?\s*(\d+)(?:\s*[-~]\s*(\d+))?\s*\)?\s*점$/;
    const elements = [];
    let pending = [];
    let expectDesc = false;
    let j = start + 1;
    for (; j < lines.length; j++) {
      const l = lines[j];
      if (/^(항목\s*기준|채점\s*기준)$/.test(l)) break;
      const m = l.match(SCALE);
      if (m) {
        const hi = Math.max(Number(m[1]), Number(m[2] || 0));
        if (pending.length) { elements.push({ name: pending.join(' ').replace(/\s+/g, ' '), max: hi }); pending = []; }
        else if (elements.length) elements[elements.length - 1].max = Math.max(elements[elements.length - 1].max, hi);
        expectDesc = true;
        continue;
      }
      if (expectDesc) { expectDesc = false; continue; }
      pending.push(l);
    }
    // 채점 기준 점수 구간: ◎ 5~6점 / ○ 3~4점 / △ 3점 미만
    let bands = null;
    const k = lines.findIndex((l, n) => n >= j && /^채점\s*기준$/.test(l));
    if (k >= 0) {
      const nums = (sym) => { const i = lines.findIndex((l, n) => n > k && n < k + 10 && l === sym); return i >= 0 ? (lines[i + 1].match(/\d+(?:\.\d+)?/g) || []).map(Number) : []; };
      const top = nums('◎');
      const mid = nums('○');
      if (top.length && mid.length) bands = { top: Math.min(...top), mid: Math.min(...mid) };
    }
    // 같은 이름이 여러 번이면 번호 붙이기 (예: 서술･논술 ①②③)
    const count = {};
    elements.forEach((e) => { count[e.name] = (count[e.name] || 0) + 1; });
    const seen = {};
    elements.forEach((e) => { if (count[e.name] > 1) { seen[e.name] = (seen[e.name] || 0) + 1; e.name += ' ' + '①②③④⑤⑥'[seen[e.name] - 1]; } });
    return elements.length ? { elements, bands } : null;
  },
  // 종이 평가 총점 → 결과 (기준안 점수 구간)
  bandLevel(total, bands) {
    if (!bands) return '';
    return total >= bands.top ? '잘함' : total >= bands.mid ? '보통' : '노력요함';
  },

  // 제미나이로 계획 읽기 (위 규칙으로 못 읽는 다른 양식일 때)
  // pdfBase64: 글자를 못 읽는 PDF(스캔본 등)는 파일을 그대로 제미나이에 보냄
  async parsePlanAI(text, pdfBase64) {
    const ask = '학교 교과 평가 계획 문서에서 평가 영역을 모두 뽑아 줘. 창의적 체험활동은 빼. 성취수준 ◎/○/△(또는 상/중/하, 잘함/보통/노력요함)의 설명을 levels.top/mid/low에 넣어.';
    const parts = pdfBase64
      ? [{ text: ask + ' 문서는 첨부한 PDF야.' }, { inline_data: { mime_type: 'application/pdf', data: pdfBase64 } }]
      : [{ text: ask + ' 문서:\n' + String(text).slice(0, 60000) }];
    const res = await AI.generate({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
          subject: { type: 'STRING' }, domain: { type: 'STRING' }, unit: { type: 'STRING' }, standard: { type: 'STRING' }, element: { type: 'STRING' }, method: { type: 'STRING' }, period: { type: 'STRING' },
          levels: { type: 'OBJECT', properties: { top: { type: 'STRING' }, mid: { type: 'STRING' }, low: { type: 'STRING' } } },
        }, required: ['subject', 'element'] } },
      },
    });
    const txt = (((res.candidates || [])[0] || {}).content || { parts: [] }).parts.map((p) => p.text || '').join('');
    return JSON.parse(txt).map((x) => ({ ...x, code: AssessImport.code(x.standard), levels: x.levels || {} }));
  },
};
