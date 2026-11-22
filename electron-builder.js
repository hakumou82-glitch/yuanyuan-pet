const base = {
  appId: 'com.yuanyuan.pet',
  productName: '元元桌宠',
  directories: {
    output: 'release',
    buildResources: 'build',
  },
  files: [
    '**/*',
    '!release/**',
    '!assets/yuanyuan/_raw/**',
    '!build/**',
    '!*.md',
    '!debug.log',
    '!**/_*.webm',
  ],
  win: {
    icon: 'build/icon.ico',
    target: [{ target: 'nsis', arch: ['x64'] }],
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: '元元桌宠',
  },
};

module.exports = base;
