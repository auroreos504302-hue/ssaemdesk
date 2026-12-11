// 내장되지 않은 해의 공휴일을 구글 "대한민국의 휴일" 공개 달력(iCal)에서 받아 옵니다.
// 받은 결과는 PC에 저장해 두고 30일마다 새로 받습니다. 기념일(어버이날 등)은 빼고 공휴일만 씁니다.
const fs = require('fs');

const ICS_URL = 'https://calendar.google.com/calendar/ical/ko.south_korea%23holiday%40group.v.calendar.google.com/public/basic.ics';
const REFRESH_MS = 30 * 24 * 3600 * 1000;

// iCal 글자 → [{ start, end, summary, description }]
function parseIcs(text) {
  const lines = text.replace(/\r\n[ \t]/g, '').split(/\r?\n/); // 접힌 줄 펴기
  const out = [];
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') cur = {};
    else if (line === 'END:VEVENT') { if (cur && cur.start) out.push(cur); cur = null; }
    else if (cur) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const key = line.slice(0, i).split(';')[0];
      const val = line.slice(i + 1).replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';');
      if (key === 'DTSTART') cur.start = val.slice(0, 8);
      if (key === 'DTEND') cur.end = val.slice(0, 8);
      if (key === 'SUMMARY') cur.summary = val;
      if (key === 'DESCRIPTION') cur.description = val;
    }
  }
  return out;
}

const iso = (ymd) => ymd.slice(0, 4) + '-' + ymd.slice(4, 6) + '-' + ymd.slice(6, 8);

// 공휴일만 날짜별로: { 'YYYY-MM-DD': '이름' }
function holidaysFromIcs(text) {
  const map = {};
  for (const ev of parseIcs(text)) {
    // 설명 첫 줄이 "공휴일"/"Public holiday"면 쉬는 날, "기념일"/"Observance"면 건너뜀
    const first = String(ev.description || '').split('\n')[0].trim();
    if (/기념일|Observance/i.test(first)) continue;
    const start = new Date(iso(ev.start) + 'T00:00:00Z');
    const end = ev.end ? new Date(iso(ev.end) + 'T00:00:00Z') : new Date(start.getTime() + 86400000);
    for (let d = start; d < end; d = new Date(d.getTime() + 86400000)) {
      map[d.toISOString().slice(0, 10)] = ev.summary || '공휴일';
    }
  }
  return map;
}

function createHolidays({ cachePath, fetch }) {
  let cache = { fetchedAt: 0, days: {} };
  try { cache = JSON.parse(fs.readFileSync(cachePath, 'utf8')); } catch (e) { /* 처음 */ }

  async function refresh() {
    const res = await fetch(ICS_URL);
    if (!res.ok) throw new Error('공휴일 달력을 받지 못했어요 (' + res.status + ')');
    cache = { fetchedAt: Date.now(), days: holidaysFromIcs(await res.text()) };
    fs.writeFileSync(cachePath, JSON.stringify(cache), 'utf8');
  }

  async function get(year) {
    const has = Object.keys(cache.days).some((k) => k.startsWith(year + '-'));
    if (!has || Date.now() - cache.fetchedAt > REFRESH_MS) {
      try { await refresh(); } catch (e) { /* 인터넷이 안 되면 저장해 둔 것 사용 */ }
    }
    const out = {};
    for (const [k, v] of Object.entries(cache.days)) if (k.startsWith(year + '-')) out[k] = v;
    return out;
  }

  return { get };
}

module.exports = { createHolidays, holidaysFromIcs, parseIcs };
