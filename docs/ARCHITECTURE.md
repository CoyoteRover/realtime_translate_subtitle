# 架构文档

## 整体架构

```
系统声音(扬声器)
   │  WASAPI 环回（Chromium desktopCapturer 捕获系统混音）
   ▼
┌─ CaptureWindow（隐藏渲染进程）──────────────────────────┐
│  getDisplayMedia → AudioContext → AudioWorklet          │
│  重采样 → 16kHz 单声道 PCM16，100ms 一块 ──IPC──────────┼──▶ Main
└─────────────────────────────────────────────────────────┘
                                                          ▼
┌─ Main 进程 ─────────────────────────────────────────────────────┐
│  Pipeline（管线调度，响应开关状态，双翻译引擎切换）               │
│    PCM 块 ─▶ AsrClient.appendAudio(base64)                      │
│    引擎=livetranslate：单条 WS 同时出原文+译文事件               │
│      asr interim/final、trans interim/final ─▶ SubtitleWindow   │
│    引擎=qwenmt：ASR 出原文，qwen-mt 翻译                         │
│      interim 事件 ───────────────▶ SubtitleWindow（灰显原文）    │
│      final 事件 ─▶ Translator ─▶ SubtitleWindow                 │
│      （interim 原文 400ms 节流重译，译文灰显随句刷新）           │
│    翻译关：纯 ASR 会话，浮窗只显示原文                           │
│                                                                 │
│  DashscopeAsrClient（ws 库，asr/livetranslate 双模式）           │
│  QwenMtTranslator（fetch）                                       │
│  ConfigStore（electron-store：全部配置项）                       │
│  Tray 托盘 + IPC 路由                                           │
└─────────────────────────────────────────────────────────────────┘
        ▲ IPC（配置读写/启停/开关）           │ IPC（字幕数据）
        │                                 ▼
┌─ ControlWindow（控制面板）──────────┐  ┌─ SubtitleWindow（字幕浮窗）──┐
│ ▸ 连接：API key、测试连接按钮       │  │ 无边框/透明/置顶/鼠标穿透      │
│ ▸ 语言：源语言下拉(auto/en/ja/ko/  │  │ 双行：原文 + 译文，保留上行    │
│   粤/…)、目标语言下拉(默认中文)     │  │ 字号/透明度随配置实时生效      │
│ ▸ 翻译引擎：livetranslate / qwenmt │  └────────────────────────────────┘
│ ▸ 开关：识别 开/关、翻译 开/关      │
│ ▸ 参数：VAD静音时长/灵敏度、模型名  │
│ ▸ 显示：字号、透明度、拖动模式      │
│ ▸ 操作：开始 / 停止、状态指示       │
└───────────────────────────────────┘
```

**延迟预算**：采集 100ms + ASR 中间结果 ~0.3–0.6s；livetranslate 引擎译文与原文几乎同步（说话中即出）；qwenmt 引擎断句后翻译 ~0.3–0.8s ≈ **整体 1–2 秒**。

## 模块职责

