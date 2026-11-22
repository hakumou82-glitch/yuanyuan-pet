/**
 * 版本标识：full 为完整版，light 为轻量版。
 * 轻量版打包时由 electron-builder 的 extraMetadata 写入 package.json 的 edition 字段。
 * 开发时可用环境变量 YY_EDITION=light 临时切换。
 */
const pkg = require('../package.json');

const LIGHT = (process.env.YY_EDITION || pkg.edition) === 'light';

module.exports = { LIGHT };
