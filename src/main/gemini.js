// 제미나이(Gemini API) 연결: API 키를 이 PC에 암호화해서 보관하고, 대화 요청을 보냅니다.
// 어떤 기능(도구)을 쓸지는 화면 쪽(assistant.js)이 정하고, 여기서는 요청만 전달합니다.
const fs = require('fs');

const API = 'https://generativelanguage.googleapis.com/v1beta/models/';
const DEFAULT_MODEL = 'gemini-flash-latest'; // 구글이 최신 Flash 모델로 자동 연결해 주는 이름
const FALLBACK_MODEL = 'gemini-flash-lite-latest'; // 서버가 붐빌 때 쓰는 가벼운 예비 모델

function createGemini({ configPath, safeStorage, fetch }) {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch (e) { cfg = {}; }
  const persist = () => fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), 'utf8');

  function getKey() {
    if (cfg.keyEnc) {
      try { return safeStorage.decryptString(Buffer.from(cfg.keyEnc, 'base64')); } catch (e) { return null; }
    }
    return cfg.key || null;
  }

  // key가 null이면 키는 그대로 두고 모델만 바꿈, ''이면 키 삭제
  function setKey(key, model) {
    if (key === null || key === undefined) { /* 키 유지 */ }
    else if (!String(key).trim()) { delete cfg.key; delete cfg.keyEnc; }
    else if (safeStorage && safeStorage.isEncryptionAvailable()) { cfg.keyEnc = safeStorage.encryptString(String(key).trim()).toString('base64'); delete cfg.key; }
    else { cfg.key = String(key).trim(); delete cfg.keyEnc; }
    if (model !== undefined) cfg.model = String(model || '').trim() || DEFAULT_MODEL;
    persist();
    return status();
  }

  function status() {
    const k = getKey();
    return { hasKey: !!k, keyHint: k ? '…' + k.slice(-4) : '', model: cfg.model || DEFAULT_MODEL, defaultModel: DEFAULT_MODEL };
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // body: { systemInstruction, contents, tools } (Gemini generateContent 형식 그대로)
  // 구글 서버가 붐비면(503·500) 잠깐 기다렸다가 다시 보내고, 그래도 안 되면 가벼운 예비 모델로 한 번 더 시도
  async function generate(body) {
    const model = cfg.model || DEFAULT_MODEL;
    const plan = [[model, 0], [model, 1500], [model, 4000], [FALLBACK_MODEL, 0]];
    let lastErr;
    for (const [m, wait] of plan) {
      if (wait) await sleep(wait);
      try {
        try {
          return await generateOnce(body, m);
        } catch (e) {
          // 생각 수준 설정을 지원하지 않는 모델이면 그 설정만 빼고 다시
          if (e.status === 400 && body.generationConfig && body.generationConfig.thinkingConfig && /think/i.test(e.message)) {
            const { thinkingConfig, ...rest } = body.generationConfig;
            body = { ...body, generationConfig: rest };
            return await generateOnce(body, m);
          }
          throw e;
        }
      } catch (e) {
        if (m === FALLBACK_MODEL && m !== model) throw lastErr; // 예비 모델도 안 되면 "붐빔" 안내로
        lastErr = e;
        if (!e.busy) throw e; // 키 오류 같은 건 다시 해도 소용없음
      }
    }
    throw lastErr;
  }

  async function generateOnce(body, model) {
    const key = getKey();
    if (!key) throw new Error('설정에서 제미나이 API 키를 먼저 입력해 주세요.');
    const res = await fetch(API + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    if (!res.ok) {
      const msg = (json && json.error && json.error.message) || text.slice(0, 200);
      if (res.status === 400 && /API key/i.test(msg)) throw new Error('API 키가 올바르지 않아요. 설정에서 다시 확인해 주세요.');
      if (res.status === 403) throw new Error('이 API 키로는 사용할 수 없어요(권한 없음). 키를 다시 만들어 보세요. (' + msg + ')');
      if (res.status === 404) throw new Error('모델 이름 "' + model + '"을(를) 찾을 수 없어요. 설정에서 모델 칸을 비우면 기본값을 써요.');
      if (res.status === 429) throw new Error('잠시 요청이 너무 많았어요(무료 사용량 한도). 1분쯤 뒤에 다시 시도해 주세요.');
      if (res.status === 503 || res.status === 500 || res.status === 502 || res.status === 504) {
        const err = new Error('지금 구글 제미나이 서버가 붐벼요. 잠시 후 다시 시도해 주세요. (' + res.status + ')');
        err.busy = true;
        throw err;
      }
      const err = new Error('제미나이 오류 (' + res.status + '): ' + msg);
      err.status = res.status;
      throw err;
    }
    return json;
  }

  return { status, setKey, generate };
}

module.exports = { createGemini, DEFAULT_MODEL };
