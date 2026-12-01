import { generateManualWithAI } from './ai.js';
import { buildMarkdown, buildStandaloneHtml, triggerDownload } from './exporter.js';

const DEFAULT_SETTINGS = {
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  tone: 'zh-detailed'
};

const ACTION_LABELS = {
  click: '点击',
  input: '输入',
  select: '选择'
};

// DOM Elements
const recordingDot = document.getElementById('recordingDot');
const stepCountBadge = document.getElementById('stepCountBadge');
const historyCountBadge = document.getElementById('historyCountBadge');
const openHistoryBtn = document.getElementById('openHistoryBtn');
const toggleRecordBtn = document.getElementById('toggleRecordBtn');
const toggleRecordText = document.getElementById('toggleRecordText');
const generateAiBtn = document.getElementById('generateAiBtn');
const generateAiText = document.getElementById('generateAiText');
const newManualBtn = document.getElementById('newManualBtn');
const statusBanner = document.getElementById('statusBanner');
const mainContent = document.getElementById('mainContent');

const emptyState = document.getElementById('emptyState');
const manualMetaCard = document.getElementById('manualMetaCard');
const manualTitleInput = document.getElementById('manualTitleInput');
const manualSummaryInput = document.getElementById('manualSummaryInput');
const stepsList = document.getElementById('stepsList');

const copyMdBtn = document.getElementById('copyMdBtn');
const downloadMdBtn = document.getElementById('downloadMdBtn');
const downloadHtmlBtn = document.getElementById('downloadHtmlBtn');

// Settings Modal
const openSettingsBtn = document.getElementById('openSettingsBtn');
const closeSettingsBtn = document.getElementById('closeSettingsBtn');
const cancelSettingsBtn = document.getElementById('cancelSettingsBtn');
const saveSettingsBtn = document.getElementById('saveSettingsBtn');
const settingsModal = document.getElementById('settingsModal');
const providerSelect = document.getElementById('providerSelect');
const baseUrlInput = document.getElementById('baseUrlInput');
const apiKeyInput = document.getElementById('apiKeyInput');
const modelInput = document.getElementById('modelInput');
const toneSelect = document.getElementById('toneSelect');

// History Modal
const historyModal = document.getElementById('historyModal');
const closeHistoryBtn = document.getElementById('closeHistoryBtn');
const historyList = document.getElementById('historyList');

// Lightbox Modal
const lightboxModal = document.getElementById('lightboxModal');
const lightboxImg = document.getElementById('lightboxImg');
const closeLightboxBtn = document.getElementById('closeLightboxBtn');

let state = {
  isRecording: false,
  steps: [],
  manualMeta: { title: '', summary: '' },
  manuals: [],
  activeManualId: null,
  settings: { ...DEFAULT_SETTINGS },
  isGenerating: false
};

let statusTimer = null;

function showStatus(message, type = 'info', autoHideMs = 4000) {
  if (statusTimer) clearTimeout(statusTimer);
  statusBanner.textContent = message;
  statusBanner.className = `status-banner ${type === 'error' ? 'error' : type === 'success' ? 'success' : ''}`;
  statusBanner.classList.remove('hidden');
  if (autoHideMs > 0) {
    statusTimer = setTimeout(() => {
      statusBanner.classList.add('hidden');
    }, autoHideMs);
  }
}

async function syncActiveManualToHistory() {
  if (!state.steps.length) return;

  const now = Date.now();
  const fallbackTitle = state.steps[0]?.pageTitle
    ? `${state.steps[0].pageTitle} 操作手册`
    : '未命名操作手册';
  const title = (state.manualMeta.title || '').trim() || fallbackTitle;
  const summary = (state.manualMeta.summary || '').trim();

  let manuals = Array.isArray(state.manuals) ? [...state.manuals] : [];
  if (!state.activeManualId) {
    state.activeManualId = `manual_${now}_${Math.random().toString(36).slice(2, 6)}`;
    manuals.unshift({
      id: state.activeManualId,
      title,
      summary,
      steps: state.steps,
      createdAt: now,
      updatedAt: now
    });
  } else {
    const idx = manuals.findIndex((m) => m.id === state.activeManualId);
    if (idx >= 0) {
      manuals[idx] = {
        ...manuals[idx],
        title,
        summary,
        steps: state.steps,
        updatedAt: now
      };
    } else {
      manuals.unshift({
        id: state.activeManualId,
        title,
        summary,
        steps: state.steps,
        createdAt: now,
        updatedAt: now
      });
    }
  }

  state.manuals = manuals;
  await chrome.storage.local.set({
    manuals: state.manuals,
    activeManualId: state.activeManualId
  });
}

