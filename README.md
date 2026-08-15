# 实时字幕翻译

注：该项目使用Kimi-k3完整构建

采集 Windows 电脑播放的声音（系统环回音频），调用阿里云百炼实时语音识别 + 机器翻译，在屏幕悬浮窗上实时显示双语字幕。

## 功能

- **系统内录**：直接捕获系统扬声器混音（无需麦克风、无虚拟声卡、无屏幕选择弹窗）
- **实时识别**：百炼 `qwen3-asr-flash-realtime`（WebSocket 流式，服务端 VAD 自动断句）
- **实时翻译**：双引擎可切换——`livetranslate`（默认，`qwen3.5-livetranslate-flash-realtime` 同传模型，说话中逐词出译文）或 `qwenmt`（`qwen-mt-flash` 整句翻译，中间结果 400ms 节流重译），与识别共用一个 API Key
- **多语言**：源语言 自动检测 / 中 / 英 / 日 / 韩 / 粤 / 德 / 法 / 西 / 俄，目标语言默认中文可改
- **独立开关**：识别开关、翻译开关（翻译关闭时浮窗只显示原文）
- **字幕浮窗**：无边框透明置顶、鼠标穿透，显示当前句原文（中间结果灰显）+ 译文，保留最近 2 句历史
- **控制面板**：API Key + 测试连接、语言选择、翻译引擎切换、VAD 参数、ASR/同传/翻译模型下拉选择（测试连接成功后自动获取可用列表）、字号、透明度、拖动模式、启停与运行状态
- 运行中修改语言 / VAD / 模型会自动重开识别会话生效；字号 / 透明度即时生效
- 识别断线自动重连（指数退避，最多 5 次）；托盘常驻、单实例

## 环境要求

- Windows 10/11（系统环回采集依赖 WASAPI loopback）
- Node.js ≥ 20.19（开发环境；已在 Node 24 / npm 11 验证）

## 申请百炼 API Key

1. 注册并登录 [阿里云百炼控制台](https://bailian.console.aliyun.com/)，开通百炼服务（新用户有免费额度）。
2. 进入控制台右上角 **API-KEY 管理**，创建一个新的 API Key（形如 `sk-...`）。
3. 确认账号下 `qwen3-asr-flash-realtime`、`qwen3.5-livetranslate-flash-realtime` 与 `qwen-mt-flash` 模型可用（模型广场可查看额度与计费）。

识别与翻译共用同一个 Key。

## 安装与运行

```bash
npm install
npm run dev
```

> 若 `npm install` 中 electron 二进制下载失败，可设置镜像后重试：
> `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install`

启动后会打开**控制面板**，并出现一个置顶的**字幕浮窗**（默认鼠标穿透）。

## 打包（双击启动，无需终端）

```bash
npm run dist
```

一次产出两种产物（在 `release/` 目录）：

- `实时字幕翻译-x.x.x-setup.exe` — **一键安装包**：装完自动创建桌面与开始菜单快捷方式，双击即可启动（推荐日常使用）
- `实时字幕翻译-x.x.x-portable.exe` — **绿色便携版**：免安装单文件，双击即用（每次启动需自解压，比安装版慢一点）

> 未购买代码签名证书，首次运行 Windows SmartScreen 可能提示「未知发布者」，点「仍要运行」即可。
> 若打包过程下载 NSIS 等组件失败，可设置镜像后重试：
> `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ npm run dist`

开发模式与打包后的 exe 共用同一份配置（`%APPDATA%/voice-subtitle`），在 dev 里填过的 API Key 打包版里同样有效。

## 使用步骤

1. 在控制面板填入 API Key，点击 **测试连接**（会翻译一次 "hello" 验证连通性）。
2. 选择**源语言**（拿不准就用「自动检测」）与**目标语言**。
3. 选择**翻译引擎**：`livetranslate`（同传模型，译文随说话逐词出现，延迟最低）或 `qwenmt`（整句翻译，质量更稳但译文在句末才定稿）。
4. 按需调整 VAD 静音时长（越小断句越快）/ 灵敏度、字号、透明度。
5. 点击 **开始**，然后播放任意外语视频 / 音频，浮窗即显示原文与译文。
6. 需要挪动浮窗位置时，打开 **拖动模式**，拖动浮窗顶部把手，位置会自动记住；用完关闭拖动模式恢复穿透。

其他脚本：

```bash
npm run typecheck   # TypeScript 类型检查（main/preload/renderer 全覆盖）
npm run build       # 先 typecheck 再构建到 out/
npm run preview     # 以生产构建产物启动
npm run dist        # 打包安装包 + 便携 exe 到 release/
node scripts/make-icon.mjs  # 重新生成应用图标（resources/icon.ico）
```

## 常见问题

- **缓存位置**：本项目的 npm / electron / electron-builder 缓存全部重定向到项目内 `.cache/` 目录（见 `.npmrc`、`electron-builder.yml` 的 `electronDownload.cache`、以及 `package.json` 的 `dist` 脚本），不占用 C 盘；删除 `.cache/` 不影响使用，下次构建会重新下载。应用自身的配置（含 API Key）在 `%APPDATA%/voice-subtitle`。
- **点开始没字幕**：确认电脑正在出声且系统音量不为 0；状态栏显示「连接失败」时检查 API Key 与网络。
- **浮窗点不到**：默认鼠标穿透是特性；要交互请开控制面板的「拖动模式」。
- **断句太慢/太快**：调小/调大「VAD 静音时长」（400–2000ms）。

架构与协议细节见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
