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
  select: '选择',
  region: '框选'
};

// DOM Elements
const recordingDot = document.getElementById('recordingDot');
const stepCountBadge = document.getElementById('stepCountBadge');
const historyCountBadge = document.getElementById('historyCountBadge');
const openHistoryBtn = document.getElementById('openHistoryBtn');
const openFullTabBtn = document.getElementById('openFullTabBtn');
const toggleRecordBtn = document.getElementById('toggleRecordBtn');
const toggleRecordText = document.getElementById('toggleRecordText');
const regionCaptureBtn = document.getElementById('regionCaptureBtn');
const generateAiBtn = document.getElementById('generateAiBtn');
const generateAiText = document.getElementById('generateAiText');
const newManualBtn = document.getElementById('newManualBtn');
const statusBanner = document.getElementById('statusBanner');
const mainContent = document.getElementById('mainContent');

const emptyState = document.getElementById('emptyState');
const manualMetaCard = document.getElementById('manualMetaCard');
const manualTitleInput = document.getElementById('manualTitleInput');
const manualSummaryInput = document.getElementById('manualSummaryInput');
const deleteCurrentManualBtn = document.getElementById('deleteCurrentManualBtn');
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

// History Modal & Desktop Sidebar
const historyModal = document.getElementById('historyModal');
const closeHistoryBtn = document.getElementById('closeHistoryBtn');
const historyList = document.getElementById('historyList');
const desktopSidebar = document.getElementById('desktopSidebar');
const desktopHistoryList = document.getElementById('desktopHistoryList');
const desktopHistoryCount = document.getElementById('desktopHistoryCount');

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
  if (desktopHistoryCount) desktopHistoryCount.textContent = String(state.manuals.length);
  if (isFullTabMode && desktopHistoryList) {
    renderHistoryInto(desktopHistoryList);
  }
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
    titleInput.addEventListener('input', () => scheduleStepFieldSave(idx, 'aiTitle', titleInput.value));
    titleInput.addEventListener('change', () => updateStepField(idx, 'aiTitle', titleInput.value));
    card.appendChild(titleInput);

    // Editable Description
    const descInput = document.createElement('textarea');
    descInput.className = 'step-desc-input';
    descInput.rows = 2;
    descInput.value = step.aiDescription || '';
    descInput.placeholder = '操作说明...';
    descInput.addEventListener('input', () => scheduleStepFieldSave(idx, 'aiDescription', descInput.value));
    descInput.addEventListener('change', () => updateStepField(idx, 'aiDescription', descInput.value));
    card.appendChild(descInput);

    // Optional Tip
    const tipInput = document.createElement('input');
    tipInput.className = 'step-tip-input';
    tipInput.value = step.aiTip || '';
    tipInput.placeholder = '💡 添加注意事项或提示（可选）';
    tipInput.addEventListener('input', () => scheduleStepFieldSave(idx, 'aiTip', tipInput.value));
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

      const editShotBtn = document.createElement('button');
      editShotBtn.type = 'button';
      editShotBtn.className = 'step-thumb-edit-btn';
      editShotBtn.innerHTML =
        '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg><span>标注截图</span>';
      editShotBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openShotEditor(idx);
      });

      thumbWrap.appendChild(img);
      thumbWrap.appendChild(editShotBtn);
      card.appendChild(thumbWrap);
    }

    stepsList.appendChild(card);
  });
}

let isSavingLocal = false;
let stepSaveTimer = null;

function scheduleStepFieldSave(idx, field, value) {
  if (state.steps[idx]) {
    state.steps[idx] = { ...state.steps[idx], [field]: value };
  }
  if (stepSaveTimer) clearTimeout(stepSaveTimer);
  stepSaveTimer = setTimeout(() => {
    updateStepField(idx, field, value);
  }, 300);
}

async function updateStepField(idx, field, value) {
  const next = [...state.steps];
  if (!next[idx]) return;
  next[idx] = { ...next[idx], [field]: value };
  state.steps = next;
  isSavingLocal = true;
  try {
    await chrome.storage.local.set({ steps: state.steps });
    await syncActiveManualToHistory();
  } finally {
    setTimeout(() => {
      isSavingLocal = false;
    }, 50);
  }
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
  const targetRecording = !state.isRecording;
  const nextType = targetRecording ? 'START_RECORDING' : 'STOP_RECORDING';
  toggleRecordBtn.disabled = true;
  try {
    await chrome.runtime.sendMessage({ type: nextType });
    state.isRecording = targetRecording;
    render();
    if (state.isRecording) {
      showStatus('已开始录制，请在网页上正常操作（点击 / 输入 / 选择）', 'info', 3000);
    } else {
      showStatus('已停止录制，可点击「AI 生成手册」润色全部步骤', 'success', 3000);
    }
  } finally {
    toggleRecordBtn.disabled = false;
  }
});

