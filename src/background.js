// Background Service Worker for StepGuide AI

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.warn('setPanelBehavior error:', err));

let actionQueue = Promise.resolve();
let preCaptureCache = null;

function enqueue(fn) {
  actionQueue = actionQueue.then(fn, fn);
  return actionQueue;
}

async function captureVisibleTabWithRetry(windowId, retries = 2) {
  for (let i = 0; i <= retries; i++) {
    try {
      return await chrome.tabs.captureVisibleTab(windowId, {
        format: 'jpeg',
        quality: 85
      });
    } catch (err) {
      if (i === retries) {
        console.warn('captureVisibleTab failed after retries:', err);
        return '';
      }
      await new Promise((r) => setTimeout(r, 180));
    }
  }
  return '';
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function annotateScreenshot(rawDataUrl, stepNumber, payload) {
  try {
    const resp = await fetch(rawDataUrl);
    const blob = await resp.blob();
    const bitmap = await createImageBitmap(blob);

    const width = bitmap.width;
    const height = bitmap.height;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');

    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();

    const vpW = payload.viewport?.width || width;
    const vpH = payload.viewport?.height || height;
    const scaleX = width / vpW;
    const scaleY = height / vpH;

    if (payload.rect) {
      const pad = 6 * scaleX;
      const rx = Math.max(2, payload.rect.x * scaleX - pad);
      const ry = Math.max(2, payload.rect.y * scaleY - pad);
      const rw = Math.min(width - rx - 2, payload.rect.width * scaleX + pad * 2);
      const rh = Math.min(height - ry - 2, payload.rect.height * scaleY + pad * 2);
      const cornerR = Math.min(6 * scaleX, rw / 4, rh / 4);

      const traceBox = () => {
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(rx, ry, rw, rh, cornerR);
        } else {
          ctx.rect(rx, ry, rw, rh);
        }
      };

      // Thin white outer edge for contrast on dark backgrounds (no interior fill so text stays crisp)
      traceBox();
      ctx.lineWidth = Math.max(3.5, 4 * scaleX);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.stroke();

      // Crisp red highlight box
      traceBox();
      ctx.lineWidth = Math.max(2, 2.5 * scaleX);
      ctx.strokeStyle = '#EF4444';
      ctx.stroke();

      // Step number badge positioned outside the box so it never covers content
      const radius = Math.max(12, 13 * scaleX);
      const badgeX = Math.max(radius + 4, Math.min(width - radius - 4, rx));
      const badgeY = ry > radius * 2 + 6 ? ry - radius - 2 : Math.min(height - radius - 4, ry + rh + radius + 2);

      ctx.beginPath();
      ctx.arc(badgeX, badgeY, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#EF4444';
      ctx.fill();
      ctx.lineWidth = Math.max(2, 2 * scaleX);
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold ${Math.round(12 * scaleX)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(stepNumber), badgeX, badgeY + 1);
    } else if (payload.clickPoint) {
      // Fallback click point indicator only when no element box is available
      const cx = payload.clickPoint.x * scaleX;
      const cy = payload.clickPoint.y * scaleY;
      const dotR = Math.max(5, 5 * scaleX);
      ctx.beginPath();
      ctx.arc(cx, cy, dotR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, 2 * scaleX);
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
    }

    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    const buf = await outBlob.arrayBuffer();
    return `data:image/jpeg;base64,${arrayBufferToBase64(buf)}`;
  } catch (err) {
    console.warn('Screenshot annotation failed, falling back to raw screenshot:', err);
    return rawDataUrl;
  }
}

function buildFallbackStepText(stepNumber, payload) {
  if (payload.actionType === 'region') {
    return {
      aiTitle: `查看「${payload.pageTitle || '当前页面'}」框选区域`,
      aiDescription: `在当前页面（${payload.pageTitle || '网页'}）查看红框标注的重点区域或弹窗内容。`,
      aiTip: ''
    };
  }
  const info = payload.elementInfo || {};
  const label = info.text || info.ariaLabel || info.placeholder || info.title || info.tagName || '页面元素';
  if (payload.actionType === 'input') {
    const val = info.isSensitive ? '密码/敏感信息' : (info.inputValue || '内容');
    return {
      aiTitle: `输入「${label}」`,
      aiDescription: `在「${label}」输入框中填入 ${val}。`,
      aiTip: info.isSensitive ? '敏感信息已自动脱敏处理。' : ''
    };
  }
  if (payload.actionType === 'select') {
    return {
      aiTitle: `选择「${info.inputValue || label}」`,
      aiDescription: `在「${label}」下拉框中选择「${info.inputValue || ''}」。`,
      aiTip: ''
    };
  }
  return {
    aiTitle: `点击「${label}」`,
    aiDescription: `在当前页面（${payload.pageTitle || '网页'}）点击「${label}」。`,
    aiTip: ''
  };
}

async function broadcastRecordingState(isRecording) {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id) continue;
    chrome.tabs.sendMessage(tab.id, { type: 'RECORDING_STATE_CHANGED', isRecording }).catch(() => {});
  }
}

