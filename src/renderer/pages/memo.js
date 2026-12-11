// 업무 메모: 패들렛 보드 (보드 기능은 pages/board.js)
// 계정·비밀번호 같은 내용은 "잠금 카드"로 만들면 마스터 비밀번호로 암호화해서 저장합니다.
'use strict';

registerPage('memo', {
  render(root) {
    return renderPadBoard(root, {
      docName: 'memo',
      lockable: true,
      itemName: '메모',
      titlePlaceholder: '교무실 내선번호',
      sectionPlaceholder: '학년 업무',
      defaults: () => {
        const c1 = { id: uid(), name: '결재·전결 라인' };
        const c2 = { id: uid(), name: '연락처' };
        const c3 = { id: uid(), name: '계정 정보' };
        const c4 = { id: uid(), name: '기타' };
        return {
          title: '업무 메모',
          columns: [c1, c2, c3, c4],
          posts: [
            { id: uid(), col: c1.id, title: '예시) 출장 결재', body: '담임 → 교감 → 교장\n(1일 이내는 교감 전결)', color: '노랑', updatedAt: new Date().toISOString() },
            { id: uid(), col: c2.id, title: '예시) 행정실', body: '내선 201', color: '파랑', updatedAt: new Date().toISOString() },
          ],
          lock: null,
        };
      },
    });
  },
});