regionCaptureBtn.addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'START_REGION_SELECT' });
  if (res && res.ok === false) {
    showStatus(res.error || '当前页面不支持框选截图', 'error', 3500);
  } else {
    showStatus('请在网页上拖拽鼠标框选目标区域（按 Esc 取消）', 'info', 4000);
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

deleteCurrentManualBtn.addEventListener('click', async () => {
  if (!state.steps.length && !state.activeManualId) return;
  const title = (state.manualMeta.title || '').trim() || '当前操作手册';
  if (!window.confirm(`确定要彻底删除「${title}」吗？删除后无法恢复。`)) return;

  if (state.isRecording) {
    await chrome.runtime.sendMessage({ type: 'STOP_RECORDING' });
    state.isRecording = false;
  }

  if (state.activeManualId) {
    state.manuals = state.manuals.filter((m) => m.id !== state.activeManualId);
  }
  state.activeManualId = null;
  state.steps = [];
  state.manualMeta = { title: '', summary: '' };

  await chrome.storage.local.set({
    manuals: state.manuals,
    activeManualId: null,
    steps: [],
    manualMeta: state.manualMeta
  });
  render();
  showStatus('已删除当前操作手册', 'info', 2500);
});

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
const toggleApiKeyBtn = document.getElementById('toggleApiKeyBtn');
const eyeIconShow = document.getElementById('eyeIconShow');
const eyeIconHide = document.getElementById('eyeIconHide');

function setApiKeyVisible(visible) {
  apiKeyInput.type = visible ? 'text' : 'password';
  eyeIconShow.classList.toggle('hidden', visible);
  eyeIconHide.classList.toggle('hidden', !visible);
}

toggleApiKeyBtn.addEventListener('click', () => {
  setApiKeyVisible(apiKeyInput.type === 'password');
});

function openSettings() {
  providerSelect.value = state.settings.provider || 'openai';
  baseUrlInput.value = state.settings.baseUrl || '';
  apiKeyInput.value = state.settings.apiKey || '';
  setApiKeyVisible(false);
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
function renderHistoryInto(container) {
  container.innerHTML = '';
  if (!state.manuals.length) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = '暂无已保存的操作手册记录，录制后会自动保存。';
    container.appendChild(empty);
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

    container.appendChild(item);
  });
}

function renderHistoryList() {
  renderHistoryInto(historyList);
  if (isFullTabMode && desktopHistoryList) {
    renderHistoryInto(desktopHistoryList);
  }
}

openHistoryBtn.addEventListener('click', () => {
  renderHistoryList();
  historyModal.classList.remove('hidden');
});
closeHistoryBtn.addEventListener('click', () => historyModal.classList.add('hidden'));
historyModal.addEventListener('click', (e) => {
  if (e.target === historyModal) historyModal.classList.add('hidden');
});

// Screenshot Annotation Editor Logic
const shotEditorModal = document.getElementById('shotEditorModal');
const closeEditorBtn = document.getElementById('closeEditorBtn');
const cancelEditorBtn = document.getElementById('cancelEditorBtn');
const saveEditorBtn = document.getElementById('saveEditorBtn');
const editorUndoBtn = document.getElementById('editorUndoBtn');
const editorResetBtn = document.getElementById('editorResetBtn');
const editorTools = document.getElementById('editorTools');
const editorColors = document.getElementById('editorColors');
const editorCanvas = document.getElementById('editorCanvas');
const editorCtx = editorCanvas.getContext('2d');

let editorState = {
  stepIndex: -1,
  tool: 'rect',
  color: '#ef4444',
  baseImg: null,
  annotations: [],
  drawing: false,
  currentShape: null
};

function getCanvasPoint(e) {
  const rect = editorCanvas.getBoundingClientRect();
  const scaleX = editorCanvas.width / rect.width;
  const scaleY = editorCanvas.height / rect.height;
  return {
    x: (e.clientX - rect.left) * scaleX,
    y: (e.clientY - rect.top) * scaleY
  };
}

