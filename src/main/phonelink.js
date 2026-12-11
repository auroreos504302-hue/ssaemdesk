// 와이파이로 휴대폰 사진 받기: PC에 잠깐 작은 웹페이지를 열고, 휴대폰으로 QR을 찍어 사진을 보냅니다.
// - 같은 와이파이(공유기)에 연결된 휴대폰만 들어올 수 있고, QR에 담긴 비밀 주소를 아는 사람만 보낼 수 있어요.
// - 받은 사진은 바로 PC의 저장 폴더에 저장됩니다. 구글이나 인터넷을 거치지 않아요.
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('./vendor/qrcode/index.js');
const QRErrorCorrectLevel = require('./vendor/qrcode/QRErrorCorrectLevel.js');

const MAX_FILE = 1024 * 1024 * 1024; // 한 파일 최대 1GB (동영상 고려)
const AUTO_OFF_MS = 60 * 60 * 1000; // 1시간 동안 아무것도 안 오면 자동으로 닫음

// PC의 내부 네트워크 주소들 (공유기에서 받은 주소를 먼저)
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      const virtual = /vEthernet|VirtualBox|VMware|WSL|Hyper-V|docker|vbox|Loopback|Bluetooth/i.test(name);
      const privateNet = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      out.push({ address: a.address, name, score: (privateNet ? 2 : 0) + (virtual ? -3 : 0) + (/192\.168\./.test(a.address) ? 1 : 0) });
    }
  }
  return out.sort((x, y) => y.score - x.score).map((x) => x.address);
}

// 글자 → QR코드 SVG 그림
function qrSvg(text) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.M);
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const q = 4; // 바깥 여백
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.modules[r][c]) d += 'M' + (c + q) + ' ' + (r + q) + 'h1v1h-1z';
  const size = n + q * 2;
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}

function uniquePath(dir, name) {
  const safe = String(name || 'photo.jpg').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(-120) || 'photo.jpg';
  const ext = path.extname(safe);
  const base = safe.slice(0, safe.length - ext.length);
  let p = path.join(dir, safe);
  for (let n = 1; fs.existsSync(p); n++) p = path.join(dir, base + ' (' + n + ')' + ext);
  return p;
}

// 휴대폰에서 보이는 업로드 페이지
function phonePage(token) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PC로 사진 보내기</title>
<style>
body{font-family:-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;margin:0;padding:24px 18px;background:#f4f5f7;color:#1f2329}
h1{font-size:21px;margin:0 0 6px}p{color:#6b7280;margin:0 0 18px;line-height:1.5}
label.pick{display:block;background:#3b6ef5;color:#fff;text-align:center;padding:18px;border-radius:14px;font-size:18px;font-weight:600}
input{display:none}.list{margin-top:18px;display:flex;flex-direction:column;gap:8px}
.item{background:#fff;border-radius:10px;padding:10px 12px;font-size:14px;display:flex;justify-content:space-between;gap:10px}
.item span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ok{color:#1d7a55;font-weight:600}.err{color:#c23b3b;font-weight:600}.sum{margin-top:14px;font-weight:600}
</style></head><body>
<h1>📷 PC로 사진 보내기</h1>
<p>사진을 고르면 바로 쌤데스크가 켜진 PC로 저장돼요. 여러 장을 한꺼번에 골라도 돼요.</p>
<label class="pick">사진·동영상 고르기<input id="f" type="file" accept="image/*,video/*" multiple></label>
<div class="list" id="list"></div><div class="sum" id="sum"></div>
<script>
const f=document.getElementById('f'),list=document.getElementById('list'),sum=document.getElementById('sum');
let ok=0,fail=0;
f.addEventListener('change',async()=>{
  const files=[...f.files];f.value='';
  for(const file of files){
    const row=document.createElement('div');row.className='item';
    const a=document.createElement('span');a.textContent=file.name;
    const b=document.createElement('span');b.textContent='보내는 중…';
    row.append(a,b);list.prepend(row);
    try{
      const r=await fetch('/p/${token}/upload?name='+encodeURIComponent(file.name),{method:'POST',body:file});
      if(!r.ok)throw new Error(await r.text());
      b.textContent='✓ 저장됨';b.className='ok';ok++;
    }catch(e){b.textContent='✗ 실패';b.className='err';fail++;}
    sum.textContent='보낸 사진 '+ok+'장'+(fail?' · 실패 '+fail+'장':'');
  }
});
</script></body></html>`;
}

function createPhoneLink({ getSaveDir, onReceived }) {
  let server = null;
  let state = null; // { token, port, urls, qr }
  let timer = null;

  function bump() {
    clearTimeout(timer);
    timer = setTimeout(stop, AUTO_OFF_MS);
  }

  async function start() {
    if (state) { bump(); return state; }
    const token = crypto.randomBytes(9).toString('base64url');
    server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      const parts = u.pathname.split('/').filter(Boolean); // ['p', token, 'upload']
      if (parts[0] !== 'p' || parts[1] !== token) { res.writeHead(404); res.end('not found'); return; }
      bump();
      if (req.method === 'GET' && parts.length === 2) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(phonePage(token));
        return;
      }
      if (req.method === 'POST' && parts[2] === 'upload') {
        const name = u.searchParams.get('name') || 'photo.jpg';
        const dir = getSaveDir();
        try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* 아래에서 오류 */ }
        const target = uniquePath(dir, name);
        const tmp = target + '.part';
        const out = fs.createWriteStream(tmp);
        let size = 0;
        let failed = false;
        const fail = (code, msg) => {
          if (failed) return;
          failed = true;
          out.destroy();
          fs.rm(tmp, () => {});
          res.writeHead(code); res.end(msg);
        };
        req.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_FILE) { fail(413, 'too large'); req.destroy(); }
        });
        req.pipe(out);
        out.on('error', () => fail(500, 'save failed'));
        out.on('finish', () => {
          if (failed) return;
          fs.rename(tmp, target, (err) => {
            if (err) { fail(500, 'save failed'); return; }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
            onReceived({ name: path.basename(target), path: target, size });
          });
        });
        return;
      }
      res.writeHead(405); res.end();
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '0.0.0.0', resolve);
    });
    const port = server.address().port;
    const addrs = lanAddresses();
    const urls = addrs.map((a) => 'http://' + a + ':' + port + '/p/' + token);
    state = { port, urls, qr: urls.length ? 'data:image/svg+xml;base64,' + Buffer.from(qrSvg(urls[0])).toString('base64') : null };
    bump();
    return state;
  }

  function stop() {
    clearTimeout(timer);
    if (server) server.close();
    server = null;
    state = null;
    return null;
  }

  return { start, stop, status: () => state };
}

module.exports = { createPhoneLink, qrSvg, lanAddresses };
