// 사진 가져오기: 저장 폴더 관리 + 구글 포토에서 고른 사진 내려받기
// (휴대폰에서 와이파이로 바로 받는 기능은 phonelink.js)
const fs = require('fs');
const path = require('path');

function createPhotos({ statePath, defaultSaveDir }) {
  let state = { saveDir: defaultSaveDir };
  try { state = { ...state, ...JSON.parse(fs.readFileSync(statePath, 'utf8')) }; } catch (e) { /* 처음 */ }
  const persist = () => fs.writeFileSync(statePath, JSON.stringify({ saveDir: state.saveDir }, null, 2), 'utf8');

  function uniquePath(dir, name) {
    const safe = String(name || 'photo.jpg').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') || 'photo.jpg';
    const ext = path.extname(safe);
    const base = safe.slice(0, safe.length - ext.length);
    let p = path.join(dir, safe);
    for (let n = 1; fs.existsSync(p); n++) p = path.join(dir, base + ' (' + n + ')' + ext);
    return p;
  }

  // docs: [{ name, fetch: async () => Buffer }]
  async function downloadPicked(docs, onProgress) {
    fs.mkdirSync(state.saveDir, { recursive: true });
    const done = [];
    const failed = [];
    for (const [i, d] of docs.entries()) {
      try {
        const buf = await d.fetch();
        const p = uniquePath(state.saveDir, d.name);
        fs.writeFileSync(p, buf);
        done.push({ name: path.basename(p), path: p, size: buf.length });
      } catch (e) {
        failed.push({ name: d.name, error: e.message });
      }
      if (onProgress) onProgress(i + 1, docs.length);
    }
    return { done, failed, saveDir: state.saveDir };
  }

  return {
    downloadPicked,
    saveDir: () => state.saveDir,
    setSaveDir: (dir) => { state.saveDir = dir; persist(); },
  };
}

module.exports = { createPhotos };
