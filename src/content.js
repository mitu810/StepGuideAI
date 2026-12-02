(() => {
  if (window.__stepGuideInjected) return;
  window.__stepGuideInjected = true;

  let isRecording = false;
  let badgeEl = null;

  function ensureBadge() {
    if (badgeEl && document.body && document.body.contains(badgeEl)) return;
    if (!document.body) return;
    badgeEl = document.createElement('div');
    badgeEl.id = 'stepguide-recording-badge';
    badgeEl.setAttribute(
      'style',
      [
        'position: fixed',
        'top: 14px',
        'right: 14px',
        'z-index: 2147483647',
        'display: none',
        'align-items: center',
        'gap: 8px',
        'padding: 6px 12px',
        'border-radius: 9999px',
        'background: rgba(17, 24, 39, 0.88)',
        'color: #ffffff',
        'font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        'font-size: 12px',
        'font-weight: 600',
        'box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25)',
        'backdrop-filter: blur(6px)',
        'pointer-events: none',
        'user-select: none'
      ].join(';')
    );
    badgeEl.innerHTML =
      '<span style="width:8px;height:8px;border-radius:50%;background:#ef4444;display:inline-block;box-shadow:0 0 0 3px rgba(239,68,68,0.3);"></span>' +
      '<span>StepGuide 正在录制</span>';
    document.body.appendChild(badgeEl);
  }

  function updateBadge() {
    if (window !== window.top) return;
    if (isRecording) {
      ensureBadge();
      if (badgeEl) badgeEl.style.display = 'flex';
    } else if (badgeEl) {
      badgeEl.style.display = 'none';
    }
  }

  // Initialize state from storage
  chrome.storage.local.get(['isRecording'], (res) => {
    isRecording = Boolean(res.isRecording);
    updateBadge();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'RECORDING_STATE_CHANGED') {
      isRecording = Boolean(msg.isRecording);
      updateBadge();
    }
    if (msg?.type === 'BEGIN_REGION_SELECT' && window === window.top) {
      startRegionSelectOverlay();
    }
  });

  function startRegionSelectOverlay() {
    const existing = document.getElementById('stepguide-region-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'stepguide-region-overlay';
    overlay.setAttribute(
      'style',
      [
        'position: fixed',
        'inset: 0',
        'z-index: 2147483647',
        'cursor: crosshair',
        'background: rgba(15, 23, 42, 0.22)',
        'user-select: none'
      ].join(';')
    );

    const hint = document.createElement('div');
    hint.setAttribute(
      'style',
      [
        'position: fixed',
        'top: 16px',
        'left: 50%',
        'transform: translateX(-50%)',
        'padding: 7px 14px',
        'border-radius: 9999px',
        'background: rgba(17, 24, 39, 0.9)',
        'color: #ffffff',
        'font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif',
        'font-size: 12px',
        'font-weight: 600',
        'box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3)',
        'pointer-events: none'
      ].join(';')
    );
    hint.textContent = '拖拽鼠标框选要记录的区域 · 按 Esc 取消';
    overlay.appendChild(hint);

    const box = document.createElement('div');
    box.setAttribute(
      'style',
      [
        'position: fixed',
        'display: none',
        'border: 2px solid #ef4444',
        'border-radius: 6px',
        'background: rgba(239, 68, 68, 0.06)',
        'box-shadow: 0 0 0 9999px rgba(15, 23, 42, 0.28)',
        'pointer-events: none'
      ].join(';')
    );
    overlay.appendChild(box);

    let startX = 0;
    let startY = 0;
    let dragging = false;

    const cleanup = () => {
      document.removeEventListener('keydown', onKeyDown, true);
      overlay.remove();
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);

    overlay.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) {
        cleanup();
        return;
      }
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      overlay.style.background = 'transparent';
      box.style.display = 'block';
      box.style.left = `${startX}px`;
      box.style.top = `${startY}px`;
      box.style.width = '0px';
      box.style.height = '0px';
    });

    overlay.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);
      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
    });

    overlay.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);
      cleanup();

      if (w < 10 || h < 10) return;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          chrome.runtime.sendMessage({
            type: 'RECORD_MANUAL_REGION',
            payload: {
              actionType: 'region',
              url: window.location.href,
              pageTitle: document.title,
              elementInfo: {
                tagName: 'REGION',
                text: '手动框选区域'
              },
              rect: { x, y, width: w, height: h },
              clickPoint: null,
              viewport: {
                width: window.innerWidth,
                height: window.innerHeight
              },
              timestamp: Date.now()
            }
          }).catch(() => {});
        });
      });
    });

    document.body.appendChild(overlay);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.isRecording) {
      isRecording = Boolean(changes.isRecording.newValue);
      updateBadge();
    }
  });

  function buildSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return `#${CSS.escape(el.id)}`;
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 4) {
      let part = cur.tagName.toLowerCase();
      if (cur.id) {
        parts.unshift(`#${CSS.escape(cur.id)}`);
        break;
      }
      if (cur.className && typeof cur.className === 'string') {
        const classes = cur.className
          .trim()
          .split(/\s+/)
          .filter((c) => c && !c.startsWith('hover:') && c.length < 30)
          .slice(0, 2);
        if (classes.length) {
          part += '.' + classes.map((c) => CSS.escape(c)).join('.');
        }
      }
      parts.unshift(part);
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(' > ');
  }

  function extractElementInfo(el) {
    if (!el || el.nodeType !== 1) return {};
    const tagName = el.tagName;
    const rawText =
      el.innerText ||
      el.value ||
      el.getAttribute('aria-label') ||
      el.getAttribute('title') ||
      el.getAttribute('alt') ||
      el.getAttribute('placeholder') ||
      '';
    const text = String(rawText).replace(/\s+/g, ' ').trim().slice(0, 120);

    return {
      tagName,
      type: el.getAttribute('type') || '',
      role: el.getAttribute('role') || '',
      ariaLabel: el.getAttribute('aria-label') || '',
      title: el.getAttribute('title') || '',
      placeholder: el.getAttribute('placeholder') || '',
      name: el.getAttribute('name') || '',
      href: tagName === 'A' ? el.getAttribute('href') || '' : '',
      text,
      selector: buildSelector(el)
    };
  }

  function getVisualRect(targetEl, rawTarget, clientX, clientY) {
    // If interactive ancestor is `inline` (e.g. Google Search <a> wrapping <h3>),
    // its bounding rect can be clipped; prefer the clicked child's rect if meaningful.
    if (targetEl && rawTarget && targetEl !== rawTarget) {
      const display = window.getComputedStyle(targetEl).display;
      if (display === 'inline') {
        const rawRect = rawTarget.getBoundingClientRect();
        if (rawRect && rawRect.width >= 16 && rawRect.height >= 14 && rawRect.width <= 900 && rawRect.height <= 300) {
          return {
            x: rawRect.left,
            y: rawRect.top,
            width: rawRect.width,
            height: rawRect.height
          };
        }
      }
    }

    const rects = targetEl.getClientRects ? Array.from(targetEl.getClientRects()) : [];
    const validRects = rects.filter((r) => r.width > 2 && r.height > 2);
    if (validRects.length > 1) {
      const left = Math.min(...validRects.map((r) => r.left));
      const top = Math.min(...validRects.map((r) => r.top));
      const right = Math.max(...validRects.map((r) => r.right));
      const bottom = Math.max(...validRects.map((r) => r.bottom));
      return {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top
      };
    }

    const rect = targetEl.getBoundingClientRect();
    if (rect && rect.width > 2 && rect.height > 2) {
      return {
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height
      };
    }
    return {
      x: Math.max(0, clientX - 18),
      y: Math.max(0, clientY - 18),
      width: 36,
      height: 36
    };
  }

  // Find most meaningful interactive ancestor if user clicked an icon/span inside a button/link
  function resolveInteractiveTarget(target) {
    if (!target || target.nodeType !== 1) return target;
    const interactive = target.closest(
      'button, a, input, select, textarea, [role="button"], [role="menuitem"], [role="tab"], [role="link"], label'
    );
    return interactive || target;
  }

  function getTopFrameOffsetAndViewport() {
    let offsetX = 0;
    let offsetY = 0;
    let win = window;
    try {
      while (win !== win.top) {
        const frameEl = win.frameElement;
        if (!frameEl) {
          return {
            offsetX: 0,
            offsetY: 0,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            crossOrigin: true
          };
        }
        const fRect = frameEl.getBoundingClientRect();
        offsetX += fRect.left + (frameEl.clientLeft || 0);
        offsetY += fRect.top + (frameEl.clientTop || 0);
        win = win.parent;
      }
      return {
        offsetX,
        offsetY,
        viewportWidth: win.innerWidth,
        viewportHeight: win.innerHeight,
        crossOrigin: false
      };
    } catch (_) {
      return {
        offsetX: 0,
        offsetY: 0,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        crossOrigin: true
      };
    }
  }

  function getPageContext() {
    try {
      return {
        url: window.top.location.href,
        pageTitle: window.top.document.title || document.title
      };
    } catch (_) {
      return {
        url: window.location.href,
        pageTitle: document.title
      };
    }
  }

  // Pre-capture screenshot on pointerdown before click triggers navigation or new tab
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!isRecording) return;
      if (!e.isTrusted || e.button !== 0) return;
      if (badgeEl && badgeEl.contains(e.target)) return;

      const ctx = getPageContext();
      chrome.runtime.sendMessage({
        type: 'PRE_CAPTURE',
        payload: {
          url: ctx.url,
          timestamp: Date.now()
        }
      }).catch(() => {});
    },
    true
  );

  document.addEventListener(
    'click',
    (e) => {
      if (!isRecording) return;
      if (!e.isTrusted) return;
      if (badgeEl && badgeEl.contains(e.target)) return;

      const targetEl = resolveInteractiveTarget(e.target);
      if (!targetEl || targetEl.nodeType !== 1) return;

      const rawRect = getVisualRect(targetEl, e.target, e.clientX, e.clientY);
      const elementInfo = extractElementInfo(targetEl);
      const frameInfo = getTopFrameOffsetAndViewport();
      const ctx = getPageContext();

      const rect = frameInfo.crossOrigin
        ? null
        : {
            x: rawRect.x + frameInfo.offsetX,
            y: rawRect.y + frameInfo.offsetY,
            width: rawRect.width,
            height: rawRect.height
          };

      const clickPoint = frameInfo.crossOrigin
        ? null
        : {
            x: e.clientX + frameInfo.offsetX,
            y: e.clientY + frameInfo.offsetY
          };

      chrome.runtime.sendMessage({
        type: 'RECORD_ACTION',
        payload: {
          actionType: 'click',
          url: ctx.url,
          pageTitle: ctx.pageTitle,
          elementInfo,
          rect,
          clickPoint,
          viewport: {
            width: frameInfo.viewportWidth,
            height: frameInfo.viewportHeight
          },
          timestamp: Date.now()
        }
      }).catch(() => {});
    },
    true
  );

  document.addEventListener(
    'change',
    (e) => {
      if (!isRecording) return;
      if (!e.isTrusted) return;
      const el = e.target;
      if (!el || el.nodeType !== 1) return;
      const tag = el.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;

      const inputType = (el.getAttribute('type') || '').toLowerCase();
      if (inputType === 'checkbox' || inputType === 'radio' || inputType === 'button' || inputType === 'submit') {
        return; // Already captured by click
      }

      let inputValue = '';
      let isSensitive = false;
      if (inputType === 'password') {
        inputValue = '******';
        isSensitive = true;
      } else if (tag === 'SELECT') {
        const selected = el.options?.[el.selectedIndex];
        inputValue = selected ? selected.text.trim() : el.value;
      } else {
        inputValue = String(el.value || '').trim().slice(0, 120);
      }

      const rawRect = getVisualRect(el, el, 0, 0);
      const elementInfo = extractElementInfo(el);
      elementInfo.inputValue = inputValue;
      elementInfo.isSensitive = isSensitive;

      const frameInfo = getTopFrameOffsetAndViewport();
      const ctx = getPageContext();

      const rect = frameInfo.crossOrigin
        ? null
        : {
            x: rawRect.x + frameInfo.offsetX,
            y: rawRect.y + frameInfo.offsetY,
            width: rawRect.width,
            height: rawRect.height
          };

      chrome.runtime.sendMessage({
        type: 'RECORD_ACTION',
        payload: {
          actionType: tag === 'SELECT' ? 'select' : 'input',
          url: ctx.url,
          pageTitle: ctx.pageTitle,
          elementInfo,
          rect,
          clickPoint: null,
          viewport: {
            width: frameInfo.viewportWidth,
            height: frameInfo.viewportHeight
          },
          timestamp: Date.now()
        }
      }).catch(() => {});
    },
    true
  );
})();
