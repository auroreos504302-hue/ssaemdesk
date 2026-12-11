// 수업자료: 패들렛 보드 (보드 기능은 pages/board.js)
// 과목별 섹션에 단원 계획·수업 자료·자주 쓰는 사이트를 붙여 두고, 중요한 건 맨 위에 고정합니다.
'use strict';

registerPage('plans', {
  async render(root) {
    // 예전 이름(연간계획)으로 만든 보드는 제목만 새 이름으로
    const old = await DB.peek('plans');
    if (old && old.title === '연간계획') { old.title = '수업자료'; await DB.set('plans', old); }
    return renderPadBoard(root, {
      docName: 'plans',
      withLinks: true,
      itemName: '게시물',
      titlePlaceholder: '1단원 수업 자료',
      sectionPlaceholder: '과목 또는 월 (예: 국어, 3월)',
      hint: '과목별로 계획·수업 사이트를 붙여 두세요 · 📌로 맨 위에 고정 · 섹션 오른쪽 끝, 카드 오른쪽 아래를 끌면 크기가 바뀌어요',
      defaults: () => {
        const now = new Date().toISOString();
        const cols = ['국어', '수학', '사회', '과학', '영어', '창체·기타'].map((name) => ({ id: uid(), name }));
        return {
          title: '수업자료',
          columns: cols,
          posts: [
            { id: uid(), col: cols[5].id, pinned: true, title: '예시) 올해 중점 계획', body: '1학기: 독서 습관 만들기\n2학기: 프로젝트 수업', color: '노랑', updatedAt: now },
            { id: uid(), col: cols[0].id, title: '예시) 국어 수업 사이트', body: '', color: '흰색', links: [{ name: '에듀넷', url: 'https://www.edunet.net' }, { name: '유튜브', url: 'https://www.youtube.com' }], updatedAt: now },
          ],
        };
      },
    });
  },
});
