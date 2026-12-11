// 트레이(작업 표시줄 오른쪽 시계 옆) 아이콘과 "창 닫기(X)" 동작
// config.closeAction: 'ask'(처음, 한 번 물어봄) | 'tray'(숨기기) | 'quit'(완전히 종료)
// config.startHidden: 윈도우 시작 때 자동 실행되면 창 없이 트레이에 숨긴 채로 켜기
'use strict';

function createTrayManager({ app, Tray, Menu, nativeImage, dialog, iconPath, getWin, config, saveConfig }) {
  let tray = null;
  let quitting = false;
  let toldHidden = false;

  const show = () => {
    const win = getWin();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  const quit = () => { quitting = true; app.quit(); };

  function ensureTray() {
    if (tray) return tray;
    let img = nativeImage.createFromPath(iconPath);
    if (img && !img.isEmpty()) img = img.resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip('쌤데스크');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '쌤데스크 열기', click: show },
      { type: 'separator' },
      { label: '완전히 종료', click: quit },
    ]));
    tray.on('click', show);
    tray.on('double-click', show);
    return tray;
  }

  function hideToTray() {
    const win = getWin();
    if (!win) return;
    ensureTray();
    win.hide();
    if (!toldHidden && tray.displayBalloon) {
      toldHidden = true;
      try { tray.displayBalloon({ title: '쌤데스크는 계속 켜져 있어요', content: '시계 옆 쌤데스크 아이콘을 누르면 다시 열려요. 완전히 끄려면 아이콘을 오른쪽 클릭 → "완전히 종료".', iconType: 'info' }); } catch (e) { /* 알림 없이 */ }
    }
  }

  // X를 눌렀을 때 (닫기 막고 숨길지 결정). true를 돌려주면 닫기를 막음
  function onClose() {
    if (quitting) return false;
    let action = config.closeAction || 'ask';
    if (action === 'ask') {
      const win = getWin();
      const r = dialog.showMessageBoxSync(win, {
        type: 'question',
        title: '쌤데스크',
        message: '창을 닫으면 어떻게 할까요?',
        detail: '트레이로 숨기면 시계 옆 아이콘으로 바로 다시 열 수 있고, 드라이브 동기화와 업데이트도 계속돼요.\n나중에 설정 → 일반에서 바꿀 수 있어요.',
        buttons: ['트레이로 숨기기', '완전히 종료', '취소'],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      });
      if (r === 2) return true;
      action = r === 0 ? 'tray' : 'quit';
      config.closeAction = action;
      saveConfig();
    }
    if (action === 'tray') { hideToTray(); return true; }
    quitting = true;
    return false;
  }

  function attach(win) {
    win.on('close', (e) => { if (onClose()) e.preventDefault(); });
    // 윈도우 끄기·로그아웃 때는 바로 끔
    win.on('session-end', () => { quitting = true; });
    app.on('before-quit', () => { quitting = true; });
    if (config.closeAction === 'tray' || config.startHidden) ensureTray();
  }

  // 윈도우 시작 때 자동 실행으로 켜진 것인지 (--hidden)
  const startedHidden = (argv) => !!config.startHidden && argv.includes('--hidden');

  function prefs() { return { closeAction: config.closeAction || 'ask', startHidden: !!config.startHidden }; }
  function setPrefs(p) {
    if (p.closeAction && ['ask', 'tray', 'quit'].includes(p.closeAction)) config.closeAction = p.closeAction;
    if (typeof p.startHidden === 'boolean') config.startHidden = p.startHidden;
    saveConfig();
    if (config.closeAction === 'tray' || config.startHidden) ensureTray();
    else if (tray) { tray.destroy(); tray = null; }
    return prefs();
  }

  return { attach, show, hideToTray, onClose, startedHidden, prefs, setPrefs, ensureTray, isQuitting: () => quitting };
}

module.exports = { createTrayManager };
