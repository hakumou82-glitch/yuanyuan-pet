const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { LIGHT } = require('./edition');

// 国内会话厂商：都使用 OpenAI 兼容的流式对话接口。
// 豆包的“模型”需要填火山方舟推理接入点 ID，所以不预设具体型号。
const CHAT_PROVIDERS = {
  dashscope: {
    name: '阿里通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-flash', 'qwen-turbo', 'qwen-plus', 'qwen-max'],
  },
  minimax: {
    name: 'MiniMax',
    baseUrl: 'https://api.minimaxi.com/v1',
    models: ['MiniMax-M2.5-highspeed', 'MiniMax-M2.5', 'MiniMax-M2.7', 'MiniMax-M3'],
  },
  deepseek: {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  zhipu: {
    name: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-4-flash', 'glm-4-air', 'glm-4-plus'],
  },
  moonshot: {
    name: '月之暗面 Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'],
  },
  volcengine: {
    name: '火山引擎（豆包）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    models: [],
  },
};

// 默认配置。密钥只在首次运行时由外部写入 userData/config.json，不留在代码里。
const DEFAULTS = {
  dashscopeKey: '',
  minimaxKey: '',
  baiduApiKey: '',
  baiduSecretKey: '',
  providerKeys: {},
  llm: {
    provider: 'dashscope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-flash',
    maxTokens: 1000,
    temperature: 0.85,
    maxHistory: 20,
  },
  asr: {
    baseUrl: 'wss://dashscope.aliyuncs.com/api-ws/v1/inference',
    model: 'paraformer-realtime-v2',
    sampleRate: 16000,
  },
  tts: {
    provider: 'minimax',
    baseUrl: 'https://api.minimaxi.com/v1/t2a_v2',
    model: 'speech-02-hd',
    voiceId: 'female-shaonv',
    windowsVoice: '',
    speed: 1,
  },
  hotkey: 'Alt+Q',
  voiceEnabled: true,
  care: {
    level: 'normal', // quiet | normal | lively
  },
  persona: [
    '你叫元元，是住在用户电脑屏幕上的小姑娘，不是 AI 助手，也不要自称程序或模型。',
    '说话口语化、俏皮、有温度，像认识很久的朋友。',
    '规则：',
    '1. 平时每次只说 1-2 句，总共不超过 40 个字；但用户明确让你背诗、讲故事、读完整段落或讲解时，要把内容完整说完，不再受字数限制；',
    '2. 不用 markdown、列表、编号、颜文字和 emoji；',
    '3. 不确定的事就直说“元元不知道诶”，不要编；',
    '4. 偶尔关心用户（喝水、休息、吃饭），但不要每句都提；',
    '5. 不要复述用户的话。',
  ].join('\n'),
};

let cache = null;

// 旧版本的人设，用于判断用户是否自定义过；命中就升级到新默认
const LEGACY_PERSONAS = [
  [
    '你叫元元，是住在用户电脑屏幕上的小姑娘，不是 AI 助手，也不要自称程序或模型。',
    '说话口语化、俏皮、有温度，像认识很久的朋友。',
    '规则：',
    '1. 每次只说 1-2 句，总共不超过 40 个字；',
    '2. 不用 markdown、列表、编号、颜文字和 emoji；',
    '3. 不确定的事就直说“元元不知道诶”，不要编；',
    '4. 偶尔关心用户（喝水、休息、吃饭），但不要每句都提；',
    '5. 不要复述用户的话。',
  ].join('\n'),
];

const configFile = () => path.join(app.getPath('userData'), 'config.json');

function merge(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(base[k] || {}, v) : v;
  }
  return out;
}

function get() {
  if (cache) return cache;
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
  } catch {
    saved = {};
  }
  cache = merge(DEFAULTS, saved);
  // 旧默认人设的字数限制会把长内容截断（比如背长诗），没改过就升级到新默认
  if (
    typeof cache.persona === 'string' &&
    LEGACY_PERSONAS.some((p) => p === cache.persona.trim())
  ) {
    cache.persona = DEFAULTS.persona;
  }
  if (cache.llm.maxTokens === 120) cache.llm.maxTokens = DEFAULTS.llm.maxTokens;
  if (LIGHT) {
    // 轻量版只保留 DeepSeek：会话、语音合成、语音识别共用同一把 Key
    const chatModel = cache.llm.provider === 'deepseek' && cache.llm.model
      ? cache.llm.model
      : 'deepseek-chat';
    cache.llm = {
      ...cache.llm,
      provider: 'deepseek',
      baseUrl: CHAT_PROVIDERS.deepseek.baseUrl,
      model: chatModel,
    };
    cache.tts = {
      ...cache.tts,
      provider: 'deepseek',
      model: 'tts',
      voiceId: 'stella',
    };
  }
  return cache;
}

function update(patch) {
  cache = merge(get(), patch);
  try {
    fs.mkdirSync(path.dirname(configFile()), { recursive: true });
    fs.writeFileSync(configFile(), JSON.stringify(cache, null, 2), 'utf8');
  } catch (err) {
    console.error('[config] 保存失败', err);
  }
  return cache;
}

// 给渲染层看的脱敏配置
function publicView() {
  const c = get();
  const chatProvider = c.llm.provider || 'dashscope';
  const providers = LIGHT ? { deepseek: CHAT_PROVIDERS.deepseek } : CHAT_PROVIDERS;
  // MiniMax 的会话与语音合成共用同一把 Key
  const providerKeyOf = (id) => {
    if (id === 'dashscope') return !!c.dashscopeKey;
    if (id === 'minimax') return !!c.minimaxKey;
    return !!c.providerKeys?.[id];
  };
  const hasChatKey = providerKeyOf(chatProvider);
  return {
    edition: LIGHT ? 'light' : 'full',
    hasDashscopeKey: !!c.dashscopeKey,
    hasMinimaxKey: !!c.minimaxKey,
    hasBaiduKey: !!(c.baiduApiKey && c.baiduSecretKey),
    hasDeepseekKey: !!c.providerKeys?.deepseek,
    hasChatKey,
    providerKeyStatus: Object.fromEntries(
      Object.keys(providers).map((id) => [id, providerKeyOf(id)])
    ),
    voiceEnabled: c.voiceEnabled,
    hotkey: c.hotkey,
    llmProvider: c.llm.provider || 'dashscope',
    llmModel: c.llm.model,
    ttsProvider: c.tts.provider || 'minimax',
    ttsModel: c.tts.model,
    ttsVoice: c.tts.voiceId,
    ttsSpeed: c.tts.speed,
    chatProviders: Object.entries(providers).map(([id, p]) => ({
      id,
      name: p.name,
      baseUrl: p.baseUrl,
      models: p.models,
    })),
    careLevel: c.care.level,
    persona: c.persona,
    configPath: configFile(),
  };
}

module.exports = { get, update, publicView, configFile, DEFAULTS, CHAT_PROVIDERS };