async function loadState({ scrollIfAdded = false } = {}) {
  const prevCount = state.steps.length;
  const data = await chrome.storage.local.get([
    'isRecording',
    'steps',
    'manualMeta',
    'manuals',
    'activeManualId',
    'aiSettings'
  ]);
  state.isRecording = Boolean(data.isRecording);
  state.steps = Array.isArray(data.steps) ? data.steps : [];
  state.manualMeta = data.manualMeta || { title: '', summary: '' };
  state.manuals = Array.isArray(data.manuals) ? data.manuals : [];
  state.activeManualId = data.activeManualId || null;
  state.settings = { ...DEFAULT_SETTINGS, ...(data.aiSettings || {}) };

  if (state.steps.length > 0) {
    await syncActiveManualToHistory();
  }

  render();

  if (scrollIfAdded && state.steps.length > prevCount) {
    requestAnimationFrame(() => {
      mainContent.scrollTo({
        top: mainContent.scrollHeight,
        behavior: 'smooth'
      });
    });
  }
}

async function saveSteps(steps) {
  state.steps = steps.map((s, idx) => ({ ...s, index: idx + 1 }));
  await chrome.storage.local.set({ steps: state.steps });
  await syncActiveManualToHistory();
  render();
}

async function saveManualMeta() {
  state.manualMeta = {
    title: manualTitleInput.value,
    summary: manualSummaryInput.value
  };
  await chrome.storage.local.set({ manualMeta: state.manualMeta });
  await syncActiveManualToHistory();
  renderHistoryBadge();
}

function renderHistoryBadge() {
  historyCountBadge.textContent = String(state.manuals.length);
}

function render() {
  // Recording UI
  recordingDot.classList.toggle('recording', state.isRecording);
  toggleRecordBtn.classList.toggle('recording', state.isRecording);
  toggleRecordText.textContent = state.isRecording ? '停止录制' : '开始录制';

  const count = state.steps.length;
  stepCountBadge.textContent = `${count} 步`;
  renderHistoryBadge();

  const hasSteps = count > 0;
  generateAiBtn.disabled = !hasSteps || state.isGenerating;
  generateAiText.textContent = state.isGenerating ? '生成中...' : 'AI 生成';
  newManualBtn.disabled = !hasSteps || state.isGenerating;
  copyMdBtn.disabled = !hasSteps;
  downloadMdBtn.disabled = !hasSteps;
  downloadHtmlBtn.disabled = !hasSteps;

  emptyState.classList.toggle('hidden', hasSteps);
  manualMetaCard.classList.toggle('hidden', !hasSteps);

  if (document.activeElement !== manualTitleInput) {
    manualTitleInput.value = state.manualMeta.title || '';
  }
  if (document.activeElement !== manualSummaryInput) {
    manualSummaryInput.value = state.manualMeta.summary || '';
  }

  renderStepsList();
}

