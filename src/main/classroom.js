// 구글 클래스룸 읽어 오기 (읽기만 함 — 클래스룸 쪽 데이터는 바꾸지 않음)
// - 내가 선생님인 수업 목록, 학생 명단, 과제 목록, 학생별 제출 상태·점수
'use strict';

const BASE = 'https://classroom.googleapis.com/v1';
const ENABLE_URL = 'https://console.cloud.google.com/apis/library/classroom.googleapis.com';

function createClassroom({ accessToken, fetch }) {
  async function get(path, params = {}) {
    const token = await accessToken();
    const url = BASE + path + (Object.keys(params).length ? '?' + new URLSearchParams(params) : '');
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (res.status === 403 && /has not been used|SERVICE_DISABLED|is disabled/i.test(text)) {
        throw new Error('[API_OFF] 구글 클라우드에서 "Google Classroom API"가 아직 꺼져 있어요. 켠 다음 1~2분 뒤에 다시 해 주세요.');
      }
      if (res.status === 403 && /insufficient|scope|ACCESS_TOKEN_SCOPE/i.test(text)) {
        throw new Error('[NEED_LOGIN] 클래스룸 권한이 없어요. "클래스룸 연결"을 다시 눌러 로그인하면서 클래스룸 항목을 모두 체크해 주세요.');
      }
      if (res.status === 403) throw new Error('클래스룸에 접근할 수 없어요. 이 수업의 선생님 계정이 맞는지 확인해 주세요. (' + text.slice(0, 120) + ')');
      if (res.status === 404) throw new Error('클래스룸에서 찾을 수 없어요. 수업이나 과제가 지워졌을 수 있어요.');
      throw new Error('클래스룸 요청 실패 (' + res.status + ') ' + text.slice(0, 200));
    }
    return res.json();
  }

  // 여러 쪽으로 나뉜 목록을 모두 모음
  async function all(path, key, params = {}) {
    const out = [];
    let pageToken = '';
    do {
      const page = await get(path, { pageSize: '100', ...params, ...(pageToken ? { pageToken } : {}) });
      out.push(...(page[key] || []));
      pageToken = page.nextPageToken || '';
    } while (pageToken);
    return out;
  }

  const dateKey = (d) => (d && d.year ? d.year + '-' + String(d.month).padStart(2, '0') + '-' + String(d.day).padStart(2, '0') : '');

  async function courses() {
    const list = await all('/courses', 'courses', { teacherId: 'me', courseStates: 'ACTIVE' });
    return list.map((c) => ({ id: c.id, name: c.name, section: c.section || '', link: c.alternateLink || '' }));
  }

  async function students(courseId) {
    const list = await all('/courses/' + encodeURIComponent(courseId) + '/students', 'students');
    return list.map((s) => {
      const n = (s.profile && s.profile.name) || {};
      return { userId: s.userId, name: n.fullName || '', given: n.givenName || '', family: n.familyName || '' };
    });
  }

  async function courseWork(courseId) {
    const list = await all('/courses/' + encodeURIComponent(courseId) + '/courseWork', 'courseWork', { courseWorkStates: 'PUBLISHED' });
    return list.map((w) => ({
      id: w.id,
      title: w.title || '(제목 없음)',
      created: String(w.creationTime || '').slice(0, 10),
      due: dateKey(w.dueDate),
      maxPoints: w.maxPoints || 0,
      type: w.workType || '',
      isQuiz: !!(w.materials || []).some((m) => m.form),
      link: w.alternateLink || '',
    }));
  }

  // 과제 하나의 학생별 제출 상태·점수
  async function submissions(courseId, courseWorkId) {
    const list = await all('/courses/' + encodeURIComponent(courseId) + '/courseWork/' + encodeURIComponent(courseWorkId) + '/studentSubmissions', 'studentSubmissions');
    return list.map((s) => ({
      userId: s.userId,
      state: s.state || '',
      turnedIn: s.state === 'TURNED_IN' || s.state === 'RETURNED',
      late: !!s.late,
      grade: typeof s.assignedGrade === 'number' ? s.assignedGrade : typeof s.draftGrade === 'number' ? s.draftGrade : null,
      graded: typeof s.assignedGrade === 'number' ? 'assigned' : typeof s.draftGrade === 'number' ? 'draft' : '',
    }));
  }

  return { courses, students, courseWork, submissions, ENABLE_URL };
}

module.exports = { createClassroom, ENABLE_URL };
