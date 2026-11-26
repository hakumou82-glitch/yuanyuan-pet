const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pet', {
  setIgnore: (ignore) => ipcRenderer.send('ignore-mouse', ignore),
  setMenuOpen: (open) => ipcRenderer.send('menu-open', open),
  onMenuClose: (cb) => ipcRenderer.on('menu-close', cb),
  dragStart: () => ipcRenderer.send('drag-start'),
  dragEnd: () => ipcRenderer.send('drag-end'),
  resetPos: () => ipcRenderer.send('reset-pos'),
  quit: () => ipcRenderer.send('quit'),
  setScale: (scale) => ipcRenderer.send('set-scale', scale),
  getScale: () => ipcRenderer.invoke('get-scale'),
  onLook: (cb) => ipcRenderer.on('look', (_e, data) => cb(data)),
  onDragSwing: (cb) => ipcRenderer.on('drag-swing', (_e, data) => cb(data)),
  onSitMode: (cb) => ipcRenderer.on('sit-mode', (_e, data) => cb(data)),

  // ASR 语音识别
  asrStart: () => ipcRenderer.send('asr:request-start'),
  asrStop: () => ipcRenderer.send('asr:request-stop'),
  onAsrHotkey: (cb) => ipcRenderer.on('asr:hotkey', cb),
  sendAsrAudio: (buf) => ipcRenderer.send('asr:audio', buf),
  onAsrStart: (cb) => ipcRenderer.on('asr:start', cb),
  onAsrStop: (cb) => ipcRenderer.on('asr:stop', cb),
  onAsrPartial: (cb) => ipcRenderer.on('asr:partial', (_e, d) => cb(d)),
  onAsrFinal: (cb) => ipcRenderer.on('asr:final', (_e, d) => cb(d)),
  onAsrError: (cb) => ipcRenderer.on('asr:error', (_e, d) => cb(d)),

  // 对话 / 语音
  chatSend: (id, text) => ipcRenderer.send('chat:send', { id, text }),
  chatReset: () => ipcRenderer.send('chat:reset'),
  chatAbort: () => ipcRenderer.send('chat:abort'),
  chatNote: (text) => ipcRenderer.send('chat:note', text),
  proactiveLine: () => ipcRenderer.invoke('proactive:line'),
  getIdleSeconds: () => ipcRenderer.invoke('sys:idle'),
  speak: (text) => ipcRenderer.invoke('tts:speak', text),
  getConfig: () => ipcRenderer.invoke('config:get'),
  openSettings: () => ipcRenderer.send('open-settings'),
  onConfigChanged: (cb) => ipcRenderer.on('config:changed', (_e, data) => cb(data)),
  onChatDelta: (cb) => ipcRenderer.on('chat:delta', (_e, data) => cb(data)),
  onChatDone: (cb) => ipcRenderer.on('chat:done', (_e, data) => cb(data)),
  onChatError: (cb) => ipcRenderer.on('chat:error', (_e, data) => cb(data)),
});