function renderStepsList() {
  stepsList.innerHTML = '';
  state.steps.forEach((step, idx) => {
    const card = document.createElement('div');
    card.className = 'step-card';

    // Header
    const header = document.createElement('div');
    header.className = 'step-header';

    const left = document.createElement('div');
    left.className = 'step-left';

    const numBadge = document.createElement('span');
    numBadge.className = 'step-num';
    numBadge.textContent = String(idx + 1);

    const actionTag = document.createElement('span');
    actionTag.className = 'step-tag';
    actionTag.textContent = ACTION_LABELS[step.actionType] || step.actionType;

    left.appendChild(numBadge);
    left.appendChild(actionTag);

    if (step.aiGenerated) {
      const aiBadge = document.createElement('span');
      aiBadge.className = 'step-ai-badge';
      aiBadge.textContent = 'AI 已优化';
      left.appendChild(aiBadge);
    }

    const controls = document.createElement('div');
    controls.className = 'step-controls';

    const upBtn = document.createElement('button');
    upBtn.className = 'step-ctrl-btn';
    upBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
    upBtn.title = '上移';
    upBtn.disabled = idx === 0;
    upBtn.addEventListener('click', () => moveStep(idx, -1));

    const downBtn = document.createElement('button');
    downBtn.className = 'step-ctrl-btn';
    downBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    downBtn.title = '下移';
    downBtn.disabled = idx === state.steps.length - 1;
    downBtn.addEventListener('click', () => moveStep(idx, 1));

    const delBtn = document.createElement('button');
    delBtn.className = 'step-ctrl-btn del';
    delBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
    delBtn.title = '删除此步骤';
    delBtn.addEventListener('click', () => deleteStep(idx));

    controls.appendChild(upBtn);
    controls.appendChild(downBtn);
    controls.appendChild(delBtn);

    header.appendChild(left);
    header.appendChild(controls);
    card.appendChild(header);

    // Editable Title
    const titleInput = document.createElement('input');
    titleInput.className = 'step-title-input';
    titleInput.value = step.aiTitle || '';
    titleInput.placeholder = `步骤 ${idx + 1} 标题`;
    titleInput.addEventListener('change', () => updateStepField(idx, 'aiTitle', titleInput.value));
    card.appendChild(titleInput);

    // Editable Description
    const descInput = document.createElement('textarea');
    descInput.className = 'step-desc-input';
    descInput.rows = 2;
    descInput.value = step.aiDescription || '';
    descInput.placeholder = '操作说明...';
    descInput.addEventListener('change', () => updateStepField(idx, 'aiDescription', descInput.value));
    card.appendChild(descInput);

    // Optional Tip
    const tipInput = document.createElement('input');
    tipInput.className = 'step-tip-input';
    tipInput.value = step.aiTip || '';
    tipInput.placeholder = '💡 添加注意事项或提示（可选）';
    tipInput.addEventListener('change', () => updateStepField(idx, 'aiTip', tipInput.value));
    card.appendChild(tipInput);

    // Screenshot thumbnail
    if (step.screenshotDataUrl) {
      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'step-thumb-wrap';
      const img = document.createElement('img');
      img.className = 'step-thumb';
      img.src = step.screenshotDataUrl;
      img.alt = `步骤 ${idx + 1} 截图`;
      thumbWrap.addEventListener('click', () => {
        lightboxImg.src = step.screenshotDataUrl;
        lightboxModal.classList.remove('hidden');
      });
      thumbWrap.appendChild(img);
      card.appendChild(thumbWrap);
    }

    stepsList.appendChild(card);
  });
}

async function updateStepField(idx, field, value) {
  const next = [...state.steps];
  if (!next[idx]) return;
  next[idx] = { ...next[idx], [field]: value };
  state.steps = next;
  await chrome.storage.local.set({ steps: state.steps });
  await syncActiveManualToHistory();
}

async function moveStep(idx, delta) {
  const target = idx + delta;
  if (target < 0 || target >= state.steps.length) return;
  const next = [...state.steps];
  const [item] = next.splice(idx, 1);
  next.splice(target, 0, item);
  await saveSteps(next);
}

async function deleteStep(idx) {
  const next = state.steps.filter((_, i) => i !== idx);
  await saveSteps(next);
}

// Event Listeners
toggleRecordBtn.addEventListener('click', async () => {
  const nextType = state.isRecording ? 'STOP_RECORDING' : 'START_RECORDING';
  await chrome.runtime.sendMessage({ type: nextType });
  state.isRecording = !state.isRecording;
  render();
  if (state.isRecording) {
    showStatus('已开始录制，请在网页上正常操作（点击 / 输入 / 选择）', 'info', 3000);
  } else {
    showStatus('已停止录制，可点击「AI 生成手册」润色全部步骤', 'success', 3000);
  }
});

newManualBtn.addEventListener('click', async () => {
  if (state.isRecording) {
    await chrome.runtime.sendMessage({ type: 'STOP_RECORDING' });
    state.isRecording = false;
  }
  await syncActiveManualToHistory();
  state.steps = [];
  state.manualMeta = { title: '', summary: '' };
  state.activeManualId = null;
  await chrome.storage.local.set({
    steps: [],
    manualMeta: { title: '', summary: '' },
    activeManualId: null
  });
  render();
  showStatus('当前手册已自动保存到「记录」，现在可以开始录制新手册', 'success', 3500);
});

