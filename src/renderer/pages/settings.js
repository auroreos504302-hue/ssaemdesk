// 설정: 구글 드라이브 연동, 윈도우 시작 시 자동 실행, 데이터 위치, 버전
'use strict';

registerPage('settings', {
  async render(root) {
    const api = window.api;
    // 화면은 바로 보여 주고, 칸마다 확인이 끝나는 대로 채움 (구글·업데이트 확인을 기다리지 않음)
    const loading = (title) => [el('h2', {}, title), el('div', { class: 'muted small card-loading' }, '불러오는 중…')];
    const driveBox = el('section', { class: 'card settings' }, ...loading('구글 드라이브'));
    const generalBox = el('section', { class: 'card settings' }, ...loading('일반'));
    const later = (make, holder) => {
      Promise.resolve().then(make).then((card) => { if (card) holder.replaceWith(card); else holder.remove(); })
        .catch((e) => holder.replaceChildren(el('div', { class: 'warn-text small' }, '⚠ ' + cleanError(e))));
    };
    const slot = (title) => el('section', { class: 'card settings' }, ...loading(title));
    root.append(el('div', { class: 'settings-wrap' }, driveBox, generalBox));

    // ---------- 구글 드라이브 ----------
    let busy = false;
    let message = '';

    async function act(fn, doneMsg) {
      if (busy) return;
      busy = true;
      message = '';
      await drawDrive();
      try {
        await fn();
        message = doneMsg || '';
      } catch (e) {
        message = '⚠ ' + cleanError(e);
      }
      busy = false;
      await drawDrive();
    }

    function fmtTime(iso) {
      if (!iso) return '아직 없음';
      const d = new Date(iso);
      return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }

    async function drawDrive() {
      if (!api) {
        driveBox.replaceChildren(el('h2', {}, '구글 드라이브'), el('p', { class: 'muted' }, '미리보기 모드에서는 쓸 수 없어요.'));
        return;
      }
      const s = await api.google.status();
      const rows = [el('h2', {}, '구글 드라이브 연동')];

      if (!s.clientSet) {
        // 1단계: 구글 클라우드에서 받은 클라이언트 정보 입력
        const id = el('input', { placeholder: '1234-abcd.apps.googleusercontent.com' });
        const secret = el('input', { type: 'password', placeholder: 'GOCSPX-…' });
        rows.push(
          el('p', { class: 'muted' }, '처음 한 번만 필요해요. 구글 클라우드에서 받은 "연결 열쇠"(클라이언트 ID·보안 비밀번호)를 붙여 넣어 주세요. 받는 방법은 [자세한 안내]에서 차례로 알려 드려요.'),
          typeof SetupGuide !== 'undefined' ? SetupGuide.helpBtn('project', '❓ 열쇠 받는 방법 (자세한 안내)') : null,
          el('label', { class: 'field' }, el('span', {}, '클라이언트 ID'), id),
          el('label', { class: 'field' }, el('span', {}, '클라이언트 보안 비밀번호'), secret),
          el('div', { class: 'setting-actions' },
            el('button', {
              class: 'btn primary',
              onclick: () => {
                if (!id.value.trim() || !secret.value.trim()) { message = '⚠ 두 칸을 모두 입력해 주세요.'; drawDrive(); return; }
                act(() => api.google.setClient(id.value, secret.value), '저장했어요. 이제 구글 로그인을 눌러 주세요.');
              },
            }, '저장')),
        );
      } else if (!s.loggedIn) {
        // 2단계: 로그인
        rows.push(
          s.needRelogin ? el('p', { class: 'warn-text' }, '로그인이 만료되었어요. 다시 로그인해 주세요. 데이터는 이 PC에 그대로 있어요.') : null,
          el('p', { class: 'muted' }, '버튼을 누르면 인터넷 브라우저에 구글 로그인 창이 열려요. 로그인하고 허용을 누른 뒤 이 프로그램으로 돌아오세요.'),
          el('div', { class: 'setting-actions' },
            el('button', { class: 'btn primary', disabled: busy, onclick: () => act(() => api.google.login(), '연결되었어요. 드라이브와 동기화했어요.') },
              busy ? '브라우저에서 로그인 기다리는 중…' : '구글 로그인'),
            el('button', { class: 'btn ghost', onclick: () => act(() => api.google.setClient('', ''), '클라이언트 정보를 지웠어요.') }, '클라이언트 정보 다시 입력')),
        );
      } else {
        // 3단계: 연결됨
        rows.push(
          el('div', { class: 'setting-row' }, el('span', {}, '계정'), el('b', {}, s.email || '(이메일 확인 중)')),
          el('div', { class: 'setting-row' }, el('span', {}, '드라이브 폴더'), el('code', {}, '내 드라이브 / 쌤데스크')),
          el('div', { class: 'setting-row' }, el('span', {}, '마지막 동기화'),
            el('span', {}, busy || s.syncing ? '동기화 중…' : fmtTime(s.lastSync)),
            s.lastError ? el('span', { class: 'warn-text small' }, '⚠ ' + s.lastError) : null),
          el('div', { class: 'setting-actions' },
            el('button', { class: 'btn primary', disabled: busy, onclick: () => act(() => api.google.syncNow(), '동기화했어요.') }, '지금 동기화'),
            el('button', { class: 'btn', onclick: () => act(() => api.google.logout(), '로그아웃했어요. 데이터는 이 PC와 드라이브에 그대로 있어요.') }, '로그아웃')),
        );
        rows.push(el('p', { class: 'muted small' }, s.privateLocalOnly ? '학생 명단·누가기록·평가 결과는 이 PC에만 저장돼요 (학생 개인정보에서 바꿀 수 있어요).' : '학생 명단·누가기록·평가 결과도 드라이브에 올라가요 (학생 개인정보에서 바꿀 수 있어요).'));
      }
      if (message) rows.push(el('p', { class: message.startsWith('⚠') ? 'warn-text' : 'ok-text' }, message));

      // 구글 포토 연결 안내
      const openUrl = (u) => (api ? api.openExternal(u) : window.open(u));
      if (s.loggedIn) rows.push(
        el('div', { class: 'picker-help' },
          el('b', {}, '🖼️ 구글 포토 연결 ' + (s.photosReady ? '(✓ 준비됨)' : '(아직 안 함)')),
          el('p', { class: 'small' }, s.photosReady ? '사진 가져오기 → "구글 포토에서 고르기"를 쓸 수 있어요.' : '사진 가져오기 → "구글 포토에서 고르기"를 쓰려면 처음 한 번만 아래 두 가지를 해 주세요.'),
          s.photosReady ? null : el('ol', { class: 'small' },
            el('li', {}, '구글 클라우드에서 ', el('b', {}, 'Photos Picker API'), '를 켜요 (파란 [사용] 버튼 한 번). ',
              el('button', { class: 'btn ghost small gp-link', onclick: () => openUrl('https://console.cloud.google.com/apis/library/photospicker.googleapis.com') }, '켜기 화면 열기 ↗')),
            el('li', {}, '구글 로그인을 다시 해요. 권한 화면에서 "구글 포토" 항목에 체크되어 있어야 해요. ',
              el('button', { class: 'btn small', disabled: busy, onclick: () => act(() => api.google.login(), '다시 로그인했어요.') }, '다시 로그인')))));
      driveBox.replaceChildren(...rows.filter(Boolean));
    }

    // ---------- 일반 ----------
    async function drawGeneral() {
      const auto = el('input', { type: 'checkbox' });
      auto.checked = api ? await api.getAutoStart() : false;
      auto.disabled = !api;
      const status = el('span', { class: 'muted small' });
      auto.addEventListener('change', async () => {
        const now = await api.setAutoStart(auto.checked);
        auto.checked = now;
        status.textContent = now ? '다음 윈도우 시작부터 자동으로 켜져요.' : '자동 실행을 껐어요.';
      });
      // 창 닫기(X) 동작·트레이
      const wp = api && api.windowPrefs ? await api.windowPrefs.get() : null;
      const closeOpt = (val, label) => {
        const r = el('input', { type: 'radio', name: 'close-action' });
        r.checked = wp && (wp.closeAction === val || (val === 'tray' && wp.closeAction === 'ask'));
        r.addEventListener('change', async () => { await api.windowPrefs.set({ closeAction: val }); drawGeneral(); });
        return el('label', { class: 'close-opt' }, r, ' ', label);
      };
      const hidden = el('input', { type: 'checkbox' });
      hidden.checked = !!(wp && wp.startHidden);
      hidden.disabled = !auto.checked;
      hidden.addEventListener('change', async () => { await api.windowPrefs.set({ startHidden: hidden.checked }); });
      auto.addEventListener('change', () => { hidden.disabled = !auto.checked; const row = hidden.closest('.setting-sub'); if (row) row.classList.toggle('dim', !auto.checked); });
      generalBox.replaceChildren(
        el('h2', {}, '일반'),
        el('label', { class: 'setting-row' }, auto, el('span', {}, '윈도우 시작 시 자동 실행'), status),
        wp ? el('label', { class: 'setting-row setting-sub' + (auto.checked ? '' : ' dim') }, hidden, el('span', {}, '이때 창을 띄우지 않고 트레이(시계 옆)에 숨긴 채로 켜기')) : null,
        wp ? el('div', { class: 'setting-row' }, el('span', {}, '창 닫기(X)를 누르면'),
          el('div', { class: 'close-opts' }, closeOpt('tray', '트레이로 숨기기 (계속 켜 둠)'), closeOpt('quit', '완전히 종료')),
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn small', onclick: () => api.windowPrefs.hide() }, '지금 트레이로 숨기기')) : null,
        wp ? el('p', { class: 'muted small setting-note' }, '트레이로 숨기면 시계 옆 쌤데스크 아이콘을 눌러 다시 열어요. 완전히 끄려면 아이콘을 오른쪽 클릭 → "완전히 종료". 숨겨져 있어도 드라이브 동기화와 업데이트는 계속돼요.') : null,
        ...(typeof UIFont !== 'undefined' ? UIFont.settingsRows(drawGeneral) : []),
        el('div', { class: 'setting-row' }, el('span', {}, 'PC 안의 데이터 위치'),
          el('code', {}, api ? await api.dataFolder() : '(미리보기 모드: 브라우저 저장소)')),

        el('div', { class: 'setting-row' }, el('span', {}, '처음 안내'), el('button', { class: 'btn small', onclick: () => Onboarding.open() }, '처음 안내 다시 보기')),
      );
    }

    // ---------- 왼쪽 메뉴 순서·숨기기 ----------
    const menuBox = el('section', { class: 'card settings' }, ...loading('왼쪽 메뉴'));
    root.querySelector('.settings-wrap').insertBefore(menuBox, generalBox);

    function nameInput(m) {
      const inp = el('input', { class: 'menu-name-input', maxlength: 10, placeholder: m.label, title: '원래 이름: ' + m.label });
      inp.value = (menuPrefs.labels && menuPrefs.labels[m.id]) || '';
      const commit = async () => {
        const v = inp.value.trim();
        const labels = { ...(menuPrefs.labels || {}) };
        if (!v || v === m.label) delete labels[m.id]; else labels[m.id] = v;
        if (JSON.stringify(labels) === JSON.stringify(menuPrefs.labels || {})) return;
        menuPrefs.labels = labels;
        await saveMenuPrefs();
      };
      inp.addEventListener('change', commit);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = (menuPrefs.labels || {})[m.id] || ''; inp.blur(); } });
      return el('span', { class: 'menu-order-label' }, inp);
    }

    function drawMenu() {
      const list = orderedMenu();
      menuBox.replaceChildren(
        el('div', { class: 'card-head' },
          el('h2', {}, '왼쪽 메뉴'),
          el('button', { class: 'btn ghost small', onclick: async () => { menuPrefs = { order: [], hidden: [], labels: {} }; await saveMenuPrefs(); drawMenu(); } }, '처음 상태로')),
        el('p', { class: 'muted small' }, '이름 칸을 눌러 메뉴 이름을 바꿀 수 있어요(비우면 원래 이름). 왼쪽 메뉴를 끌어서 바로 순서를 바꿀 수도 있고, 아직 안 쓰는 메뉴는 숨길 수 있어요.'),
        el('ul', { class: 'menu-order' }, list.map((m, i) => {
          const show = el('input', { type: 'checkbox', title: '메뉴에 보이기' });
          show.checked = !menuPrefs.hidden.includes(m.id);
          show.disabled = m.id === 'home';
          show.addEventListener('change', async () => {
            menuPrefs.hidden = show.checked ? menuPrefs.hidden.filter((x) => x !== m.id) : [...menuPrefs.hidden, m.id];
            await saveMenuPrefs();
            drawMenu();
          });
          const move = async (dir) => {
            const ids = list.map((x) => x.id);
            const j = i + dir;
            if (j < 0 || j >= ids.length) return;
            [ids[i], ids[j]] = [ids[j], ids[i]];
            menuPrefs.order = ids;
            await saveMenuPrefs();
            drawMenu();
          };
          return el('li', { class: show.checked ? '' : 'hidden-menu' },
            el('span', { class: 'menu-order-icon' }, m.icon),
            nameInput(m),
            el('label', { class: 'small muted menu-show' }, show, ' 보이기'),
            el('button', { class: 'icon-btn', title: '위로', disabled: i === 0, onclick: () => move(-1) }, '▲'),
            el('button', { class: 'icon-btn', title: '아래로', disabled: i === list.length - 1, onclick: () => move(1) }, '▼'));
        })),
      );
    }

    // ---------- 제미나이 (누가기록 정리·학사일정 읽기) ----------
    const aiBox = el('section', { class: 'card settings' }, ...loading('제미나이'));
    root.querySelector('.settings-wrap').insertBefore(aiBox, menuBox);
    let aiMsg = '';

    async function drawAI() {
      if (!api || !api.gemini) {
        aiBox.replaceChildren(el('h2', {}, '제미나이'), el('p', { class: 'muted' }, '미리보기 모드에서는 쓸 수 없어요.'));
        return;
      }
      const st = await api.gemini.status();
      const key = el('input', { type: 'password', placeholder: st.hasKey ? '저장된 키 ' + st.keyHint + ' (바꿀 때만 입력)' : 'AIza…' });
      aiBox.replaceChildren(
        el('h2', {}, '제미나이'),
        el('p', { class: 'muted small' }, '누가기록 정리, 학사일정 파일 읽기, 평가 결과 추천, 나이스 문장 쓰기에 써요. Google AI Studio에서 무료 API 키를 받아 넣어 주세요.'),
        el('div', { class: 'setting-actions' },
          el('button', { class: 'btn', onclick: () => api.openExternal('https://aistudio.google.com/apikey') }, 'API 키 받으러 가기 (Google AI Studio)'),
          typeof SetupGuide !== 'undefined' ? SetupGuide.helpBtn('gemini') : null),
        el('label', { class: 'field' }, el('span', {}, 'API 키' + (st.hasKey ? ' — 저장됨 ' + st.keyHint : '')), key),
        el('div', { class: 'setting-actions' },
          el('button', {
            class: 'btn primary',
            onclick: async () => {
              const k = key.value.trim();
              if (!k && !st.hasKey) { aiMsg = '⚠ API 키를 입력해 주세요.'; drawAI(); return; }
              await api.gemini.setKey(k || null, ''); // 모델은 항상 기본값(최신 Flash)
              aiMsg = '저장했어요.';
              drawAI();
            },
          }, '저장'),
          st.hasKey ? el('button', { class: 'btn', onclick: async () => {
            aiMsg = '연결 확인 중…';
            drawAI();
            try {
              await api.gemini.generate({ contents: [{ role: 'user', parts: [{ text: '"연결됨"이라고만 답해 줘.' }] }] });
              aiMsg = '제미나이와 연결되었어요.';
            } catch (e) { aiMsg = '⚠ ' + cleanError(e); }
            drawAI();
          } }, '연결 확인') : null,
          st.hasKey ? el('button', { class: 'btn ghost', onclick: async () => { await api.gemini.setKey('', ''); aiMsg = 'API 키를 지웠어요.'; drawAI(); } }, '키 지우기') : null),
        aiMsg ? el('p', { class: aiMsg.startsWith('⚠') ? 'warn-text' : 'ok-text' }, aiMsg) : null,
        el('p', { class: 'muted small' }, '무료 키로 보낸 대화 내용은 구글이 서비스 개선에 쓸 수 있어요. 키는 이 PC에만 암호화해서 저장돼요.'),
      );
    }

    // ---------- 🔒 학생 개인정보 ----------
    const pvBox = el('section', { class: 'card settings' }, ...loading('🔒 학생 개인정보'));
    root.querySelector('.settings-wrap').insertBefore(pvBox, aiBox);
    let pvMsg = '';
    async function drawPrivacy() {
      const p = await Privacy.get();
      const gs = api && api.google ? await api.google.status() : {};
      const local = gs.privateLocalOnly !== false;
      const opt = (val, title, desc) => {
        const r = el('input', { type: 'radio', name: 'pv-local-set' });
        r.checked = local === val;
        r.addEventListener('change', async () => {
          try { await api.google.setPrivateLocalOnly(val); pvMsg = '✓ 저장했어요.'; } catch (e) { pvMsg = '⚠ ' + cleanError(e); }
          drawPrivacy(); drawDrive();
        });
        return el('label', { class: 'pv-mode' + (local === val ? ' on' : '') }, r, el('div', {}, el('b', {}, title), el('div', { class: 'muted small' }, desc)));
      };
      pvBox.replaceChildren(
        el('h2', {}, '🔒 학생 개인정보'),
        el('p', { class: 'muted small' }, '학교·교육청 지침에 맞게 골라 주세요.'),
        el('h4', { class: 'pv-q' }, '학생 명단·누가기록·평가 결과 저장 위치'),
        el('div', { class: 'pv-modes' },
          opt(true, '이 PC에만', '구글 드라이브에 올리지 않아요. 다른 PC에서는 학생 자료가 보이지 않아요.'),
          opt(false, '내 구글 드라이브에도', '학교 PC와 집 PC에서 똑같이 볼 수 있어요.')),
        el('h4', { class: 'pv-q' }, '제미나이(AI)에 학생 이름 보내기'),
        AI.modePicker(p.gemini, async (k) => { await Privacy.set({ gemini: k }); pvMsg = '✓ 저장했어요.'; drawPrivacy(); }),
        p.gemini === 'mask' ? el('p', { class: 'muted small' }, '성까지 쓴 이름(김하늘)과 "하늘이"처럼 부르는 이름을 가려요. 별명이나 성을 뺀 다른 표현은 가려지지 않으니, AI에 보내는 글에는 별명을 쓰지 않는 게 좋아요.') : null,
        pvMsg ? el('p', { class: pvMsg.startsWith('⚠') ? 'warn-text' : 'ok-text' }, pvMsg) : null);
    }

    // ---------- 🧭 연결 도우미 (맨 위) ----------
    const wrap = root.querySelector('.settings-wrap');
    if (typeof SetupGuide !== 'undefined') { const h = slot('🧭 연결 도우미'); wrap.insertBefore(h, wrap.firstChild); later(() => SetupGuide.settingsCard(), h); }
    // ---------- 🔄 쌤데스크 버전·업데이트 (맨 위) ----------
    { const h = slot('쌤데스크'); wrap.insertBefore(h, wrap.firstChild); later(() => Updates.card(), h); }

    // ---------- 구글 클래스룸 ----------
    if (typeof CR !== 'undefined') { const h = slot('구글 클래스룸'); wrap.insertBefore(h, driveBox.nextSibling); later(() => CR.settingsCard(), h); }

    // ---------- 새 학년도 ----------
    if (typeof NewYear !== 'undefined') { const h = slot('새 학년도'); wrap.insertBefore(h, generalBox); later(() => NewYear.settingsCard(), h); }

    // 기다리지 않고 각자 채움
    const quiet = (f) => { try { Promise.resolve(f()).catch(() => {}); } catch (e) { /* 무시 */ } };
    quiet(drawAI);
    quiet(drawPrivacy);
    quiet(drawMenu);
    quiet(drawDrive);
    quiet(drawGeneral);
  },
});
