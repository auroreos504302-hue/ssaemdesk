// 사진 가져오기: ① 휴대폰에서 와이파이로 바로 보내기(QR) ② 구글 포토에서 골라 받기
'use strict';

const PhotoSession = { received: [] }; // 이번에 켠 동안 받은 파일 (화면을 옮겨도 유지)

registerPage('photos', {
  async render(root) {
    const api = window.api;
    const wrap = el('div', { class: 'photos2' });
    root.append(wrap);
    if (!api) {
      wrap.append(el('section', { class: 'card' }, el('h2', {}, menuLabel('photos')), el('p', { class: 'muted' }, '미리보기 모드에서는 쓸 수 없어요.')));
      return;
    }
    let info = await api.photos.info();
    let phoneMsg = '';
    let driveMsg = '';

    const phoneBox = el('section', { class: 'card photo-way' });
    const driveBox = el('section', { class: 'card photo-way' });
    const recvBox = el('section', { class: 'card photo-recv' });
    wrap.append(el('div', { class: 'photo-ways' }, phoneBox, driveBox), recvBox);

    function drawPhone() {
      const st = info.phone;
      phoneBox.replaceChildren(
        el('div', { class: 'card-head' }, el('h2', {}, '📱 휴대폰에서 바로 보내기'), st ? el('span', { class: 'live' }, '● 받는 중') : null),
        el('p', { class: 'muted small' }, '휴대폰과 이 PC가 같은 와이파이에 연결되어 있으면, QR코드를 찍어 사진을 바로 보낼 수 있어요. 인터넷·구글을 거치지 않아 빠르고, 앱을 깔 필요도 없어요.'),
        !st
          ? el('div', { class: 'center' }, el('button', { class: 'btn primary big', onclick: async () => {
            try { info.phone = await api.photos.phoneStart(); phoneMsg = ''; } catch (e) { phoneMsg = '⚠ ' + cleanError(e); }
            drawPhone();
          } }, 'QR코드 켜기'))
          : el('div', { class: 'qr-area' },
            st.qr ? el('img', { class: 'qr', src: st.qr, alt: 'QR코드' }) : el('div', { class: 'warn-text' }, '이 PC가 네트워크에 연결되어 있지 않아요.'),
            el('ol', { class: 'qr-steps' },
              el('li', {}, '휴대폰 카메라로 QR코드를 찍어요'),
              el('li', {}, '열린 페이지에서 "사진·동영상 고르기"'),
              el('li', {}, '고른 사진이 바로 PC 저장 폴더로 들어와요')),
            el('div', { class: 'qr-url' }, el('span', { class: 'muted small' }, '주소: '), el('code', {}, st.urls[0] || '-')),
            st.urls.length > 1 ? el('div', { class: 'muted small' }, '안 열리면 다른 주소: ' + st.urls.slice(1).join(', ')) : null,
            el('button', { class: 'btn small', onclick: async () => { info.phone = await api.photos.phoneStop(); drawPhone(); } }, 'QR코드 끄기')),
        phoneMsg ? el('p', { class: phoneMsg.startsWith('⚠') ? 'warn-text' : 'ok-text' }, phoneMsg) : null,
        el('details', { class: 'photo-help2' },
          el('summary', {}, '페이지가 안 열릴 때'),
          el('ul', {},
            el('li', {}, '휴대폰이 학교 와이파이(PC와 같은 공유기)에 연결되어 있는지 확인해요. 데이터(LTE·5G)로는 안 돼요.'),
            el('li', {}, '처음 켤 때 Windows가 "방화벽에서 이 앱의 일부 기능을 차단했습니다" 창을 띄우면 "허용"을 눌러 주세요.'),
            el('li', {}, '학교 와이파이가 기기끼리의 연결을 막아 두었으면 안 될 수 있어요. 그때는 오른쪽 "구글 포토에서 고르기"를 쓰세요.'))),
      );
    }

    // 구글 포토: stage = idle | picking | downloading
    let gp = { stage: 'idle', n: 0, total: 0 };
    let gpErr = '';
    function drawDrive() {
      const head = el('div', { class: 'card-head' }, el('h2', {}, '🖼️ 구글 포토에서 고르기'));
      const desc = el('p', { class: 'muted small' }, '휴대폰에서 구글 포토로 자동 백업된 사진을 PC에서 골라 원본 그대로 한 번에 받아요. 와이파이가 막힌 곳에서도 되고, 며칠 전 사진도 가져올 수 있어요.');
      let body;
      if (!info.loggedIn) {
        body = el('div', { class: 'center' }, el('p', { class: 'muted' }, '먼저 설정에서 구글 로그인을 해 주세요.'), el('button', { class: 'btn', onclick: () => go('settings') }, '설정으로 가기'));
      } else if (!info.photosReady) {
        body = el('div', { class: 'gp-need' },
          typeof SetupGuide !== 'undefined' ? SetupGuide.helpBtn('photos') : null,
          el('p', {}, '구글 포토를 쓰려면 ', el('b', {}, '한 번만'), ' 준비가 필요해요.'),
          el('ol', {},
            el('li', {}, '구글 클라우드에서 사진 고르기 기능을 켜요. 버튼을 누르고 파란 ', el('b', {}, '[사용]'), '을 누르면 끝이에요.', el('br'),
              el('button', { class: 'btn ghost small gp-link', onclick: () => api.openExternal(info.enableUrl) }, 'Photos Picker API 켜기 ↗')),
            el('li', {}, '아래 버튼으로 구글 로그인을 다시 해요. 권한 화면에서 ', el('b', {}, '"구글 포토…"'), ' 항목에 체크가 되어 있어야 해요.', el('br'),
              el('button', {
                class: 'btn primary small',
                onclick: async (ev) => {
                  ev.target.disabled = true; ev.target.textContent = '브라우저에서 로그인해 주세요…';
                  try { await api.google.login(); info = await api.photos.info(); gpErr = info.photosReady ? '' : '⚠ 구글 포토 권한이 체크되지 않았어요. 다시 로그인하면서 체크해 주세요.'; } catch (e) { gpErr = '⚠ ' + cleanError(e); }
                  drawDrive();
                },
              }, '구글 다시 로그인'))));
      } else if (gp.stage === 'picking') {
        body = el('div', { class: 'gp-wait' },
          el('div', { class: 'spinner' }),
          el('p', {}, el('b', {}, '인터넷 브라우저에 구글 포토가 열렸어요.')),
          el('ol', { class: 'qr-steps' },
            el('li', {}, '가져올 사진을 눌러 체크해요 (여러 장 가능)'),
            el('li', {}, '오른쪽 위 ', el('b', {}, '[완료]'), '를 눌러요'),
            el('li', {}, '이 화면으로 돌아오면 자동으로 받아져요')),
          el('p', { class: 'muted small' }, '구글 포토 화면이 다른 계정으로 열리면, 오른쪽 위 프로필에서 이 프로그램에 로그인한 계정(' + (info.email || '설정의 계정') + ')으로 바꿔 주세요.'),
          el('div', { class: 'setting-actions center' },
            el('button', { class: 'btn small', onclick: () => api.photos.reopenPick() }, '구글 포토 다시 열기'),
            el('button', { class: 'btn ghost small', onclick: () => api.photos.cancelPick() }, '그만두기')));
      } else if (gp.stage === 'downloading') {
        const pct = gp.total ? Math.round((gp.n / gp.total) * 100) : 0;
        body = el('div', { class: 'gp-wait' },
          el('p', {}, el('b', {}, '사진 받는 중… ' + gp.n + ' / ' + gp.total)),
          el('div', { class: 'gp-bar' }, el('div', { style: 'width:' + pct + '%' })));
      } else {
        const apiOff = gpErr.includes('[API_OFF]');
        const needLogin = gpErr.includes('[NEED_LOGIN]');
        body = el('div', { class: 'center' },
          el('button', {
            class: 'btn primary big',
            onclick: async () => {
              gpErr = ''; driveMsg = ''; gp = { stage: 'picking' }; drawDrive();
              try {
                const r = await api.photos.pickPhotos();
                if (!r.cancelled) {
                  r.done.slice().reverse().forEach((f) => PhotoSession.received.unshift({ ...f, from: '구글 포토' }));
                  driveMsg = r.done.length + '장을 저장했어요.' + (r.failed.length ? ' (' + r.failed.length + '장은 받지 못했어요. 동영상은 구글 포토에서 처리가 끝난 뒤에 받을 수 있어요)' : '');
                  drawRecv();
                }
              } catch (e) { gpErr = cleanError(e); }
              gp = { stage: 'idle' };
              drawDrive();
            },
          }, '구글 포토에서 사진 고르기'),
          gpErr ? el('p', { class: 'warn-text' }, '⚠ ' + gpErr.replace(/\[(API_OFF|NEED_LOGIN)\]\s*/, '')) : null,
          apiOff ? el('button', { class: 'btn ghost small gp-link', onclick: () => api.openExternal(info.enableUrl) }, 'Photos Picker API 켜기 ↗') : null,
          needLogin ? el('button', { class: 'btn small', onclick: async () => { try { await api.google.login(); info = await api.photos.info(); gpErr = ''; } catch (e) { gpErr = cleanError(e); } drawDrive(); } }, '구글 다시 로그인') : null);
      }
      driveBox.replaceChildren(head, desc, body,
        gpErr && !info.photosReady ? el('p', { class: 'warn-text' }, gpErr) : null,
        driveMsg ? el('p', { class: driveMsg.startsWith('⚠') ? 'warn-text' : 'ok-text' }, driveMsg) : null);
    }
    if (api.photos.onPickStatus && !PhotoSession.statusHooked) {
      PhotoSession.statusHooked = true;
      api.photos.onPickStatus((st) => { if (PhotoSession.onPick) PhotoSession.onPick(st); });
    }
    PhotoSession.onPick = (st) => { if (gp.stage !== 'idle' || st.stage === 'picking') { gp = st; if (driveBox.isConnected) drawDrive(); } };

    function drawRecv() {
      const list = PhotoSession.received;
      recvBox.replaceChildren(
        el('div', { class: 'card-head' },
          el('h2', {}, '받은 사진 ', el('span', { class: 'muted' }, list.length ? list.length + '장 (이번에 켠 뒤)' : '')),
          el('div', { class: 'head-actions' },
            el('span', { class: 'muted small' }, '저장 폴더'),
            el('code', {}, info.saveDir),
            el('button', { class: 'btn ghost small', onclick: async () => { info.saveDir = await api.photos.chooseDir(); drawRecv(); } }, '바꾸기'),
            el('button', { class: 'btn small', onclick: () => api.photos.openDir() }, '폴더 열기'))),
        list.length === 0
          ? el('div', { class: 'empty' }, '아직 받은 사진이 없어요.')
          : el('ul', { class: 'recv-list' }, list.slice(0, 200).map((f) => el('li', {},
            el('span', { class: 'recv-from' }, f.from || '휴대폰'),
            el('span', { class: 'recv-name' }, f.name),
            el('span', { class: 'muted small' }, f.size ? (f.size / 1024 / 1024).toFixed(1) + 'MB' : '')))),
      );
    }

    drawPhone();
    drawDrive();
    drawRecv();
    PhotoSession.redraw = () => { if (recvBox.isConnected) drawRecv(); };
  },
});

if (window.api && window.api.photos && window.api.photos.onReceived) {
  window.api.photos.onReceived((f) => {
    PhotoSession.received.unshift({ ...f, from: '휴대폰' });
    if (PhotoSession.redraw) PhotoSession.redraw();
  });
}