function drawShape(ctx, shape, canvasWidth) {
  const baseScale = Math.max(1, canvasWidth / 1000);
  const strokeW = 3 * baseScale;

  if (shape.type === 'rect') {
    const x = Math.min(shape.x1, shape.x2);
    const y = Math.min(shape.y1, shape.y2);
    const w = Math.abs(shape.x2 - shape.x1);
    const h = Math.abs(shape.y2 - shape.y1);
    if (w < 4 || h < 4) return;
    const r = Math.min(6 * baseScale, w / 4, h / 4);
    const trace = () => {
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
    };
    trace();
    ctx.lineWidth = strokeW + 2 * baseScale;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
    trace();
    ctx.lineWidth = strokeW;
    ctx.strokeStyle = shape.color;
    ctx.stroke();
  } else if (shape.type === 'redact') {
    const x = Math.min(shape.x1, shape.x2);
    const y = Math.min(shape.y1, shape.y2);
    const w = Math.abs(shape.x2 - shape.x1);
    const h = Math.abs(shape.y2 - shape.y1);
    if (w < 4 || h < 4) return;
    ctx.fillStyle = '#1d1d1f';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, 4 * baseScale);
    else ctx.rect(x, y, w, h);
    ctx.fill();
  } else if (shape.type === 'arrow') {
    const dx = shape.x2 - shape.x1;
    const dy = shape.y2 - shape.y1;
    const len = Math.hypot(dx, dy);
    if (len < 8) return;
    const angle = Math.atan2(dy, dx);
    const headLen = Math.max(14 * baseScale, Math.min(28 * baseScale, len * 0.35));

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(shape.x1, shape.y1);
    ctx.lineTo(shape.x2, shape.y2);
    ctx.lineWidth = strokeW + 2 * baseScale;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(shape.x1, shape.y1);
    ctx.lineTo(shape.x2, shape.y2);
    ctx.lineWidth = strokeW;
    ctx.strokeStyle = shape.color;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(shape.x2, shape.y2);
    ctx.lineTo(shape.x2 - headLen * Math.cos(angle - Math.PI / 7), shape.y2 - headLen * Math.sin(angle - Math.PI / 7));
    ctx.lineTo(shape.x2 - headLen * Math.cos(angle + Math.PI / 7), shape.y2 - headLen * Math.sin(angle + Math.PI / 7));
    ctx.closePath();
    ctx.fillStyle = shape.color;
    ctx.fill();
    ctx.lineWidth = 1.5 * baseScale;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  } else if (shape.type === 'pen') {
    if (!shape.points || shape.points.length < 2) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(shape.points[0].x, shape.points[0].y);
    for (let i = 1; i < shape.points.length; i++) {
      ctx.lineTo(shape.points[i].x, shape.points[i].y);
    }
    ctx.lineWidth = strokeW;
    ctx.strokeStyle = shape.color;
    ctx.stroke();
  } else if (shape.type === 'text') {
    const fontSize = Math.round(16 * baseScale);
    ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
    const metrics = ctx.measureText(shape.text);
    const padX = 8 * baseScale;
    const padY = 5 * baseScale;
    const boxW = metrics.width + padX * 2;
    const boxH = fontSize + padY * 2;
    ctx.fillStyle = shape.color;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(shape.x, shape.y - boxH / 2, boxW, boxH, 6 * baseScale);
    else ctx.rect(shape.x, shape.y - boxH / 2, boxW, boxH);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(shape.text, shape.x + padX, shape.y + 1);
  }
}

function renderEditorCanvas() {
  if (!editorState.baseImg) return;
  editorCtx.clearRect(0, 0, editorCanvas.width, editorCanvas.height);
  editorCtx.drawImage(editorState.baseImg, 0, 0);
  editorState.annotations.forEach((s) => drawShape(editorCtx, s, editorCanvas.width));
  if (editorState.currentShape) {
    drawShape(editorCtx, editorState.currentShape, editorCanvas.width);
  }
  editorUndoBtn.disabled = editorState.annotations.length === 0;
}

function loadEditorImage(dataUrl) {
  const img = new Image();
  img.onload = () => {
    editorState.baseImg = img;
    editorCanvas.width = img.naturalWidth || img.width;
    editorCanvas.height = img.naturalHeight || img.height;
    renderEditorCanvas();
  };
  img.src = dataUrl;
}