async function ensureContentScriptOnActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) {
    return;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ['src/content.js']
    });
  } catch (err) {
    console.warn('Failed to inject content script:', err);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'START_RECORDING') {
    enqueue(async () => {
      await chrome.storage.local.set({ isRecording: true });
      await ensureContentScriptOnActiveTab();
      await broadcastRecordingState(true);
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg?.type === 'STOP_RECORDING') {
    enqueue(async () => {
      await chrome.storage.local.set({ isRecording: false });
      await broadcastRecordingState(false);
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg?.type === 'START_REGION_SELECT') {
    enqueue(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) {
        sendResponse({ ok: false, error: '当前页面不支持框选截图' });
        return;
      }
      await ensureContentScriptOnActiveTab();
      await chrome.tabs.sendMessage(tab.id, { type: 'BEGIN_REGION_SELECT' }, { frameId: 0 }).catch(() => {});
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg?.type === 'RECORD_MANUAL_REGION') {
    enqueue(async () => {
      const { steps = [] } = await chrome.storage.local.get(['steps']);
      const windowId = sender?.tab?.windowId;
      const rawDataUrl = await captureVisibleTabWithRetry(windowId, 2);

      const stepNumber = steps.length + 1;
      const annotatedDataUrl = rawDataUrl
        ? await annotateScreenshot(rawDataUrl, stepNumber, msg.payload)
        : '';
      const fallback = buildFallbackStepText(stepNumber, msg.payload);

      const newStep = {
        id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        index: stepNumber,
        actionType: 'region',
        url: msg.payload.url,
        pageTitle: msg.payload.pageTitle,
        elementInfo: msg.payload.elementInfo,
        timestamp: msg.payload.timestamp,
        screenshotDataUrl: annotatedDataUrl,
        rawScreenshotDataUrl: rawDataUrl,
        aiTitle: fallback.aiTitle,
        aiDescription: fallback.aiDescription,
        aiTip: fallback.aiTip,
        aiGenerated: false
      };

      await chrome.storage.local.set({ steps: [...steps, newStep] });
      chrome.runtime.sendMessage({ type: 'STEPS_UPDATED' }).catch(() => {});
    });
    return false;
  }

  if (msg?.type === 'CLEAR_STEPS') {
    enqueue(async () => {
      await chrome.storage.local.set({
        steps: [],
        manualMeta: { title: '', summary: '' }
      });
      chrome.runtime.sendMessage({ type: 'STEPS_UPDATED' }).catch(() => {});
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg?.type === 'PRE_CAPTURE') {
    enqueue(async () => {
      const { isRecording } = await chrome.storage.local.get(['isRecording']);
      if (!isRecording) return;

      const tabId = sender?.tab?.id;
      const windowId = sender?.tab?.windowId;
      if (!tabId || !windowId) return;

      const now = Date.now();
      if (
        preCaptureCache &&
        preCaptureCache.tabId === tabId &&
        now - preCaptureCache.timestamp < 450
      ) {
        return; // Avoid hitting Chrome's captureVisibleTab rate limit
      }

      const dataUrl = await captureVisibleTabWithRetry(windowId, 0);
      if (dataUrl) {
        preCaptureCache = {
          tabId,
          windowId,
          url: msg.payload?.url || '',
          dataUrl,
          timestamp: Date.now()
        };
      }
    });
    return false;
  }

  if (msg?.type === 'RECORD_ACTION') {
    enqueue(async () => {
      const { isRecording, steps = [] } = await chrome.storage.local.get(['isRecording', 'steps']);
      if (!isRecording) return;

      const tabId = sender?.tab?.id;
      const windowId = sender?.tab?.windowId;
      let rawDataUrl = '';

      if (
        msg.payload?.actionType === 'click' &&
        preCaptureCache &&
        preCaptureCache.tabId === tabId &&
        preCaptureCache.url === msg.payload.url &&
        Date.now() - preCaptureCache.timestamp < 3000
      ) {
        rawDataUrl = preCaptureCache.dataUrl;
        preCaptureCache = null;
      } else {
        rawDataUrl = await captureVisibleTabWithRetry(windowId, 2);
      }

      const stepNumber = steps.length + 1;
      const annotatedDataUrl = rawDataUrl
        ? await annotateScreenshot(rawDataUrl, stepNumber, msg.payload)
        : '';

      const fallback = buildFallbackStepText(stepNumber, msg.payload);

      const newStep = {
        id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        index: stepNumber,
        actionType: msg.payload.actionType,
        url: msg.payload.url,
        pageTitle: msg.payload.pageTitle,
        elementInfo: msg.payload.elementInfo,
        timestamp: msg.payload.timestamp,
        screenshotDataUrl: annotatedDataUrl,
        rawScreenshotDataUrl: rawDataUrl,
        aiTitle: fallback.aiTitle,
        aiDescription: fallback.aiDescription,
        aiTip: fallback.aiTip,
        aiGenerated: false
      };

      const updatedSteps = [...steps, newStep];
      await chrome.storage.local.set({ steps: updatedSteps });
      chrome.runtime.sendMessage({ type: 'STEPS_UPDATED' }).catch(() => {});
    });
    return false;
  }
});
