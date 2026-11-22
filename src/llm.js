// 国内厂商会话：OpenAI 兼容接口 + SSE 流式

// 推理模型会把 <think>…</think> 的思考过程混在正文里，流式剔除，避免被朗读出来
function createThinkFilter() {
  const OPEN = '<think>';
  const CLOSE = '</think>';
  let buf = '';
  let inThink = false;

  // 末尾可能与标签前缀重合的长度，先留住不输出
  function tailTagLen(s, tag) {
    const max = Math.min(s.length, tag.length - 1);
    for (let len = max; len > 0; len--) {
      if (tag.startsWith(s.slice(s.length - len))) return len;
    }
    return 0;
  }

  return {
    push(text) {
      buf += text;
      let out = '';
      while (buf) {
        if (inThink) {
          const end = buf.indexOf(CLOSE);
          if (end === -1) {
            const keep = tailTagLen(buf, CLOSE);
            buf = buf.slice(buf.length - keep);
            break;
          }
          buf = buf.slice(end + CLOSE.length);
          inThink = false;
          continue;
        }
        const start = buf.indexOf(OPEN);
        if (start === -1) {
          const keep = tailTagLen(buf, OPEN);
          out += buf.slice(0, buf.length - keep);
          buf = buf.slice(buf.length - keep);
          break;
        }
        out += buf.slice(0, start);
        buf = buf.slice(start + OPEN.length);
        inThink = true;
      }
      return out;
    },
    flush() {
      const out = inThink ? '' : buf;
      buf = '';
      return out;
    },
  };
}

async function streamChat({ cfg, messages, onDelta, signal }) {
  const { baseUrl, model, maxTokens, temperature } = cfg.llm;
  const provider = cfg.llm.provider || 'dashscope';
  const apiKey = provider === 'dashscope'
    ? cfg.dashscopeKey
    : provider === 'minimax'
      ? cfg.minimaxKey
      : cfg.providerKeys?.[provider];
  if (!apiKey) throw new Error('还没有配置当前会话厂商的 API Key');

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxTokens,
      temperature,
      stream: true,
    }),
    signal,
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`对话接口 ${res.status}: ${body.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const thinkFilter = createThinkFilter();
  let buffer = '';
  let full = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;

      let chunk;
      try {
        chunk = JSON.parse(payload);
      } catch {
        continue;
      }
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        const clean = thinkFilter.push(delta);
        if (clean) {
          full += clean;
          onDelta?.(clean);
        }
      }
    }
  }

  const rest = thinkFilter.flush();
  if (rest) {
    full += rest;
    onDelta?.(rest);
  }
  return full.trim();
}

module.exports = { streamChat };