| 模块 | 文件 | 职责 |
| --- | --- | --- |
| 入口 | `src/main/index.ts` | 生命周期、单实例锁、`setDisplayMediaRequestHandler`、IPC 路由 |
| 窗口 | `src/main/windows.ts` | 采集（隐藏）/ 浮窗（透明置顶穿透）/ 控制面板三窗口创建 |
| 托盘 | `src/main/tray.ts` | 显示控制面板 / 退出；控制面板关闭仅隐藏 |
| 配置 | `src/main/config.ts` | electron-store 封装，默认值与持久化 |
| 管线 | `src/main/pipeline.ts` | 采集→ASR→翻译→浮窗调度；识别/翻译开关；双翻译引擎（livetranslate 直出 / qwenmt 节流重译）；参数变更重连；断线重连（指数退避 ×5） |
| ASR | `src/main/asr/dashscopeRealtime.ts` | 百炼 realtime WS 客户端，支持 `asr`（纯识别）与 `livetranslate`（识别+同传）两种会话模式；`buildSessionUpdateEvent()` 集中构造会话配置 |
| 翻译 | `src/main/mt/qwenMt.ts` | qwen-mt-flash HTTP 调用（OpenAI 兼容端点，全局 fetch），qwenmt 引擎专用 |
| 接口 | `src/main/asr/types.ts`、`src/main/mt/types.ts` | `AsrClient` / `Translator` 抽象，便于扩展其他厂商 |
| 采集渲染 | `src/renderer/capture/capture.ts` | getDisplayMedia 抓环回音频，AudioWorklet 重采样，100ms 块上行 |
| 重采样 | `src/renderer/public/pcm-worklet.js` | 纯 JS AudioWorkletProcessor（不走 TS 管道）：混单声道 + 线性插值到 16kHz PCM16 |
| 浮窗渲染 | `src/renderer/overlay/` | 双行字幕（interim 灰显 / final 落定 / 译文按 id 后补），保留最近 2 句，拖动把手 |
| 面板渲染 | `src/renderer/control/` | 全部配置项 UI、测试连接、启停、运行状态 |
| 共享 | `src/shared/types.ts`、`ipc.ts`、`languages.ts` | 类型、IPC 通道常量、语种↔ASR/MT 代码映射（单一维护点） |
| preload | `src/preload/{capture,overlay,control}.ts` | contextBridge 暴露类型安全 API（CJS 输出，sandbox 兼容） |

## 协议要点

### ASR / 同传：百炼 realtime（WebSocket，双模式）

- 端点：`wss://dashscope.aliyuncs.com/api-ws/v1/realtime?model=<model>`，`<model>` 为 ASR 模型（纯识别）或 livetranslate 模型（识别+同传）
- 请求头：`Authorization: Bearer <apiKey>`、`OpenAI-Beta: realtime=v1`
- 建连后先收 `session.created`，随后下发 `session.update`（字段结构集中在 `buildSessionUpdateEvent()`，按模式分两种）：

纯识别模式（`qwen3-asr-flash-realtime`，也用于翻译关闭时）：

```json
{
  "event_id": "event_<ts>",
  "type": "session.update",
  "session": {
    "modalities": ["text"],
    "input_audio_format": "pcm",
    "sample_rate": 16000,
    "input_audio_transcription": { "language": "zh" },
    "turn_detection": { "type": "server_vad", "threshold": 0.2, "silence_duration_ms": 600 }
  }
}
```

同传模式（`qwen3.5-livetranslate-flash-realtime`）：

```json
{
  "event_id": "event_<ts>",
  "type": "session.update",
  "session": {
    "modalities": ["text"],
    "input_audio_format": "pcm16",
    "input_audio_transcription": { "model": "qwen3-asr-flash-realtime" },
    "translation": { "language": "zh" },
    "turn_detection": { "type": "server_vad", "threshold": 0.2, "silence_duration_ms": 600 }
  }
}
```

  - 纯识别模式源语言为 `auto` 时 `input_audio_transcription` 不下发 `language` 字段（服务端自动检测）；同传模式自动检测源语言，`translation.language` 为目标语言代码。
  - 同传模式 `modalities` 必须 `["text"]`，否则服务端会额外生成语音输出（浪费费用）。
  - `turn_detection` 即服务端 VAD 断句：`silence_duration_ms`（400–2000，服务端默认 800/同传 1000）、`threshold`（0–1，服务端默认 0.2）。
- 音频上行：`input_audio_buffer.append`，`audio` 字段为 base64 编码 PCM16（16kHz/单声道），每 100ms 一块（3200 字节）。
- 下行事件（纯识别）：
  - `conversation.item.input_audio_transcription.text` — 中间结果，`text`（已稳定）+ `stash`（未稳定尾部），拼接展示
  - `conversation.item.input_audio_transcription.completed` — 最终结果 `transcript`
