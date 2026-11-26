# 元元桌宠

住在桌面上的小姑娘。会聊天、会练功、到点提醒你起身活动。

Windows 桌面宠物，基于 Electron，透明无边框窗口、置顶显示。

## 下载与体验

- **安装包（轻量版 v1.0.1）**：到 [Releases](../../releases/latest) 下载 `YuanyuanPet-Light-1.0.1-Setup.exe`
- **在线介绍页**：https://hakumou82-glitch.github.io/yuanyuan-pet/
- 安装包 SHA256：`354A3DDE14721DDCC22866AE9670A77CD7412B1CEBCF04716C0C801842291354`

> 软件未购买代码签名证书，安装时如遇 SmartScreen 或杀毒软件拦截，请选择「仍要运行」或先临时关闭实时防护，装完再打开。软件不开机自启、不改系统设置、不上传文件。

## 功能

- **和元元聊聊**：连续语音对话，说完自动继续听；会话、朗读、语音识别共用一个 DeepSeek API Key，不填 Key 时聊天入口置灰，其余功能不受影响
- **自主练功**：拉气 / 站庄 / 抻气，每分钟随机切换；右键「活动活动」可指定动作
- **主动关心**：久坐提醒、深夜劝睡、早晚自主问候，可设频率与免打扰
- **小动作**：眼神跟随鼠标、拖拽甩动、坐在窗口上沿、抚摸会笑；说话时点一下她即可打断
- **设置**：人设、关心频率、免打扰时段，密钥只保存在本机

## 版本说明

| 版本 | 说明 |
|---|---|
| 轻量版（发布默认） | 仅 DeepSeek 一个接口，不含本地 Whisper，设置页只需填一个 Key |
| 完整版 | 多厂商接口 + 本地 Whisper 语音识别 |

版本由 `package.json` 的 `edition` 字段区分（`light` / `full`），开发时也可用环境变量 `YY_EDITION=light` 临时切换。

## 本地运行

```bash
npm install
npm start
```

## 打包

```bash
# 轻量版（NSIS 安装包，输出到 release/）
npm run build:light

# 完整版
npm run build:win
```

## 目录结构

```
main.js              主进程：窗口、拖拽、缩放、坐姿、右键菜单
pet.js               渲染层：表情、动画、练功、语音交互
index.html/style.css 桌宠界面
settings.html        设置页
src/                 配置、会话、TTS、ASR、历史记录等
assets/yuanyuan/     角色图片与练功动画
docs/index.html      介绍页（GitHub Pages）
scripts/             窗口枚举等辅助脚本
```

## 隐私

API Key 保存在本机 `%APPDATA%\yuanyuan-pet\config.json`，不会随源码或安装包分发。

## License

[MIT](LICENSE)
