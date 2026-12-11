// 화면(renderer)이 쓸 수 있는 기능만 골라서 window.api 로 열어 줍니다.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('api', {
  load: (name) => ipcRenderer.invoke('data:load', name),
  save: (name, value) => ipcRenderer.invoke('data:save', name, value),
  dataFolder: () => ipcRenderer.invoke('data:folder'),
  // 글씨체·글자 크기
  fonts: {
    list: () => ipcRenderer.invoke('fonts:list'),
    saveFile: (name, bytes) => ipcRenderer.invoke('fonts:saveFile', name, bytes),
    readFile: (name) => ipcRenderer.invoke('fonts:readFile', name),
  },
  setZoom: (f) => webFrame.setZoomFactor(f),
  reportPdf: (html, name) => ipcRenderer.invoke('report:pdf', html, name),
  openPath: (p) => ipcRenderer.invoke('open:path', p),
  onDataChanged: (fn) => ipcRenderer.on('data:changed', (_e, names) => fn(names)),

  google: {
    status: () => ipcRenderer.invoke('google:status'),
    setClient: (id, secret) => ipcRenderer.invoke('google:setClient', id, secret),
    login: (opts) => ipcRenderer.invoke('google:login', opts),
    logout: () => ipcRenderer.invoke('google:logout'),
    syncNow: () => ipcRenderer.invoke('sync:now'),
    setPrivateLocalOnly: (on) => ipcRenderer.invoke('config:setPrivateLocalOnly', on),
  },

  sheets: {
    info: () => ipcRenderer.invoke('sheets:info'),
    connect: () => ipcRenderer.invoke('google:login', { sheets: true }),
    read: (url) => ipcRenderer.invoke('sheets:read', url),
  },
  classroom: {
    info: () => ipcRenderer.invoke('classroom:info'),
    diagnose: () => ipcRenderer.invoke('classroom:diagnose'),
    connect: () => ipcRenderer.invoke('google:login', { classroom: true }),
    courses: () => ipcRenderer.invoke('classroom:courses'),
    students: (courseId) => ipcRenderer.invoke('classroom:students', courseId),
    courseWork: (courseId) => ipcRenderer.invoke('classroom:courseWork', courseId),
    submissions: (courseId, workId) => ipcRenderer.invoke('classroom:submissions', courseId, workId),
  },
  photos: {
    info: () => ipcRenderer.invoke('photos:info'),
    phoneStart: () => ipcRenderer.invoke('photos:phoneStart'),
    phoneStop: () => ipcRenderer.invoke('photos:phoneStop'),
    pickPhotos: () => ipcRenderer.invoke('photos:pickPhotos'),
    cancelPick: () => ipcRenderer.invoke('photos:cancelPick'),
    reopenPick: () => ipcRenderer.invoke('photos:reopenPick'),
    onPickStatus: (fn) => ipcRenderer.on('photos:pickStatus', (_e, s) => fn(s)),
    chooseDir: () => ipcRenderer.invoke('photos:chooseDir'),
    openDir: () => ipcRenderer.invoke('photos:openDir'),
    onReceived: (fn) => ipcRenderer.on('photos:received', (_e, f) => fn(f)),
    onProgress: (fn) => ipcRenderer.on('photos:progress', (_e, p) => fn(p)),
  },
  roster: {
    pick: () => ipcRenderer.invoke('roster:pick'),
    parse: (fileName, bytes) => ipcRenderer.invoke('roster:parse', fileName, bytes),
  },
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
  favicon: (url) => ipcRenderer.invoke('links:favicon', url),
  holidays: (year) => ipcRenderer.invoke('holidays:get', year),
  fileText: (fileName, bytes) => ipcRenderer.invoke('file:text', fileName, bytes),
  gemini: {
    status: () => ipcRenderer.invoke('gemini:status'),
    setKey: (key, model) => ipcRenderer.invoke('gemini:setKey', key, model),
    generate: (body) => ipcRenderer.invoke('gemini:generate', body),
  },

  archive: {
    create: (opts) => ipcRenderer.invoke('archive:create', opts),
    list: () => ipcRenderer.invoke('archive:list'),
    restore: (id) => ipcRenderer.invoke('archive:restore', id),
    upload: (id, includePrivate) => ipcRenderer.invoke('archive:upload', id, includePrivate),
  },
  syncWait: () => ipcRenderer.invoke('sync:wait'),
  onboarded: () => ipcRenderer.invoke('config:onboarded'),
  setOnboarded: (on) => ipcRenderer.invoke('config:setOnboarded', on),
  getAutoStart: () => ipcRenderer.invoke('autostart:get'),
  setAutoStart: (on) => ipcRenderer.invoke('autostart:set', on),
  version: () => ipcRenderer.invoke('app:version'),
  windowPrefs: {
    get: () => ipcRenderer.invoke('window:prefs'),
    set: (p) => ipcRenderer.invoke('window:setPrefs', p),
    hide: () => ipcRenderer.invoke('window:hide'),
  },
  feedback: {
    info: () => ipcRenderer.invoke('feedback:info'),
    send: (data) => ipcRenderer.invoke('feedback:send', data),
  },
  update: {
    status: () => ipcRenderer.invoke('update:status'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onStatus: (cb) => ipcRenderer.on('update:status', (_e, st) => cb(st)),
  },
});
