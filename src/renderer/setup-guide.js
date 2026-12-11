// 🧭 연결 도우미 — 구글 클라우드·API·제미나이 키·Gem 같은 "처음 한 번" 준비를 한곳에서 친절하게 안내
// 항목마다: 무엇에 쓰나요 / 꼭 필요한가요 / 따라 하기(바로 가기 버튼) / 됐는지 확인
'use strict';

const SetupGuide = {
  CONSOLE: 'https://console.cloud.google.com',
  api: () => window.api || null,
  link: (label, url) => ({ label, url }),

  items() {
    const L = SetupGuide.link;
    const api = SetupGuide.api;
    return [
      {
        key: 'project', icon: '🔑', title: '구글 연결 열쇠 만들기', need: '필수', time: '처음 한 번 · 15분',
        what: '이 프로그램이 선생님 구글 계정(드라이브·클래스룸·시트 등)을 쓰려면, 구글에 "제가 쓰는 프로그램이에요" 하고 등록해서 열쇠(클라이언트 ID와 비밀번호)를 받아야 해요. 무료이고 처음 한 번만 하면 돼요. 선생님마다 자기 열쇠를 따로 만드는 방식이라 쓰는 사람 수에 제한이 없고, 다른 선생님(프로그램을 나눠 준 사람 포함)은 내 자료를 볼 수 없어요.',
        usedIn: '구글 드라이브 저장, 사진, 클래스룸, 시트 — 구글 기능 전부',
        steps: [
          { t: '구글 클라우드에 들어가요. 자료를 저장할 구글 계정으로 로그인해요.', link: L('구글 클라우드 열기', SetupGuide.CONSOLE) },
          { t: '새 프로젝트를 만들어요. 이름은 "teacher-desk"처럼 아무거나 괜찮아요. [만들기] 후 화면 맨 위 왼쪽에 그 프로젝트 이름이 보이는지 확인해요.', link: L('새 프로젝트 만들기', SetupGuide.CONSOLE + '/projectcreate') },
          { t: '구글 드라이브 기능을 켜요. 열린 화면에서 파란 [사용]을 누르면 끝이에요.', link: L('Google Drive API 켜기', SetupGuide.CONSOLE + '/apis/library/drive.googleapis.com') },
          { t: '"Google 인증 플랫폼"에서 [시작하기]를 눌러요. 앱 이름은 "쌤데스크", 이메일은 내 이메일, 대상은 "외부"를 고르고 [만들기].', link: L('Google 인증 플랫폼 열기', SetupGuide.CONSOLE + '/auth/overview') },
          { t: '"대상" 화면에서 [테스트 사용자 → + Add users]로 내 Gmail 주소를 넣고 저장해요. (아래 "앱 게시"를 하면 이 단계는 없어도 돼요)', link: L('대상 화면 열기', SetupGuide.CONSOLE + '/auth/audience') },
          { t: '"클라이언트" 화면에서 [+ 클라이언트 만들기] → 애플리케이션 유형 "데스크톱 앱" → [만들기]. 나오는 클라이언트 ID와 클라이언트 보안 비밀번호가 열쇠예요. 창을 닫기 전에 복사해 두세요.', link: L('클라이언트 화면 열기', SetupGuide.CONSOLE + '/auth/clients') },
          { t: '이 프로그램 설정 → 구글 드라이브 연동에 두 값을 붙여 넣고 [저장]해요.', action: 'settings' },
        ],
        tips: ['구글 화면은 가끔 바뀌어요. 메뉴 이름이 조금 달라도 비슷한 이름을 찾으면 돼요.', '클라이언트 보안 비밀번호는 다른 사람에게 알려 주지 마세요.'],
        async status() { const a = api(); if (!a) return { ok: false, text: '미리보기 모드' }; const s = await a.google.status(); return s.clientSet ? { ok: true, text: '열쇠가 들어 있어요' } : { ok: false, text: '아직 열쇠가 없어요' }; },
      },
      {
        key: 'login', icon: '🔐', title: '구글 로그인', need: '필수', time: '1분',
        what: '열쇠를 넣었으면 구글 로그인을 한 번 해요. 그러면 일정·메모·숙제 같은 자료가 내 구글 드라이브에 저장돼서, 학교 PC와 집 PC에서 똑같이 볼 수 있어요.',
        usedIn: '모든 자료 동기화, 새 학년도 보관',
        steps: [
          { t: '아래 [구글 로그인]을 누르면 인터넷 브라우저가 열려요. 자료를 저장할 계정을 골라요.', action: 'login' },
          { t: '"Google에서 확인하지 않은 앱" 경고가 나오면 [고급] → [쌤데스크(으)로 이동]을 눌러요. 선생님이 직접 만든 앱이라 나오는 안내예요.' },
          { t: '권한 화면에서 [모두 선택]을 누르고 [계속]. "로그인 완료"가 보이면 이 프로그램으로 돌아와요.' },
        ],
        tips: ['학생 명단·누가기록·평가 결과는 기본으로 드라이브에 올리지 않고 이 PC에만 저장해요 (설정에서 바꿀 수 있음).'],
        async status() { const a = api(); if (!a) return { ok: false, text: '미리보기 모드' }; const s = await a.google.status(); if (!s.clientSet) return { ok: false, text: '먼저 "구글 연결 열쇠"를 넣어 주세요' }; if (s.needRelogin) return { ok: false, text: '로그인이 만료됐어요. 다시 로그인해 주세요' }; return s.loggedIn ? { ok: true, text: (s.email || '') + ' 로그인됨' } : { ok: false, text: '아직 로그인 전이에요' }; },
      },
      {
        key: 'publish', icon: '📢', title: '앱 게시 (로그인 유지)', need: '필수', time: '2분',
        what: '구글 클라우드의 앱이 "테스트" 상태면 구글 정책상 로그인이 7일마다 풀려요. "프로덕션(게시)"으로 바꿔 두면 계속 로그인된 채로 쓸 수 있어요. 선생님 혼자 쓰는 열쇠라 구글 심사는 필요 없어요.',
        usedIn: '"구글 드라이브 로그인 만료"가 자꾸 뜰 때',
        steps: [
          { t: '"대상" 화면을 열어요. "게시 상태"가 "테스트"라면 [앱 게시] → [확인]을 눌러요.', link: L('대상 화면 열기', SetupGuide.CONSOLE + '/auth/audience') },
          { t: '[앱 게시]가 눌리지 않으면 "브랜딩" 화면의 필수 칸(앱 이름, 이메일)이 저장됐는지 확인해요.', link: L('브랜딩 화면 열기', SetupGuide.CONSOLE + '/auth/branding') },
          { t: '게시한 뒤 이 프로그램에서 로그아웃 → 구글 로그인을 한 번 다시 해요. 그때부터는 7일이 지나도 풀리지 않아요.', action: 'login' },
        ],
        tips: ['게시해도 로그인할 때 "확인하지 않은 앱" 경고는 계속 나와요. [고급] → [이동]을 누르면 돼요.'],
        manual: true,
        async status() { let v = false; try { v = localStorage.getItem('setup-published') === '1'; } catch (e) { /* 무시 */ } return v ? { ok: true, text: '게시했다고 표시했어요' } : { ok: false, text: '구글 화면에서 확인해야 해요' }; },
      },
      {
        key: 'photos', icon: '🖼️', title: '구글 포토 연결', need: '선택', time: '3분',
        what: '휴대폰에서 구글 포토로 백업된 사진을 PC에서 골라 바로 받을 수 있어요. 프로그램은 선생님이 고른 사진만 받고, 보관함 전체는 보지 않아요.',
        usedIn: '사진 가져오기 → 구글 포토에서 고르기',
        steps: [
          { t: '구글 클라우드에서 사진 고르기 기능을 켜요. 파란 [사용]을 누르면 끝이에요.', link: L('Photos Picker API 켜기', SetupGuide.CONSOLE + '/apis/library/photospicker.googleapis.com') },
          { t: '구글 로그인을 한 번 다시 해요. 권한 화면에서 "구글 포토" 항목이 체크돼 있어야 해요.', action: 'login' },
        ],
        tips: ['휴대폰 사진을 와이파이 QR로 바로 보내는 기능은 이 연결 없이도 돼요.'],
        async status() { const a = api(); if (!a || !a.photos || !a.photos.info) return { ok: false, text: '확인할 수 없어요' }; const s = await a.photos.info(); return s.photosReady ? { ok: true, text: '연결됐어요' } : { ok: false, text: s.loggedIn ? '아직 포토 권한이 없어요' : '먼저 구글 로그인을 해 주세요' }; },
      },
      {
        key: 'classroom', icon: '🏫', title: '구글 클래스룸 연결', need: '선택', time: '5분',
        what: '클래스룸 과제의 제출 여부를 숙제 점검에, 과제·퀴즈 점수를 평가에 자동으로 가져와요. 읽기만 하고 클래스룸 내용은 바꾸지 않아요.',
        usedIn: '숙제 점검 → 📥 클래스룸, 평가 → 자료 붙이기 → 클래스룸 과제',
        steps: [
          { t: '구글 클라우드에서 클래스룸 기능을 켜요 (파란 [사용]).', link: L('Google Classroom API 켜기', SetupGuide.CONSOLE + '/apis/library/classroom.googleapis.com') },
          { t: '아래 [클래스룸 연결]을 누르고 로그인해요. 권한 화면에서 [모두 선택] → [계속].', action: 'classroom' },
          { t: '설정 → 구글 클래스룸에서 수업을 고르고, 학생 짝짓기를 확인해요. 이름이 같은 학생은 자동으로 짝지어져요.', action: 'settings' },
        ],
        tips: ['개인 Gmail 클래스룸에서는 구글 설문지 퀴즈 점수가 클래스룸으로 자동으로 들어오지 않아요. 그럴 땐 아래 "구글 시트 연결"로 응답 시트의 점수를 가져오면 돼요.', '연결이 안 되면 설정 → 구글 클래스룸 → [연결 상태 점검]을 눌러 보세요.'],
        async status() {
          const a = api(); if (!a || !a.classroom) return { ok: false, text: '확인할 수 없어요' };
          const s = await a.classroom.info();
          if (!s.loggedIn) return { ok: false, text: '먼저 구글 로그인을 해 주세요' };
          if (!s.ready) return { ok: false, text: '아직 클래스룸 권한이 없어요' };
          const d = typeof CR !== 'undefined' ? await CR.doc() : {};
          return d.courseId ? { ok: true, text: '"' + (d.courseName || '수업') + '" 연결됨' } : { ok: false, text: '권한은 있어요. 설정에서 수업을 골라 주세요' };
        },
      },
      {
        key: 'sheets', icon: '📋', title: '구글 시트 연결', need: '선택', time: '3분',
        what: '구글 설문지(퀴즈)의 응답을 시트로 모아 두면, 그 시트의 점수와 서술형 답을 평가에 가져와요. 읽기만 하고 시트는 바꾸지 않아요.',
        usedIn: '평가 → 자료 붙이기 → 설문지 응답 시트',
        steps: [
          { t: '구글 클라우드에서 시트 기능을 켜요 (파란 [사용]).', link: L('Google Sheets API 켜기', SetupGuide.CONSOLE + '/apis/library/sheets.googleapis.com') },
          { t: '아래 [시트 연결]을 누르고 로그인해요. 권한 화면에서 [모두 선택] → [계속].', action: 'sheets' },
          { t: '퀴즈마다: 구글 설문지 → 응답 탭 → [Sheets에 연결]로 응답 시트를 만들고, 그 시트 주소를 평가에 붙여요.' },
        ],
        tips: ['설문지 첫 질문으로 "이름"을 받아 두면 학생 짝짓기가 저절로 돼요.'],
        async status() { const a = api(); if (!a || !a.sheets) return { ok: false, text: '확인할 수 없어요' }; const s = await a.sheets.info(); return s.ready ? { ok: true, text: '연결됐어요' } : { ok: false, text: s.loggedIn ? '아직 시트 권한이 없어요' : '먼저 구글 로그인을 해 주세요' }; },
      },
      {
        key: 'gemini', icon: '✨', title: '제미나이 API 키', need: '추천', time: '3분',
        what: '제미나이(구글 AI)가 누가기록 정리, 학사일정 파일 읽기, 평가 결과 추천, 나이스 문장 쓰기를 도와줘요. 그러려면 "API 키"라는 사용 번호가 필요해요. 무료로 받을 수 있어요.',
        usedIn: '누가기록, 학사일정 불러오기, 평가 결과 추천, 나이스 도우미',
        steps: [
          { t: 'Google AI Studio를 열고 구글 계정으로 로그인해요.', link: L('Google AI Studio 열기', 'https://aistudio.google.com/apikey') },
          { t: '[API 키 만들기](Create API key)를 누르고, 나온 키(AIza로 시작)를 복사해요.' },
          { t: '이 프로그램 설정 → 제미나이에 붙여 넣고 [저장] → [연결 확인]을 눌러요.', action: 'settings' },
        ],
        tips: ['Google AI Plus 같은 제미나이 앱 구독과 API 키는 따로예요. 키는 무료 사용량 안에서 쓸 수 있어요.', '무료 키로 보낸 내용은 구글이 서비스 개선에 쓸 수 있어요.', '"사용량이 많아요(503)"가 뜨면 잠시 뒤 다시 하면 돼요.'],
        async status() { const a = api(); if (!a || !a.gemini) return { ok: false, text: '확인할 수 없어요' }; const s = await a.gemini.status(); return s.hasKey ? { ok: true, text: '키가 들어 있어요' + (s.model ? ' (' + s.model + ')' : '') } : { ok: false, text: '아직 키가 없어요' }; },
      },
      {
        key: 'gem', icon: '💎', title: '제미나이 Gem', need: '선택', time: '10분',
        what: 'Gem은 제미나이 앱(gemini.google.com)에서 "이렇게 써 줘" 하는 규칙(지침)과 참고 파일을 저장해 둔 나만의 제미나이예요. 생기부 쓰는 Gem을 만들어 두면 매번 설명하지 않아도 같은 방식으로 문장을 써 줘요.',
        usedIn: '평가 → ✍️ 나이스 도우미',
        steps: [
          { t: '제미나이 앱에서 Gem 관리자를 열고 [+ 새 Gem]을 눌러요.', link: L('Gem 관리자 열기', 'https://gemini.google.com/gems/view') },
          { t: '"지침" 칸에 생기부 작성 규칙을 적어요. 막막하면 나이스 도우미 → [내 지침 넣기·고치기] → [기본 지침 불러오기]의 글을 복사해서 시작해도 돼요.' },
          { t: '지침 끝에 "결과는 학생마다 \'번호. 이름: 문장\' 형식으로 한 줄에 한 명씩"이라고 넣어 두면, 결과를 프로그램에 붙여 넣을 때 학생별로 정확히 나뉘어요.' },
          { t: '"지식"에 기재요령 요약이나 예시 문장 파일을 올리고 [저장]해요.' },
          { t: '만든 Gem을 열어 주소창의 주소(gemini.google.com/gem/…)를 복사해서, 나이스 도우미 → [내 지침 넣기·고치기] → "내 Gem 주소"에 붙여 넣어요.', action: 'neis' },
        ],
        tips: ['Gem 지침을 나이스 도우미에도 붙여 넣으면, 제미나이 창을 열지 않고 프로그램 안에서 같은 방식으로 쓸 수 있어요 (API 키 필요).'],
        async status() { const g = typeof NeisText !== 'undefined' ? await NeisText.guide() : {}; return g.gemUrl ? { ok: true, text: 'Gem 주소가 들어 있어요' } : g.text ? { ok: true, text: '내 지침이 들어 있어요' } : { ok: false, text: '아직 Gem·지침이 없어요' }; },
      },
    ];
  },

  async doAction(kind) {
    const a = SetupGuide.api();
    if (kind === 'settings') { SetupGuide.close(); go('settings'); return; }
    if (kind === 'neis') { SetupGuide.close(); if (typeof Assess !== 'undefined') Assess.tab = 'neis'; go('assess'); return; }
    if (!a) return;
    try {
      if (kind === 'login') await a.google.login();
      if (kind === 'classroom') await a.classroom.connect();
      if (kind === 'sheets') await a.sheets.connect();
    } catch (e) {
      await UI.view({ title: '로그인하지 못했어요', rows: [['', cleanError(e)]], editable: false });
    }
  },
  ACTION_LABEL: { settings: '설정에서 넣기', login: '구글 로그인', classroom: '클래스룸 연결', sheets: '시트 연결', neis: '나이스 도우미 열기' },

  close() { const m = document.getElementById('modal-root'); if (m && m.querySelector('.sg-modal')) m.innerHTML = ''; },

  async summary() {
    const items = SetupGuide.items();
    const st = await Promise.all(items.map((x) => x.status().catch(() => ({ ok: false }))));
    const must = items.filter((x) => x.need === '필수');
    return { total: items.length, done: st.filter((s) => s.ok).length, mustDone: must.filter((x) => st[items.indexOf(x)].ok).length, mustTotal: must.length };
  },

  async open(key) {
    const items = SetupGuide.items();
    let cur = key && items.some((x) => x.key === key) ? key : null;
    const statuses = {};
    const modalRoot = document.getElementById('modal-root');
    const loadAll = async () => { await Promise.all(items.map(async (x) => { try { statuses[x.key] = await x.status(); } catch (e) { statuses[x.key] = { ok: false, text: '확인하지 못했어요' }; } })); };
    await loadAll();
    if (!cur) cur = (items.find((x) => !statuses[x.key].ok && x.need !== '선택') || items.find((x) => !statuses[x.key].ok) || items[0]).key;
    function render() {
      const it = items.find((x) => x.key === cur);
      const st = statuses[cur] || { ok: false, text: '' };
      const done = items.filter((x) => statuses[x.key] && statuses[x.key].ok).length;
      const nav = items.map((x, i) => el('button', { class: 'sg-nav' + (x.key === cur ? ' on' : ''), onclick: () => { cur = x.key; render(); } },
        el('span', { class: 'sg-check' + (statuses[x.key] && statuses[x.key].ok ? ' ok' : '') }, statuses[x.key] && statuses[x.key].ok ? '✓' : i + 1),
        el('span', { class: 'sg-nav-t' }, x.icon + ' ' + x.title),
        el('span', { class: 'sg-need n-' + x.need }, x.need)));
      const steps = it.steps.map((s) => el('li', {}, s.t,
        s.link || s.action ? el('div', { class: 'sg-step-btns' },
          s.link ? el('button', { class: 'btn small gp-link', onclick: () => SetupGuide.api() ? SetupGuide.api().openExternal(s.link.url) : window.open(s.link.url) }, s.link.label + ' ↗') : null,
          s.action ? el('button', { class: 'btn small primary', onclick: async () => { await SetupGuide.doAction(s.action); if (modalRoot.querySelector('.sg-modal')) { statuses[cur] = await it.status().catch(() => statuses[cur]); render(); } } }, SetupGuide.ACTION_LABEL[s.action]) : null) : null));
      modalRoot.replaceChildren(el('div', { class: 'modal-back' }, el('div', { class: 'modal sg-modal' },
        el('div', { class: 'sg-top' },
          el('h3', {}, '🧭 연결 도우미'),
          el('span', { class: 'muted small' }, '처음 한 번만 하면 되는 준비예요. 필요한 것만 하셔도 돼요.'),
          el('span', { class: 'spacer' }),
          el('span', { class: 'sg-progress' }, el('b', {}, done + ' / ' + items.length), ' 완료'),
          el('button', { class: 'icon-btn', title: '닫기', onclick: () => SetupGuide.close() }, '×')),
        el('div', { class: 'sg-body' },
          el('div', { class: 'sg-left' }, nav),
          el('div', { class: 'sg-right' },
            el('div', { class: 'sg-title' }, el('span', { class: 'sg-icon' }, it.icon), el('div', {}, el('h2', {}, it.title), el('div', { class: 'muted small' }, el('span', { class: 'sg-need n-' + it.need }, it.need), ' ', it.time))),
            el('div', { class: 'sg-status ' + (st.ok ? 'ok' : 'no') },
              el('span', {}, st.ok ? '✓ ' : '○ ', st.text || ''),
              el('span', { class: 'spacer' }),
              it.manual ? el('button', { class: 'btn small', onclick: () => { try { localStorage.setItem('setup-published', st.ok ? '0' : '1'); } catch (e) { /* 무시 */ } it.status().then((s) => { statuses[cur] = s; render(); }); } }, st.ok ? '표시 지우기' : '했어요') : null,
              el('button', { class: 'btn small', onclick: async (ev) => { ev.target.disabled = true; ev.target.textContent = '확인 중…'; statuses[cur] = await it.status().catch(() => ({ ok: false, text: '확인하지 못했어요' })); render(); } }, '다시 확인')),
            el('div', { class: 'sg-sec' }, el('h4', {}, '무엇에 쓰나요?'), el('p', {}, it.what), el('p', { class: 'muted small' }, '쓰는 곳: ' + it.usedIn)),
            el('div', { class: 'sg-sec' }, el('h4', {}, '따라 하기'), el('ol', { class: 'sg-steps' }, steps)),
            it.tips && it.tips.length ? el('div', { class: 'sg-sec sg-tips' }, el('h4', {}, '알아 두면 좋아요'), el('ul', {}, it.tips.map((t) => el('li', {}, t)))) : null,
            el('div', { class: 'sg-nextprev' },
              items.indexOf(it) > 0 ? el('button', { class: 'btn ghost small', onclick: () => { cur = items[items.indexOf(it) - 1].key; render(); } }, '← 이전') : el('span'),
              el('span', { class: 'spacer' }),
              items.indexOf(it) < items.length - 1 ? el('button', { class: 'btn small', onclick: () => { cur = items[items.indexOf(it) + 1].key; render(); } }, '다음: ' + items[items.indexOf(it) + 1].title + ' →') : null))))));
    }
    render();
  },

  // 설정 맨 위 칸
  async settingsCard() {
    const box = el('section', { class: 'card settings sg-card' });
    const s = await SetupGuide.summary();
    box.append(
      el('div', { class: 'sg-card-row' },
        el('span', { class: 'sg-big' }, '🧭'),
        el('div', {}, el('h2', {}, '연결 도우미'),
          el('div', { class: 'muted small' }, '구글 연결 열쇠, 로그인, 클래스룸·시트·포토, 제미나이 키, Gem 만들기를 차례로 안내해요.')),
        el('span', { class: 'spacer' }),
        el('span', { class: 'sg-progress' }, el('b', {}, s.done + ' / ' + s.total), ' 완료'),
        el('button', { class: 'btn primary', onclick: () => SetupGuide.open() }, '안내 열기')),
      s.mustDone < s.mustTotal ? el('p', { class: 'warn-text small' }, '꼭 필요한 준비가 ' + (s.mustTotal - s.mustDone) + '개 남았어요.') : null);
    return box;
  },
  // 다른 화면에 붙이는 작은 "자세한 안내" 버튼
  helpBtn(key, label) { return el('button', { class: 'btn ghost small sg-help', onclick: (e) => { e.stopPropagation(); SetupGuide.open(key); } }, label || '❓ 자세한 안내'); },
};
