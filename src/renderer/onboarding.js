// 처음 실행 안내: 이 PC에서 처음 켰을 때 한 번 (설정에서 다시 볼 수 있음)
// 1) 환영 → 2) 학생 정보 지키기(저장 위치·AI) → 3) 구글 드라이브 연결 → 4) 제미나이 키 → 5) 마무리
'use strict';

const Onboarding = (() => {
  const STEPS = ['환영', '학생 정보', '구글 드라이브', '제미나이', '준비 완료'];
  let step = 0;
  let agreed = false;
  let autoStart = true;
  let gStatus = null;
  let gMsg = '';
  let gBusy = false;
  let aiStatus = null;
  let aiMsg = '';
  let aiBusy = false;
  let root = null;
  let pvLocal = true;      // 학생 명단·누가기록·평가 결과를 이 PC에만
  let pvGemini = 'mask';   // 제미나이에 이름: mask | names | off

  const api = () => window.api;

  async function refresh() {
    if (api() && api().google) gStatus = await api().google.status();
    if (api() && api().gemini) aiStatus = await api().gemini.status();
  }

  function close(finished) {
    if (root) root.remove();
    root = null;
    document.removeEventListener('keydown', onKey);
    if (finished && api()) {
      api().setOnboarded(true);
      if (api().setAutoStart) api().setAutoStart(autoStart);
    }
    if (typeof refreshCurrentPage === 'function') refreshCurrentPage();
  }
  function onKey(e) { if (e.key === 'Escape' && step > 0) close(true); }

  // ---------- 단계별 내용 ----------
  function stepWelcome() {
    const cb = el('input', { type: 'checkbox' });
    cb.checked = agreed;
    cb.addEventListener('change', () => { agreed = cb.checked; render(); });
    return [
      el('img', { class: 'ob-logo', src: 'icon.png', alt: '' }),
      el('h2', {}, '선생님, 반가워요! 쌤데스크예요 😊'),
      el('div', { class: 'ob-letter' },
        el('p', {}, '오늘도 아이들 곁에서 애쓰시는 선생님, 정말 고생 많으세요.'),
        el('p', {}, '쌤데스크는 같은 초등교사가 "학사일정, 시간표, 누가기록, 숙제 점검, 평가, 업무 메모를 한곳에서 챙길 수 있으면 좋겠다"는 마음으로 직접 만들고 있는 프로그램이에요. 선생님의 하루가 조금이라도 가벼워지면 좋겠어요.'),
        el('p', {}, '아직 ', el('b', {}, '만들어 가는 중'), '이라 서툰 곳이 있을 수 있어요. 쓰시다가 불편한 점, 있으면 좋을 기능, 이상한 점이 보이면 언제든 왼쪽 아래 ', el('b', {}, '💬 문의·건의'), '로 편하게 알려 주세요. 작은 의견 하나하나가 큰 힘이 돼요.'),
        el('p', {}, '새 버전은 자동으로 업데이트되고, 무엇이 달라졌는지도 알려 드릴게요.'),
        el('p', { class: 'ob-sign' }, '함께 만들어 가 주셔서 고맙습니다. 💐')),
      el('div', { class: 'ob-box' },
        el('b', {}, '데이터는 어디에 저장되나요?'),
        el('ul', {},
          el('li', {}, '모든 데이터는 이 PC와, 선생님이 로그인한 ', el('b', {}, '선생님 본인의 구글 드라이브'), '에만 저장돼요. 프로그램을 만든 사람은 볼 수 없어요.'),
          el('li', {}, '학생 정보를 어디에 저장하고 AI에 어떻게 보낼지는 다음 화면에서 선생님이 직접 정해요.'),
          el('li', {}, '학생 개인정보는 학교·교육청 지침에 맞게 써 주세요.'))),
      el('label', { class: 'ob-agree' }, cb, ' 위 내용을 확인했어요'),
    ];
  }

  function stepPrivacy() {
    const opt = (val, title, desc) => {
      const r = el('input', { type: 'radio', name: 'pv-local' });
      r.checked = pvLocal === val;
      r.addEventListener('change', () => { pvLocal = val; render(); });
      return el('label', { class: 'pv-mode' + (pvLocal === val ? ' on' : '') }, r, el('div', {}, el('b', {}, title), el('div', { class: 'muted small' }, desc)));
    };
    return [
      el('div', { class: 'ob-hero' }, '🔒'),
      el('h2', {}, '학생 정보 지키기'),
      el('p', { class: 'ob-lead' }, '학교·교육청 지침에 맞게 골라 주세요. 설정 → 학생 개인정보에서 언제든 바꿀 수 있어요.'),
      el('h4', { class: 'pv-q' }, '① 학생 명단·누가기록·평가 결과는 어디에 저장할까요?'),
      el('div', { class: 'pv-modes' },
        opt(true, '이 PC에만 (추천)', '구글 드라이브에 올리지 않아요. 다른 PC에서는 학생 자료가 보이지 않아요.'),
        opt(false, '내 구글 드라이브에도', '학교 PC와 집 PC에서 똑같이 볼 수 있어요. 선생님 본인 드라이브에만 올라가요.')),
      el('h4', { class: 'pv-q' }, '② 제미나이(AI)에 학생 이름을 어떻게 보낼까요?'),
      AI.modePicker(pvGemini, (k) => { pvGemini = k; render(); }),
    ];
  }

  async function savePrivacy() {
    try { await Privacy.set({ gemini: pvGemini }); } catch (e) { /* 무시 */ }
    try { if (api() && api().google && api().google.setPrivateLocalOnly) await api().google.setPrivateLocalOnly(pvLocal); } catch (e) { /* 로그인 전이면 동기화만 실패 — 설정은 저장됨 */ }
  }

  function stepGoogle() {
    const s = gStatus || {};
    const body = [
      el('div', { class: 'ob-hero' }, '☁️'),
      el('h2', {}, '구글 드라이브 연결'),
      el('p', { class: 'ob-lead' }, '연결하면 데이터가 내 구글 드라이브에 자동으로 저장돼서, 집 PC·학교 PC 어디서든 똑같이 이어서 쓸 수 있어요.'),
    ];
    if (s.loggedIn) {
      body.push(el('div', { class: 'ob-done' }, '✓ 연결됐어요', s.email ? el('div', { class: 'muted small' }, s.email) : null));
    } else if (!s.clientSet) {
      body.push(el('div', { class: 'ob-box' }, '구글에 연결하려면 처음 한 번 선생님 자신의 "구글 연결 열쇠"를 만들어야 해요 (무료, 15분쯤). 선생님마다 자기 열쇠를 쓰기 때문에 내 자료는 나만 볼 수 있어요. 지금 건너뛰어도 PC에 저장되며 잘 동작하고, 나중에 설정 맨 위 "🧭 연결 도우미"에서 차례로 따라 할 수 있어요.',
        el('div', { class: 'center', style: 'margin-top:8px' }, el('button', { class: 'btn', onclick: () => { if (typeof SetupGuide !== 'undefined') SetupGuide.open('project'); } }, '🧭 지금 따라 해 보기'))));
    } else {
      body.push(
        el('ol', { class: 'ob-steps' },
          el('li', {}, '아래 버튼을 누르면 인터넷 브라우저에 구글 로그인 창이 열려요'),
          el('li', {}, '구글 계정을 고르고, 권한 화면에서 "계속"·"허용"을 눌러요'),
          el('li', {}, '"로그인 완료"가 보이면 이 창으로 돌아와요')),
        el('div', { class: 'center' }, el('button', {
          class: 'btn primary big',
          disabled: gBusy,
          onclick: async () => {
            gBusy = true; gMsg = ''; render();
            try { await api().google.login(); gMsg = ''; } catch (e) { gMsg = '⚠ ' + cleanError(e); }
            gBusy = false;
            await refresh();
            render();
          },
        }, gBusy ? '브라우저에서 로그인 기다리는 중…' : '구글 계정으로 로그인')),
        el('p', { class: 'muted small center' }, '"확인되지 않은 앱"이라는 경고가 나오면 "고급 → (앱 이름)(으)로 이동"을 누르면 돼요.'),
      );
    }
    if (gMsg) body.push(el('p', { class: 'warn-text center' }, gMsg));
    return body;
  }

  function stepGemini() {
    const s = aiStatus || {};
    const key = el('input', { type: 'password', class: 'ob-input', placeholder: 'AIza로 시작하는 키를 붙여넣으세요' });
    if (pvGemini === 'off') return [
      el('div', { class: 'ob-hero' }, '✨'),
      el('h2', {}, '제미나이 연결'),
      el('div', { class: 'ob-done' }, 'AI 기능을 쓰지 않기로 하셨어요', el('div', { class: 'muted small' }, '이 단계는 건너뛰어도 돼요. 나중에 설정 → 학생 개인정보에서 켤 수 있어요.')),
    ];
    const body = [
      el('div', { class: 'ob-hero' }, '✨'),
      el('h2', {}, '제미나이 연결 (선택)'),
      el('p', { class: 'ob-lead' }, '누가기록을 말하듯 쓰면 정리해 주고, 학사일정 파일에서 날짜를 읽어 오려면 제미나이 API 키가 필요해요. 키는 무료로 받을 수 있고, 이 PC에만 암호화해서 저장돼요.'),
    ];
    if (s.hasKey && !String(aiMsg).startsWith('⚠')) {
      body.push(el('div', { class: 'ob-done' }, aiMsg ? '✓ 제미나이와 연결됐어요' : '✓ 키가 저장되어 있어요', el('div', { class: 'muted small' }, s.keyHint)),
        el('div', { class: 'center' }, el('button', { class: 'btn ghost small', onclick: async () => { await api().gemini.setKey('', ''); aiMsg = ''; await refresh(); render(); } }, '다른 키로 바꾸기')));
      return body;
    } else {
      body.push(
        el('ol', { class: 'ob-steps' },
          el('li', {}, el('button', { class: 'btn small', onclick: () => api().openExternal('https://aistudio.google.com/apikey') }, 'Google AI Studio 열기'), ' → 구글 계정으로 로그인'),
          el('li', {}, '"API 키 만들기(Create API key)"를 눌러 키를 만들고 복사'),
          el('li', {}, '아래 칸에 붙여넣고 "저장하고 확인"')),
        el('div', { class: 'ob-keyrow' }, key, el('button', {
          class: 'btn primary',
          disabled: aiBusy,
          onclick: async () => {
            if (!key.value.trim()) { aiMsg = '⚠ 키를 붙여넣어 주세요.'; render(); return; }
            aiBusy = true; aiMsg = '연결을 확인하는 중…'; render();
            try {
              await api().gemini.setKey(key.value.trim(), '');
              await api().gemini.generate({ contents: [{ role: 'user', parts: [{ text: '"연결됨"이라고만 답해 줘.' }] }] });
              aiMsg = '✓ 제미나이와 연결됐어요.';
            } catch (e) { aiMsg = '⚠ ' + cleanError(e); }
            aiBusy = false;
            await refresh();
            render();
          },
        }, aiBusy ? '확인 중…' : '저장하고 확인')),
        el('p', { class: 'muted small' }, '무료 키는 사용량 한도가 있고, 보낸 내용을 구글이 서비스 개선에 쓸 수 있어요. 키가 없어도 제미나이 기능만 빼고 다른 기능은 모두 쓸 수 있어요.'),
      );
    }
    if (aiMsg) body.push(el('p', { class: aiMsg.startsWith('⚠') ? 'warn-text' : 'ok-text' }, aiMsg));
    return body;
  }

  function stepDone() {
    const cb = el('input', { type: 'checkbox' });
    cb.checked = autoStart;
    cb.addEventListener('change', () => { autoStart = cb.checked; });
    return [
      el('div', { class: 'ob-hero' }, '🎉'),
      el('h2', {}, '준비됐어요!'),
      el('p', { class: 'ob-lead' }, '이렇게 시작해 보세요.'),
      el('ul', { class: 'ob-tips' },
        el('li', {}, el('b', {}, '학급 명단'), ' — 학교 명렬표 엑셀을 그대로 올리면 자동으로 등록돼요'),
        el('li', {}, el('b', {}, '🏫 학사일정'), ' — 홈 캘린더 위 버튼에서 학사일정 파일을 올리면 휴업일·행사가 표시돼요'),
        el('li', {}, el('b', {}, '학급 시간표'), ' — 홈 오른쪽 칸을 눌러 바로 입력해요'),
        el('li', {}, el('b', {}, '왼쪽 메뉴'), ' — 끌어서 순서를 바꾸고, 설정에서 이름을 바꾸거나 숨길 수 있어요'),
        el('li', {}, el('b', {}, '🧭 연결 도우미'), ' — 클래스룸·시트·포토·제미나이·Gem 연결은 설정 맨 위 "연결 도우미"에서 하나씩 안내해요')),
      el('label', { class: 'ob-agree' }, cb, ' 윈도우를 켜면 자동으로 실행하기'),
    ];
  }

  function render() {
    if (!root) return;
    const content = [stepWelcome, stepPrivacy, stepGoogle, stepGemini, stepDone][step]();
    const canNext = step !== 0 || agreed;
    const last = step === STEPS.length - 1;
    const skippable = (step === 2 || step === 3) && !(step === 3 && pvGemini === 'off');
    const doneHere = (step === 2 && gStatus && gStatus.loggedIn) || (step === 3 && aiStatus && aiStatus.hasKey && !String(aiMsg).startsWith('⚠'));
    root.replaceChildren(el('div', { class: 'ob-card' },
      el('div', { class: 'ob-progress' }, STEPS.map((n, i) => el('div', { class: 'ob-dot' + (i === step ? ' on' : i < step ? ' past' : '') }, el('span', {}, i + 1), el('em', {}, n)))),
      el('div', { class: 'ob-body' }, content),
      el('div', { class: 'ob-actions' },
        step > 0 ? el('button', { class: 'btn ghost', onclick: () => { step--; render(); } }, '이전') : null,
        el('span', { class: 'spacer' }),
        skippable && !doneHere ? el('button', { class: 'btn ghost', onclick: () => { step++; render(); } }, '나중에 할게요') : null,
        el('button', {
          class: 'btn primary',
          disabled: !canNext,
          onclick: async () => { if (step === 1) await savePrivacy(); if (last) close(true); else { step++; render(); } },
        }, last ? '시작하기' : '다음'))));
  }

  async function open() {
    if (root) return;
    step = 0; agreed = false; gMsg = ''; aiMsg = '';
    try { const pd = await DB.peek('privacy'); if (pd && pd.gemini) pvGemini = pd.gemini; } catch (e) { /* 처음 */ }
    try { const gs = api() && api().google ? await api().google.status() : null; if (gs && typeof gs.privateLocalOnly === 'boolean') pvLocal = gs.privateLocalOnly; } catch (e) { /* 처음 */ }
    autoStart = api() && api().getAutoStart ? (await api().getAutoStart()) || !(await api().onboarded()) : true;
    await refresh();
    root = el('div', { class: 'ob-back' });
    document.body.append(root);
    document.addEventListener('keydown', onKey);
    render();
  }

  // 이 PC에서 처음이면 자동으로
  async function maybeOpen() {
    if (!api() || !api().onboarded) return;
    const first = !(await api().onboarded());
    const ver = api().version ? await api().version() : null;
    if (typeof WhatsNew !== 'undefined') WhatsNew.checkOnStart(ver, first); // 처음 설치면 "본 것"으로만 표시
    if (first) open();
  }

  return { open, maybeOpen };
})();

Onboarding.maybeOpen();
