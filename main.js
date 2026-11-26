const { app, BrowserWindow, ipcMain, screen, globalShortcut, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const config = require('./src/config');
const { streamChat } = require('./src/llm');
const { synthesize, isConfigured: isTtsConfigured } = require('./src/tts');
const history = require('./src/history');
const { LIGHT } = require('./src/edition');

// 语音播放不需要用户手势（否则排队播放会被 Chromium 拦掉）
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// 固定配置目录：产品名改成“元元桌宠”后会改变 userData 路径，这里保持原目录，避免已保存的密钥丢失
app.setPath('userData', path.join(app.getPath('appData'), 'yuanyuan-pet'));

const WIN_W = 420;
const PET_BASE_H = 440; // 100% 时角色高度（DIP）
const PET_IMG_W = 674; // 原图尺寸，用来算角色的实际可见宽度
const PET_IMG_H = 1200;
const FEET_GAP = 46; // 脚下缩放条占的高度
const TOP_SPACE = 72; // 头顶留给气泡的高度
const BOTTOM_MARGIN = 12; // 窗口底边离屏幕底边的距离
const SCALE_MIN = 0.7;
const SCALE_MAX = 1.3;

let win = null;
let petScale = 1;
let lastLookSent = 0;
let dragTimer = null;
let dragOffset = null;
let dragStartCursor = null;
let saveTimer = null;
let resizeFixTimer = null;

const posFile = () => path.join(app.getPath('userData'), 'position.json');

const clampScale = (s) =>
  Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round((Number(s) || 1) * 100) / 100));

const petHeight = () => Math.round(PET_BASE_H * petScale);
const petWidth = () => Math.round((petHeight() * PET_IMG_W) / PET_IMG_H);
const winHeight = () => petHeight() + FEET_GAP + TOP_SPACE;

function clampRange(v, min, max) {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.min(Math.max(v, lo), hi);
}

function readPos() {
  try {
    return JSON.parse(fs.readFileSync(posFile(), 'utf8'));
  } catch {
    return null;
  }
}

function savePos() {
  if (!win || win.isDestroyed()) return;
  const [x, y] = win.getPosition();
  try {
    fs.writeFileSync(posFile(), JSON.stringify({ v: 2, x, y, scale: petScale }));
  } catch {}
}

function scheduleSavePos() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(savePos, 400);
}

function clampIntoWorkArea(x, y, width, height) {
  const wa = screen.getDisplayMatching({
    x: Math.round(x),
    y: Math.round(y),
    width,
    height,
  }).workArea;

  // 窗口比角色宽，左右各有一块透明留白。允许窗口溢出这块留白，
  // 角色本身才能贴到屏幕左右边缘，否则两侧会各剩一大块拖不过去的死区。
  const sideSlack = Math.max(0, Math.round((width - Math.min(petWidth(), width)) / 2));
  const minX = wa.x - sideSlack;
  const maxX = wa.x + wa.width - width + sideSlack;

  // 竖直方向：窗口顶部是气泡空间（透明），可以让它移出屏幕，
  // 这样角色头顶能贴到屏幕顶边；窗口底边留在工作区内，缩放条不会掉出去。
  const headRoom = Math.max(0, height - FEET_GAP - petHeight());
  const minY = wa.y - headRoom;
  const maxY = wa.y + wa.height - height;

  return {
    x: Math.round(clampRange(x, minX, maxX)),
    y: Math.round(clampRange(y, minY, maxY)),
    wa,
  };
}

// 运行期如果窗口尺寸被系统或缩放变更弄乱了，纠正回设定尺寸（脚底位置保持不动）
function ensureWindowSize(tolerance = 1) {
  if (!win || win.isDestroyed()) return;
  const b = win.getBounds();
  const wantH = winHeight();
  if (Math.abs(b.width - WIN_W) > tolerance || Math.abs(b.height - wantH) > tolerance) {
    const pos = clampIntoWorkArea(b.x, b.y + b.height - wantH, WIN_W, wantH);
    win.setBounds({ x: pos.x, y: pos.y, width: WIN_W, height: wantH });
  }
}

