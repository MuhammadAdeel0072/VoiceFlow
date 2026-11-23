/* VoiceFlow — speech-synthesis.js
 * Text-to-Speech via window.speechSynthesis + SpeechSynthesisUtterance.
 * Long text is split into sentences, then chunked to ~180 chars without
 * breaking sentences where possible, and queued sequentially via
 * utterance.onend. One session at a time: a new Play cancels any
 * in-flight speech first. Buttons always reflect the real speech state.
 */
(function () {
  'use strict';

  var MAX_CHUNK = 180;

  var state = {
    status: 'idle', // 'idle' | 'speaking' | 'paused'
    chunks: [],
    index: 0,
    currentText: ''
  };

  function supported() {
    return ('speechSynthesis' in window) && ('SpeechSynthesisUtterance' in window);
  }

  function el(id) { return document.getElementById(id); }

  function setStatus(text) {
    var s = el('tts-status');
    if (s) s.textContent = text;
  }

  function setProgress(done, total) {
    var bar = el('tts-progress');
    var fill = el('tts-progress-fill');
    if (!bar || !fill) return;
    if (!total || total <= 0) {
      bar.hidden = true;
      bar.setAttribute('aria-valuenow', '0');
      fill.style.width = '0%';
      return;
    }
    bar.hidden = false;
    var pct = Math.round((done / total) * 100);
    bar.setAttribute('aria-valuenow', String(pct));
    fill.style.width = pct + '%';
  }

  /* Enable/disable playback buttons to match the real state. */
  function syncButtons() {
    var play = el('btn-play'), pause = el('btn-pause'), resume = el('btn-resume'),
        stop = el('btn-stop'), replay = el('btn-replay');
    var speaking = state.status === 'speaking';
    var paused = state.status === 'paused';
    var active = speaking || paused;
    if (play) play.disabled = speaking;
    if (pause) pause.disabled = !speaking;
    if (resume) resume.disabled = !paused;
    if (stop) stop.disabled = !active;
    if (replay) replay.disabled = !(active || state.currentText);
  }

  /* Split text into sentences, then group into chunks <= MAX_CHUNK
   * without breaking a sentence where possible. A single over-long
   * sentence is hard-split at MAX_CHUNK. Order is preserved. */
  function splitIntoChunks(text) {
    var clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    // Split after sentence-ending punctuation, or on newlines (already normalised).
    var sentences = clean.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [clean];
    sentences = sentences.map(function (s) { return s.trim(); }).filter(Boolean);
    var chunks = [];
    var current = '';
    sentences.forEach(function (sentence) {
      if (sentence.length > MAX_CHUNK) {
        if (current) { chunks.push(current); current = ''; }
        for (var i = 0; i < sentence.length; i += MAX_CHUNK) {
          chunks.push(sentence.slice(i, i + MAX_CHUNK));
        }
        return;
      }
      if (!current) { current = sentence; return; }
      if ((current + ' ' + sentence).length <= MAX_CHUNK) {
        current += ' ' + sentence;
      } else {
        chunks.push(current);
        current = sentence;
      }
    });
    if (current) chunks.push(current);
    return chunks;
  }

  function buildUtterance(text) {
    var u = new SpeechSynthesisUtterance(text);
    var Settings = window.VoiceFlow && window.VoiceFlow.Settings;
    var s = Settings ? Settings.getSettings() : { rate: 1, pitch: 1, volume: 100, ttsLang: 'en-US' };
    var voice = Settings ? Settings.resolveVoice() : null;
    if (voice) u.voice = voice;
    // Utterance lang: the resolved voice's lang wins, else the setting.
    u.lang = (voice && voice.lang) || (s.ttsLang && s.ttsLang !== 'all' ? s.ttsLang : 'en-US');
    u.rate = Math.min(2, Math.max(0.5, Number(s.rate) || 1));
    u.pitch = Math.min(2, Math.max(0, Number(s.pitch) || 1));
    u.volume = Math.min(1, Math.max(0, (Number(s.volume) || 100) / 100));
    return u;
  }

  /* Speak chunk state.index, then advance on onend. */
  function speakCurrentChunk() {
    if (!supported()) return;
    if (state.index >= state.chunks.length) {
      finishPlayback('Finished reading.');
      return;
    }
    var chunkText = state.chunks[state.index];
    var total = state.chunks.length;
    setStatus('Speaking chunk ' + (state.index + 1) + ' of ' + total + '…');
    setProgress(state.index, total);
    var utterance = buildUtterance(chunkText);
    utterance.onend = function () {
      if (state.status !== 'speaking') return; // stopped / paused mid-chunk
      state.index += 1;
      setProgress(state.index, total);
      if (state.index >= state.chunks.length) {
        finishPlayback('Finished reading.');
      } else {
        speakCurrentChunk();
      }
    };
    utterance.onerror = function (e) {
      if (state.status === 'idle') return;
      var msg = (e && e.error) ? String(e.error) : 'unknown error';
      // 'canceled' / 'interrupted' happen on a deliberate Stop — not an error.
      if (msg === 'canceled' || msg === 'interrupted') return;
      var Utils = window.VoiceFlow && window.VoiceFlow.Utils;
      if (Utils) Utils.showToast('Speech error: ' + msg, 'error');
      finishPlayback('Speech error: ' + msg);
    };
    window.speechSynthesis.speak(utterance);
  }

  function finishPlayback(message) {
    state.status = 'idle';
    state.index = 0;
    setProgress(state.chunks.length, state.chunks.length);
    if (message) setStatus(message);
    syncButtons();
  }

  function play(text) {
    var Utils = window.VoiceFlow && window.VoiceFlow.Utils;
    if (!supported()) {
      setStatus('Text-to-speech is not supported in this browser.');
      if (Utils) Utils.showToast('Text-to-speech is not supported in this browser.', 'error');
      return false;
    }
    var input = String(text != null ? text : (el('tts-input') ? el('tts-input').value : '')).trim();
    if (!input) {
      setStatus('Nothing to read — please enter some text first.');
      if (Utils) Utils.showToast('Please enter some text before playing.', 'error');
      return false;
    }
    // Cancel any in-flight speech before starting a new session.
    stopSpeech(true);
    state.chunks = splitIntoChunks(input);
    state.currentText = input;
    state.index = 0;
    state.status = 'speaking';
    syncButtons();
    // Some browsers need a nudge if voices have not loaded yet.
    if (window.speechSynthesis.getVoices().length === 0) {
      setStatus('Loading voices…');
    }
    speakCurrentChunk();
    // Save history once per Play.
    if (Utils) Utils.addHistoryEntry('tts', input);
    if (window.VoiceFlow && window.VoiceFlow.App && window.VoiceFlow.App.refreshHistory) {
      window.VoiceFlow.App.refreshHistory();
    }
    return true;
  }

  function pauseSpeech() {
    if (!supported() || state.status !== 'speaking') return false;
    try {
      window.speechSynthesis.pause();
      state.status = 'paused';
      setStatus('Paused.');
      syncButtons();
      return true;
    } catch (e) {
      return false;
    }
  }

  function resumeSpeech() {
    if (!supported() || state.status !== 'paused') return false;
    try {
      window.speechSynthesis.resume();
      state.status = 'speaking';
      setStatus('Resumed — speaking chunk ' + (state.index + 1) + ' of ' + state.chunks.length + '…');
      syncButtons();
      return true;
    } catch (e) {
      return false;
    }
  }

  function stopSpeech(silent) {
    if (!supported()) return false;
    try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    var wasActive = state.status !== 'idle';
    state.status = 'idle';
    state.index = 0;
    setProgress(0, 0);
    if (!silent) setStatus(wasActive ? 'Stopped.' : 'Ready.');
    syncButtons();
    return true;
  }

  function replay() {
    if (!state.currentText) return false;
    return play(state.currentText);
  }

  function getState() {
    return { status: state.status, index: state.index, total: state.chunks.length };
  }

  /* Wire voiceschanged so the voice list populates when the browser
   * delivers voices asynchronously (Chrome does this). */
  function initVoices() {
    var Settings = window.VoiceFlow && window.VoiceFlow.Settings;
    if (!Settings) return;
    Settings.populateVoices();
    if (supported()) {
      window.speechSynthesis.addEventListener('voiceschanged', function () {
        Settings.populateVoices();
        Settings.applySettingsToControls();
      });
      // Chrome quirk: resume a stuck paused queue on visibility change.
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden && state.status === 'speaking' && window.speechSynthesis.paused) {
          try { window.speechSynthesis.resume(); } catch (e) { /* ignore */ }
        }
      });
    }
  }

  function wireControls() {
    var Utils = window.VoiceFlow && window.VoiceFlow.Utils;
    var input = el('tts-input');
    if (input) {
      input.addEventListener('input', function () {
        if (Utils) Utils.updateCounters(input.value, el('tts-char-count'), el('tts-word-count'));
      });
      // Ctrl/Cmd+Enter plays.
      input.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          play();
        }
      });
    }
    var playBtn = el('btn-play');
    if (playBtn) playBtn.addEventListener('click', function () { play(); });
    var pauseBtn = el('btn-pause');
    if (pauseBtn) pauseBtn.addEventListener('click', pauseSpeech);
    var resumeBtn = el('btn-resume');
    if (resumeBtn) resumeBtn.addEventListener('click', resumeSpeech);
    var stopBtn = el('btn-stop');
    if (stopBtn) stopBtn.addEventListener('click', function () { stopSpeech(false); });
    var replayBtn = el('btn-replay');
    if (replayBtn) replayBtn.addEventListener('click', replay);
  }

  window.VoiceFlow = window.VoiceFlow || {};
  window.VoiceFlow.Synthesis = {
    supported: supported,
    play: play,
    pause: pauseSpeech,
    resume: resumeSpeech,
    stop: stopSpeech,
    replay: replay,
    getState: getState,
    splitIntoChunks: splitIntoChunks,
    initVoices: initVoices,
    wireControls: wireControls,
    syncButtons: syncButtons
  };
})();
