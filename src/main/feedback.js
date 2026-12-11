// 💬 문의·건의 보내기: 나눠 준 사람의 구글 설문지에 바로 응답으로 넣음 (로그인 필요 없음)
'use strict';

// "미리 채워진 링크"에서 formId와 entry 번호 뽑기
function parseFormLink(url) {
  const id = /\/forms\/d\/e\/([^/]+)\//.exec(url);
  const entries = [...String(url).matchAll(/entry\.(\d+)=([^&]*)/g)].map((m) => ({ id: m[1], value: decodeURIComponent(m[2].replace(/\+/g, ' ')) }));
  return { formId: id ? id[1] : '', entries };
}

function createFeedback({ config, fetchImpl = (...a) => fetch(...a) }) {
  const ready = () => !!(config.formId && config.entries && config.entries.kind && config.entries.text);
  return {
    info: () => ({ ready: ready(), email: config.email || '' }),
    async send({ kind, text, contact, info }) {
      if (!ready()) throw new Error('문의를 받을 설문지가 아직 연결되지 않았어요.');
      if (!String(text || '').trim()) throw new Error('내용을 써 주세요.');
      const body = new URLSearchParams();
      const put = (key, val) => { if (config.entries[key]) body.append('entry.' + config.entries[key], String(val || '')); };
      put('kind', kind); put('text', text); put('contact', contact); put('info', info);
      let res;
      try {
        res = await fetchImpl('https://docs.google.com/forms/d/e/' + encodeURIComponent(config.formId) + '/formResponse', {
          method: 'POST', redirect: 'manual',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(),
        });
      } catch (e) { throw new Error('인터넷에 연결되지 않아 보내지 못했어요.'); }
      if (res.status === 200) return { ok: true };
      if (res.status >= 300 && res.status < 400) throw new Error('설문지가 로그인을 요구해서 보내지 못했어요. (설문지 설정에서 "로그인 필요"를 꺼야 해요)');
      throw new Error('설문지에 보내지 못했어요 (' + res.status + ').');
    },
  };
}

module.exports = { createFeedback, parseFormLink };