function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  const saved = readPos();
  if (saved && Number.isFinite(saved.scale)) petScale = clampScale(saved.scale);

  const H = winHeight();
  const defaultX = wa.x + wa.width - WIN_W - 30;
  const defaultY = wa.y + wa.height - H - BOTTOM_MARGIN;
  // 旧版坐标是按错误的窗口尺寸算的，不可信，直接回默认右下角
  const keepPos = saved && saved.v === 2 && Number.isFinite(saved.x) && Number.isFinite(saved.y);
  const wantedX = keepPos ? saved.x : defaultX;
  const wantedY = keepPos ? saved.y : defaultY;
  const { x, y } = clampIntoWorkArea(wantedX, wantedY, WIN_W, H);

  win = new BrowserWindow({
    width: WIN_W,
    height: H,
    x,
    y,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });

  win.loadFile('index.html');
  win.once('ready-to-show', () => {
    ensureWindowSize();
    win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
  });

  win.on('moved', scheduleSavePos);
  // 窗口尺寸由我们自己管：被系统改动后纠回来，否则角色会被"钉"在屏幕里拖不动
  win.on('resize', () => {
    clearTimeout(resizeFixTimer);
    resizeFixTimer = setTimeout(() => ensureWindowSize(3), 60);
  });
  win.on('closed', () => {
    win = null;
  });
}

/* ---------- 缩放：改动窗口大小，但脚底位置保持不动 ---------- */

function setPetScale(next) {
  exitSit();
  const s = clampScale(next);
  if (!win || win.isDestroyed()) {
    petScale = s;
    return;
  }
  if (s === petScale) {
    ensureWindowSize();
    scheduleSavePos();
    return;
  }
  ensureWindowSize();
  const old = win.getBounds();
  petScale = s;
  const h = winHeight();
  const { x, y } = clampIntoWorkArea(
    old.x + Math.round((old.width - WIN_W) / 2),
    old.y + old.height - h,
    WIN_W,
    h
  );
  win.setBounds({ x, y, width: WIN_W, height: h });
  scheduleSavePos();
}

/* ---------- 眼神追踪：眼睛跟着鼠标光标 ---------- */

function sendLookAt(px, py) {
  if (!win || win.isDestroyed()) return;
  const now = Date.now();
  if (now - lastLookSent < 40) return;
  lastLookSent = now;
  const b = win.getBounds();
  const headX = b.x + b.width / 2;
  const headY = b.y + b.height - FEET_GAP - petHeight() * 0.75;
  win.webContents.send('look', { dx: px - headX, dy: py - headY });
}

// 每 60ms 取一次光标位置，渲染层再做插值，跟随顺滑且开销很小
setInterval(() => {
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return;
  const p = screen.getCursorScreenPoint();
  sendLookAt(p.x, p.y);

  // 菜单打开时盯住光标：光标离开窗口范围就收起，避免点远处关不掉
  if (menuOpen) {
    const b = win.getBounds();
    const inside = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
    if (inside) {
      menuOutsideSince = 0;
    } else if (!menuOutsideSince) {
      menuOutsideSince = Date.now();
    } else if (Date.now() - menuOutsideSince > 250) {
      menuOpen = false;
      menuOutsideSince = 0;
      applyIgnore();
      win.webContents.send('menu-close');
    }
  }
}, 60);

/* ---------- 拖拽：主进程按光标屏幕坐标移动窗口，并限制在屏幕内 ---------- */

