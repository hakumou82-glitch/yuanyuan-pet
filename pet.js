(() => {
  const api = window.pet || {
    setIgnore() {},
    setMenuOpen() {},
    onMenuClose() {},
    dragStart() {},
    dragEnd() {},
    resetPos() {},
    quit() {},
    setScale() {},
    getScale: () => Promise.resolve(1),
    onLook() {},
    onDragSwing() {},
    onSitMode() {},
    chatSend() {},
    chatReset() {},
    speak: () => Promise.resolve({ ok: false }),
    getConfig: () => Promise.resolve({}),
    openSettings() {},
    onConfigChanged() {},
    onChatDelta() {},
    onChatDone() {},
    onChatError() {},
    chatNote() {},
    proactiveLine: () => Promise.resolve({ ok: false }),
    getIdleSeconds: () => Promise.resolve(0),
    asrStart() {},
    asrStop() {},
    onAsrHotkey() {},
    sendAsrAudio() {},
    onAsrStart() {},
    onAsrStop() {},
    onAsrPartial() {},
    onAsrFinal() {},
    onAsrError() {},
  };

  const $ = (sel) => document.querySelector(sel);
  const anchor = $('#petAnchor');
  const petBody = $('#petBody');
  const petHop = $('#petHop');
  const lookLayer = $('#petLook');
  const fxLayer = $('#petFx');
  const petBase = $('#petBase');
  const bubble = $('#bubble');
  const bubbleText = $('#bubbleText');
  const bubbleInput = $('#bubbleInput');
  const heartsBox = $('#hearts');
  const menu = $('#menu');
  const exerciseSub = $('#exerciseSub');
  const exerciseBtn = $('#exerciseBtn');
  const sizeBar = $('#sizeBar');
  const sizeLabel = $('#sizeLabel');
  const sizeRange = $('#sizeRange');
  const gazeState = $('#gazeToggle');
  const qigongState = $('#qigongToggle');
  const talkState = $('#talkToggle');
  const dndState = $('#dndToggle');
  const animVideos = [$('#petAnim')];
  let animVideo = animVideos[0];
  const zhuangLayer = $('#petZhuang');

  const ANIM_FILES = {
    kaihe: 'assets/yuanyuan/anim/kaihe.webm',
    chenqi: 'assets/yuanyuan/anim/chenqi.webm',
  };

  /* ---------------- 表情帧 ----------------
     把同构图、只改眼睛的透明 PNG 放到 assets/yuanyuan/ 下即可自动启用：
     blink / smile / look-left / look-right / look-up / look-down /
     look-up-left / look-up-right / look-down-left / look-down-right
     缺少的帧会自动跳过，不会报错。 */

  const FRAME_FILES = {
    blink: 'assets/yuanyuan/blink.png',
    sitBlink: 'assets/yuanyuan/sit-blink.png',
    smile: 'assets/yuanyuan/smile.png',
    left: 'assets/yuanyuan/look-left.png',
    right: 'assets/yuanyuan/look-right.png',
    up: 'assets/yuanyuan/look-up.png',
    down: 'assets/yuanyuan/look-down.png',
    upLeft: 'assets/yuanyuan/look-up-left.png',
    upRight: 'assets/yuanyuan/look-up-right.png',
    downLeft: 'assets/yuanyuan/look-down-left.png',
    downRight: 'assets/yuanyuan/look-down-right.png',
  };

  const frames = {};

  Object.entries(FRAME_FILES).forEach(([key, src]) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0) frames[key] = img;
    };
    img.src = src;
  });

  let fxTimer = null;

  function flashFrame(name, ms) {
    const frame = frames[name];
    if (!frame) return;
    fxLayer.src = frame.src;
    fxLayer.classList.add('show');
    document.body.classList.add('fx-on');
    clearTimeout(fxTimer);
    fxTimer = setTimeout(() => {
      fxLayer.classList.remove('show');
      document.body.classList.remove('fx-on');
    }, ms);
  }

  /* ---------------- 放大缩小 ----------------
     与主进程约定：100% 对应角色高 440px，窗口随角色尺寸一起变化，
     但脚底位置保持不动。 */

  const PET_BASE_H = 440;
  const SCALE_MIN = 0.7;
  const SCALE_MAX = 1.3;

  const root = document.documentElement;
  let petScale = 1;
  let barTimer = null;

  const clampScale = (s) => Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(s * 100) / 100));

  function applyScale(next, notify = true) {
    petScale = clampScale(next);
    root.style.setProperty('--pet-h', `${Math.round(PET_BASE_H * petScale)}px`);
    sizeLabel.textContent = `${Math.round(petScale * 100)}%`;
    const v = String(Math.round(petScale * 100));
    if (sizeRange.value !== v) sizeRange.value = v;
    if (notify) api.setScale(petScale);
  }

  function revealBar(ms = 2200) {
    document.body.classList.add('bar-open');
    clearTimeout(barTimer);
    barTimer = setTimeout(() => document.body.classList.remove('bar-open'), ms);
  }

  // 调完滑块后把缩放条"钉住"，只有点别处才收起；不依赖任何定时器
  function holdBar() {
    document.body.classList.add('bar-open', 'bar-pinned');
    clearTimeout(barTimer);
    barTimer = null;
  }

  function hideBar() {
    if (!document.body.classList.contains('bar-pinned')) return;
    clearTimeout(barTimer);
    barTimer = null;
    document.body.classList.remove('bar-open', 'bar-pinned');
  }

  let scaleRaf = 0;

  sizeRange.addEventListener('input', () => {
    if (scaleRaf) return;
    scaleRaf = requestAnimationFrame(() => {
      scaleRaf = 0;
      applyScale(Number(sizeRange.value) / 100);
      holdBar();
    });
  });

  sizeBar.addEventListener('pointerdown', () => {
    // 拖滑块期间保持窗口可点，否则指针一旦滑出感应区就会穿透，拖动会中断
    state.scaling = true;
    api.setIgnore(false);
    holdBar();
  });

  /* ---------------- 台词 ---------------- */

  const CLICK_LINES = [
    '元元在这儿呀～',
    '嗨，今天也见到你啦！',
    '别太累啦，元元陪着你。',
    '你在忙什么呀？',
    '嘿嘿，被发现了。',
    '记得喝口水呀。',
    '元元会一直在这儿哦。',
    '要不要休息一下眼睛？',
    '今天也超级棒！',
  ];

  const PET_LINES = [
    '唔…好舒服～',
    '再摸一下嘛。',
    '摸摸头，元气 +1！',
    '嘿嘿，头发要乱啦。',
    '元元最喜欢你啦。',
    '呼噜呼噜…',
  ];

  let lastClickLine = -1;
  let lastPetLine = -1;

  function pickLine(list, last) {
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === last) i = (i + 1) % list.length;
    return { text: list[i], index: i };
  }

  /* ---------------- 气泡 ---------------- */

  let sayTimer = null;

  function say(text, ms = 2800) {
    bubbleText.textContent = text;
    bubble.classList.remove('show', 'editing', 'thinking');
    void bubble.offsetWidth;
    bubble.classList.add('show');
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => bubble.classList.remove('show'), ms);
  }

  function hideBubble() {
    clearTimeout(sayTimer);
    bubble.classList.remove('show', 'editing', 'thinking');
  }

  /* ---------------- 和元元聊天 ---------------- */

  let chatOpen = false;
  let chatBusy = false;
  let chatReqId = 0;
  let chatStream = '';
  let replyPages = [];
  let replyPageIndex = 0;
  let pageTimer = null;
  let voiceOn = true;
  let hasKeys = true;
  let voiceMode = false; // 连续语音聊天模式：说完自动继续听，直到手动关闭

  // 当前会话厂商没有填 Key 时，聊天入口置灰
  function setHasKeys(next) {
    hasKeys = !!next;
    const btn = document.querySelector('[data-act="talk"]');
    if (btn) {
      btn.classList.toggle('disabled', !hasKeys);
      btn.setAttribute('aria-disabled', String(!hasKeys));
    }
  }

  let speech = null;
  let speechQueue = [];
  let speechRunning = false;
  let ttsBuffer = ''; // 流式回复里还没送去合成的部分
  let spokenHistory = ''; // 最近真正念出来的内容，用来识别外放回声
  let lastSpeechEndAt = 0;

  function openChat() {
    if (chatOpen) return;
    if (!hasKeys) {
      api.openSettings();
      say('先把密钥填一下吧');
      return;
    }
    chatOpen = true;
    chatBusy = false;
    chatStream = '';
    stopAnim();
    stopSpeaking();
    bubble.classList.add('show', 'editing');
    bubbleText.textContent = '';
    bubbleInput.value = '';
    api.setIgnore(false);
    bubbleInput.focus();
  }

  function closeChat() {
    if (!chatOpen) return;
    chatOpen = false;
    chatBusy = false;
    bubbleInput.blur();
    hideBubble();
    updateInteractive();
  }

  function sendChat() {
    const text = bubbleInput.value.trim();
    if (!text || chatBusy) return;
    bubbleInput.value = '';
    chatBusy = true;
    chatStream = '';
    replyPages = [];
    replyPageIndex = 0;
    clearTimeout(pageTimer);
    ttsBuffer = '';
    chatReqId += 1;
    stopSpeaking();
    bubble.classList.remove('editing');
    bubble.classList.add('show', 'thinking');
    bubbleText.textContent = '';
    api.chatSend(chatReqId, text);
  }

  function finishReply() {
    chatBusy = false;
    clearTimeout(sayTimer);
    if (voiceMode) {
      // 连续语音模式不收气泡；朗读结束后自动开始下一轮聆听
      if (!voiceOn || (!speechRunning && speechQueue.length === 0)) {
        sayTimer = setTimeout(resumeVoiceListening, 900);
      }
      return;
    }
    if (voiceOn) {
      // 语音还在播：等念完再收气泡，文字停在最后一页，不会提前播完
      const waitSpeechEnd = () => {
        if (speechRunning || speechQueue.length) {
          sayTimer = setTimeout(waitSpeechEnd, 300);
          return;
        }
        chatOpen = false;
        hideBubble();
        updateInteractive();
      };
      sayTimer = setTimeout(waitSpeechEnd, 1200);
      return;
    }
    // 没开语音：还在翻页的长回复，等翻完再收气泡
    const remaining = replyPages.slice(replyPageIndex).reduce((n, p) => n + pageDwell(p), 0);
    sayTimer = setTimeout(() => {
      chatOpen = false;
      hideBubble();
      updateInteractive();
    }, 6500 + remaining);
  }

  function splitSentences(text) {
    return text
      .split(/(?<=[。！？!?…\n])/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  // 外放时麦克风会把元元自己的朗读又收进来；识别结果和刚说的话高度重合就当成回声丢掉
  function normalizeText(s) {
    return (s || '').replace(/[\s，。！？、,.!?…；;：:"“”‘’'（）()《》\-—]/g, '');
  }

  function isEchoOfReply(said) {
    const s = normalizeText(said);
    if (s.length < 5) return false;
    if (Date.now() - lastSpeechEndAt > 8000) return false;
    const recent = normalizeText(spokenHistory);
    if (!recent) return false;
    if (recent.includes(s)) return true;
    const tail = recent.slice(-80);
    return s.length >= 8 && tail.length >= 8 && s.includes(tail);
  }

  // 气泡两行大约能放下的字数；长回复分页，像翻气泡一样依次显示
  const PAGE_CHARS = 40;

  function paginateReply(text) {
    const pages = [];
    let current = '';
    for (const sentence of splitSentences(text)) {
      if (sentence.length > PAGE_CHARS) {
        if (current) { pages.push(current); current = ''; }
        for (let i = 0; i < sentence.length; i += PAGE_CHARS) {
          pages.push(sentence.slice(i, i + PAGE_CHARS));
        }
        continue;
      }
      if (current && (current + sentence).length > PAGE_CHARS) {
        pages.push(current);
        current = sentence;
      } else {
        current += sentence;
      }
    }
    if (current) pages.push(current);
    return pages.length ? pages : [''];
  }

  function pageDwell(text) {
    return Math.max(1700, (text || '').length * 110);
  }

  function renderReplyPage() {
    replyPages = paginateReply(chatStream);
    if (replyPageIndex > replyPages.length - 1) replyPageIndex = replyPages.length - 1;
    bubbleText.textContent = replyPages[replyPageIndex] || '';
  }

  function scheduleReplyPage() {
    clearTimeout(pageTimer);
    if (replyPageIndex >= replyPages.length - 1) return;
    pageTimer = setTimeout(() => {
      replyPageIndex += 1;
      renderReplyPage();
      scheduleReplyPage();
    }, pageDwell(replyPages[replyPageIndex]));
  }

  function resumeVoiceListening() {
    if (!voiceMode || asrListening || chatBusy) return;
    if (speechRunning || speechQueue.length) return; // 还在念就别开麦
    api.asrStart();
  }

  // 回复是流式到达的：凑够一句就立刻切成小块送去合成，一块对应一次朗读、一页气泡
  function drainSpeechBuffer(final = false) {
    const re = /[^。！？!?…\n]+[。！？!?…\n]+/g;
    let m;
    let consumed = 0;
    const chunks = [];
    while ((m = re.exec(ttsBuffer))) {
      for (const page of paginateReply(m[0].trim())) chunks.push(page);
      consumed = re.lastIndex;
    }
    if (consumed) ttsBuffer = ttsBuffer.slice(consumed);
    if (final && ttsBuffer.trim()) {
      for (const page of paginateReply(ttsBuffer.trim())) chunks.push(page);
      ttsBuffer = '';
    }
    return chunks;
  }

  function pumpSpeech(final = false) {
    if (!voiceOn) {
      ttsBuffer = '';
      return;
    }
    const chunks = drainSpeechBuffer(final);
    if (chunks.length) {
      speechQueue.push(...chunks);
      playNextSpeech();
    }
  }

  // Windows 自带语音：直接使用系统已安装的 SAPI 声音，不消耗 API 额度
  function playWindowsSpeech(text, options) {
    if (!('speechSynthesis' in window)) {
      speechRunning = false;
      playNextSpeech();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const selected = voices.find((v) => v.voiceURI === options.voice || v.name === options.voice);
    if (selected) utterance.voice = selected;
    utterance.lang = selected?.lang || 'zh-CN';
    utterance.rate = Number(options.speed) || 1;
    utterance.pitch = 1;
    utterance.volume = 1;

    speech = { pause: () => window.speechSynthesis.cancel() };
    document.body.classList.add('speaking');
    const done = () => {
      speech = null;
      speechRunning = false;
      playNextSpeech();
    };
    utterance.onend = done;
    utterance.onerror = done;
    window.speechSynthesis.speak(utterance);
  }

  async function playNextSpeech() {
    if (speechRunning) return;
    const line = speechQueue.shift();
    if (!line) {
      document.body.classList.remove('speaking');
      lastSpeechEndAt = Date.now();
      if (voiceMode && !chatBusy) {
        clearTimeout(sayTimer);
        // 多留一点静默，避免麦克风把她自己的尾音收进去
        sayTimer = setTimeout(resumeVoiceListening, 900);
      }
      return;
    }
    speechRunning = true;
    spokenHistory = (spokenHistory + line).slice(-600);
    // 开语音时气泡翻页由朗读驱动：这一页读什么就显示什么
    if (voiceOn) {
      clearTimeout(pageTimer);
      bubble.classList.remove('editing', 'thinking');
      bubble.classList.add('show');
      bubbleText.textContent = line;
    }
    try {
      const res = await api.speak(line);
      if (!res?.ok) {
        speechRunning = false;
        playNextSpeech();
        return;
      }
      if (res.engine === 'windows') {
        playWindowsSpeech(line, res);
        return;
      }
      if (!res.audio) {
        speechRunning = false;
        playNextSpeech();
        return;
      }
      const audio = new Audio(`data:${res.mime || 'audio/mpeg'};base64,${res.audio}`);
      audio.playbackRate = Number(res.playbackRate) || 1;
      speech = audio;
      document.body.classList.add('speaking');
      const done = () => {
        if (speech === audio) speech = null;
        speechRunning = false;
        playNextSpeech();
      };
      audio.onended = done;
      audio.onerror = done;
      await audio.play();
    } catch {
      speechRunning = false;
      speech = null;
      playNextSpeech();
    }
  }

  function stopSpeaking() {
    speechQueue = [];
    speechRunning = false;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (speech) {
      speech.pause();
      speech = null;
    }
    document.body.classList.remove('speaking');
  }

  // 点击打断：停掉朗读，同时中止还在生成的后半段，不然新到的文字会继续念
  function interruptReply() {
    chatReqId += 1;
    api.chatAbort();
    chatBusy = false;
    chatStream = '';
    ttsBuffer = '';
    replyPages = [];
    replyPageIndex = 0;
    clearTimeout(pageTimer);
    stopSpeaking();
    bubble.classList.remove('thinking', 'editing');
    bubble.classList.add('show');
    bubbleText.textContent = '好，不念啦。';
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => {
      bubble.classList.remove('show');
      if (voiceMode) resumeVoiceListening();
      else {
        chatOpen = false;
        updateInteractive();
      }
    }, 1300);
  }

  api.onChatDelta(({ id, text }) => {
    if (!chatOpen || id !== chatReqId) return;
    chatStream += text;
    ttsBuffer += text;
    bubble.classList.remove('thinking');
    document.body.classList.remove('listening'); // 回复开始，熄灭“在听”红点
    if (!voiceOn) {
      renderReplyPage();
      scheduleReplyPage();
    }
    pumpSpeech();
  });

  api.onChatDone(({ id, text }) => {
    if (!chatOpen || id !== chatReqId) return;
    bubble.classList.remove('thinking');
    document.body.classList.remove('listening');
    if (!chatStream && text) ttsBuffer = text;
    chatStream = text || chatStream;
    if (!voiceOn) {
      renderReplyPage();
      scheduleReplyPage();
    }
    pumpSpeech(true);
    finishReply();
  });

  api.onChatError(({ id, message }) => {
    if (!chatOpen || id !== chatReqId) return;
    bubble.classList.remove('thinking');
    document.body.classList.remove('listening');
    clearTimeout(pageTimer);
    bubbleText.textContent = `唔…出错了：${message}`;
    finishReply();
  });

  bubbleInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      sendChat();
    } else if (e.key === 'Escape') {
      closeChat();
    }
  });

  /* ---------------- 语音识别（按 Alt+Q 开始/停止说话） ---------------- */

  let asrListening = false;
  let asrStream = null;
  let asrCtx = null;
  let asrNode = null;
  let asrMicReady = null; // 语音模式期间麦克风常开，避免每句话重新开麦丢掉开头

  async function startMic() {
    if (asrMicReady) return asrMicReady;
    asrMicReady = (async () => {
      asrStream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 16000, echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      asrCtx = new AudioContext({ sampleRate: 16000 });
      await asrCtx.audioWorklet.addModule('pcm-worklet.js');
      const source = asrCtx.createMediaStreamSource(asrStream);
      asrNode = new AudioWorkletNode(asrCtx, 'pcm-processor');
      asrNode.port.onmessage = (e) => {
        if (asrListening) api.sendAsrAudio(e.data);
      };
      source.connect(asrNode);
      // 不接到 destination 有些浏览器不拉流；接一个 0 增益的节点保证一直处理
      const mute = asrCtx.createGain();
      mute.gain.value = 0;
      asrNode.connect(mute);
      mute.connect(asrCtx.destination);
    })().catch((err) => {
      asrMicReady = null;
      throw err;
    });
    return asrMicReady;
  }

  function stopMic() {
    asrMicReady = null;
    if (asrNode) { try { asrNode.disconnect(); asrNode.port.onmessage = null; } catch {} asrNode = null; }
    if (asrCtx) { asrCtx.close().catch(() => {}); asrCtx = null; }
    if (asrStream) { asrStream.getTracks().forEach((t) => t.stop()); asrStream = null; }
  }

  function applyVoiceMode(next) {
    next = !!next;
    if (next === voiceMode) return;
    if (next && !hasKeys) {
      api.openSettings();
      say('先把密钥填一下吧');
      return;
    }
    voiceMode = next;
    talkState.classList.toggle('on', voiceMode);
    clearTimeout(sayTimer);
    if (voiceMode) {
      chatOpen = true;
      chatBusy = false;
      api.setIgnore(false);
      startMic().catch(() => {}); // 提前开麦，说话就能立刻收音
      api.asrStart();
    } else {
      // 只有这里（或 Esc / Alt+Q）会结束连续会话
      api.asrStop();
      asrListening = false;
      stopMic();
      document.body.classList.remove('listening');
      chatOpen = false;
      chatBusy = false;
      stopSpeaking();
      hideBubble();
      updateInteractive();
    }
  }

  api.onAsrHotkey(() => applyVoiceMode(!voiceMode));

  api.onAsrStart(async () => {
    asrListening = true;
    chatOpen = true; // 复用气泡，让识别文字显示在气泡里
    chatBusy = false;
    stopSpeaking();
    stopAnim();
    api.setIgnore(false);
    document.body.classList.add('listening');
    bubble.classList.remove('editing', 'thinking');
    bubble.classList.add('show');
    bubbleText.textContent = '在听哦，说话吧…';
    clearTimeout(sayTimer);
    try {
      await startMic();
    } catch (err) {
      bubbleText.textContent = `麦克风打不开：${err?.message || err}`;
      document.body.classList.remove('listening');
      asrListening = false;
    }
  });

  api.onAsrStop(() => {
    asrListening = false;
    if (!voiceMode) {
      stopMic();
      document.body.classList.remove('listening');
      return;
    }
    // 转写和等回复期间继续亮“在听”红点，不显示“让元元想想”这类等待文字
    bubbleText.textContent = '';
  });

  api.onAsrPartial(({ text, fullText }) => {
    if (!chatOpen) return;
    bubbleText.textContent = fullText || text || '';
  });

  api.onAsrFinal(({ text }) => {
    asrListening = false;
    if (!voiceMode) stopMic();
    const said = (text || '').trim();
    if (!said) {
      document.body.classList.remove('listening');
      bubbleText.textContent = voiceMode ? '没听清，再说一次吧' : '没听清，再按 Alt+Q 说一次吧';
      clearTimeout(sayTimer);
      sayTimer = setTimeout(() => {
        if (voiceMode) resumeVoiceListening();
        else { chatOpen = false; hideBubble(); updateInteractive(); }
      }, voiceMode ? 1100 : 2600);
      return;
    }
    // 听到的是自己刚朗读的内容（外放回声），不当作新问题，直接继续听
    if (voiceMode && isEchoOfReply(said)) {
      document.body.classList.remove('listening');
      bubbleText.textContent = '';
      clearTimeout(sayTimer);
      sayTimer = setTimeout(resumeVoiceListening, 700);
      return;
    }
    // 自己的话不上气泡；保持“在听”红点，等元元开始回复再熄灭
    chatOpen = true;
    bubble.classList.add('show');
    bubbleInput.value = said;
    sendChat();
  });

  api.onAsrError(({ message }) => {
    asrListening = false;
    stopMic(); // 出错后重建麦克风，避免留下坏掉的音频节点
    document.body.classList.remove('listening');
    chatOpen = true;
    bubble.classList.add('show');
    bubble.classList.remove('thinking', 'editing');
    clearTimeout(sayTimer);
    // 系统识别器退出了这类错误重试也没用，直接退出语音模式并说清原因
    const fatal = /退出了|未安装|无法|拒绝访问/i.test(message || '');
    if (voiceMode && fatal) {
      applyVoiceMode(false);
      chatOpen = true;
      bubble.classList.add('show');
      bubbleText.textContent = `语音识别用不了：${message}`;
      sayTimer = setTimeout(() => {
        chatOpen = false;
        hideBubble();
        updateInteractive();
      }, 6000);
      return;
    }
    bubbleText.textContent = `唔…识别出错了：${message}`;
    sayTimer = setTimeout(() => {
      if (voiceMode) resumeVoiceListening();
      else { chatOpen = false; hideBubble(); updateInteractive(); }
    }, 3000);
  });

  /* ---------------- 主动关心 ----------------
     四项触发：久坐、长时间没人理、时间段问候、坐窗口/拖动的情境反应。
     免打扰打开时全部静默；三档控制形式和频率。 */

  const CARE_LEVELS = {
    quiet: { name: '安静', cooldown: 20 * 60000, dailyMax: 3 },
    normal: { name: '适中', cooldown: 12 * 60000, dailyMax: 6 },
    lively: { name: '活泼', cooldown: 8 * 60000, dailyMax: 10 },
  };

  const LINES = {
    sit: [
      '你坐好久啦，站起来晃两下嘛。',
      '该起来走两步了，元元帮你看着椅子。',
      '腰要抗议啦，起来动一动？',
      '伸展一下吧，就一分钟。',
      '肩膀是不是有点僵？抬抬手。',
      '喝口水，顺便站起来转转。',
      '坐太久会变笨的哦，动一下。',
      '元元在这里喊你起来啦。',
      '要不要去接杯水？顺便走两步。',
      '起来啦起来啦，元元盯着你呢。',
    ],
    idle: [
      '嗯…你还在忙吗？',
      '元元在这里陪你哦。',
      '怎么不理我呀。',
      '要不要歇一会儿？',
      '我自己玩一会儿。',
      '窗外的光好像变了。',
      '你忙你的，我在。',
      '安静得能听见风扇声。',
      '有点无聊，你理理我嘛。',
      '今天过得怎么样呀？',
    ],
    morning: ['早呀，今天也要好好吃饭。', '新的一天，元元已经醒啦。', '早安，早饭吃了没？'],
    noon: ['到饭点啦，别边吃边看屏幕哦。', '午饭时间，吃热乎一点的。', '吃饭了没？元元关心一下。'],
    night: ['好晚啦，早点睡吧。', '再不睡明天要骂自己了哦。', '眼睛该休息了，关灯吧。'],
    perch: ['这里视野真好。', '我坐这儿啦，不挡你吧？', '这个边缘刚刚好。', '高高地坐着，腿还在晃。'],
    drag: ['呀，去哪儿呀？', '轻一点轻一点。', '飞起来啦！', '这个位置不错。'],
  };

  const isDnd = () => localStorage.getItem('yy.dnd') === '1';
  let careLevel = 'normal'; // 档位在设置窗口里调，保存后即时生效

  const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  };

  let careStat = { date: '', count: 0, llm: 0, slots: [] };
  try {
    const saved = JSON.parse(localStorage.getItem('yy.careStat') || 'null');
    if (saved && saved.date === todayKey()) careStat = saved;
  } catch {}
  if (careStat.date !== todayKey()) careStat = { date: todayKey(), count: 0, llm: 0, slots: [] };

  function saveCareStat() {
    try { localStorage.setItem('yy.careStat', JSON.stringify(careStat)); } catch {}
  }

  let lastProactiveAt = 0;
  let lastUserInteractionAt = Date.now();
  let ignoredStreak = 0;
  let ignoreTimer = null;
  let lastContextualAt = 0;
  let activeMs = 0;
  let sitThresholdMs = 55 * 60000 + Math.random() * 20 * 60000;
  let nextIdleWaitMs = 25 * 60000 + Math.random() * 15 * 60000;
  let careStartAt = Date.now();
  let lastProbeAt = Date.now();

  const recentLines = new Map();

  function pickProactiveLine(poolName) {
    const pool = LINES[poolName] || LINES.idle;
    const recent = recentLines.get(poolName) || [];
    const fresh = pool.filter((l) => !recent.includes(l));
    const list = fresh.length ? fresh : pool;
    const text = list[Math.floor(Math.random() * list.length)];
    recentLines.set(poolName, [...recent, text].slice(-6));
    return text;
  }

  function careAllowed() {
    return (
      !isDnd() &&
      !voiceMode &&
      !chatOpen &&
      !chatBusy &&
      !asrListening &&
      !speechRunning &&
      speechQueue.length === 0 &&
      !state.dragging &&
      !state.scaling &&
      !state.menuOpen
    );
  }

  function careDailyMax() {
    const max = CARE_LEVELS[careLevel].dailyMax;
    return ignoredStreak >= 2 ? Math.max(2, Math.floor(max / 2)) : max;
  }

  function careCanSpeak() {
    if (!careAllowed()) return false;
    if (careStat.count >= careDailyMax()) return false;
    const cooldown = CARE_LEVELS[careLevel].cooldown * (ignoredStreak >= 2 ? 2 : 1);
    return Date.now() - lastProactiveAt >= cooldown;
  }

  function careVoiceFor(poolName) {
    if (!voiceOn) return false;
    if (careLevel === 'quiet') return false;
    if (careLevel === 'lively') return true;
    return poolName === 'sit' || poolName === 'night';
  }

  async function proactiveSay(poolName, { important = false, contextual = false, allowLlm = false } = {}) {
    if (!careAllowed()) return false;
    if (!contextual && !careCanSpeak()) return false;

    // 练功（开合）循环中：功能提醒打断，闲聊让位
    if (animPlaying) {
      if (!important) return false;
      stopAnim();
      lastInteractionAt = performance.now();
    }

    let text = '';
    if (allowLlm && careStat.llm < 2) {
      try {
        const res = await Promise.resolve(api.proactiveLine());
        if (res?.ok && res.text) {
          text = res.text;
          careStat.llm += 1;
        }
      } catch {}
    }
    if (!text) text = pickProactiveLine(poolName);

    const withVoice = careVoiceFor(poolName);
    say(text, withVoice ? 4600 : 3600);
    if (!state.sitting) flashFrame('smile', 1200);
    if (withVoice) {
      speechQueue.push(text);
      playNextSpeech();
    }
    api.chatNote(text);

    if (!contextual) {
      lastProactiveAt = Date.now();
      careStat.count += 1;
      saveCareStat();
      // 15 秒内没有任何互动，算一次没理会，连续两次就降频
      clearTimeout(ignoreTimer);
      ignoreTimer = setTimeout(() => { ignoredStreak += 1; }, 15000);
    }
    return true;
  }

  function contextualSay(poolName) {
    const now = Date.now();
    if (now - lastContextualAt < 3 * 60000) return;
    lastContextualAt = now;
    proactiveSay(poolName, { contextual: true });
  }

  function checkGreeting(idleSec) {
    const hour = new Date().getHours();
    let slot = '';
    if (hour >= 8 && hour < 11) slot = 'morning';
    else if (hour >= 11 && hour <= 13) slot = 'noon';
    else if (hour >= 23 || hour < 2) slot = 'night';
    if (!slot || careStat.slots.includes(slot)) return;
    if (idleSec > 300) return; // 人不在电脑前就先不说话
    if (Date.now() - careStartAt < 60000) return; // 刚启动先让她安静一会儿
    proactiveSay(slot, { important: slot === 'night' }).then((ok) => {
      if (!ok) return;
      careStat.slots.push(slot);
      saveCareStat();
    });
  }

  async function careTick() {
    const now = Date.now();
    const elapsed = now - lastProbeAt;
    lastProbeAt = now;

    if (careAllowed()) {
      let idleSec = 0;
      try { idleSec = Number(await api.getIdleSeconds()) || 0; } catch {}

      // 人在用电脑才累计"连续活跃时长"，空闲 5 分钟视为休息过
      if (idleSec < 60) activeMs += elapsed;
      else if (idleSec >= 300) activeMs = 0;

      if (idleSec < 120 && activeMs >= sitThresholdMs) {
        if (await proactiveSay('sit', { important: true })) {
          activeMs = 0;
          sitThresholdMs = 55 * 60000 + Math.random() * 20 * 60000;
        }
      }

      if (now - careStartAt > 3 * 60000 && idleSec < 300 && now - lastUserInteractionAt >= nextIdleWaitMs) {
        await proactiveSay('idle', { allowLlm: true });
        nextIdleWaitMs = 25 * 60000 + Math.random() * 15 * 60000;
      }

      checkGreeting(idleSec);
    }

    setTimeout(careTick, 20000);
  }

  function applyDnd(next) {
    localStorage.setItem('yy.dnd', next ? '1' : '0');
    dndState.classList.toggle('on', !!next);
  }

  function applyCareLevel(next) {
    careLevel = CARE_LEVELS[next] ? next : 'normal';
  }

  /* ---------------- 动作 ---------------- */

  function bounce() {
    petHop.classList.remove('bounce', 'land');
    petHop.getBoundingClientRect();
    petHop.classList.add('bounce');
    setTimeout(() => petHop.classList.remove('bounce'), 640);
  }

  function landSquash() {
    petHop.classList.remove('land', 'bounce');
    petHop.getBoundingClientRect();
    petHop.classList.add('land');
    setTimeout(() => petHop.classList.remove('land'), 260);
  }

  function loveWiggle() {
    document.body.classList.add('love');
    petHop.classList.remove('love', 'land');
    petHop.getBoundingClientRect();
    petHop.classList.add('love');
    setTimeout(() => {
      document.body.classList.remove('love');
      petHop.classList.remove('love');
    }, 900);
  }

  function spawnHearts(count = 3) {
    const rect = petBody.getBoundingClientRect();
    for (let i = 0; i < count; i += 1) {
      const heart = document.createElement('span');
      heart.className = 'heart';
      heart.textContent = Math.random() < 0.55 ? '\u2665' : '\u2661';
      heart.style.left = `${rect.left + rect.width * (0.28 + Math.random() * 0.44)}px`;
      heart.style.top = `${rect.top + rect.height * (0.1 + Math.random() * 0.16)}px`;
      heart.style.fontSize = `${14 + Math.random() * 12}px`;
      heart.style.animationDelay = `${i * 90}ms`;
      heartsBox.appendChild(heart);
      setTimeout(() => heart.remove(), 1700 + i * 90);
    }
  }

  /* ---------------- 动作动画 ---------------- */

  let animPlaying = false;
  let animRun = 0;
  let lastInteractionAt = performance.now();

  function playAnim(name) {
    if (animPlaying) return;
    if (name === 'zhuang') {
      playZhuang();
      return;
    }
    const src = ANIM_FILES[name];
    if (!src) return;
    const run = ++animRun;
    animPlaying = true;
    animVideo = animVideos[0];
    zhuangLayer.classList.remove('show');
    document.body.classList.add('animating');
    state.animating = true;
    // 原生 loop：接缝只多约一帧，短片段也不会因切换元素而冻结
    animVideo.src = src;
    animVideo.loop = true;
    animVideo.muted = true;
    animVideo.classList.add('active');
    animVideo.play().catch(() => {
      if (run === animRun) stopAnim();
    });
  }

  // 站庄：没有视频，只切一张静态图，由 CSS 做晃动和耳朵轻摆
  function playZhuang() {
    animRun += 1;
    animPlaying = true;
    state.animating = true;
    animVideos.forEach((video) => {
      video.pause();
      video.classList.remove('active');
    });
    document.body.classList.add('animating');
    zhuangLayer.classList.add('show');
  }

  function stopAnim() {
    if (!animPlaying && !state.animating) return;
    animRun += 1;
    animPlaying = false;
    state.animating = false;
    document.body.classList.remove('animating');
    zhuangLayer.classList.remove('show');
    animVideos.forEach((video) => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.classList.remove('active');
    });
    animVideo = animVideos[0];
  }

  // 自主练功开关
  let qigongEnabled = localStorage.getItem('yy.qigong') !== '0';

  function applyQigongEnabled(next) {
    qigongEnabled = !!next;
    localStorage.setItem('yy.qigong', qigongEnabled ? '1' : '0');
    qigongState.classList.toggle('on', qigongEnabled);
    if (!qigongEnabled) stopAnim();
  }

  function scheduleIdleQigong() {
    setTimeout(() => {
      const now = performance.now();
      if (!qigongEnabled) { lastInteractionAt = now; scheduleIdleQigong(); return; }
      if (state.dragging || state.menuOpen || state.over || state.scaling || state.sitting) { lastInteractionAt = now; scheduleIdleQigong(); return; }
      // 聊天中（语音或文字）不切练功动画，免得打断对话
      if (voiceMode || chatOpen || asrListening || chatBusy) { lastInteractionAt = now; scheduleIdleQigong(); return; }
      if (animPlaying) { scheduleIdleQigong(); return; }
      const idleMs = now - lastInteractionAt;
      if (idleMs >= 60000 && Math.random() < 0.35) {
        // 每轮从拉气、抻气、站庄里随机挑一个
        const picks = ['kaihe', 'chenqi', 'zhuang'];
        playAnim(picks[Math.floor(Math.random() * picks.length)]);
      }
      scheduleIdleQigong();
    }, 2500 + Math.random() * 2500);
  }

  // 任何互动都更新 lastInteractionAt 并打断正在播的动作
  function onInteraction() {
    lastInteractionAt = performance.now();
    lastUserInteractionAt = Date.now();
    ignoredStreak = 0;
    clearTimeout(ignoreTimer);
    if (animPlaying) stopAnim();
  }

  /* ---------------- 独自小动作 ---------------- */

  function scheduleBlink() {
    setTimeout(() => {
      if (!state.animating) {
        const blinkFrame = state.sitting && frames.sitBlink ? 'sitBlink' : 'blink';
        if (frames[blinkFrame]) {
          flashFrame(blinkFrame, 130);
          if (Math.random() < 0.2) setTimeout(() => flashFrame(blinkFrame, 120), 250);
        }
      }
      scheduleBlink();
    }, 2200 + Math.random() * 3400);
  }

  function scheduleIdleSmile() {
    setTimeout(() => {
      if (!state.animating && !state.sitting && frames.smile && Math.random() < 0.7) flashFrame('smile', 1500);
      scheduleIdleSmile();
    }, 6000 + Math.random() * 5000);
  }

  function scheduleIdleHop() {
    setTimeout(() => {
      if (!state.animating && !state.sitting && !state.dragging && !state.menuOpen && Math.random() < 0.45) bounce();
      scheduleIdleHop();
    }, 16000 + Math.random() * 20000);
  }

  /* ---------------- 看向当前窗口 ---------------- */

  const look = { tx: 0, ty: 0, x: 0, y: 0 };
  let lookFrame = '';

  // 眼神追踪开关：关掉后固定朝正前方，只保留眨眼和独处小动作
  let gazeEnabled = localStorage.getItem('yy.gaze') !== '0';

  function applyGazeEnabled(next) {
    gazeEnabled = !!next;
    localStorage.setItem('yy.gaze', gazeEnabled ? '1' : '0');
    gazeState.classList.toggle('on', gazeEnabled);
    if (!gazeEnabled) {
      look.tx = 0;
      look.ty = 0;
    }
  }

  api.onLook(({ dx, dy }) => {
    if (!gazeEnabled) return;
    look.tx = Math.max(-1, Math.min(1, dx / 420));
    look.ty = Math.max(-1, Math.min(1, dy / 360));
  });

  function gazeName(x, y, engaged) {
    // 已经有方向时用更小的阈值回中，避免在分界线上来回闪
    const th = engaged ? 0.16 : 0.3;
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    const h = ax > th ? (x > 0 ? 'right' : 'left') : '';
    const v = ay > th ? (y > 0 ? 'down' : 'up') : '';
    if (!h && !v) return '';
    if (h && v) return v + h.charAt(0).toUpperCase() + h.slice(1);
    return h || v;
  }

  function setGaze(name) {
    // 坐着的时候不做眼神跟踪
    if (state.sitting) name = '';
    // 对角线缺帧时退回单轴，再退回正面
    const chain = {
      upRight: ['upRight', 'up', 'right', ''],
      upLeft: ['upLeft', 'up', 'left', ''],
      downRight: ['downRight', 'down', 'right', ''],
      downLeft: ['downLeft', 'down', 'left', ''],
    }[name] || [name, ''];

    const picked = chain.find((k) => k === '' || frames[k]) || '';
    if (picked === lookFrame) return;
    lookFrame = picked;
    if (!picked) {
      lookLayer.classList.remove('show');
      document.body.classList.remove('gazing');
      return;
    }
    lookLayer.src = frames[picked].src;
    lookLayer.classList.add('show');
    document.body.classList.add('gazing');
  }

  function tick() {
    look.x += (look.tx - look.x) * 0.085;
    look.y += (look.ty - look.y) * 0.085;

    const lx = (look.x * 9).toFixed(2);
    const rot = (look.x * 1.6).toFixed(2);
    anchor.style.setProperty('--lean-x', `${lx}px`);
    anchor.style.setProperty('--lean-r', `${rot}deg`);

    setGaze(gazeName(look.x, look.y, lookFrame !== ''));

    requestAnimationFrame(tick);
  }

  /* ---------------- 拖拽摆动 ---------------- */

  let swingTimer = null;

  function resetSwing() {
    clearTimeout(swingTimer);
    petHop.style.setProperty('--swing', '0deg');
  }

  api.onDragSwing(({ dx }) => {
    const deg = Math.max(-10, Math.min(10, -dx * 1.4));
    petHop.style.setProperty('--swing', `${deg.toFixed(2)}deg`);
    clearTimeout(swingTimer);
    swingTimer = setTimeout(resetSwing, 200);
  });

  /* ---------------- 鼠标穿透 / 悬停 ---------------- */

  const state = {
    over: false,
    dragging: false,
    down: null,
    menuOpen: false,
    scaling: false,
    animating: false,
    sitting: false,
  };

  const IDLE_SRC = 'assets/yuanyuan/idle.png';
  const SIT_SRC = 'assets/yuanyuan/sit.png';

  function setSitting(on) {
    if (state.sitting === !!on) return;
    state.sitting = !!on;
    document.body.classList.toggle('sitting', state.sitting);
    if (state.sitting) {
      stopAnim();
      stopSpeaking();
      hideBubble();
      // 坐着不做眼神跟踪，把眼神层收掉
      lookLayer.classList.remove('show');
      document.body.classList.remove('gazing');
      petBase.src = SIT_SRC;
    } else {
      petBase.src = IDLE_SRC;
    }
  }

  api.onSitMode(({ on } = {}) => {
    setSitting(on);
    // 坐上窗口上沿两秒后说一句，属于情境反馈
    if (on) setTimeout(() => contextualSay('perch'), 2000);
  });

  let lastPos = { x: 0, y: 0 };

  function isOver(x, y) {
    // 角色和脚下缩放条连成一块感应区，避免从脚滑到按钮时闪断
    const p = anchor.getBoundingClientRect();
    const b = sizeBar.getBoundingClientRect();
    const left = Math.min(p.left, b.left) - 4;
    const right = Math.max(p.right, b.right) + 4;
    const top = p.top - 4;
    const bottom = Math.max(p.bottom, b.bottom) + 6;
    if (x >= left && x <= right && y >= top && y <= bottom) return true;

    if (bubble.classList.contains('show')) {
      const r = bubble.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
    }
    return false;
  }

  function setOver(next) {
    if (next === state.over) return;
    state.over = next;
    if (!state.dragging && !state.menuOpen && !chatOpen) api.setIgnore(!next);
    document.body.classList.toggle('hover', next);
  }

  // 关闭输入框/菜单后，重新决定窗口是否穿透
  function updateInteractive() {
    const over = isOver(lastPos.x, lastPos.y);
    state.over = over;
    document.body.classList.toggle('hover', over);
    if (!state.dragging) api.setIgnore(!(over || chatOpen || state.menuOpen));
  }

  /* ---------------- 抚摸互动 ---------------- */

  let stroke = 0;
  let lastStrokePoint = null;
  let lastPetAt = 0;

  function reactPet() {
    const line = pickLine(PET_LINES, lastPetLine);
    lastPetLine = line.index;
    say(line.text, 2400);
    if (state.sitting) {
      // 坐着被摸头：只说台词，不播摇身子/爱心，最多眨一下眼
      flashFrame('sitBlink', 140);
      return;
    }
    flashFrame('smile', 1300);
    spawnHearts(3);
    loveWiggle();
  }

  function isHead(x, y) {
    const rect = petBody.getBoundingClientRect();
    return (
      x > rect.left + rect.width * 0.08 &&
      x < rect.right - rect.width * 0.08 &&
      y > rect.top &&
      y < rect.top + rect.height * 0.33
    );
  }

  function tracePet(e) {
    if (!state.over || state.dragging || state.menuOpen) {
      lastStrokePoint = null;
      return;
    }
    if (!isHead(e.clientX, e.clientY)) {
      lastStrokePoint = null;
      return;
    }
    if (lastStrokePoint) {
      stroke += Math.hypot(e.clientX - lastStrokePoint.x, e.clientY - lastStrokePoint.y);
    }
    lastStrokePoint = { x: e.clientX, y: e.clientY };
    if (stroke > 650 && performance.now() - lastPetAt > 1600) {
      stroke = 0;
      lastPetAt = performance.now();
      reactPet();
    }
  }

  function reactTap(x, y) {
    // 点头部固定触发摸头，点身体其他部位只走普通台词
    if (isHead(x, y)) {
      reactPet();
      return;
    }
    const line = pickLine(CLICK_LINES, lastClickLine);
    lastClickLine = line.index;
    say(line.text);
    if (state.sitting) return; // 坐着只说话，不弹跳不冒爱心
    bounce();
    flashFrame('smile', 1200);
    spawnHearts(2);
  }

  /* ---------------- 事件 ---------------- */

  window.addEventListener('mousemove', (e) => {
    lastPos = { x: e.clientX, y: e.clientY };
    if (state.menuOpen || state.scaling) return;
    if (!state.dragging) setOver(isOver(e.clientX, e.clientY));
    tracePet(e);
  });

  window.addEventListener('mouseleave', () => {
    if (state.dragging) return;
    if (state.menuOpen) closeMenu();
    setOver(false);
  });

  // 主进程检测到光标离开窗口时通知收起菜单（透明窗口有时收不到 mouseleave）
  api.onMenuClose(() => {
    if (state.menuOpen) closeMenu();
  });

  window.addEventListener('pointerdown', (e) => {
    lastPos = { x: e.clientX, y: e.clientY };
    if (e.button !== 0) return;
    onInteraction();
    if (!e.target.closest('#sizeBar')) hideBar();

    // 菜单优先处理：点菜单外的任何地方都收起，不受气泡/会话状态影响
    if (state.menuOpen) {
      if (!e.target.closest('#menu')) closeMenu();
      return;
    }

    // 语音模式下点别处不结束会话；普通文字气泡才会被点掉
    if (chatOpen && !voiceMode && !e.target.closest('#bubble')) {
      closeChat();
      stopSpeaking();
      return;
    }
    if (speech && !voiceMode) stopSpeaking();

    if (!state.over) return;
    if (e.target.closest('#sizeBar')) return;

    if (e.target.closest('#bubble')) {
      // 语音模式下点气泡＝打断她正在说的话
      if (voiceMode && (speechRunning || speechQueue.length || chatBusy)) {
        interruptReply();
        return;
      }
      if (!voiceMode) hideBubble();
      return;
    }
    if (e.target.closest('#menu')) return;

    state.down = {
      x: e.clientX,
      y: e.clientY,
      moved: false,
    };
  });

  window.addEventListener('pointermove', (e) => {
    if (!state.down) return;
    const dist = Math.hypot(e.clientX - state.down.x, e.clientY - state.down.y);
    // 坐着的时候要摸很久才算拖，避免抚摸动作把她拽起来
    const dragThreshold = state.sitting ? 55 : 6;
    if (!state.down.moved && dist > dragThreshold) {
      state.down.moved = true;
      state.dragging = true;
      hideBubble();
      onInteraction();
      document.body.classList.add('dragging');
      api.setIgnore(false);
      api.dragStart();
    }
  });

  window.addEventListener('pointerup', () => {
    if (state.scaling) {
      state.scaling = false;
      setOver(isOver(lastPos.x, lastPos.y));
    }
    if (!state.down) return;
    const wasMoved = state.down.moved;
    state.down = null;
    if (wasMoved) {
      state.dragging = false;
      document.body.classList.remove('dragging');
      api.dragEnd();
      resetSwing();
      landSquash();
      setOver(isOver(lastPos.x, lastPos.y));
      // 放下之后偶尔嘟囔一句
      if (!state.sitting && Math.random() < 0.3) setTimeout(() => contextualSay('drag'), 600);
    } else {
      // 正在念或还在生成时，点一下她就打断，不再触发普通台词
      if (speechRunning || speechQueue.length || chatBusy) {
        interruptReply();
        return;
      }
      reactTap(lastPos.x, lastPos.y);
    }
  });

  window.addEventListener('pointercancel', () => {
    if (!state.down) return;
    const wasMoved = state.down.moved;
    state.down = null;
    if (wasMoved) {
      state.dragging = false;
      document.body.classList.remove('dragging');
      api.dragEnd();
      resetSwing();
    }
  });

  /* ---------------- 右键菜单 ---------------- */

  function closeMenu() {
    state.menuOpen = false;
    menu.classList.remove('show');
    exerciseSub.hidden = true;
    exerciseBtn.classList.remove('open');
    api.setMenuOpen(false);
    onInteraction();
    setOver(isOver(lastPos.x, lastPos.y));
  }

  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!isOver(e.clientX, e.clientY)) return;
    onInteraction();
    state.menuOpen = true;
    api.setIgnore(false);
    api.setMenuOpen(true);
    menu.classList.add('show');
    menu.style.left = `${Math.min(e.clientX, window.innerWidth - 152)}px`;
    menu.style.top = `${Math.min(e.clientY, window.innerHeight - menu.offsetHeight - 8)}px`;
  });

  menu.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const act = btn.dataset.act;
    // 开关类操作后菜单保持打开，方便确认状态；点别处再收起
    if (act === 'talk') {
      applyVoiceMode(!voiceMode);
      return;
    }
    if (act === 'dnd') {
      applyDnd(!isDnd());
      return;
    }
    if (act === 'qigong') {
      applyQigongEnabled(!qigongEnabled);
      return;
    }
    if (act === 'gaze') {
      applyGazeEnabled(!gazeEnabled);
      return;
    }
    if (act === 'exercise') {
      // 展开/收起“拉气、站庄”两个选项，菜单保持打开
      exerciseSub.hidden = !exerciseSub.hidden;
      exerciseBtn.classList.toggle('open', !exerciseSub.hidden);
      return;
    }
    // 一次性操作，点完就收起
    closeMenu();
    if (act === 'kaihe' || act === 'chenqi' || act === 'zhuang') {
      playAnim(act);
    } else if (act === 'reset') {
      api.resetPos();
    } else if (act === 'settings') {
      api.openSettings();
    } else if (act === 'quit') {
      api.quit();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (voiceMode) {
        applyVoiceMode(false);
        return;
      }
      if (chatOpen) {
        closeChat();
        return;
      }
      if (state.menuOpen) closeMenu();
    }
    if (e.key === 'k' || e.key === 'K') {
      // 手动快速测试：按 K 键触发/停止练功
      if (animPlaying) stopAnim(); else playAnim('kaihe');
    }
  });

  /* ---------------- 启动 ---------------- */

  applyGazeEnabled(gazeEnabled);
  applyQigongEnabled(qigongEnabled);
  applyDnd(isDnd());
  scheduleBlink();
  scheduleIdleSmile();
  scheduleIdleHop();
  scheduleIdleQigong();
  requestAnimationFrame(tick);
  setTimeout(careTick, 20000);

  Promise.resolve(api.getConfig())
    .then((cfg) => {
      if (!cfg) return;
      if (typeof cfg.voiceEnabled === 'boolean') voiceOn = cfg.voiceEnabled;
      if (cfg.careLevel) applyCareLevel(cfg.careLevel);
      if (typeof cfg.hasChatKey === 'boolean') setHasKeys(cfg.hasChatKey);
    })
    .catch(() => {});

  api.onConfigChanged((cfg) => {
    if (!cfg) return;
    if (typeof cfg.voiceEnabled === 'boolean') voiceOn = cfg.voiceEnabled;
    if (cfg.careLevel) applyCareLevel(cfg.careLevel);
    if (typeof cfg.hasChatKey === 'boolean') setHasKeys(cfg.hasChatKey);
  });

  Promise.resolve(api.getScale())
    .then((saved) => applyScale(saved, false))
    .catch(() => applyScale(1, false))
    .finally(() => {
      document.body.classList.add('ready');
      setTimeout(() => revealBar(2600), 900);
    });

  setTimeout(() => say('元元来啦～'), 900);
})();
