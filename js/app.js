/* VoiceFlow — app.js
 * Application initialization, navigation, UI event coordination,
 * compatibility checks, and main application state.
 * Runs on DOMContentLoaded. Depends on Utils, Settings, Synthesis,
 * Recognition (loaded before this file).
 */
(function () {
  'use strict';

  var currentTab = 'tts';

  function el(id) { return document.getElementById(id); }

  function switchTab(tab) {
    currentTab = tab === 'stt' ? 'stt' : 'tts';
    var navTts = el('nav-tts'), navStt = el('nav-stt');
    var panelTts = el('panel-tts'), panelStt = el('panel-stt');
    if (navTts) {
      navTts.classList.toggle('is-active', currentTab === 'tts');
      navTts.setAttribute('aria-selected', currentTab === 'tts' ? 'true' : 'false');
    }
    if (navStt) {
      navStt.classList.toggle('is-active', currentTab === 'stt');
      navStt.setAttribute('aria-selected', currentTab === 'stt' ? 'true' : 'false');
    }
    if (panelTts) panelTts.hidden = currentTab !== 'tts';
    if (panelStt) panelStt.hidden = currentTab !== 'stt';
  }

  /* ---------- Compatibility ---------- */
  function checkCompatibility() {
    var Utils = window.VoiceFlow.Utils;
    var Synthesis = window.VoiceFlow.Synthesis;
    var Recognition = window.VoiceFlow.Recognition;
    var ttsOk = Synthesis.supported();
    var sttOk = Recognition.supported();
    var badge = el('compat-badge');
    var warning = el('compat-warning');
    var problems = [];

    if (!ttsOk) problems.push('Text-to-Speech is not supported in this browser — speech synthesis is unavailable.');
    if (!sttOk) problems.push('Speech-to-Text is not supported in this browser — try Chrome or Edge for microphone recognition.');

    if (badge) {
      if (problems.length === 0) {
        badge.textContent = 'All features supported';
        badge.className = 'compat-badge compat-badge--ok';
      } else if (ttsOk || sttOk) {
        badge.textContent = 'Partial support';
        badge.className = 'compat-badge compat-badge--warn';
      } else {
        badge.textContent = 'Speech not supported';
        badge.className = 'compat-badge compat-badge--bad';
      }
    }
    if (warning) {
      if (problems.length) {
        warning.textContent = problems.join(' ');
        warning.hidden = false;
      } else {
        warning.textContent = '';
        warning.hidden = true;
      }
    }

    // Disable the unsupported feature's controls; keep the other working.
    if (!ttsOk) {
      ['btn-play', 'btn-pause', 'btn-resume', 'btn-stop', 'btn-replay'].forEach(function (id) {
        var b = el(id); if (b) b.disabled = true;
      });
      var s = el('tts-status');
      if (s) s.textContent = 'Text-to-speech is not supported in this browser.';
    }
    if (!sttOk) Recognition.disableUnsupported();

    return { tts: ttsOk, stt: sttOk };
  }

  /* ---------- History ---------- */
  function refreshHistory() {
    var Utils = window.VoiceFlow.Utils;
    var filterEl = el('history-filter');
    var filter = filterEl ? filterEl.value : 'all';
    Utils.renderHistory(filter, reuseHistoryEntry, deleteHistoryEntry);
  }

  function reuseHistoryEntry(entry) {
    var Utils = window.VoiceFlow.Utils;
    if (entry.type === 'tts') {
      var input = el('tts-input');
      if (input) {
        input.value = entry.text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      switchTab('tts');
      if (input) input.focus();
      Utils.showToast('Loaded into Text-to-Speech.', 'success');
    } else {
      var finalEl = el('stt-final');
      if (finalEl) {
        finalEl.value = entry.text;
        finalEl.dispatchEvent(new Event('input', { bubbles: true }));
      }
      switchTab('stt');
      if (finalEl) finalEl.focus();
      Utils.showToast('Loaded into Speech-to-Text.', 'success');
    }
  }

  function deleteHistoryEntry(entry) {
    var Utils = window.VoiceFlow.Utils;
    Utils.deleteHistoryEntry(entry.id);
    refreshHistory();
    Utils.showToast('History item deleted.', 'info');
  }

  /* ---------- TTS text actions ---------- */
  var SAMPLE_TEXT = 'Welcome to VoiceFlow. Type or paste any text here, choose a voice, and press Play to hear it spoken aloud. You can adjust the speed, pitch, and volume in the settings panel. For longer articles, VoiceFlow reads sentence by sentence, in order, so nothing is skipped or repeated. Try it now — and when you are done, switch to Speech-to-Text and speak your own words instead.';

  function wireTtsTextActions() {
    var Utils = window.VoiceFlow.Utils;
    var input = el('tts-input');

    var sampleBtn = el('btn-sample-text');
    if (sampleBtn) {
      sampleBtn.addEventListener('click', function () {
        if (!input) return;
        input.value = SAMPLE_TEXT;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
        Utils.showToast('Sample text loaded.', 'success');
      });
    }
    var pasteBtn = el('btn-paste-tts');
    if (pasteBtn) {
      pasteBtn.addEventListener('click', function () {
        if (!navigator.clipboard || !navigator.clipboard.readText) {
          Utils.showToast('Clipboard paste is not available here — use Ctrl+V in the text box.', 'info');
          if (input) input.focus();
          return;
        }
        navigator.clipboard.readText().then(function (text) {
          if (!text) { Utils.showToast('Clipboard is empty.', 'info'); return; }
          if (input) {
            var prev = input.value;
            input.value = prev ? prev + '\n' + text : text;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          Utils.showToast('Pasted from clipboard.', 'success');
        }).catch(function () {
          Utils.showToast('Could not read the clipboard — allow clipboard permission or use Ctrl+V.', 'error');
          if (input) input.focus();
        });
      });
    }
    var copyBtn = el('btn-copy-tts');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var text = input ? input.value.trim() : '';
        if (!text) { Utils.showToast('Nothing to copy yet.', 'info'); return; }
        Utils.copyToClipboard(text).then(function (ok) {
          Utils.showToast(ok ? 'Text copied.' : 'Copy failed — select the text and copy manually.', ok ? 'success' : 'error');
        });
      });
    }
    var clearBtn = el('btn-clear-tts');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (!input) return;
        if (!input.value.trim()) { Utils.showToast('Text box is already empty.', 'info'); return; }
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        window.VoiceFlow.Synthesis.stop(true);
        Utils.showToast('Text cleared.', 'info');
      });
    }
  }

  /* ---------- History controls ---------- */
  function wireHistoryControls() {
    var Utils = window.VoiceFlow.Utils;
    var filterEl = el('history-filter');
    if (filterEl) filterEl.addEventListener('change', refreshHistory);
    var clearBtn = el('btn-clear-history');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        var list = Utils.loadHistory();
        if (!list.length) { Utils.showToast('History is already empty.', 'info'); return; }
        Utils.confirmDialog(
          'Clear all history?',
          'This permanently deletes all ' + list.length + ' saved item(s) from this browser. This cannot be undone.',
          'Yes, clear all'
        ).then(function (confirmed) {
          if (!confirmed) return;
          Utils.clearHistory();
          refreshHistory();
          Utils.showToast('History cleared.', 'success');
        });
      });
    }
  }

  /* ---------- Init ---------- */
  function init() {
    var Utils = window.VoiceFlow.Utils;
    var Settings = window.VoiceFlow.Settings;
    var Synthesis = window.VoiceFlow.Synthesis;
    var Recognition = window.VoiceFlow.Recognition;

    Settings.loadSettings();
    Utils.wireConfirmModal();
    checkCompatibility();

    // Navigation
    var navTts = el('nav-tts'), navStt = el('nav-stt');
    if (navTts) navTts.addEventListener('click', function () { switchTab('tts'); });
    if (navStt) navStt.addEventListener('click', function () { switchTab('stt'); });

    // Settings + voices
    Settings.wireSettingsControls();
    Settings.applySettingsToControls();
    Synthesis.initVoices();

    // Feature wiring
    Synthesis.wireControls();
    Synthesis.syncButtons();
    Recognition.wireControls();
    wireTtsTextActions();
    wireHistoryControls();

    // Initial counters + history
    var ttsInput = el('tts-input');
    if (ttsInput) Utils.updateCounters(ttsInput.value, el('tts-char-count'), el('tts-word-count'));
    Recognition.updateSttCounter();
    refreshHistory();

    // Stop speech cleanly when leaving the page.
    window.addEventListener('beforeunload', function () {
      try { Synthesis.stop(true); } catch (e) { /* ignore */ }
    });
  }

  window.VoiceFlow = window.VoiceFlow || {};
  window.VoiceFlow.App = {
    init: init,
    switchTab: switchTab,
    refreshHistory: refreshHistory,
    checkCompatibility: checkCompatibility
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
