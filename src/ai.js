// AI Manual Generator supporting OpenAI-compatible and Google Gemini APIs

const TONE_INSTRUCTIONS = {
  'zh-concise': '请使用简体中文撰写，风格简洁专业、直击要点。',
  'zh-detailed': '请使用简体中文撰写，风格温和耐心（保姆级新手向），详细说明点击位置、界面区域和可能需要注意的细节。',
  'en': 'Write the manual in clear, concise English suitable for end users.'
};

function extractBase64FromDataUrl(dataUrl) {
  if (!dataUrl || !dataUrl.includes(',')) return null;
  const [header, data] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/);
  return {
    mimeType: mimeMatch ? mimeMatch[1] : 'image/jpeg',
    data
  };
}

function parseJsonResponse(text) {
  let cleaned = String(text || '').trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return JSON.parse(cleaned);
}

function buildStepContextText(step, idx) {
  const info = step.elementInfo || {};
  const parts = [
    `步骤 ${idx + 1}:`,
    `- 动作类型: ${step.actionType}`,
    `- 页面标题: ${step.pageTitle || '未知'}`,
    `- 页面 URL: ${step.url || '未知'}`,
    `- 目标元素标签: ${info.tagName || '未知'}`
  ];
  if (info.text) parts.push(`- 元素文本: "${info.text}"`);
  if (info.ariaLabel) parts.push(`- aria-label: "${info.ariaLabel}"`);
  if (info.placeholder) parts.push(`- placeholder: "${info.placeholder}"`);
  if (info.inputValue) parts.push(`- 输入/选择内容: "${info.inputValue}"`);
  if (step.aiTitle) parts.push(`- 当前步骤标题（可能含用户手动修改）: "${step.aiTitle}"`);
  if (step.aiDescription) parts.push(`- 当前步骤描述（可能含用户手动修改）: "${step.aiDescription}"`);
  if (step.aiTip) parts.push(`- 当前提示（可能含用户手动修改）: "${step.aiTip}"`);
  return parts.join('\n');
}

function buildSystemPrompt(tone = 'zh-detailed') {
  const toneText = TONE_INSTRUCTIONS[tone] || TONE_INSTRUCTIONS['zh-detailed'];
  return [
    '你是一位资深产品文档与操作手册撰写专家。',
    '你会收到一组按顺序录制的网页操作步骤。每一步都附带一张截图（截图上用红框、箭头或其他手动标注高亮了用户实际操作或重点关注的位置）以及对应的 DOM 上下文和当前描述。',
    '注意：动作类型为 region 的步骤表示用户没有点击，而是手动框选了新弹窗或页面中的重点展示区域，请结合截图重点说明该区域的内容或结果。',
    '请结合截图中的视觉位置、所有标注标记（框选、箭头、文字等）以及用户已修改的描述内容，生成或重新润色一份完整、清晰、可一步步照做的操作手册。',
    toneText,
    '必须严格返回合法的 JSON 对象，不要包含多余的解释文字，格式如下：',
    '{',
    '  "manualTitle": "整个操作流程的简洁标题",',
    '  "manualSummary": "1-2句话说明该操作手册的目标或前置条件",',
    '  "steps": [',
    '    {',
    '      "stepNumber": 1,',
    '      "title": "简短动作标题（如：点击右上角「新建」按钮）",',
    '      "description": "结合界面位置和上下文的详细操作说明",',
    '      "tip": "可选的注意事项或补充提示，没有则留空字符串"',
    '    }',
    '  ]',
    '}'
  ].join('\n');
}

async function callOpenAICompatible(settings, systemPrompt, steps) {
  const baseUrl = (settings.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const model = settings.model || 'gpt-4o-mini';

  const userContent = [
    {
      type: 'text',
      text: `以下是录制的 ${steps.length} 个操作步骤，请结合每一步的截图红框位置生成操作手册 JSON：`
    }
  ];

  steps.forEach((step, idx) => {
    userContent.push({
      type: 'text',
      text: buildStepContextText(step, idx)
    });
    if (step.screenshotDataUrl) {
      userContent.push({
        type: 'image_url',
        image_url: {
          url: step.screenshotDataUrl,
          detail: 'low'
        }
      });
    }
  });

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent }
      ],
      temperature: 0.3
    })
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`OpenAI 接口请求失败 (${resp.status}): ${errText.slice(0, 240)}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('模型未返回有效内容');
  }
  return parseJsonResponse(content);
}

async function callGemini(settings, systemPrompt, steps) {
  const model = settings.model || 'gemini-2.5-flash';
  const baseUrl = (settings.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.apiKey)}`;

  const parts = [
    {
      text: `以下是录制的 ${steps.length} 个操作步骤，请结合每一步的截图红框位置生成操作手册 JSON：`
    }
  ];

  steps.forEach((step, idx) => {
    parts.push({ text: buildStepContextText(step, idx) });
    const img = extractBase64FromDataUrl(step.screenshotDataUrl);
    if (img) {
      parts.push({
        inline_data: {
          mime_type: img.mimeType,
          data: img.data
        }
      });
    }
  });

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      system_instruction: {
        parts: [{ text: systemPrompt }]
      },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json'
      }
    })
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Gemini 接口请求失败 (${resp.status}): ${errText.slice(0, 240)}`);
  }

  const data = await resp.json();
  const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) {
    throw new Error('Gemini 未返回有效内容');
  }
  return parseJsonResponse(content);
}

export async function generateManualWithAI(settings, steps) {
  if (!settings?.apiKey) {
    throw new Error('请先在右上角「设置」中填写 API Key');
  }
  if (!steps || steps.length === 0) {
    throw new Error('当前没有已录制的步骤');
  }

  const systemPrompt = buildSystemPrompt(settings.tone);
  if (settings.provider === 'gemini') {
    return await callGemini(settings, systemPrompt, steps);
  }
  return await callOpenAICompatible(settings, systemPrompt, steps);
}
