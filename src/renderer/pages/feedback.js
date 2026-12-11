// 💬 문의·건의: 쌤데스크를 나눠 준 선생님께 궁금한 점·바라는 점·오류를 보냄
// 보낸 기록은 이 PC에만 남김 (feedback-sent)
'use strict';

const FEEDBACK_KINDS = [
  { key: '문의', icon: '❓', hint: '쓰는 방법이 궁금해요' },
  { key: '건의', icon: '💡', hint: '이런 기능이 있으면 좋겠어요' },
  { key: '오류 신고', icon: '🐞', hint: '이상하게 동작해요' },
  { key: '칭찬', icon: '💐', hint: '잘 쓰고 있어요' },
];

registerPage('feedback', {
  async render(root) {
    const api = window.api;
    const info = api && api.feedback ? await api.feedback.info() : { ready: false, email: '' };
    let gEmail = '';
    try { const gs = api && api.google ? await api.google.status() : null; gEmail = (gs && gs.email) || ''; } catch (e) { /* 로그인 전 */ }
    const sent = (await DB.peek('feedback-sent')) || [];
    const box = el('div', { class: 'fb-page' });
    root.append(box);
    const st = { kind: '건의', text: '', contact: gEmail, withInfo: true, msg: '', busy: false };

    const envText = () => '쌤데스크 ' + (info.version || '') + ' · ' + (info.os || '');
    const mailHref = () => 'mailto:' + info.email + '?subject=' + encodeURIComponent('[쌤데스크 ' + st.kind + ']')
      + '&body=' + encodeURIComponent(st.text + '\n\n' + (st.contact ? '답장: ' + st.contact + '\n' : '') + (st.withInfo ? envText() : ''));

    const draw = () => {
      const ta = el('textarea', { class: 'fb-text', rows: 9, placeholder: FEEDBACK_KINDS.find((k) => k.key === st.kind).hint + '\n\n어느 화면에서 무엇을 했더니 어떻게 됐는지 쓰면 더 빨리 답할 수 있어요.' });
      ta.value = st.text;
      ta.addEventListener('input', () => { st.text = ta.value; send.disabled = st.busy || !st.text.trim(); });
      const contact = el('input', { class: 'field-input', placeholder: '답장 받을 이메일이나 연락처 (비워도 돼요)', value: st.contact });
      contact.addEventListener('input', () => { st.contact = contact.value; });
      const withInfo = el('input', { type: 'checkbox' });
      withInfo.checked = st.withInfo;
      withInfo.addEventListener('change', () => { st.withInfo = withInfo.checked; });
      const send = el('button', { class: 'btn primary', disabled: st.busy || !st.text.trim() }, st.busy ? '보내는 중…' : (info.ready ? '보내기' : '메일로 보내기'));
      send.addEventListener('click', async () => {
        if (!info.ready) { api.openExternal(mailHref()); return; }
        st.busy = true; st.msg = ''; draw();
        try {
          await api.feedback.send({ kind: st.kind, text: st.text.trim(), contact: st.contact.trim(), info: st.withInfo ? envText() : '' });
          sent.unshift({ at: new Date().toISOString(), kind: st.kind, text: st.text.trim() });
          await DB.set('feedback-sent', sent.slice(0, 50));
          st.text = ''; st.msg = '✓ 보냈어요. 고맙습니다!';
        } catch (e) {
          st.msg = '⚠ ' + cleanError(e);
        }
        st.busy = false; draw();
      });

      box.replaceChildren(
        el('div', { class: 'page-head' }, el('h1', {}, '💬 문의·건의')),
        el('section', { class: 'card fb-card' },
          el('p', { class: 'muted' }, '쌤데스크를 쓰다가 궁금한 점, 바라는 기능, 이상한 점을 만든 선생님께 보내요.'),
          el('div', { class: 'fb-kinds' }, FEEDBACK_KINDS.map((k) => el('button', {
            class: 'fb-kind' + (st.kind === k.key ? ' on' : ''),
            onclick: () => { st.kind = k.key; draw(); },
          }, k.icon + ' ' + k.key))),
          ta,
          el('label', { class: 'fb-label' }, '답장 받을 내 연락처 ', el('span', { class: 'muted small' }, '(선택) — 만든 선생님이 답장할 때 써요. 구글 로그인한 내 주소가 자동으로 들어가 있어요.')),
          contact,
          el('label', { class: 'setting-check fb-info' }, withInfo, ' 프로그램 버전·윈도우 정보 같이 보내기 ', el('span', { class: 'muted small' }, '(' + envText() + ')')),
          el('p', { class: 'muted small' }, '학생 이름 같은 개인정보는 쓰지 말아 주세요.'),
          el('div', { class: 'fb-actions' },
            st.msg ? el('span', { class: st.msg.startsWith('⚠') ? 'warn-text' : 'ok-text' }, st.msg) : null,
            el('span', { class: 'spacer' }),
            send),
          (!info.ready || st.msg.startsWith('⚠')) && info.email ? el('div', { class: 'fb-mail' },
            el('span', { class: 'small' }, (info.ready ? '안 되면 ' : '') + '메일로 보내도 돼요: ', el('b', {}, info.email)),
            el('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(st.text); st.msg = '✓ 내용을 복사했어요. 메일에 붙여 넣으세요.'; draw(); } catch (e) { /* 무시 */ } } }, '내용 복사'),
            el('button', { class: 'btn small', onclick: () => api.openExternal(mailHref()) }, '메일 쓰기')) : null),
        sent.length ? el('section', { class: 'card' },
          el('h3', {}, '내가 보낸 기록'),
          el('ul', { class: 'fb-sent' }, sent.slice(0, 10).map((x) => el('li', {},
            el('span', { class: 'stage-pill st1' }, x.kind), ' ', el('span', { class: 'muted small' }, x.at.slice(0, 10)), ' ', x.text.length > 80 ? x.text.slice(0, 80) + '…' : x.text)))) : null);
    };
    draw();
  },
});