- 下行事件（同传模式额外）：
  - `conversation.item.created` — `previous_item_id` 为原文 item.id，用于把译文 item 关联到原文字幕行
  - `response.text.text` — 译文中间结果，`text`（已确定累积）+ `stash`（未确定草稿），拼接展示；说话过程中即开始推送，逐词增长
  - `response.text.done` — 译文最终结果 `text`（完整句）
  - 原文/译文事件均带 `item_id`，经 Pipeline 映射为字幕行 id 后下发浮窗
  - 实测：原文中间结果与译文中间结果都逐词推送；译文通常比原文更早开始出词
- 公共事件：`input_audio_buffer.speech_started / speech_stopped`（服务端 VAD 起止，暂未消费）、`error`（记入状态，断线由 `close` 触发重连）

### 翻译引擎一：livetranslate（默认）

识别与翻译同在一条 realtime WS 上完成（见上），无额外 HTTP 调用；Pipeline 只负责把 `item_id` 映射成字幕行 id 并透传事件。

### 翻译引擎二：qwenmt（HTTP，OpenAI 兼容）

```
POST https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions
Authorization: Bearer <apiKey>

{
  "model": "qwen-mt-flash",
  "messages": [{ "role": "user", "content": "<原文>" }],
  "translation_options": { "source_lang": "auto", "target_lang": "Chinese" }
}
```

- 取 `choices[0].message.content` 为译文。
- `translation_options` 的语种为**英文全称**（Chinese/English/Japanese/…），`source_lang` 支持 `auto`；映射表见 `src/shared/languages.ts`。
- final 句翻译一次定稿；interim 原文按 400ms 节流重译（句内只保留最新一次请求，响应仅在句子仍是当前句时应用），译文灰显随识别增长刷新；译文到达后以同一字幕 id 推送，浮窗按 id 更新。

## 关键设计决策

1. **系统内录**：主进程 `session.setDisplayMediaRequestHandler` 指定第一个 screen source + `audio: 'loopback'`（Electron ≥ 30），渲染进程 `getDisplayMedia({video:true, audio:true})` 无弹窗拿到系统混音。拿到的 video track 保留不消费（停掉它可能导致部分环境 loopback 中断，以不出错为优先）。
2. **断句交给服务端 VAD**，客户端只转发 PCM；`silence_duration_ms` / `threshold` 为配置项。
3. **识别/翻译独立开关**：识别关 = 停整个管线（采集+ASR）；翻译关 = 纯 ASR 会话，浮窗只显示原文（译文行隐藏）。
4. **双翻译引擎**：`livetranslate`（默认）= 同传模型单条 WS 同时出原文和译文，译文逐词流式、延迟最低；`qwenmt` = ASR + qwen-mt HTTP 整句翻译，interim 400ms 节流重译模拟逐词效果但译文会跳动。翻译关闭时一律退化为纯 ASR 会话。
5. **运行中改参数**：apiKey / asrModel / ltModel / translationEngine / translationEnabled / sourceLang / targetLang / vadSilenceMs / vadThreshold 变更 → 自动重开会话；fontSize / overlayOpacity / mtModel 即时生效（广播或下次调用读取）。
6. **浮窗**：`frame:false + transparent:true + alwaysOnTop('screen-saver') + skipTaskbar + setIgnoreMouseEvents(true,{forward:true})`；拖动模式临时关闭穿透并显示拖动把手，主进程监听 `moved` 事件持久化位置。
7. **隐藏采集窗口必须 `backgroundThrottling:false`**，否则音频处理被 Chromium 暂停。
8. **断线重连**：运行状态下 WS 关闭 → 指数退避（1/2/4/8/16s）最多 5 次，状态栏提示；主动关闭通过 `removeAllListeners` 避免误判为断线。
9. **工程**：`"type":"module"`，主进程 ESM 输出；preload 强制 CJS（`.cjs`）以兼容 sandbox；三个渲染页走 electron-vite 多页入口；无前端框架。
