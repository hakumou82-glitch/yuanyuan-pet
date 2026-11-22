// 语音合成统一入口：MiniMax、阿里千问、百度智能云、DeepSeek。
// 返回音频 Buffer 和 MIME，不落盘。

function isConfigured(cfg) {
  const provider = cfg.tts.provider || 'minimax';
  if (provider === 'minimax') return !!cfg.minimaxKey;
  if (provider === 'qwen') return !!cfg.dashscopeKey;
  if (provider === 'baidu') return !!(cfg.baiduApiKey && cfg.baiduSecretKey);
  if (provider === 'deepseek') return !!cfg.providerKeys?.deepseek;
  return false;
}

async function synthesizeMinimax({ cfg, text }) {
  const { baseUrl, model, voiceId, speed } = cfg.tts;
  if (!cfg.minimaxKey) throw new Error('还没有配置 MiniMax API Key');

  const res = await fetch(baseUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.minimaxKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      text,
      stream: false,
      voice_setting: { voice_id: voiceId, speed, vol: 1, pitch: 0 },
      audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 },
    }),
  });

  if (!res.ok) {
    throw new Error(`MiniMax 语音接口 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }

  const json = await res.json();
  const code = json?.base_resp?.status_code ?? 0;
  if (code !== 0) {
    throw new Error(`MiniMax 语音合成失败(${code}): ${json?.base_resp?.status_msg || '未知错误'}`);
  }

  const hex = json?.data?.audio;
  if (!hex) throw new Error('MiniMax 语音合成没有返回音频');
  return {
    buffer: Buffer.from(hex, 'hex'),
    durationMs: json?.extra_info?.audio_length ?? 0,
    mime: 'audio/mpeg',
  };
}

async function synthesizeQwen({ cfg, text }) {
  if (!cfg.dashscopeKey) throw new Error('还没有配置千问 API Key');
  const { model, voiceId } = cfg.tts;
  const res = await fetch('https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.dashscopeKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: model || 'qwen3-tts-flash',
      input: { text, voice: voiceId || 'Cherry', language_type: 'Chinese' },
    }),
  });

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(`千问语音接口 ${res.status}: ${JSON.stringify(json || {}).slice(0, 240)}`);
  }
  const audioUrl = json?.output?.audio?.url;
  if (!audioUrl) {
    throw new Error(`千问语音合成没有返回音频: ${JSON.stringify(json || {}).slice(0, 240)}`);
  }

  const audioRes = await fetch(audioUrl);
  if (!audioRes.ok) throw new Error(`千问音频下载失败 ${audioRes.status}`);
  return {
    buffer: Buffer.from(await audioRes.arrayBuffer()),
    durationMs: 0,
    mime: (audioRes.headers.get('content-type') || 'audio/wav').split(';')[0],
  };
}

let baiduTokenCache = { token: '', expiresAt: 0 };

async function getBaiduToken(cfg) {
  if (baiduTokenCache.token && Date.now() < baiduTokenCache.expiresAt) {
    return baiduTokenCache.token;
  }
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: cfg.baiduApiKey,
    client_secret: cfg.baiduSecretKey,
  });
  const res = await fetch('https://aip.baidubce.com/oauth/2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.access_token) {
    throw new Error(`百度语音鉴权失败: ${json?.error_description || json?.error || res.status}`);
  }
  baiduTokenCache = {
    token: json.access_token,
    expiresAt: Date.now() + Math.max(60, (json.expires_in || 2592000) - 86400) * 1000,
  };
  return json.access_token;
}

async function synthesizeBaidu({ cfg, text }) {
  if (!cfg.baiduApiKey || !cfg.baiduSecretKey) {
    throw new Error('还没有配置百度语音 API Key 和 Secret Key');
  }
  const token = await getBaiduToken(cfg);
  const speed = Number(cfg.tts.speed) || 1;
  const body = new URLSearchParams({
    tex: text,
    tok: token,
    cuid: 'yuanyuan-desktop-pet',
    ctp: '1',
    lan: 'zh',
    spd: String(Math.min(15, Math.max(0, Math.round(5 * speed)))),
    pit: '5',
    vol: '5',
    per: String(cfg.tts.voiceId || '0'),
    aue: '3',
  });
  const res = await fetch('https://tsn.baidu.com/text2audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('json')) {
    const json = await res.json().catch(() => null);
    throw new Error(`百度语音合成失败: ${json?.err_msg || JSON.stringify(json || {})}`);
  }
  if (!res.ok) throw new Error(`百度语音接口 ${res.status}`);
  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    durationMs: 0,
    mime: 'audio/mpeg',
  };
}

async function synthesizeDeepseek({ cfg, text }) {
  const apiKey = cfg.providerKeys?.deepseek;
  if (!apiKey) throw new Error('还没有配置 DeepSeek API Key');
  const res = await fetch('https://api.deepseek.com/v1/tools/tts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text,
      voice_id: cfg.tts.voiceId || 'stella',
      format: 'wav',
    }),
  });
  if (!res.ok) {
    throw new Error(`DeepSeek 语音接口 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    durationMs: 0,
    mime: 'audio/wav',
  };
}

async function synthesize({ cfg, text }) {
  const clean = String(text || '').trim();
  if (!clean) throw new Error('没有要合成的文本');
  const args = { cfg, text: clean };
  const provider = cfg.tts.provider || 'minimax';
  if (provider === 'qwen') return synthesizeQwen(args);
  if (provider === 'baidu') return synthesizeBaidu(args);
  if (provider === 'deepseek') return synthesizeDeepseek(args);
  return synthesizeMinimax(args);
}

module.exports = { synthesize, isConfigured };
