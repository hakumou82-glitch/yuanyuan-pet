// 对话历史落盘：JSONL，一行一条
// 启动时清空（跨会话不延续），退出时也清空
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const historyFile = () => path.join(app.getPath('userData'), 'chat_history.jsonl');

function append(role, content) {
  try {
    const line = JSON.stringify({ t: Date.now(), role, content }) + '\n';
    fs.appendFileSync(historyFile(), line, 'utf8');
  } catch (err) {
    console.error('[history] append failed:', err.message);
  }
}

function clear() {
  try {
    fs.writeFileSync(historyFile(), '', 'utf8');
  } catch (err) {
    console.error('[history] clear failed:', err.message);
  }
}

module.exports = { append, clear, historyFile };
