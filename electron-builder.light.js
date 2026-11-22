const base = require('./electron-builder');

module.exports = {
  ...base,
  // 轻量版不携带本地语音识别脚本
  files: [...base.files, '!src/whisper_asr.py'],
  extraMetadata: { edition: 'light' },
  artifactName: '元元桌宠-轻量版-${version}-安装包.${ext}',
};
