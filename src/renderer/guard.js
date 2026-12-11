// 오류 표시: 프로그램 화면에서 오류가 나면 빈 화면 대신 아래쪽에 오류 내용을 보여 줍니다.
// (다른 파일보다 먼저 불러와서, 다른 파일에 문제가 있어도 동작합니다)
'use strict';

(function () {
  function show(message, source) {
    let box = document.getElementById('error-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'error-box';
      box.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:99;background:#fff4f4;border:1px solid #f0b4b4;'
        + 'color:#8a1f1f;border-radius:10px;padding:12px 14px;font:13px/1.5 "Malgun Gothic",sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.12);'
        + 'max-height:40vh;overflow:auto;white-space:pre-wrap;';
      const close = document.createElement('button');
      close.textContent = '닫기';
      close.style.cssText = 'float:right;margin-left:10px;border:1px solid #e3a3a3;background:#fff;border-radius:6px;padding:2px 10px;cursor:pointer;';
      close.onclick = () => box.remove();
      const title = document.createElement('b');
      title.textContent = '프로그램 오류가 났어요. 이 상자를 캡처해서 보내 주시면 고칠 수 있어요.';
      box.append(close, title, document.createElement('br'));
      (document.body || document.documentElement).append(box);
    }
    const line = document.createElement('div');
    line.textContent = '• ' + message + (source ? '\n  (' + source + ')' : '');
    box.append(line);
  }

  window.addEventListener('error', (e) => {
    const where = e.filename ? e.filename.split('/').slice(-2).join('/') + ':' + e.lineno : '';
    show(String(e.message || e.error), where);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    show(String((r && (r.stack || r.message)) || r).split('\n').slice(0, 3).join('\n'), '');
  });
})();
