# StepGuide AI — 智能操作手册录制器

一款轻量级 Chrome 浏览器插件（Manifest V3，无需构建工具即可直接加载），用于自动录制网页操作步骤、截取画面并在点击位置绘制高亮红框与序号，再结合多模态 AI 自动生成完整、图文并茂的操作手册。

## 核心功能

- **无感操作录制**：自动捕获网页上的点击（`click`）、输入（`input`，密码框自动脱敏为 `******`）和下拉选择（`select`）操作。
- **自动截图与高亮标注**：每一步自动截取当前标签页画面，根据点击元素位置与屏幕 DPR 自动绘制红色高亮框、点击圆点与步骤序号。
- **多模态 AI 生成手册**：支持 **OpenAI 兼容接口**（OpenAI / 通义千问 VL / DeepSeek / OpenRouter 等）与 **Google Gemini API**，结合带红框标注的截图和 DOM 上下文，自动生成标题、前置说明、分步操作描述及注意事项。
- **侧边栏实时预览与微调**：在 Chrome Side Panel 中实时查看步骤、点击放大截图、修改文字、调整顺序或删除冗余步骤。
- **一键导出分享**：支持复制 Markdown 文本、下载内嵌截图的 `.md` 文件，以及导出美观的独立 `.html` 手册（可直接浏览器打开或打印为 PDF）。

## 安装与使用

1. 打开 Chrome 浏览器，在地址栏输入 `chrome://extensions/` 并回车。
2. 打开右上角的 **开发者模式（Developer mode）**。
3. 点击左上角 **加载已解压的扩展程序（Load unpacked）**，选择本目录：
   `/Users/felix/Documents/AntigravityWorkSpace/CreativeIdeas/StepGuideAI`
4. 点击浏览器右上角扩展程序栏中的 **StepGuide AI** 图标，打开侧边栏。
5. 点击侧边栏右上角 **⚙️ 设置**，选择接口类型（OpenAI 兼容或 Gemini）并填入你的 API Key 和支持视觉识图的模型（如 `gpt-4o-mini`、`gemini-2.5-flash`）。
6. 点击 **开始录制**，在任意网页正常操作，完成后点击 **停止录制**，再点击 **✨ AI 生成手册**，最后导出 Markdown 或 HTML 分享即可。