function openShotEditor(idx) {
  const step = state.steps[idx];
  if (!step?.screenshotDataUrl) return;
  editorState.stepIndex = idx;
  editorState.annotations = [];
  editorState.drawing = false;
  editorState.currentShape = null;
  editorResetBtn.disabled = !step.rawScreenshotDataUrl;
  loadEditorImage(step.screenshotDataUrl);
  shotEditorModal.classList.remove('hidden');
}

function closeShotEditor() {
  shotEditorModal.classList.add('hidden');
  editorState.baseImg = null;
  editorState.annotations = [];
}

editorTools.addEventListener('click', (e) => {
  const btn = e.target.closest('.tool-btn');
  if (!btn) return;
  editorTools.querySelectorAll('.tool-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  editorState.tool = btn.dataset.tool;
});

editorColors.addEventListener('click', (e) => {
  const dot = e.target.closest('.color-dot');
  if (!dot) return;
  editorColors.querySelectorAll('.color-dot').forEach((d) => d.classList.remove('active'));
  dot.classList.add('active');
  editorState.color = dot.dataset.color;
});

editorCanvas.addEventListener('pointerdown', (e) => {
  const pt = getCanvasPoint(e);
  if (editorState.tool === 'text') {
    const text = window.prompt('请输入标注文字：');
    if (text && text.trim()) {
      editorState.annotations.push({
        type: 'text',
        x: pt.x,
        y: pt.y,
        text: text.trim(),
        color: editorState.color
      });
      renderEditorCanvas();
    }
    return;
  }

  editorState.drawing = true;
  editorCanvas.setPointerCapture(e.pointerId);
  if (editorState.tool === 'pen') {
    editorState.currentShape = { type: 'pen', color: editorState.color, points: [pt] };
  } else {
    editorState.currentShape = {
      type: editorState.tool,
      color: editorState.color,
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y
    };
  }
});

editorCanvas.addEventListener('pointermove', (e) => {
  if (!editorState.drawing || !editorState.currentShape) return;
  const pt = getCanvasPoint(e);
  if (editorState.currentShape.type === 'pen') {
    editorState.currentShape.points.push(pt);
  } else {
    editorState.currentShape.x2 = pt.x;
    editorState.currentShape.y2 = pt.y;
  }
  renderEditorCanvas();
});

function finishDrawing() {
  if (!editorState.drawing || !editorState.currentShape) return;
  editorState.drawing = false;
  editorState.annotations.push(editorState.currentShape);
  editorState.currentShape = null;
  renderEditorCanvas();
}

editorCanvas.addEventListener('pointerup', finishDrawing);
editorCanvas.addEventListener('pointercancel', finishDrawing);

editorUndoBtn.addEventListener('click', () => {
  editorState.annotations.pop();
  renderEditorCanvas();
});

editorResetBtn.addEventListener('click', () => {
  const step = state.steps[editorState.stepIndex];
  if (!step?.rawScreenshotDataUrl) return;
  editorState.annotations = [];
  loadEditorImage(step.rawScreenshotDataUrl);
});

saveEditorBtn.addEventListener('click', async () => {
  const idx = editorState.stepIndex;
  if (idx < 0 || !state.steps[idx]) return;
  const updatedDataUrl = editorCanvas.toDataURL('image/jpeg', 0.88);
  await updateStepField(idx, 'screenshotDataUrl', updatedDataUrl);
  closeShotEditor();
  render();
  showStatus('截图已保存，可点击「AI 生成」结合新标注重新生成手册', 'success', 4000);
});

closeEditorBtn.addEventListener('click', closeShotEditor);
cancelEditorBtn.addEventListener('click', closeShotEditor);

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
  if (isSavingLocal) return;
  if (area === 'local' && (changes.steps || changes.isRecording)) {
    loadState({ scrollIfAdded: Boolean(changes.steps) });
  }
});

const isFullTabMode = new URLSearchParams(window.location.search).get('mode') === 'tab';
if (isFullTabMode) {
  document.body.classList.add('full-tab');
  if (openFullTabBtn) openFullTabBtn.classList.add('hidden');
  if (openHistoryBtn) openHistoryBtn.classList.add('hidden');
  if (desktopSidebar) desktopSidebar.classList.remove('hidden');
}

if (openFullTabBtn) {
  openFullTabBtn.addEventListener('click', async () => {
    const url = chrome.runtime.getURL('src/sidepanel.html?mode=tab');
    await chrome.tabs.create({ url });
    window.close();
  });
}

loadState();
