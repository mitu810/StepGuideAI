// Export helpers for Markdown and standalone HTML manuals

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildMarkdown(meta, steps, { includeImages = true } = {}) {
  const title = (meta?.title || '').trim() || '操作步骤手册';
  const summary = (meta?.summary || '').trim();
  const lines = [`# ${title}`, ''];

  if (summary) {
    lines.push(summary, '');
  }

  lines.push(`> 共 ${steps.length} 个步骤 · 由 StepGuide AI 生成`, '');

  steps.forEach((step, idx) => {
    const num = idx + 1;
    const stepTitle = (step.aiTitle || `步骤 ${num}`).trim();
    lines.push(`## ${num}. ${stepTitle}`, '');
    if (step.aiDescription) {
      lines.push(step.aiDescription.trim(), '');
    }
    if (step.aiTip && step.aiTip.trim()) {
      lines.push(`> 💡 **提示**：${step.aiTip.trim()}`, '');
    }
    if (includeImages && step.screenshotDataUrl) {
      lines.push(`![步骤 ${num}：${stepTitle}](${step.screenshotDataUrl})`, '');
    }
    if (step.url) {
      lines.push(`*页面参考：${step.url}*`, '');
    }
  });

  return lines.join('\n');
}

export function buildStandaloneHtml(meta, steps) {
  const title = escapeHtml((meta?.title || '').trim() || '操作步骤手册');
  const summary = escapeHtml((meta?.summary || '').trim());
  const generatedAt = new Date().toLocaleString('zh-CN');

  const stepsHtml = steps
    .map((step, idx) => {
      const num = idx + 1;
      const stepTitle = escapeHtml((step.aiTitle || `步骤 ${num}`).trim());
      const desc = escapeHtml(step.aiDescription || '').replace(/\n/g, '<br/>');
      const tip = (step.aiTip || '').trim();
      const tipHtml = tip
        ? `<div class="tip"><strong>💡 提示：</strong>${escapeHtml(tip)}</div>`
        : '';
      const imgHtml = step.screenshotDataUrl
        ? `<div class="shot"><img src="${step.screenshotDataUrl}" alt="步骤 ${num}" /></div>`
        : '';
      const urlHtml = step.url
        ? `<div class="url">页面：<code>${escapeHtml(step.url)}</code></div>`
        : '';

      return `
        <section class="step-card">
          <div class="step-head">
            <span class="step-num">${num}</span>
            <h2>${stepTitle}</h2>
          </div>
          <p class="step-desc">${desc}</p>
          ${tipHtml}
          ${imgHtml}
          ${urlHtml}
        </section>
      `;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>
    body {
      margin: 0;
      padding: 36px 18px;
      background: #f5f5f7;
      color: #1d1d1f;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", sans-serif;
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
    }
    .container {
      max-width: 840px;
      margin: 0 auto;
    }
    .doc-header {
      background: #ffffff;
      border: 1px solid rgba(0, 0, 0, 0.07);
      border-radius: 16px;
      padding: 26px 28px;
      margin-bottom: 20px;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03);
    }
    .doc-header h1 {
      margin: 0 0 8px;
      font-size: 24px;
      letter-spacing: -0.015em;
    }
    .doc-summary {
      margin: 0 0 12px;
      color: #6e6e73;
    }
    .doc-meta {
      font-size: 12px;
      color: #86868b;
    }
    .step-card {
      background: #ffffff;
      border: 1px solid rgba(0, 0, 0, 0.07);
      border-radius: 16px;
      padding: 22px 24px;
      margin-bottom: 16px;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03);
      page-break-inside: avoid;
    }
    .step-head {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 10px;
    }
    .step-num {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: #ef4444;
      color: #ffffff;
      font-weight: 700;
      font-size: 14px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .step-head h2 {
      margin: 0;
      font-size: 17px;
    }
    .step-desc {
      margin: 0 0 12px;
      color: #1e293b;
    }
    .tip {
      background: #fffbeb;
      border: 1px solid #fde68a;
      color: #92400e;
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 13px;
      margin-bottom: 12px;
    }
    .shot img {
      width: 100%;
      border-radius: 10px;
      border: 1px solid #e2e8f0;
      display: block;
    }
    .url {
      margin-top: 10px;
      font-size: 12px;
      color: #64748b;
      word-break: break-all;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .step-card, .doc-header { border-color: #cbd5e1; }
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="doc-header">
      <h1>${title}</h1>
      ${summary ? `<p class="doc-summary">${summary}</p>` : ''}
      <div class="doc-meta">共 ${steps.length} 个步骤 · 生成时间：${escapeHtml(generatedAt)} · 由 StepGuide AI 生成</div>
    </header>
    ${stepsHtml}
  </div>
</body>
</html>`;
}

export function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