generateAiBtn.addEventListener('click', async () => {
  if (!state.settings.apiKey) {
    openSettings();
    showStatus('请先配置 AI 接口与 API Key', 'error', 4000);
    return;
  }
  state.isGenerating = true;
  render();
  showStatus('正在将标注截图与操作上下文发送给 AI，请稍候...', 'info', 0);

  try {
    const result = await generateManualWithAI(state.settings, state.steps);
    state.manualMeta = {
      title: result.manualTitle || state.manualMeta.title || '操作步骤手册',
      summary: result.manualSummary || state.manualMeta.summary || ''
    };

    const aiSteps = Array.isArray(result.steps) ? result.steps : [];
    const updatedSteps = state.steps.map((step, idx) => {
      const matched = aiSteps.find((s) => Number(s.stepNumber) === idx + 1) || aiSteps[idx];
      if (!matched) return step;
      return {
        ...step,
        aiTitle: matched.title || step.aiTitle,
        aiDescription: matched.description || step.aiDescription,
        aiTip: matched.tip !== undefined ? matched.tip : step.aiTip,
        aiGenerated: true
      };
    });

    state.steps = updatedSteps;
    await chrome.storage.local.set({
      manualMeta: state.manualMeta,
      steps: state.steps
    });
    await syncActiveManualToHistory();
    showStatus('AI 操作手册已生成！你可以直接编辑文字或导出分享。', 'success', 5000);
  } catch (err) {
    console.error(err);
    showStatus(`AI 生成失败：${err.message}`, 'error', 7000);
  } finally {
    state.isGenerating = false;
    render();
  }
});

manualTitleInput.addEventListener('change', saveManualMeta);
manualSummaryInput.addEventListener('change', saveManualMeta);

copyMdBtn.addEventListener('click', async () => {
  const md = buildMarkdown(state.manualMeta, state.steps, { includeImages: false });
  await navigator.clipboard.writeText(md);
  showStatus('已复制 Markdown 文本到剪贴板（含完整图文请使用「下载 .md」或「导出 HTML」）', 'success', 4000);
});

