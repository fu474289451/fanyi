# 轻译 QingYi

一个极简、零后端、无订阅的 Chrome 双语阅读与 YouTube 双语字幕扩展。保留陪读蛙（Read Frog）最实用的核心体验，砍掉生词本、闪卡、TTS、PDF 等冗余功能，专注把**网页文章阅读**和**YouTube 看视频**做到顺手、地道、易读。

## 核心特性

- **网页文章双语阅读**
  - 智能提取正文段落，自动跳过导航、页脚、代码块与按钮，支持视口懒加载与本地缓存。
  - **中文阅读排版优化**：正文段落默认**首行缩进两字**（`text-indent: 2em`），支持在 Popup 或设置页随时开关；标题与列表项保持左对齐。
  - **重点强调**：在 AI 模式下克制地用柔和背景色（暖黄 / 柔青 / 柔紫）标出关键观点，用粗体标出核心概念，自动适配深色网页。
  - 支持「双语对照 / 仅译文」无缝切换，以及「悬停段落按 `Alt` 键」单段即时翻译。
- **YouTube 双语字幕**
  - 被动拦截播放器自身 `/api/timedtext` 请求，天然携带 YouTube `pot` 校验令牌，稳定可靠。
  - 自动字幕（ASR）意群合并，将碎片化断句合成为完整好读的句子，并按当前播放进度优先翻译。
  - 独立双语覆盖层（零 `innerHTML`，兼容 Trusted Types），支持字号、透明度、双语顺序及「悬停字幕自动暂停」。
- **双引擎自由切换**
  - 默认 **Google 免费翻译**（开箱即用，无需 Key）。
  - 可选 **DeepSeek API**（兼容所有 OpenAI 格式接口，推荐 `deepseek-flash`），开启**上下文智能预读（Smart Context）**与分场景本土化 Prompt，译文细腻自然、忠于原意。
- **Google 网盘配置同步**
  - 使用最小权限 `drive.file`，仅读写你自己 Google 网盘里的 `qingyi-config.json`。
  - 已锁定扩展公钥，所有电脑加载 `dist/` 后插件 ID 与回调地址完全一致。
  - 支持自动同步、可选 AES-256-GCM 同步密码加密，以及本地 JSON 导入/导出。

## 不包含的功能（刻意做减法）

- 无划词小弹窗翻译
- 无生词本 / FSRS 闪卡 / TTS 朗读 / PDF & EPUB 阅读器
- 无任何第三方后端服务器

## 安装使用

### 1. 构建扩展

```bash
pnpm install
pnpm run build
```

构建产物位于 `dist/` 目录。

### 2. 在 Chrome 中加载

1. 打开 `chrome://extensions/`
2. 打开右上角「开发者模式」
3. 点击「加载已解压的扩展程序」，选择本项目的 `dist/` 目录

默认快捷键：`Alt+T` 一键开关当前网页翻译；悬停在段落上轻按 `Alt` 单段翻译。

## 配置 DeepSeek API（推荐）

1. 点击浏览器工具栏的「轻译」图标 → 右上角齿轮打开设置页。
2. 在「翻译引擎与译文质量」中将网页阅读或 YouTube 字幕引擎切换为 **DeepSeek / AI 接口**。
3. 预设默认已填好：
   - Base URL：`https://api.deepseek.com/v1`
   - 模型：`deepseek-flash`（也支持快捷切换 `deepseek-v4-pro` 或自定义模型）
4. 填入你的 DeepSeek API Key，点击「测试连接」验证成功即可使用。

## 3 分钟配置 Google 网盘跨电脑同步

本扩展固定 Extension ID 与 OAuth 回调地址如下：

- Extension ID：`ddflaggglejfbheeaopfglcemhcndjhf`
- Redirect URI：`https://ddflaggglejfbheeaopfglcemhcndjhf.chromiumapp.org/`

一次性配置步骤（免费，无需绑卡，无需审核）：

1. 打开 [Google Cloud Console](https://console.cloud.google.com/)，新建一个免费项目。
2. 在「API 和服务 → 库」中搜索并启用 **Google Drive API**。
3. 在「OAuth 同意屏幕（Google Auth Platform）」中选择 **External**，填写应用名称，并在「测试用户（Test users）」中添加你自己的 Google 邮箱。
4. 在「凭据 → 创建凭据 → OAuth 客户端 ID」中选择 **Web 应用（Web application）**，在「已获授权的重定向 URI」中填入：
   `https://ddflaggglejfbheeaopfglcemhcndjhf.chromiumapp.org/`
5. 复制生成的 Client ID，粘贴到本扩展设置页「4. Google 网盘配置同步」中，点击「连接 Google 网盘」完成授权。

之后换到另一台电脑，同样加载 `dist/` 并在设置页填入同一个 Client ID（或若开启 Chrome 同步，非敏感的 Client ID 会自动随 Chrome 同步过来），点击连接即可一键拉取全部配置。

## 开发与测试

```bash
pnpm run typecheck   # TypeScript 类型检查
pnpm test            # 运行 Vitest 单元测试
pnpm run build       # 构建生产包到 dist/
pnpm run icons       # 重新生成扩展图标
```