function startDrag() {
  if (!win || win.isDestroyed()) return;
  refreshWindowEdges();
  ensureWindowSize();
  const p = screen.getCursorScreenPoint();
  dragStartCursor = p;
  const b = win.getBounds();
  dragOffset = { dx: p.x - b.x, dy: p.y - b.y };
  clearInterval(dragTimer);
  let swingAcc = 0;
  let swingAt = 0;
  dragTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !dragOffset) return;
    const c = screen.getCursorScreenPoint();

    // 坐着时只是点了一下或抚摸（没真正拖动），保持坐姿不动
    if (sitMode) {
      const moved = Math.abs(c.x - dragStartCursor.x) + Math.abs(c.y - dragStartCursor.y);
      if (moved <= 55) return;
      exitSit();
    }

    const cur = win.getBounds();
    const pos = clampIntoWorkArea(c.x - dragOffset.dx, c.y - dragOffset.dy, cur.width, cur.height);
    if (pos.x !== cur.x || pos.y !== cur.y || cur.width !== WIN_W || cur.height !== winHeight()) {
      win.setBounds({ x: pos.x, y: pos.y, width: WIN_W, height: winHeight() });
    }

    // 把横向移动发给渲染层，让角色像挂件一样甩动
    swingAcc += pos.x - cur.x;
    const now = Date.now();
    if (now - swingAt > 48) {
      if (swingAcc !== 0) win.webContents.send('drag-swing', { dx: swingAcc });
      swingAcc = 0;
      swingAt = now;
    }
  }, 16);
}

function endDrag() {
  clearInterval(dragTimer);
  dragTimer = null;
  dragOffset = null;

  // 坐着时只是点了一下，保持坐姿
  if (sitMode) {
    scheduleSavePos();
    return;
  }

  // 松手时如果贴着某个窗口的上沿，就坐上去
  const cursor = screen.getCursorScreenPoint();
  const edge = findWindowEdge(cursor);
  if (edge) {
    enterSit(edge, cursor.x);
  } else {
    scheduleSavePos();
  }
}

/* ---------- 坐在窗口上沿 ---------- */

const SEAT_RATIO = 0.73; // 坐姿图里臀部接触线在画面高度的 73% 处
const SNAP_DIST = 42; // 光标离窗口上沿多近算贴合
const SNAP_SIDE_MARGIN = 80; // 光标离窗口左右边缘的最小距离
const SIT_MAX_SCALE = 1.001; // 放大到 100% 以上就不让坐，否则屏幕放不下

let sitMode = false;
let sitAnchor = null; // { h: 窗口句柄, offsetX: 相对窗口左边的偏移 }
let sitTimer = null;
let edgeRects = [];
let probe = null;
let probeBuf = '';
let probeWaiters = [];

function startWindowProbe() {
  if (probe) return;
  const script = path.join(__dirname, 'scripts', 'list_windows.ps1');
  probe = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  probe.stdout.setEncoding('utf8');
  probe.stdout.on('data', (chunk) => {
    probeBuf += chunk;
    let idx;
    while ((idx = probeBuf.indexOf('\n')) >= 0) {
      const line = probeBuf.slice(0, idx).trim();
      probeBuf = probeBuf.slice(idx + 1);
      if (!line) continue;
      const waiter = probeWaiters.shift();
      if (waiter) waiter(line);
    }
  });
  probe.on('exit', () => {
    probe = null;
    probeWaiters = [];
  });

  refreshWindowEdges(); // 首次调用要 JIT，启动时先热一下
}

function requestWindows(timeout = 1200) {
  return new Promise((resolve) => {
    if (!probe || probe.killed) return resolve([]);
    const timer = setTimeout(() => resolve([]), timeout);
    probeWaiters.push((line) => {
      clearTimeout(timer);
      try {
        const data = JSON.parse(line);
        resolve(Array.isArray(data) ? data : []);
      } catch {
        resolve([]);
      }
    });
    probe.stdin.write('list\n');
  });
}

async function refreshWindowEdges() {
  const list = await requestWindows();
  if (list.length) edgeRects = list;
  return edgeRects;
}

