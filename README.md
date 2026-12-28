# 轻译 QingYi

一个极简、零后端、无订阅的 Chrome 双语阅读与 YouTube 双语字幕扩展。保留陪读蛙（Read Frog）最实用的核心体验，砍掉生词本、闪卡、TTS、PDF 等冗余功能，专注把**网页文章阅读**和**YouTube 看视频**做到顺手、地道、易读。

## 核心特性

- **网页文章双语阅读**
  - 智能识别正文段落，自动跳过导航、页脚、代码块与按钮，支持视口懒加载与本地缓存。
  - **中文阅读排版优化**：正文段落默认**首行缩进两字**（`text-indent: 2em`），支持在 Popup 或设置页随时开关；标题与列表项保持左对齐。
  - **重点强调**：在 AI 模式下克制地用柔和背景色（暖黄 / 柔青 / 柔紫）标出关键观点，用粗体标出核心概念，自动适配深色网页。
  - 支持「双语对照 / 仅译文」无缝切换，以及「悬停段落按 `Alt` 键」单段即时翻译。
- **YouTube 双语字幕**
  - 被动拦截播放器自身 `/api/timedtext` 请求，天然携带 YouTube `pot` 校验令牌，稳定可靠。
  - 自动字幕（ASR）意群合并，将碎片化断句合成为完整好读的句子，并按当前播放进度优先翻译。
  - 独立双语覆盖层（零 `innerHTML`，兼容 Trusted Types），支持字号、透明度、双语顺序及「悬停字幕自动暂停」。
- **双引擎自由切换**
  - 默认 **Google 免费翻译**（开箱即用，无需 Key）。
  - 可选 **DeepSeek API**（兼容所有 OpenAI 格式接口，推荐 `deepseek-flash`），参考 Read Frog 社区高赞提示词方案（冲突优先级 + 理解后重写 + 反翻译腔负面清单 + 术语保真），并让网页与 YouTube 视频均结合**全篇标题/主题术语表 + 前后邻段/邻句上下文**进行翻译（静态全局上下文固定于 `system`，最大化命中 DeepSeek KVCache）。
- **DeepSeek 消耗与余额显示**
  - 实时统计本页 / 本视频消耗、今日消耗与累计消耗（自动按官方 Context Cache 命中与北京时间峰谷半价时段估算，支持 CNY / USD），并可一键查询 DeepSeek 官方账户余额（`/user/balance`）。
- **跨电脑配置同步（零配置默认开启）**
  - 默认使用 Chrome 原生 **`chrome.storage.sync`**（跟随你登录 Chrome 的 Google 账号自动云同步），无需注册 Google Cloud、无需填 Client ID、无需额外登录。
  - 扩展已锁定固定公钥（所有电脑加载后插件 ID 均为 `ddflaggglejfbheeaopfglcemhcndjhf`），确保换电脑后自动同步你的 DeepSeek API Key、翻译风格、首行缩进、重点高亮与 YouTube 字幕设置。
  - 同时支持本地 JSON 导入/导出备份，以及可选的高级 Google 网盘文件同步（`qingyi-config.json`）。
- **极简黑白系统主题 UI**
  - 跟随系统浅色/深色主题（白底黑字 / 黑底白字），无渐变与多余装饰；工具栏图标采用简洁绿色圆圈。

## 不包含的功能（刻意做减法）

- 无划词小弹窗翻译
- 无生词本 / FSRS 闪卡 / TTS 朗读 / PDF & EPUB 阅读器
- 无任何第三方后端服务器

## 安装使用

### 方式 A：直接下载免编译安装包（推荐）

前往 [Releases](https://github.com/fu474289451/fanyi/releases) 下载最新 `v1.0.3-prebuilt` zip 包解压后：

1. Chrome 地址栏打开 `chrome://extensions/`
2. 打开右上角「开发者模式」
3. 点击「加载已解压的扩展程序」，选中解压后的文件夹（里面直接包含 `manifest.json`）

> **Windows 免装 Git 一键更新**：下载并运行 [`scripts/update-qingyi.bat`](scripts/update-qingyi.bat)（双击即可用系统自带 PowerShell 自动拉取最新 `prebuilt` 包并覆盖解压到同级 `qingyi-ext\` 目录），之后在 `chrome://extensions/` 点刷新即可。

### 方式 B：从源码构建

```bash
pnpm install
pnpm run build
```

然后按上述步骤加载 `dist/` 目录。

默认快捷键：`Alt+T` 一键开关当前网页翻译；悬停在段落上轻按 `Alt` 单段翻译。

## 配置 DeepSeek API（推荐）

1. 点击浏览器工具栏的绿色圆圈「轻译」图标 → 右上角「设置」。
2. 在「翻译引擎与译文质量」中将网页阅读或 YouTube 字幕引擎切换为 **DeepSeek / AI 接口**。
3. 预设默认已填好：
   - Base URL：`https://api.deepseek.com`
   - 模型：`deepseek-flash`（也支持快捷切换 `deepseek-v4-pro` 或自定义模型；翻译时会自动关闭思考模式以提升速度、降低开销并避免空译文）
4. 填入你的 DeepSeek API Key，点击「测试连接」验证成功即可使用；连接成功后会自动查询账户余额并在 Popup 与设置页实时展示消耗。

## 跨电脑配置同步

### 1. Chrome 账号自动同步（默认开启 · 零配置）

在任意电脑的 Chrome 登录同一个 Google 账号并开启 Chrome 同步后，本扩展的所有配置会自动同步，无需额外操作。

你也可以在设置页「4. 跨电脑配置同步」查看上次同步时间与空间占用（上限 100 KB），或手动点击「立即同步 / 从云端拉取 / 推送到云端」。

### 2. 高级选项：Google 网盘文件同步（可选）

如果你希望在 `drive.file` 权限下将配置存为 Google 网盘里可见的 `qingyi-config.json`（支持可选 AES-256-GCM 加密），可展开设置页中的「高级选项：Google 网盘文件同步」，使用以下固定信息创建一次个人免费 Google OAuth Web 应用 Client ID：

- Extension ID：`ddflaggglejfbheeaopfglcemhcndjhf`
- Redirect URI：`https://ddflaggglejfbheeaopfglcemhcndjhf.chromiumapp.org/`

步骤：

1. 打开 [Google Cloud Console](https://console.cloud.google.com/)，新建一个免费项目并启用 **Google Drive API**。
2. 在「OAuth 同意屏幕（Google Auth Platform）」中选择 **External**，并在「测试用户」中添加你的 Google 邮箱。
3. 在「凭据 → 创建凭据 → OAuth 客户端 ID」中选择 **Web 应用（Web application）**，在「已获授权的重定向 URI」中填入 `https://ddflaggglejfbheeaopfglcemhcndjhf.chromiumapp.org/`。
4. 复制生成的 Client ID 填回设置页并点击「连接 Google 网盘」。

## 开发与测试

```bash
pnpm run typecheck   # TypeScript 类型检查
pnpm test            # 运行 Vitest 单元测试
pnpm run build       # 构建生产包到 dist/
pnpm run icons       # 重新生成扩展图标
```
