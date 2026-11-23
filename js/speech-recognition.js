/* VoiceFlow — speech-recognition.js
 * Speech-to-Text via window.SpeechRecognition || window.webkitSpeechRecognition.
 * continuous + interim results; interim shown live, final appended and
 * preserved across auto-restarts. Auto-restart on onend while the user
 * still wants to listen, with a rapid-restart guard (max 3 quick restarts).
 * Mic visualizer: CSS pulse while listening + best-effort Web Audio
 * analyser bars from a getUserMedia stream (never blocks recognition).
 */
(function () {
  'use strict';

  var MAX_RAPID_RESTARTS = 3;
  var RAPID_WINDOW_MS = 5000;

  var RecognitionCtor = null;
  var recognition = null;
  var listening = false;
  var wantListening = false;
  var restartStamps = [];
  var audioCtx = null;
  var analyser = null;
  var micStream = null;
  var rafId = 0;

  function supported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function getCtor() {
    if (!RecognitionCtor) {
      RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;
    }
    return RecognitionCtor;
  }

  function el(id) { return document.getElementById(id); }

  function setMicStatus(text) {
    var s = el('mic-status');
    if (s) s.textContent = text;
  }

  function setListeningUI(on) {
    listening = on;
    var startBtn = el('btn-mic-start');
    var stopBtn = el('btn-mic-stop');
    var visual = el('mic-visual');
    if (startBtn) startBtn.disabled = on;
    if (stopBtn) stopBtn.disabled = !on;
    if (visual) visual.classList.toggle('is-listening', on);
    var micBtn = startBtn;
    if (micBtn) micBtn.classList.toggle('is-recording', on);
  }

  /* ---------- Mic visualizer (best-effort Web Audio) ---------- */
  function startVisualizer() {
    stopVisualizer();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    if (!window.AudioContext && !window.webkitAudioContext) return;
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      micStream = stream;
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AC();
        var source = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        var bars = el('mic-visual');
        var spans = bars ? bars.querySelectorAll('span') : [];
        var data = new Uint8Array(analyser.frequencyBinCount);
        var tick = function () {
          if (!analyser || !listening) return;
          analyser.getByteFrequencyData(data);
          for (var i = 0; i < spans.length; i++) {
            var v = data[Math.min(i * 2, data.length - 1)] / 255;
            spans[i].style.height = Math.round(6 + v * 34) + 'px';
          }
          rafId = window.requestAnimationFrame(tick);
        };
        tick();
      } catch (e) {
        stopVisualizer(); // Visualizer failure must never break recognition.
      }
    }).catch(function () {
      // Mic stream for the visualizer failed (e.g. already in use by
      // recognition). Recognition continues; CSS pulse still shows.
    });
  }

  function stopVisualizer() {
    if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
    if (analyser) { try { analyser.disconnect(); } catch (e) { /* ignore */ } analyser = null; }
    if (audioCtx) { try { audioCtx.close(); } catch (e) { /* ignore */ } audioCtx = null; }
    if (micStream) {
      micStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
      micStream = null;
    }
    var bars = el('mic-visual');
    if (bars) {
      bars.querySelectorAll('span').forEach(function (s) { s.style.height = ''; });
    }
  }

  /* ---------- Recognition lifecycle ---------- */
  function createRecognition() {
    var Ctor = getCtor();
    if (!Ctor) return null;
    var rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    var Settings = window.VoiceFlow && window.VoiceFlow.Settings;
    var lang = Settings ? Settings.getSettings().recogLang : 'en-US';
    rec.lang = lang || 'en-US';

    rec.onresult = function (event) {
      var interim = '';
      var finalText = '';
      for (var i = event.resultIndex; i < event.results.length; i++) {
        var res = event.results[i];
        var transcript = res[0] ? res[0].transcript : '';
        if (!transcript) continue;
        if (res.isFinal) finalText += transcript;
        else interim += transcript;
      }
      var interimEl = el('stt-interim');
      if (interimEl) interimEl.textContent = interim;
      if (finalText) {
        var finalEl = el('stt-final');
        if (finalEl) {
          var prev = finalEl.value;
          var sep = prev && !/\s$/.test(prev) ? ' ' : '';
          finalEl.value = prev + sep + finalText.trim() + ' ';
          updateSttCounter();
        }
      }
      if (finalText || interim) setMicStatus('Listening… speak now.');
    };

    rec.onerror = function (event) {
      var Utils = window.VoiceFlow && window.VoiceFlow.Utils;
      var code = (event && event.error) ? String(event.error) : 'unknown';
      var messages = {
        'not-allowed': 'Microphone permission denied. Allow microphone access in your browser (padlock / site settings) and try again.',
        'service-not-allowed': 'Speech recognition is not allowed in this browser or context. Try Chrome over localhost or HTTPS.',
        'audio-capture': 'Microphone unavailable. Check that a microphone is connected and not in use by another app.',
        'no-speech': 'No speech detected. Try speaking closer to the microphone.',
        'network': 'Network error — speech recognition needs an internet connection in this browser. Check your connection and try again.',
        'aborted': 'Recognition stopped.',
        'language-not-supported': 'That recognition language is not supported by this browser. Try English (US).',
        'not-supported': 'Speech recognition is not supported in this browser.'
      };
      var msg = messages[code] || ('Speech recognition error: ' + code);
      setMicStatus(msg);
      if (Utils) Utils.showToast(msg, code === 'no-speech' ? 'info' : 'error');
      // Fatal errors end the session; transient ones let onend auto-restart.
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture' || code === 'language-not-supported') {
        wantListening = false;
        stopRecognition(true);
      }
    };

    rec.onend = function () {
      if (!wantListening) {
        setListeningUI(false);
        stopVisualizer();
        return;
      }
      // Auto-restart while the user still wants to listen, guarded
      // against an infinite restart loop.
      var now = Date.now();
      restartStamps = restartStamps.filter(function (t) { return now - t < RAPID_WINDOW_MS; });
      if (restartStamps.length >= MAX_RAPID_RESTARTS) {
        wantListening = false;
        setListeningUI(false);
        stopVisualizer();
        setMicStatus('Recognition stopped unexpectedly after several restarts. Press Start recording to try again.');
        var Utils = window.VoiceFlow && window.VoiceFlow.Utils;
        if (Utils) Utils.showToast('Recognition stopped unexpectedly. Press Start recording to try again.', 'error');
        return;
      }
      restartStamps.push(now);
      try { rec.start(); } catch (e) {
        wantListening = false;
        setListeningUI(false);
        stopVisualizer();
        setMicStatus('Could not restart recognition. Press Start recording to try again.');
      }
    };

    return rec;
  }

  function startRecognition() {
    var Utils = window.VoiceFlow && window.VoiceFlow.Utils;
    if (!supported()) {
      setMicStatus('Speech recognition is not supported in this browser. Try Chrome or Edge.');
      if (Utils) Utils.showToast('Speech recognition is not supported in this browser.', 'error');
      return false;
    }
    if (listening) return true;
    wantListening = true;
    restartStamps = [];
    recognition = createRecognition();
    if (!recognition) return false;
    try {
      recognition.start();
    } catch (e) {
      wantListening = false;
      setMicStatus('Could not start the microphone. Check permissions and try again.');
      if (Utils) Utils.showToast('Could not start the microphone.', 'error');
      return false;
    }
    setListeningUI(true);
    setMicStatus('Listening… speak now.');
    startVisualizer();
    return true;
  }

  function stopRecognition(silent) {
    wantListening = false;
    if (recognition) {
      try { recognition.stop(); } catch (e) { /* ignore */ }
      recognition = null;
    }
    setListeningUI(false);
    stopVisualizer();
    if (!silent) {
      setMicStatus('Stopped. Your transcription is saved below.');
      saveSttHistory();
    }
  }

  function saveSttHistory() {
    var Utils = window.VoiceFlow && window.VoiceFlow.Utils;
    var finalEl = el('stt-final');
    if (!Utils || !finalEl) return;
    var text = finalEl.value.trim();
    if (!text) return;
    Utils.addHistoryEntry('stt', text);
    if (window.VoiceFlow && window.VoiceFlow.App && window.VoiceFlow.App.refreshHistory) {
      window.VoiceFlow.App.refreshHistory();
    }
  }

  function updateSttCounter() {
    var Utils = window.VoiceFlow && window.VoiceFlow.Utils;
    var finalEl = el('stt-final');
    if (Utils && finalEl) Utils.updateCounters(finalEl.value, null, el('stt-word-count'));
  }

  function isListening() { return listening; }

  function wireControls() {
    var Utils = window.VoiceFlow && window.VoiceFlow.Utils;
    var startBtn = el('btn-mic-start');
    var stopBtn = el('btn-mic-stop');
    if (startBtn) startBtn.addEventListener('click', startRecognition);
    if (stopBtn) stopBtn.addEventListener('click', function () { stopRecognition(false); });

    var finalEl = el('stt-final');
    if (finalEl) finalEl.addEventListener('input', updateSttCounter);

    var copyBtn = el('btn-copy-stt');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var text = finalEl ? finalEl.value.trim() : '';
        if (!text) { if (Utils) Utils.showToast('Nothing to copy yet.', 'info'); return; }
        if (Utils) Utils.copyToClipboard(text).then(function (ok) {
          Utils.showToast(ok ? 'Transcription copied.' : 'Copy failed — select the text and copy manually.', ok ? 'success' : 'error');
        });
      });
    }
    var clearBtn = el('btn-clear-stt');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (finalEl) finalEl.value = '';
        var interimEl = el('stt-interim');
        if (interimEl) interimEl.textContent = '';
        updateSttCounter();
        if (Utils) Utils.showToast('Transcription cleared.', 'info');
      });
    }
    var sendBtn = el('btn-send-to-tts');
    if (sendBtn) {
      sendBtn.addEventListener('click', function () {
        var text = finalEl ? finalEl.value.trim() : '';
        if (!text) { if (Utils) Utils.showToast('Nothing to send yet — record something first.', 'info'); return; }
        var ttsInput = el('tts-input');
        if (ttsInput) {
          ttsInput.value = text;
          ttsInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (window.VoiceFlow && window.VoiceFlow.App && window.VoiceFlow.App.switchTab) {
          window.VoiceFlow.App.switchTab('tts');
        }
        if (Utils) Utils.showToast('Sent to Text-to-Speech.', 'success');
        if (ttsInput) ttsInput.focus();
      });
    }
  }

  /* Disable the mic UI when recognition is unavailable. */
  function disableUnsupported() {
    if (supported()) return;
    var startBtn = el('btn-mic-start');
    var stopBtn = el('btn-mic-stop');
    if (startBtn) startBtn.disabled = true;
    if (stopBtn) stopBtn.disabled = true;
    setMicStatus('Speech recognition is not supported in this browser. Try Chrome or Edge.');
  }

  window.VoiceFlow = window.VoiceFlow || {};
  window.VoiceFlow.Recognition = {
    supported: supported,
    start: startRecognition,
    stop: stopRecognition,
    isListening: isListening,
    wireControls: wireControls,
    disableUnsupported: disableUnsupported,
    updateSttCounter: updateSttCounter
  };
})();