function findWindowEdge(cursor) {
  if (!edgeRects.length) return null;
  if (petScale > SIT_MAX_SCALE) return null;
  const sf = screen.getDisplayNearestPoint(cursor).scaleFactor || 1;
  let best = null;

  for (const w of edgeRects) {
    const left = w.l / sf;
    const right = w.r / sf;
    const top = w.t / sf;

    if (cursor.x < left + SNAP_SIDE_MARGIN || cursor.x > right - SNAP_SIDE_MARGIN) continue;
    if (Math.abs(cursor.y - top) > SNAP_DIST) continue;

    // 坐上去以后头顶必须在屏幕内，否则放弃（全屏窗口的上沿为 0，会自动被这条规则排除）
    const headY = top - SEAT_RATIO * petHeight();
    const wa = screen.getDisplayNearestPoint({ x: cursor.x, y: Math.max(top, 0) }).workArea;
    if (headY < wa.y) continue;

    if (!best || Math.abs(cursor.y - top) < Math.abs(cursor.y - best.top)) {
      best = { top, left, right, h: w.h };
    }
  }

  return best;
}

function enterSit(edge, cursorX) {
  if (!win || win.isDestroyed()) return;
  if (petScale > SIT_MAX_SCALE) return;
  const H = winHeight();
  const y = Math.round(edge.top - TOP_SPACE - SEAT_RATIO * petHeight());
  let x = Math.round(cursorX - WIN_W / 2);
  x = Math.min(Math.max(x, Math.round(edge.left - 20)), Math.round(edge.right - WIN_W + 20));

  win.setBounds({ x, y, width: WIN_W, height: H });
  sitMode = true;
  sitAnchor = { h: edge.h, offsetX: x - edge.left };
  startSitTracking();
  win.webContents.send('sit-mode', { on: true });
  savePos();
}

// 坐着时持续跟着目标窗口走，窗口消失/太高就站起来
function startSitTracking() {
  clearInterval(sitTimer);
  sitTimer = setInterval(async () => {
    if (!sitMode || !sitAnchor || !win || win.isDestroyed()) return;
    if (dragTimer) return; // 正在拖她，先让拖拽逻辑接管

    const list = await refreshWindowEdges();
    if (!sitMode) return;
    const target = list.find((i) => i.h === sitAnchor.h);
    if (!target) return dropOffWindow();

    const sf = screen.getDisplayNearestPoint({ x: target.l, y: target.t }).scaleFactor || 1;
    const top = target.t / sf;
    const left = target.l / sf;
    const right = target.r / sf;
    const headY = top - SEAT_RATIO * petHeight();
    const wa = screen.getDisplayNearestPoint({ x: left + 10, y: Math.max(top, 0) }).workArea;
    if (headY < wa.y) return dropOffWindow(); // 窗口被抬太高，会顶出屏幕

    let x = Math.round(left + sitAnchor.offsetX);
    x = Math.min(Math.max(x, Math.round(left - 20)), Math.round(right - WIN_W + 20));
    const y = Math.round(top - TOP_SPACE - SEAT_RATIO * petHeight());
    const cur = win.getBounds();
    if (cur.x !== x || cur.y !== y) win.setBounds({ x, y, width: WIN_W, height: winHeight() });
  }, 150);
}

function dropOffWindow() {
  exitSit();
  if (win && !win.isDestroyed()) {
    const b = win.getBounds();
    const p = clampIntoWorkArea(b.x, b.y, b.width, b.height);
    if (p.x !== b.x || p.y !== b.y) win.setBounds({ ...b, x: p.x, y: p.y });
  }
  scheduleSavePos();
}

function exitSit() {
  if (!sitMode) return;
  sitMode = false;
  sitAnchor = null;
  clearInterval(sitTimer);
  sitTimer = null;
  if (win && !win.isDestroyed()) win.webContents.send('sit-mode', { on: false });
}

/* ---------- IPC ---------- */

// 菜单打开期间窗口强制可点，避免透明区域穿透导致点空白没反应
let ignoreRequested = true;
let menuOpen = false;
let menuOutsideSince = 0;

function applyIgnore() {
  if (!win || win.isDestroyed()) return;
  win.setIgnoreMouseEvents(menuOpen ? false : ignoreRequested, { forward: true });
}

ipcMain.on('ignore-mouse', (_e, ignore) => {
  ignoreRequested = !!ignore;
  applyIgnore();
});

