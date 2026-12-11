// 💬 문의·건의를 받을 곳 (쌤데스크를 나눠 주는 사람이 한 번 정함)
// 구글 설문지의 "미리 채워진 링크"를 parseFormLink()에 넣으면 formId와 entries를 알 수 있어요.
// formId가 비어 있으면 [보내기] 대신 메일 쓰기로 안내해요.
module.exports = {
  formId: '1FAIpQLScCfcH365KhA8WGKQk4phHSPSdz46NLATMQ1iS1M7Zo_a85Ow',            // https://docs.google.com/forms/d/e/(여기)/viewform 의 가운데 부분
  entries: {             // 질문마다 entry.숫자
    kind: '669142937',            // 종류 (문의 / 건의 / 오류 신고 / 칭찬)
    text: '1218880048',            // 내용
    contact: '1630772864',         // 답장 받을 연락처 (선택)
    info: '1562286253',            // 버전·환경 (자동)
  },
  email: 'auroreos@naver.com', // 설문지가 안 될 때 메일로
};
