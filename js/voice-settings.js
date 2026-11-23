/* VoiceFlow — voice-settings.js
 * Settings management + LocalStorage persistence.
 * Defaults, load/save, applying settings to controls and engines.
 * Synthesis reads Settings live at speak time, so a change always
 * affects the next utterance.
 */
(function () {
  'use strict';

  var SETTINGS_KEY = 'voiceflow.settings.v1';

  var DEFAULTS = {
    voiceURI: '',
    ttsLang: 'en-US',
    rate: 1,
    pitch: 1,
    volume: 100,
    recogLang: 'en-US'
  };

  var current = Object.assign({}, DEFAULTS);

  function clampNumber(value, min, max, fallback) {
    var n = Number(value);
    if (!isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function loadSettings() {
    try {
      var raw = window.localStorage.getItem(SETTINGS_KEY);
      if (!raw) { current = Object.assign({}, DEFAULTS); return Object.assign({}, current); }
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') { current = Object.assign({}, DEFAULTS); return Object.assign({}, current); }
      current = {
        voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : DEFAULTS.voiceURI,
        ttsLang: typeof parsed.ttsLang === 'string' ? parsed.ttsLang : DEFAULTS.ttsLang,
        rate: clampNumber(parsed.rate, 0.5, 2, DEFAULTS.rate),
        pitch: clampNumber(parsed.pitch, 0, 2, DEFAULTS.pitch),
        volume: clampNumber(parsed.volume, 0, 100, DEFAULTS.volume),
        recogLang: typeof parsed.recogLang === 'string' ? parsed.recogLang : DEFAULTS.recogLang
      };
    } catch (e) {
      current = Object.assign({}, DEFAULTS);
    }
    return Object.assign({}, current);
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(current));
      return true;
    } catch (e) {
      return false;
    }
  }

  function getSettings() {
    return Object.assign({}, current);
  }

  function updateSettings(patch) {
    if (!patch || typeof patch !== 'object') return Object.assign({}, current);
    if (typeof patch.voiceURI === 'string') current.voiceURI = patch.voiceURI;
    if (typeof patch.ttsLang === 'string') current.ttsLang = patch.ttsLang;
    if (patch.rate !== undefined) current.rate = clampNumber(patch.rate, 0.5, 2, current.rate);
    if (patch.pitch !== undefined) current.pitch = clampNumber(patch.pitch, 0, 2, current.pitch);
    if (patch.volume !== undefined) current.volume = clampNumber(patch.volume, 0, 100, current.volume);
    if (typeof patch.recogLang === 'string') current.recogLang = patch.recogLang;
    saveSettings();
    return Object.assign({}, current);
  }

  function resetSettings() {
    current = Object.assign({}, DEFAULTS);
    saveSettings();
    applySettingsToControls();
    return Object.assign({}, current);
  }

  /* Resolve the stored voiceURI against the live voice list. */
  function resolveVoice() {
    if (!('speechSynthesis' in window)) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    if (current.voiceURI) {
      for (var i = 0; i < voices.length; i++) {
        if (voices[i].voiceURI === current.voiceURI) return voices[i];
      }
    }
    // Fall back: first voice matching the selected speech language.
    if (current.ttsLang && current.ttsLang !== 'all') {
      for (var j = 0; j < voices.length; j++) {
        if (voices[j].lang && voices[j].lang.toLowerCase().indexOf(current.ttsLang.toLowerCase().slice(0, 2)) === 0) return voices[j];
      }
    }
    return voices[0] || null;
  }

  /* Populate #voice-select and #tts-lang-select from the live voice list. */
  function populateVoices() {
    var voiceSelect = document.getElementById('voice-select');
    var langSelect = document.getElementById('tts-lang-select');
    if (!voiceSelect) return;
    if (!('speechSynthesis' in window)) {
      voiceSelect.textContent = '';
      var opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Speech synthesis not supported in this browser';
      voiceSelect.appendChild(opt);
      voiceSelect.disabled = true;
      return;
    }
    var voices = window.speechSynthesis.getVoices() || [];
    var langFilter = current.ttsLang || 'all';

    // Language dropdown: "All" + every distinct language present in voices.
    if (langSelect) {
      var prevLang = langSelect.value || current.ttsLang || 'all';
      langSelect.textContent = '';
      var allOpt = document.createElement('option');
      allOpt.value = 'all';
      allOpt.textContent = 'All languages';
      langSelect.appendChild(allOpt);
      var seen = {};
      voices.forEach(function (v) {
        if (v.lang && !seen[v.lang]) {
          seen[v.lang] = true;
          var o = document.createElement('option');
          o.value = v.lang;
          o.textContent = v.lang;
          langSelect.appendChild(o);
        }
      });
      // Keep the stored language if it exists in the list, else fall back.
      if (prevLang !== 'all' && !seen[prevLang]) {
        var extra = document.createElement('option');
        extra.value = prevLang;
        extra.textContent = prevLang + ' (no voice installed)';
        langSelect.appendChild(extra);
      }
      langSelect.value = prevLang;
    }

    // Voice dropdown, filtered by language when one is chosen.
    var selectedURI = current.voiceURI;
    voiceSelect.textContent = '';
    var filtered = voices.filter(function (v) {
      if (langFilter === 'all') return true;
      return v.lang === langFilter;
    });
    if (!filtered.length) filtered = voices;
    if (!filtered.length) {
      var none = document.createElement('option');
      none.value = '';
      none.textContent = 'No voices available yet — they load in a moment';
      voiceSelect.appendChild(none);
      return;
    }
    filtered.forEach(function (v) {
      var o = document.createElement('option');
      o.value = v.voiceURI;
      o.textContent = v.name + ' (' + v.lang + ')' + (v.default ? ' — default' : '');
      voiceSelect.appendChild(o);
    });
    if (selectedURI) {
      var found = filtered.some(function (v) { return v.voiceURI === selectedURI; });
      if (found) voiceSelect.value = selectedURI;
    }
    // If nothing stored, reflect the resolved default voice.
    if (!voiceSelect.value) {
      var resolved = resolveVoice();
      if (resolved) voiceSelect.value = resolved.voiceURI;
    }
  }

  /* Push current settings into the form controls. */
  function applySettingsToControls() {
    var s = current;
    var voiceSelect = document.getElementById('voice-select');
    var langSelect = document.getElementById('tts-lang-select');
    var rate = document.getElementById('rate-range');
    var pitch = document.getElementById('pitch-range');
    var volume = document.getElementById('volume-range');
    var rateVal = document.getElementById('rate-value');
    var pitchVal = document.getElementById('pitch-value');
    var volumeVal = document.getElementById('volume-value');
    var recog = document.getElementById('setting-recog-lang');

    if (voiceSelect && s.voiceURI) voiceSelect.value = s.voiceURI;
    if (langSelect) langSelect.value = s.ttsLang || 'all';
    if (rate) rate.value = String(s.rate);
    if (pitch) pitch.value = String(s.pitch);
    if (volume) volume.value = String(s.volume);
    if (rateVal) rateVal.textContent = Number(s.rate).toFixed(1) + '×';
    if (pitchVal) pitchVal.textContent = Number(s.pitch).toFixed(1);
    if (volumeVal) volumeVal.textContent = Math.round(s.volume) + '%';
    if (recog) recog.value = s.recogLang;
  }

  /* Wire the settings controls to live updates + persistence. */
  function wireSettingsControls() {
    var voiceSelect = document.getElementById('voice-select');
    var langSelect = document.getElementById('tts-lang-select');
    var rate = document.getElementById('rate-range');
    var pitch = document.getElementById('pitch-range');
    var volume = document.getElementById('volume-range');
    var recog = document.getElementById('setting-recog-lang');
    var resetBtn = document.getElementById('btn-reset-settings');
    var Utils = window.VoiceFlow && window.VoiceFlow.Utils;

    if (voiceSelect) {
      voiceSelect.addEventListener('change', function () {
        updateSettings({ voiceURI: voiceSelect.value });
      });
    }
    if (langSelect) {
      langSelect.addEventListener('change', function () {
        updateSettings({ ttsLang: langSelect.value });
        populateVoices();
        applySettingsToControls();
      });
    }
    if (rate) {
      rate.addEventListener('input', function () {
        updateSettings({ rate: Number(rate.value) });
        var out = document.getElementById('rate-value');
        if (out) out.textContent = Number(rate.value).toFixed(1) + '×';
      });
    }
    if (pitch) {
      pitch.addEventListener('input', function () {
        updateSettings({ pitch: Number(pitch.value) });
        var out = document.getElementById('pitch-value');
        if (out) out.textContent = Number(pitch.value).toFixed(1);
      });
    }
    if (volume) {
      volume.addEventListener('input', function () {
        updateSettings({ volume: Number(volume.value) });
        var out = document.getElementById('volume-value');
        if (out) out.textContent = Math.round(Number(volume.value)) + '%';
      });
    }
    if (recog) {
      recog.addEventListener('change', function () {
        updateSettings({ recogLang: recog.value });
        if (Utils) Utils.showToast('Recognition language set to ' + recog.value + '.', 'success');
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        resetSettings();
        populateVoices();
        applySettingsToControls();
        if (Utils) Utils.showToast('Settings restored to defaults.', 'success');
      });
    }
  }

  window.VoiceFlow = window.VoiceFlow || {};
  window.VoiceFlow.Settings = {
    DEFAULTS: DEFAULTS,
    SETTINGS_KEY: SETTINGS_KEY,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    getSettings: getSettings,
    updateSettings: updateSettings,
    resetSettings: resetSettings,
    resolveVoice: resolveVoice,
    populateVoices: populateVoices,
    applySettingsToControls: applySettingsToControls,
    wireSettingsControls: wireSettingsControls
  };
})();