ipcMain.on('menu-open', (_e, open) => {
  menuOpen = !!open;
  menuOutsideSince = 0;
  applyIgnore();
});

ipcMain.on('drag-start', () => startDrag());
ipcMain.on('drag-end', () => endDrag());

ipcMain.on('set-scale', (_e, scale) => setPetScale(scale));

ipcMain.handle('get-scale', () => petScale);

// 回到右下角：先按当前缩放算准窗口尺寸，再定位，避免用完旧尺寸把角色下半身推到屏幕外
function resetPosition() {
  if (!win || win.isDestroyed()) return;
  exitSit();
  const wa = screen.getPrimaryDisplay().workArea;
  const H = winHeight();
  const x = wa.x + wa.width - WIN_W - 30;
  const y = wa.y + wa.height - H - BOTTOM_MARGIN;
  win.setBounds({ x, y, width: WIN_W, height: H });
  savePos();
}

ipcMain.on('reset-pos', resetPosition);

/* ---------- 对话 / 语音 ---------- */

// 让她知道当前时间等基本信息，被问到时能如实回答
function nowBrief() {
  const now = new Date();
  const week = ['日', '一', '二', '三', '四', '五', '六'][now.getDay()];
  const p = (n) => String(n).padStart(2, '0');
  const h = now.getHours();
  const period = h < 6 ? '凌晨' : h < 12 ? '上午' : h < 14 ? '中午' : h < 18 ? '下午' : '晚上';
  return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 星期${week} ${period}${p(h)}:${p(now.getMinutes())}`;
}

let chatHistory = [];
let chatAbort = null;

ipcMain.on('chat:send', async (_e, { id, text }) => {
  if (!text || !text.trim()) return;
  const cfg = config.get();

  // 上一轮还没结束就打断
  if (chatAbort) {
    chatAbort.abort();
    chatAbort = null;
  }
  chatAbort = new AbortController();

  const systemContent = [
    cfg.persona,
    '请始终用简体中文回复，不要用繁体字。',
    `现在是${nowBrief()}（用户电脑的本地时间），你以此为准确认时间、日期和早中晚。`,
    `你当前挂载的会话模型是 ${cfg.llm.provider} 的 ${cfg.llm.model}。`,
    '你没有查询 API 余额的接口，查不到真实余额；用户问余额时要如实说无法查询，并建议去对应厂商控制台查看（MiniMax：账户管理→余额；阿里云百炼：费用中心），不要编造数字。',
  ].join('\n');

  const messages = [
    { role: 'system', content: systemContent },
    ...chatHistory,
    { role: 'user', content: text.trim() },
  ];

  const send = (channel, payload) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  };

  try {
    const full = await streamChat({
      cfg,
      messages,
      signal: chatAbort.signal,
      onDelta: (delta) => send('chat:delta', { id, text: delta }),
    });

    chatHistory.push({ role: 'user', content: text.trim() });
    chatHistory.push({ role: 'assistant', content: full });
    const keep = Math.max(2, (cfg.llm.maxHistory || 10) * 2);
    if (chatHistory.length > keep) chatHistory = chatHistory.slice(-keep);

    history.append('user', text.trim());
    history.append('assistant', full);

    send('chat:done', { id, text: full });
  } catch (err) {
    if (err?.name === 'AbortError') return;
    send('chat:error', { id, message: String(err?.message || err) });
  } finally {
    chatAbort = null;
  }
});

ipcMain.on('chat:reset', () => {
  chatHistory = [];
  if (chatAbort) {
    chatAbort.abort();
    chatAbort = null;
  }
});

// 只中止当前这轮生成，保留之前的对话上下文（点击打断用）
ipcMain.on('chat:abort', () => {
  if (chatAbort) {
    chatAbort.abort();
    chatAbort = null;
  }
});

// 她主动说的话也记进历史，用户接一句时能连贯
ipcMain.on('chat:note', (_e, text) => {
  const t = String(text || '').trim();
  if (!t) return;
  chatHistory.push({ role: 'assistant', content: t });
  const keep = Math.max(2, (config.get().llm.maxHistory || 10) * 2);
  if (chatHistory.length > keep) chatHistory = chatHistory.slice(-keep);
  history.append('assistant', t);
});

// 主动闲聊专用：临时生成一句，不污染正常对话流，超时直接放弃
ipcMain.handle('proactive:line', async () => {
  const cfg = config.get();
  const provider = cfg.llm.provider || 'dashscope';
  const chatKey = provider === 'dashscope' ? cfg.dashscopeKey : cfg.providerKeys?.[provider];
  if (!chatKey) return { ok: false };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 2500);
  try {
    const text = await streamChat({
      cfg,
      messages: [
        {
          role: 'system',
          content:
            cfg.persona +
            '\n现在用户已经很久没理你了，你要主动说一句话。不要提问，不要复述历史，20 到 35 个字。',
        },
        { role: 'user', content: '（周围很安静，用户一直没说话）' },
      ],
      signal: ac.signal,
    });
    const line = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return line ? { ok: true, text: line } : { ok: false };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
});

// 系统空闲秒数：用来区分"人在但坐太久"和"人不在"
ipcMain.handle('sys:idle', () => {
  try {
    return powerMonitor.getSystemIdleTime();
  } catch {
    return 0;
  }
});

/* ---------- 语音识别 ASR（本地 faster-whisper，免费离线） ---------- */

const ASR_PY = path.join(__dirname, 'src', 'whisper_asr.py');
const ASR_TMP = path.join(os.tmpdir(), 'yuanyuan-asr');
const ASR_RATE = 16000;
const ASR_MAX_BYTES = ASR_RATE * 2 * 20; // 最多保留 20 秒

let asrProc = null;
let asrReady = false;
let asrReadyWaiters = [];
let asrPending = null;
let asrRecording = false;
let asrBusy = false;
let asrSilenceTimer = null;
let asrMaxTimer = null;
let asrStartedAt = 0;
let asrPcm = [];
let asrBytes = 0;
let asrSpeech = false;
let asrSilenceMs = 0;
let asrVoiceMs = 0;
let asrNoise = 300;

function asrSend(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function ensureAsrProc() {
  if (asrProc) return;
  try { fs.mkdirSync(ASR_TMP, { recursive: true }); } catch {}
  asrProc = spawn('python', [ASR_PY], {
    env: {
      ...process.env,
      HF_ENDPOINT: process.env.HF_ENDPOINT || 'https://hf-mirror.com',
      PYTHONIOENCODING: 'utf-8',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let buf = '';
  asrProc.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line === 'READY') {
        asrReady = true;
        asrReadyWaiters.forEach((w) => w.resolve());
        asrReadyWaiters = [];
      } else if (line.startsWith('RESULT:')) {
        const text = line.slice(7).trim();
        if (asrPending) { asrPending.resolve(text); asrPending = null; }
      } else if (line.startsWith('ERROR:')) {
        const message = line.slice(6).trim();
        if (asrPending) { asrPending.reject(new Error(message)); asrPending = null; }
        else asrSend('asr:error', { message });
      }
    }
  });

  asrProc.stderr.on('data', () => {}); // 模型下载进度，不打扰用户

  asrProc.on('exit', () => {
    asrProc = null;
    asrReady = false;
    asrReadyWaiters.forEach((w) => w.reject(new Error('识别进程退出了')));
    asrReadyWaiters = [];
    if (asrPending) { asrPending.reject(new Error('识别进程退出了')); asrPending = null; }
  });
}

function waitAsrReady() {
  if (asrReady) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('识别模型还在加载，稍等片刻再试')), 180000);
    asrReadyWaiters.push({
      resolve: () => { clearTimeout(timer); resolve(); },
      reject: (e) => { clearTimeout(timer); reject(e); },
    });
  });
}

async function transcribeWav(wavPath) {
  if (LIGHT) return transcribeDeepseek(wavPath);
  ensureAsrProc();
  await waitAsrReady();
  return new Promise((resolve, reject) => {
    asrPending = { resolve, reject };
    asrProc.stdin.write(wavPath + '\n');
  });
}

// 轻量版：直接调用 DeepSeek 语音识别，不依赖本地模型
async function transcribeDeepseek(wavPath) {
  const cfg = config.get();
  const key = cfg.providerKeys?.deepseek;
  if (!key) throw new Error('还没有填写 DeepSeek API Key');
  const buf = fs.readFileSync(wavPath);
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'audio/wav' }), 'speech.wav');
  const res = await fetch('https://api.deepseek.com/v1/tools/asr', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`语音识别失败 ${res.status}：${body.slice(0, 120)}`);
  }
  const data = await res.json();
  return String(data.text || '').trim();
}

function asrTailBytes(n) {
  const out = [];
  let need = n;
  for (let i = asrPcm.length - 1; i >= 0 && need > 0; i--) {
    const buf = asrPcm[i];
    if (buf.length <= need) {
      out.unshift(buf);
      need -= buf.length;
    } else {
      out.unshift(buf.subarray(buf.length - need));
      need = 0;
    }
  }
  return Buffer.concat(out);
}

function pcmRms(buf) {
  const count = buf.length >> 1;
  if (!count) return 0;
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const v = buf.readInt16LE(i * 2);
    sum += v * v;
  }
  return Math.sqrt(sum / count);
}

function pcmToWav(chunks) {
  const data = Buffer.concat(chunks);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(ASR_RATE, 24);
  header.writeUInt32LE(ASR_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function clearAsrTimers() {
  clearInterval(asrSilenceTimer);
  clearTimeout(asrMaxTimer);
}

// 说完一段就停录，交给本地 Whisper 识别
async function finishAsrCapture(hasSpeech) {
  if (!asrRecording) return;
  asrRecording = false;
  clearAsrTimers();
  const chunks = asrPcm;
  const spoke = hasSpeech && asrSpeech && asrVoiceMs >= 300;
  asrPcm = [];
  asrBytes = 0;
  asrSend('asr:stop');
  if (!spoke) {
    asrSend('asr:final', { text: '' });
    return;
  }
  asrBusy = true;
  const wavPath = path.join(ASR_TMP, `seg-${Date.now()}.wav`);
  try {
    fs.writeFileSync(wavPath, pcmToWav(chunks));
    const text = await transcribeWav(wavPath);
    asrSend('asr:final', { text });
  } catch (err) {
    asrSend('asr:error', { message: err.message || String(err) });
  } finally {
    asrBusy = false;
    fs.unlink(wavPath, () => {});
  }
}

function asrTick() {
  if (!asrRecording) return;
  const rms = pcmRms(asrTailBytes(ASR_RATE * 2 / 10)); // 最近 100ms
  const voiced = rms > Math.max(320, asrNoise * 3);
  if (voiced) {
    asrSpeech = true;
    asrSilenceMs = 0;
    asrVoiceMs += 100;
  } else if (asrSpeech) {
    asrSilenceMs += 100;
    if (asrSilenceMs >= 700) {
      finishAsrCapture(true);
      return;
    }
  } else {
    // 没人说话时缓慢更新噪声基线
    asrNoise = asrNoise * 0.9 + rms * 0.1;
  }
  const elapsed = Date.now() - asrStartedAt;
  if (!asrSpeech && elapsed > 8000) finishAsrCapture(false);
  else if (elapsed > 19000) finishAsrCapture(true);
}

function startAsr() {
  if (asrRecording || asrBusy) return;
  if (!LIGHT) ensureAsrProc();
  asrRecording = true;
  asrStartedAt = Date.now();
  asrPcm = [];
  asrBytes = 0;
  asrSpeech = false;
  asrSilenceMs = 0;
  asrVoiceMs = 0;
  asrNoise = 300;
  asrSend('asr:start');
  asrSilenceTimer = setInterval(asrTick, 100);
  asrMaxTimer = setTimeout(() => finishAsrCapture(true), 20000);
}

function stopAsr(notify = true) {
  asrRecording = false;
  clearAsrTimers();
  asrPcm = [];
  asrBytes = 0;
  if (notify) asrSend('asr:stop');
}

ipcMain.on('asr:audio', (_e, buf) => {
  if (!asrRecording) return;
  const chunk = Buffer.from(buf);
  asrPcm.push(chunk);
  asrBytes += chunk.length;
  while (asrBytes > ASR_MAX_BYTES && asrPcm.length > 1) {
    asrBytes -= asrPcm.shift().length;
  }
});

ipcMain.on('asr:request-start', () => startAsr());
ipcMain.on('asr:request-stop', () => stopAsr(true));

// 完整版提前加载本地识别模型，首次开语音不用等；轻量版走云端，不加载
app.whenReady().then(() => { if (!LIGHT) ensureAsrProc(); });
app.on('will-quit', () => { if (asrProc) { try { asrProc.kill(); } catch {} } });

ipcMain.handle('tts:speak', async (_e, text) => {
  try {
    const cfg = config.get();
    // 没配当前厂商的密钥时只显示文字，不报错、不生成语音
    if (!isTtsConfigured(cfg)) return { ok: true, skipped: true };
    const { buffer, durationMs, mime } = await synthesize({ cfg, text });
    return {
      ok: true,
      engine: cfg.tts.provider || 'minimax',
      audio: buffer.toString('base64'),
      durationMs,
      mime,
      // 千问接口不直接调节语速，在播放器端调整
      playbackRate: cfg.tts.provider === 'qwen' ? cfg.tts.speed || 1 : 1,
    };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
});

ipcMain.handle('config:get', () => config.publicView());

/* ---------- 设置窗口 ---------- */

let settingsWin = null;

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 480,
    // 轻量版设置项更少，窗口相应收矮
    height: LIGHT ? 740 : 860,
    resizable: false,
    maximizable: false,
    title: '元元设置',
    backgroundColor: '#fdfbf9',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'settings-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.loadFile('settings.html');
  settingsWin.once('ready-to-show', () => {
    if (!settingsWin || settingsWin.isDestroyed()) return;
    settingsWin.show();
    settingsWin.focus();
  });
  settingsWin.on('closed', () => {
    settingsWin = null;
  });
}

ipcMain.on('open-settings', openSettings);

// 设置页使用脱敏后的展示字段；密钥只显示“已保存”，不回传原文
ipcMain.handle('settings:load', () => config.publicView());

ipcMain.handle('settings:save', (_e, patch) => {
  config.update(patch);
  const view = config.publicView();
  if (win && !win.isDestroyed()) win.webContents.send('config:changed', view);
  return view;
});

ipcMain.on('settings:close', () => {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
});

ipcMain.on('quit', () => {
  savePos();
  app.quit();
});

/* ---------- 生命周期 ---------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      win.showInactive();
      win.setAlwaysOnTop(true, 'screen-saver');
    }
  });

  app.whenReady().then(() => {
    history.clear(); // 启动清空，跨会话不延续
    createWindow();
    startWindowProbe();
    const cfg = config.get();
    // 全局快捷键与菜单开关共用一套连续语音模式
    const ok = globalShortcut.register(cfg.hotkey || 'Alt+Q', () => {
      asrSend('asr:hotkey');
    });
    if (!ok) console.warn('[hotkey] 注册失败:', cfg.hotkey);
    // 首次运行缺少当前所需的密钥，直接把设置窗口弹出来
    const view = config.publicView();
    const ttsReady = view.ttsProvider === 'windows' || view.hasMinimaxKey;
    if (!view.hasChatKey || !view.hasDashscopeKey || !ttsReady) {
      setTimeout(openSettings, 700);
    }
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    savePos();
    history.clear(); // 退出也清，确保跨会话不延续
    clearInterval(dragTimer);
    clearTimeout(resizeFixTimer);
    stopAsr(true);
    globalShortcut.unregisterAll();
  });
}
