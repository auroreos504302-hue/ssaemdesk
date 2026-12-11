// 평가 결과 근거자료 (내부 결재·보관용) — A4 가로 PDF로 만들 HTML
'use strict';

const AssessReport = {
  esc: (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  // 근거자료에는 AI 관련 내용을 넣지 않고, 자료는 담임이 직접 확인한 것으로 적음
  TYPE: { sheet: '온라인 평가지(설문)', cw: '온라인 과제(클래스룸)', hw: '숙제 점검 기록', paper: '종이 평가지 채점' },
  SOURCE: '담임 자체 확인',
  // 반영 비율을 정수로: [1, 0.5, 2] → "A 2 : B 1 : C 4"
  ratio(srcs) {
    const ws = srcs.map((x) => Assess.weight(x));
    const k = ws.some((v) => v % 1) ? 2 : 1;
    let n = ws.map((v) => Math.round(v * k));
    const g = n.reduce((a, b) => { while (b) [a, b] = [b, a % b]; return a; });
    n = n.map((v) => v / g);
    return srcs.map((x, i) => AssessReport.esc(x.title) + ' ' + n[i]).join(' : ');
  },
  dt(iso) { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '. ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); },

  card(it, students, cut, idx) {
    const e = AssessReport.esc;
    const w = (src) => Assess.weight(src);
    const used = it.sources.filter((src) => w(src) > 0);
    const scoring = (() => {
      const paper = it.sources.find((src) => src.type === 'paper');
      if (paper) return paper;
      for (const f of it.files.filter((x) => x.text)) { const sc = AssessImport.parseScoring(f.text); if (sc) return sc; }
      return null;
    })();
    const counts = ASSESS_LEVELS.map((l) => students.filter((s) => it.results[s.id] === l).length);
    const filled = counts.reduce((a, b) => a + b, 0);
    const pct = (n) => (filled ? Math.round((n / filled) * 100) + '%' : '-');
    const rows = students.map((s) => {
      const sc = it.scores[s.id] || {};
      const a = Assess.avg(it, s.id);
      const ev = it.memos[s.id] || '';
      return '<tr><td class="c">' + e(s.no) + '</td><td class="nm">' + e(s.name) + '</td>'
        + used.map((src) => { const v = sc[src.id]; const parts = v && v.parts && src.elements ? '<div class="parts">' + src.elements.map((x) => e(v.parts[x.id] ?? '-')).join('+') + '</div>' : ''; return '<td class="c">' + (v ? e(v.got) + (v.max ? '/' + e(v.max) : '') + parts : '-') + '</td>'; }).join('')
        + (used.length ? '<td class="c">' + (a === null ? '-' : Math.round(a) + '점') + '</td><td class="c">' + e(it.auto[s.id] || '-') + '</td>' : '')
        + '<td class="c fin">' + e(it.results[s.id] || '') + '</td>'
        + '<td class="ev">' + e(ev) + '</td></tr>';
    }).join('');
    const lv = it.levels || {};
    return '<section class="card' + (idx ? ' brk' : '') + '">'
      + '<h2>' + e(it.subject) + ' · ' + e(it.area) + '</h2>'
      + '<table class="kv"><tr><th>평가 영역</th><td>' + e(it.domain || '-') + '</td><th>단원</th><td>' + e(it.unit || '-') + '</td><th>평가 시기</th><td>' + e(it.date || it.period || '-') + '</td></tr>'
      + '<tr><th>성취기준</th><td colspan="3">' + e(it.standard || '-') + '</td><th>평가 방법</th><td>' + e(it.method || '-') + '</td></tr></table>'
      + (lv.top || lv.mid || lv.low ? '<h3>성취수준(평가 기준)</h3><table class="kv lv"><tr><th>◎</th><td>' + e(lv.top) + '</td></tr><tr><th>○</th><td>' + e(lv.mid) + '</td></tr><tr><th>△</th><td>' + e(lv.low) + '</td></tr></table>' : '')
      + (scoring ? '<h3>채점 기준</h3><table class="kv"><tr><th>수행 요소</th><td>' + scoring.elements.map((x) => e(x.name) + ' (' + e(x.max) + '점)').join('<br>') + '</td></tr></table>' : '')
      + '<h3>반영 자료</h3>' + (it.sources.length ? '<table class="list"><tr><th>종류</th><th>자료</th><th>인원</th><th>자료 수집 출처</th><th>확인 일시</th></tr>'
        + it.sources.map((src) => '<tr><td>' + e(AssessReport.TYPE[src.type || 'sheet']) + '</td><td>' + e(src.title) + '</td><td class="c">' + e(src.count ?? '-') + '</td><td class="c">' + e(AssessReport.SOURCE) + '</td><td class="c">' + e(AssessReport.dt(src.sync)) + '</td></tr>').join('')
        + '</table>' : '<p class="muted">점수 자료 없음 (담임 관찰에 의한 판정)</p>')
      + (it.files.length ? '<p class="small">붙인 문서: ' + it.files.map((f) => e(f.kind) + ' 「' + e(f.name) + '」').join(', ') + '</p>' : '')
      + '<h3>판정 방법</h3><ul class="small">'
      + (used.length ? '<li>점수 판정: 자료별 득점률(100점 환산)을 ' + (used.length > 1 ? AssessReport.ratio(used) + '의 비율로 반영하여 평균하고, ' : '') + '종합 ' + e(cut.good) + '점 이상 잘함, ' + e(cut.ok) + '점 이상 보통, 그 미만 노력요함으로 판정.</li>' : '')
      + (it.sources.some((src) => w(src) <= 0) ? '<li>참고 자료(점수 반영 안 함): ' + it.sources.filter((src) => w(src) <= 0).map((src) => e(src.title)).join(', ') + '</li>' : '')
      + '<li>최종 결과: 담임이 수집 자료와 평가 기준(성취수준·채점 기준), 수업 중 관찰을 종합하여 확정함.</li></ul>'
      + '<h3>결과 분포</h3><table class="kv dist"><tr>' + ASSESS_LEVELS.map((l, i) => '<th>' + l + '</th><td>' + counts[i] + '명 (' + pct(counts[i]) + ')</td>').join('')
      + '</tr></table>'
      + '<table class="list stu"><thead><tr><td class="tbl-title" colspan="' + (2 + used.length + (used.length ? 2 : 0) + 2) + '">학생별 결과</td></tr><tr><th>번호</th><th>이름</th>'
      + used.map((src) => '<th>' + e(src.title) + '</th>').join('')
      + (used.length ? '<th>종합</th><th>점수 판정</th>' : '') + '<th>최종 결과</th><th>관찰 내용</th></tr></thead><tbody>' + rows + '</tbody></table>'
      + '</section>';
  },

  html({ items, students, cut, meta }) {
    const e = AssessReport.esc;
    const today = new Date();
    const head = '<header><div class="ttl"><h1>' + e(meta.term) + ' ' + e(meta.grade) + ' 평가 결과 근거자료</h1>'
      + '<div class="sub">' + e(meta.scope) + ' · ' + items.length + '개 평가 · 학생 ' + students.length + '명 · 작성일 ' + today.getFullYear() + '. ' + (today.getMonth() + 1) + '. ' + today.getDate() + '.' + (meta.writer ? ' · 작성자 ' + e(meta.writer) : '') + '</div></div>'
      + '</header>';
    const summary = items.length > 1 ? '<section class="card"><h3>평가 목록</h3><table class="list"><tr><th>과목</th><th>평가</th><th>성취기준</th><th>시기</th><th>잘함</th><th>보통</th><th>노력요함</th></tr>'
      + items.map((it) => { const c = ASSESS_LEVELS.map((l) => students.filter((s) => it.results[s.id] === l).length); return '<tr><td>' + e(it.subject) + '</td><td>' + e(it.area) + '</td><td class="small">' + e(AssessImport.code(it.standard) || it.standard) + '</td><td class="c">' + e(it.date || it.period || '') + '</td>' + c.map((n) => '<td class="c">' + n + '</td>').join('')
        + '</tr>'; }).join('') + '</table></section>' : '';
    return '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>'
      + '@page{size:A4 landscape;margin:12mm}body{font-family:"맑은 고딕","Malgun Gothic",sans-serif;font-size:9.5pt;color:#111;margin:0}'
      + 'header{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #222;padding-bottom:6px;margin-bottom:8px}'
      + 'h1{font-size:16pt;margin:0 0 4px}.sub{font-size:9pt;color:#444}h2{font-size:13pt;margin:4px 0 6px;border-left:5px solid #3b6ef5;padding-left:8px}h3{font-size:10.5pt;margin:10px 0 4px}'
      + 'table{border-collapse:collapse;width:100%}th,td{border:1px solid #888;padding:3px 5px;vertical-align:middle}th{background:#eef1f6;font-weight:600;white-space:nowrap}'
      + '.kv th{width:1%;vertical-align:middle;text-align:center}.kv td{vertical-align:middle}'
      + '.c{text-align:center;white-space:nowrap}.nm{white-space:nowrap}.fin{font-weight:700}.small{font-size:8.5pt}.ev{font-size:8.5pt;min-width:220px}.parts{font-size:7.5pt;color:#555}'
      + '.url{font-size:7pt;color:#666;word-break:break-all}.muted{color:#666}ul{margin:2px 0 0 18px;padding:0}'
      + 'td.tbl-title{border:0;font-weight:700;font-size:10.5pt;padding:10px 0 4px}h3{break-after:avoid}.brk{break-before:page}.stu tr{break-inside:avoid}thead{display:table-header-group}'
      + '</style></head><body>' + head + summary + items.map((it, i) => AssessReport.card(it, students, cut, i + (summary ? 1 : 0))).join('')
      + '</body></html>';
  },
};
