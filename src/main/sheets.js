// 구글 시트 읽어 오기 (읽기만): 구글 설문지 퀴즈 응답 시트의 점수를 평가로 가져올 때 씀
'use strict';

const BASE = 'https://sheets.googleapis.com/v4/spreadsheets/';
const ENABLE_URL = 'https://console.cloud.google.com/apis/library/sheets.googleapis.com';

// 시트 주소(또는 ID)에서 ID만 꺼냄
function sheetId(urlOrId) {
  const s = String(urlOrId || '').trim();
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;
  return '';
}

function createSheets({ accessToken, fetch }) {
  async function get(url) {
    const token = await accessToken();
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (res.status === 403 && /has not been used|SERVICE_DISABLED|is disabled/i.test(text)) {
        throw new Error('[API_OFF] 구글 클라우드에서 "Google Sheets API"가 아직 꺼져 있어요. 켠 다음 1~2분 뒤에 다시 해 주세요.');
      }
      if (res.status === 403 && /insufficient|scope|ACCESS_TOKEN_SCOPE/i.test(text)) {
        throw new Error('[NEED_LOGIN] 구글 시트 읽기 권한이 없어요. [시트 연결]을 눌러 로그인하면서 시트 항목을 체크해 주세요.');
      }
      if (res.status === 403) throw new Error('이 시트를 볼 권한이 없어요. 프로그램에 로그인한 구글 계정으로 만든(또는 공유받은) 시트인지 확인해 주세요.');
      if (res.status === 404) throw new Error('시트를 찾을 수 없어요. 주소를 다시 확인해 주세요.');
      throw new Error('구글 시트 요청 실패 (' + res.status + ') ' + text.slice(0, 200));
    }
    return res.json();
  }

  // 첫 번째 탭의 모든 칸을 읽음 → { title, tab, rows: [[...], ...] }
  async function read(urlOrId) {
    const id = sheetId(urlOrId);
    if (!id) throw new Error('구글 시트 주소가 아니에요. 시트를 열고 주소창의 주소를 통째로 복사해 붙여 넣어 주세요.');
    const meta = await get(BASE + id + '?fields=properties.title,sheets.properties.title');
    const tab = ((meta.sheets || [])[0] || {}).properties ? meta.sheets[0].properties.title : 'Sheet1';
    const vals = await get(BASE + id + '/values/' + encodeURIComponent("'" + tab.replace(/'/g, "''") + "'") + '?majorDimension=ROWS');
    return { id, title: (meta.properties && meta.properties.title) || '', tab, rows: vals.values || [] };
  }

  return { read, ENABLE_URL };
}

module.exports = { createSheets, sheetId, ENABLE_URL };
