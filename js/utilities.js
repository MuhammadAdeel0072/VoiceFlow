/* VoiceFlow — utilities.js
 * Shared helpers: toasts, clipboard, text counting, confirm modal,
 * and local history storage (LocalStorage, max 50 entries).
 * No user text is ever inserted with innerHTML — DOM APIs + textContent only.
 */
(function () {
  'use strict';

  var HISTORY_KEY = 'voiceflow.history.v1';
  var MAX_HISTORY = 50;
  var TOAST_MS = 3500;

  /* ---------- Toasts ---------- */
  function showToast(message, type) {
    type = type || 'info';
    var container = document.getElementById('toast-container');
    if (!container) return;
    var toast = document.createElement('div');
    toast.className = 'toast toast--' + type;
    toast.setAttribute('role', 'status');
    toast.textContent = String(message == null ? '' : message);
    container.appendChild(toast);
    // Force reflow so the entrance animation runs.
    void toast.offsetWidth;
    toast.classList.add('toast--show');
    window.setTimeout(function () {
      toast.classList.remove('toast--show');
      window.setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 300);
    }, TOAST_MS);
  }

  /* ---------- Clipboard (with fallback) ---------- */
  function copyToClipboard(text) {
    text = String(text == null ? '' : text);
    if (!text) return Promise.resolve(false);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () {
        return true;
      }).catch(function () {
        return copyFallback(text);
      });
    }
    return Promise.resolve(copyFallback(text));
  }

  function copyFallback(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  /* ---------- Text counting ---------- */
  function countWords(text) {
    var t = String(text || '').trim();
    if (!t) return 0;
    return t.split(/\s+/).length;
  }

  function countChars(text) {
    return String(text || '').length;
  }

  function updateCounters(text, charEl, wordEl) {
    if (charEl) charEl.textContent = String(countChars(text));
    if (wordEl) wordEl.textContent = String(countWords(text));
  }

  function formatDateTime(iso) {
    try {
      return new Date(iso).toLocaleString(undefined, {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit'
      });
    } catch (e) {
      return String(iso || '');
    }
  }

  function truncate(text, max) {
    var t = String(text || '');
    if (t.length <= max) return t;
    return t.slice(0, max).trimEnd() + '…';
  }

  /* ---------- Confirm modal (Promise<boolean>) ---------- */
  var confirmResolve = null;
  var lastFocused = null;

  function confirmDialog(title, message, yesLabel) {
    var modal = document.getElementById('confirm-modal');
    var titleEl = document.getElementById('confirm-title');
    var msgEl = document.getElementById('confirm-message');
    var yesBtn = document.getElementById('confirm-yes');
    var noBtn = document.getElementById('confirm-no');
    if (!modal || !titleEl || !msgEl || !yesBtn || !noBtn) {
      // No modal available — fall back to native confirm.
      return Promise.resolve(window.confirm(String(title) + '\n' + String(message)));
    }
    // If a dialog is already open, resolve it as "no" first.
    if (confirmResolve) confirmResolve(false);
    lastFocused = document.activeElement;
    titleEl.textContent = String(title);
    msgEl.textContent = String(message);
    if (yesLabel) yesBtn.textContent = String(yesLabel);
    modal.hidden = false;
    noBtn.focus();
    return new Promise(function (resolve) {
      confirmResolve = resolve;
    });
  }

  function closeConfirm(result) {
    var modal = document.getElementById('confirm-modal');
    if (modal) modal.hidden = true;
    if (confirmResolve) {
      var r = confirmResolve;
      confirmResolve = null;
      r(!!result);
    }
    if (lastFocused && lastFocused.focus) {
      try { lastFocused.focus(); } catch (e) { /* ignore */ }
    }
  }

  function wireConfirmModal() {
    var yesBtn = document.getElementById('confirm-yes');
    var noBtn = document.getElementById('confirm-no');
    var modal = document.getElementById('confirm-modal');
    if (yesBtn) yesBtn.addEventListener('click', function () { closeConfirm(true); });
    if (noBtn) noBtn.addEventListener('click', function () { closeConfirm(false); });
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeConfirm(false);
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modal && !modal.hidden) closeConfirm(false);
    });
  }

  /* ---------- History (LocalStorage) ---------- */
  function loadHistory() {
    try {
      var raw = window.localStorage.getItem(HISTORY_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (e) {
        return e && (e.type === 'tts' || e.type === 'stt') && typeof e.text === 'string';
      });
    } catch (e) {
      return [];
    }
  }

  function saveHistoryList(list) {
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      // Quota exceeded or storage unavailable — drop oldest half and retry once.
      try {
        var trimmed = list.slice(0, Math.max(0, Math.floor(list.length / 2)));
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
        return true;
      } catch (e2) {
        return false;
      }
    }
  }

  function addHistoryEntry(type, text) {
    var clean = String(text || '').trim();
    if (!clean) return null;
    var list = loadHistory();
    var entry = {
      id: 'vf-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      type: type === 'stt' ? 'stt' : 'tts',
      text: clean,
      createdAt: new Date().toISOString()
    };
    list.unshift(entry);
    if (list.length > MAX_HISTORY) list = list.slice(0, MAX_HISTORY);
    if (!saveHistoryList(list)) showToast('Could not save to history — browser storage is full or unavailable.', 'error');
    return entry;
  }

  function deleteHistoryEntry(id) {
    var list = loadHistory().filter(function (e) { return e.id !== id; });
    saveHistoryList(list);
    return list;
  }

  function clearHistory() {
    try { window.localStorage.removeItem(HISTORY_KEY); } catch (e) { /* ignore */ }
    return [];
  }

  /* ---------- History rendering (DOM APIs only) ---------- */
  function renderHistory(filter, onReuse, onDelete) {
    var listEl = document.getElementById('history-list');
    var emptyEl = document.getElementById('history-empty');
    if (!listEl) return;
    var all = loadHistory();
    var shown = filter === 'tts' || filter === 'stt'
      ? all.filter(function (e) { return e.type === filter; })
      : all;
    listEl.textContent = '';
    if (emptyEl) emptyEl.hidden = shown.length !== 0;
    shown.forEach(function (entry) {
      var li = document.createElement('li');
      li.className = 'history-item';

      var badge = document.createElement('span');
      badge.className = 'history-badge history-badge--' + entry.type;
      badge.textContent = entry.type === 'tts' ? 'Text → Speech' : 'Speech → Text';
      li.appendChild(badge);

      var body = document.createElement('div');
      body.className = 'history-body';
      var preview = document.createElement('p');
      preview.className = 'history-preview';
      preview.textContent = truncate(entry.text, 140);
      body.appendChild(preview);
      var meta = document.createElement('p');
      meta.className = 'history-meta';
      meta.textContent = formatDateTime(entry.createdAt) + ' · ' + countWords(entry.text) + ' words';
      body.appendChild(meta);
      li.appendChild(body);

      var actions = document.createElement('div');
      actions.className = 'history-actions';
      var reuseBtn = document.createElement('button');
      reuseBtn.type = 'button';
      reuseBtn.className = 'btn btn--ghost btn--sm';
      reuseBtn.textContent = 'Reuse';
      reuseBtn.addEventListener('click', function () { if (onReuse) onReuse(entry); });
      actions.appendChild(reuseBtn);
      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn--ghost btn--danger-ghost btn--sm';
      delBtn.textContent = 'Delete';
      delBtn.setAttribute('aria-label', 'Delete this history item');
      delBtn.addEventListener('click', function () { if (onDelete) onDelete(entry); });
      actions.appendChild(delBtn);
      li.appendChild(actions);

      listEl.appendChild(li);
    });
  }

  /* ---------- Public namespace ---------- */
  window.VoiceFlow = window.VoiceFlow || {};
  window.VoiceFlow.Utils = {
    showToast: showToast,
    copyToClipboard: copyToClipboard,
    countWords: countWords,
    countChars: countChars,
    updateCounters: updateCounters,
    formatDateTime: formatDateTime,
    truncate: truncate,
    confirmDialog: confirmDialog,
    wireConfirmModal: wireConfirmModal,
    loadHistory: loadHistory,
    addHistoryEntry: addHistoryEntry,
    deleteHistoryEntry: deleteHistoryEntry,
    clearHistory: clearHistory,
    renderHistory: renderHistory,
    HISTORY_KEY: HISTORY_KEY,
    MAX_HISTORY: MAX_HISTORY
  };
})();
