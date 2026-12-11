// 사이트 로고(파비콘) 가져오기: 브라우저 즐겨찾기처럼 사이트 주소만으로 로고를 찾아 옵니다.
// 1) 사이트가 알려 주는 큰 아이콘(apple-touch-icon, icon) → 2) 구글 아이콘 서비스 → 3) /favicon.ico
const TIMEOUT = 6000;

function withTimeout(promise) {
  return Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT))]);
}

async function asDataUrl(fetch, url) {
  const res = await withTimeout(fetch(url, { redirect: 'follow' }));
  if (!res.ok) return null;
  let type = (res.headers.get('content-type') || '').split(';')[0].trim();
  const buf = Buffer.from(await res.arrayBuffer());
  if (!type.startsWith('image/')) {
    if (/\.ico(\?|$)/i.test(url) && buf.length) type = 'image/x-icon';
    else return null;
  }
  if (buf.length < 80 || buf.length > 400000) return null;
  return 'data:' + type + ';base64,' + buf.toString('base64');
}

// 페이지 HTML에서 <link rel="apple-touch-icon"> / <link rel="icon"> 찾기 (큰 것 먼저)
function iconLinksFromHtml(html, base) {
  const out = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (tag.match(/\brel\s*=\s*["']?([^"'>]+)/i) || [])[1] || '';
    const href = (tag.match(/\bhref\s*=\s*["']?([^"'\s>]+)/i) || [])[1];
    if (!href || !/icon/i.test(rel) || /mask-icon/i.test(rel)) continue;
    const size = Number(((tag.match(/\bsizes\s*=\s*["']?(\d+)/i) || [])[1]) || (/apple/i.test(rel) ? 180 : 32));
    if (/\.svg(\?|$)/i.test(href)) continue; // svg는 건너뜀 (작은 화면에서 깨지는 경우가 있음)
    try { out.push({ url: new URL(href, base).href, size }); } catch (e) { /* 잘못된 주소 */ }
  }
  return out.sort((a, b) => b.size - a.size).map((x) => x.url);
}

async function fetchFavicon(pageUrl, fetch) {
  let u;
  try { u = new URL(/^https?:\/\//.test(pageUrl) ? pageUrl : 'https://' + pageUrl); } catch (e) { return null; }
  const candidates = [];
  try {
    const res = await withTimeout(fetch(u.origin + '/', { redirect: 'follow' }));
    if (res.ok) {
      const html = (await res.text()).slice(0, 200000);
      candidates.push(...iconLinksFromHtml(html, res.url || u.origin + '/'));
    }
  } catch (e) { /* 사이트가 느리거나 막혀 있으면 다음 방법 */ }
  candidates.push('https://www.google.com/s2/favicons?domain=' + encodeURIComponent(u.hostname) + '&sz=128');
  candidates.push(u.origin + '/apple-touch-icon.png');
  candidates.push(u.origin + '/favicon.ico');
  for (const c of [...new Set(candidates)]) {
    try {
      const data = await asDataUrl(fetch, c);
      if (data) return data;
    } catch (e) { /* 다음 후보 */ }
  }
  return null;
}

module.exports = { fetchFavicon, iconLinksFromHtml };