downloadMdBtn.addEventListener('click', () => {
  const md = buildMarkdown(state.manualMeta, state.steps, { includeImages: true });
  const safeName = (state.manualMeta.title || 'step-guide').replace(/[\\/:*?"<>|]/g, '_');
  triggerDownload(`${safeName}.md`, md, 'text/markdown;charset=utf-8');
  showStatus('Markdown 文件已下载（含内嵌标注截图）', 'success', 3000);
});

downloadHtmlBtn.addEventListener('click', () => {
  const html = buildStandaloneHtml(state.manualMeta, state.steps);
  const safeName = (state.manualMeta.title || 'step-guide').replace(/[\\/:*?"<>|]/g, '_');
  triggerDownload(`${safeName}.html`, html, 'text/html;charset=utf-8');
  showStatus('独立 HTML 手册已导出，可直接用浏览器打开或打印为 PDF', 'success', 4000);
});

// Settings Modal Logic
function openSettings() {
  providerSelect.value = state.settings.provider || 'openai';
  baseUrlInput.value = state.settings.baseUrl || '';
  apiKeyInput.value = state.settings.apiKey || '';
  modelInput.value = state.settings.model || '';
  toneSelect.value = state.settings.tone || 'zh-detailed';
  settingsModal.classList.remove('hidden');
}

function closeSettings() {
  settingsModal.classList.add('hidden');
}

providerSelect.addEventListener('change', () => {
  if (providerSelect.value === 'gemini') {
    if (!baseUrlInput.value || baseUrlInput.value.includes('openai.com')) {
      baseUrlInput.value = 'https://generativelanguage.googleapis.com';
    }
    if (!modelInput.value || modelInput.value.startsWith('gpt-')) {
      modelInput.value = 'gemini-2.5-flash';
    }
  } else {
    if (!baseUrlInput.value || baseUrlInput.value.includes('googleapis.com')) {
      baseUrlInput.value = 'https://api.openai.com/v1';
    }
    if (!modelInput.value || modelInput.value.startsWith('gemini-')) {
      modelInput.value = 'gpt-4o-mini';
    }
  }
});

openSettingsBtn.addEventListener('click', openSettings);
closeSettingsBtn.addEventListener('click', closeSettings);
cancelSettingsBtn.addEventListener('click', closeSettings);
saveSettingsBtn.addEventListener('click', async () => {
  state.settings = {
    provider: providerSelect.value,
    baseUrl: baseUrlInput.value.trim(),
    apiKey: apiKeyInput.value.trim(),
    model: modelInput.value.trim(),
    tone: toneSelect.value
  };
  await chrome.storage.local.set({ aiSettings: state.settings });
  closeSettings();
  showStatus('AI 设置已保存', 'success', 2500);
});

// History Modal Logic
function renderHistoryList() {
  historyList.innerHTML = '';
  if (!state.manuals.length) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = '暂无已保存的操作手册记录，录制后会自动保存。';
    historyList.appendChild(empty);
    return;
  }

  state.manuals.forEach((manual) => {
    const item = document.createElement('div');
    item.className = `history-item ${manual.id === state.activeManualId ? 'active' : ''}`;

    const firstShot = manual.steps?.[0]?.screenshotDataUrl;
    if (firstShot) {
      const thumb = document.createElement('img');
      thumb.className = 'history-thumb';
      thumb.src = firstShot;
      thumb.alt = manual.title || '预览';
      item.appendChild(thumb);
    }

    const info = document.createElement('div');
    info.className = 'history-info';

    const title = document.createElement('div');
    title.className = 'history-title';
    title.textContent = manual.title || '未命名操作手册';

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    const timeStr = new Date(manual.updatedAt || manual.createdAt || Date.now()).toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
    meta.textContent = `${manual.steps?.length || 0} 步 · ${timeStr}`;

    info.appendChild(title);
    info.appendChild(meta);
    item.appendChild(info);

    const delBtn = document.createElement('button');
    delBtn.className = 'history-del-btn';
    delBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
    delBtn.title = '删除此记录';
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      state.manuals = state.manuals.filter((m) => m.id !== manual.id);
      const updates = { manuals: state.manuals };
      if (state.activeManualId === manual.id) {
        state.activeManualId = null;
        state.steps = [];
        state.manualMeta = { title: '', summary: '' };
        updates.activeManualId = null;
        updates.steps = [];
        updates.manualMeta = state.manualMeta;
      }
      await chrome.storage.local.set(updates);
      renderHistoryList();
      render();
    });
    item.appendChild(delBtn);

    item.addEventListener('click', async () => {
      if (state.isRecording) {
        await chrome.runtime.sendMessage({ type: 'STOP_RECORDING' });
        state.isRecording = false;
      }
      state.activeManualId = manual.id;
      state.steps = Array.isArray(manual.steps) ? manual.steps : [];
      state.manualMeta = {
        title: manual.title || '',
        summary: manual.summary || ''
      };
      await chrome.storage.local.set({
        activeManualId: state.activeManualId,
        steps: state.steps,
        manualMeta: state.manualMeta
      });
      historyModal.classList.add('hidden');
      render();
      showStatus(`已加载手册「${state.manualMeta.title || '未命名'}」`, 'info', 2500);
    });

    historyList.appendChild(item);
  });
}

openHistoryBtn.addEventListener('click', () => {
  renderHistoryList();
  historyModal.classList.remove('hidden');
});
closeHistoryBtn.addEventListener('click', () => historyModal.classList.add('hidden'));
historyModal.addEventListener('click', (e) => {
  if (e.target === historyModal) historyModal.classList.add('hidden');
});

// Lightbox
closeLightboxBtn.addEventListener('click', () => lightboxModal.classList.add('hidden'));
lightboxModal.addEventListener('click', (e) => {
  if (e.target === lightboxModal) lightboxModal.classList.add('hidden');
});

// Sync live updates from background
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'STEPS_UPDATED') {
    loadState({ scrollIfAdded: true });
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.steps || changes.isRecording)) {
    loadState({ scrollIfAdded: Boolean(changes.steps) });
  }
});

loadState();
