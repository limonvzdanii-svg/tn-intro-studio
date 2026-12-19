const $ = id => document.getElementById(id);
const canvas = $('previewCanvas');
const ctx = canvas.getContext('2d');
const video = $('backgroundVideo');
const fallbackBackground = new Image();
const W = canvas.width, H = canvas.height;
let ffmpeg = null, fetchFileFn = null, busy = false, exporting = false, previewRAF = 0, videoAvailable = false;
let duration = 18.4;
let scrubbing = false, resumeAfterScrub = false, seekFrame = 0, pendingSeekTime = 0;
let lastPreviewRenderTime = -1, forceRedraw = true;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const easeOut = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const fontFamily = () => $('font').value;

function setTracking(px) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = px + 'px';
}

// Calibrate the three original phrases to their measured pixel widths.
// Edited phrases keep their proportions and are only reduced when necessary.
function textScale(text, weight, size, tracking, maxWidth, referenceText, referenceWidth, referenceSize) {
  ctx.font = weight + ' ' + size + 'px ' + fontFamily();
  setTracking(tracking);
  const naturalWidth = Math.max(1, ctx.measureText(text || ' ').width);

  if (text === referenceText && referenceWidth && size === referenceSize) {
    return referenceWidth / naturalWidth;
  }
  return Math.min(1, maxWidth / naturalWidth);
}

// Centers the visible glyph ink, rather than the font's abstract em box.
function visualBaseline(text, targetCenterY) {
  const metrics = ctx.measureText(text || ' ');
  const ascent = metrics.actualBoundingBoxAscent || 0;
  const descent = metrics.actualBoundingBoxDescent || 0;
  return targetCenterY + (ascent - descent) / 2;
}

/*
 * Measurements taken from the original 1920×1080 source at 14.00 seconds:
 * upper caption ≈ 476 px wide; main outline ≈ 552 px; lower caption ≈ 408 px.
 * Visible centers: top y≈439, main y≈543, bottom y≈657.
 * Text is crisp white; the original has no Gaussian blur on the glyphs.
 */
function draw(seconds = videoAvailable ? (video.currentTime || 0) : 12) {
  ctx.clearRect(0, 0, W, H);

  if (videoAvailable && video.readyState >= 2 && video.videoWidth > 0) {
    ctx.drawImage(video, 0, 0, W, H);
  } else if (fallbackBackground.complete && fallbackBackground.naturalWidth) {
    ctx.drawImage(fallbackBackground, 0, 0, W, H);
  } else {
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(0, 0, W, H);
  }

  const top = $('topText').value.trim();
  const main = $('mainText').value.trim();
  const bottom = $('bottomText').value.trim();

  const mainProgress = easeOut((seconds - 9.55) / 0.82);
  const captionProgress = easeOut((seconds - 10.55) / 0.90);

  if (mainProgress > 0 && main) {
    const size = Number($('mainSize').value);
    const scaleX = textScale(main, '800', size, 1.5, 552, 'НОВОСТИ', 552, 104);

    ctx.save();
    ctx.globalAlpha = mainProgress;
    ctx.beginPath();
    ctx.rect(650, 492, 620 * mainProgress, 104);
    ctx.clip();

    ctx.translate(W / 2, 543 + (1 - mainProgress) * 7);
    ctx.scale(scaleX * (0.985 + 0.015 * mainProgress), 1);
    ctx.font = '800 ' + size + 'px ' + fontFamily();
    setTracking(1.5);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2.0, size * 0.022);
    ctx.strokeStyle = $('mainColor').value;
    ctx.strokeText(main, 0, visualBaseline(main, 0));
    ctx.restore();
  }

  if (captionProgress > 0) {
    ctx.save();
    ctx.globalAlpha = captionProgress;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    if (top) {
      const size = Number($('topSize').value);
      const scaleX = textScale(top, '500', size, 2.0, 476, 'теледрочерские', 476, 54);

      ctx.save();
      ctx.translate(W / 2, 439 + (1 - captionProgress) * 13);
      ctx.scale(scaleX, 1);
      ctx.font = '500 ' + size + 'px ' + fontFamily();
      setTracking(2.0);
      ctx.fillStyle = $('topColor').value;
      ctx.fillText(top, 0, visualBaseline(top, 0));
      ctx.restore();
    }

    if ($('showBottom').checked && bottom) {
      const size = Number($('bottomSize').value);
      const scaleX = textScale(bottom, '200', size, 1.1, 408, 'Итоговый выпуск', 408, 48);

      ctx.save();
      ctx.translate(W / 2, 657 + (1 - captionProgress) * 13);
      ctx.scale(scaleX, 1);
      ctx.font = '200 ' + size + 'px ' + fontFamily();
      setTracking(1.1);
      ctx.fillStyle = $('bottomColor').value;
      ctx.fillText(bottom, 0, visualBaseline(bottom, 0));
      ctx.restore();
    }

    ctx.restore();
  }

  setTracking(0);
  updateClock(seconds);
}
function updateClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  $('clock').textContent = '00:' + String(s).padStart(2,'0') +
    ' / 00:' + String(Math.floor(duration)).padStart(2,'0');
}
function previewLoop() {
  if (exporting) return;
  const t = videoAvailable ? video.currentTime : 12;
  if (forceRedraw || (videoAvailable && t !== lastPreviewRenderTime)) {
    draw(t);
    lastPreviewRenderTime = t;
    forceRedraw = false;
  }
  previewRAF = requestAnimationFrame(previewLoop);
}
function setStatus(message) { $('status').textContent = message; }
function updateControls() {
  $('topSizeVal').textContent = $('topSize').value;
  $('mainSizeVal').textContent = $('mainSize').value;
  $('bottomSizeVal').textContent = $('bottomSize').value;
  $('durationVal').textContent = $('duration').value;
  duration = Number($('duration').value);
  forceRedraw = true;
  draw();
}

['topText','mainText','bottomText','showBottom','font','topSize','mainSize','bottomSize','topColor','mainColor','bottomColor','duration']
  .forEach(id => $(id).addEventListener('input', updateControls));

$('preview').addEventListener('click', async () => {
  try { video.pause(); video.currentTime = 0; await video.play(); }
  catch (_) { setStatus('Предпросмотр ещё загружается.'); }
});

function formatMediaTime(seconds) {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const whole = Math.floor(safe);
  const minutes = Math.floor(whole / 60);
  const remainder = whole % 60;
  return String(minutes).padStart(2, '0') + ':' + String(remainder).padStart(2, '0');
}

function syncTransport() {
  const seek = $('seekBar');
  const position = $('positionTime');
  const total = $('durationTime');
  const playButton = $('playPause');
  const restartButton = $('restartPreview');
  if (!seek || !position || !total || !playButton || !restartButton) return;

  const mediaDuration = Number.isFinite(video.duration) ? video.duration : 0;
  const shownTime = scrubbing ? pendingSeekTime : (video.currentTime || 0);
  seek.max = String(mediaDuration || 18.4);
  if (!scrubbing) seek.value = String(shownTime);
  position.textContent = formatMediaTime(shownTime);
  total.textContent = formatMediaTime(mediaDuration || duration);
  seek.disabled = !videoAvailable || !mediaDuration || exporting;
  playButton.disabled = !videoAvailable || exporting;
  restartButton.disabled = !videoAvailable || exporting;
  playButton.textContent = video.paused ? '▶ Продолжить' : 'Ⅱ Пауза';
}

function beginScrub() {
  if (!videoAvailable || scrubbing) return;
  scrubbing = true;
  resumeAfterScrub = !video.paused;
  pendingSeekTime = video.currentTime || 0;
  if (resumeAfterScrub) video.pause();
  syncTransport();
}

function scheduleScrubSeek() {
  pendingSeekTime = Math.max(0, Math.min(Number($('seekBar').value) || 0,
    Number.isFinite(video.duration) ? video.duration : duration));
  $('positionTime').textContent = formatMediaTime(pendingSeekTime);

  if (seekFrame) return;
  seekFrame = requestAnimationFrame(() => {
    seekFrame = 0;
    if (!scrubbing || !videoAvailable) return;
    // fastSeek is designed for interactive scrubbing; exact position is set on release.
    if (typeof video.fastSeek === 'function') video.fastSeek(pendingSeekTime);
    else video.currentTime = pendingSeekTime;
  });
}

function endScrub() {
  if (!scrubbing) return;
  if (seekFrame) {
    cancelAnimationFrame(seekFrame);
    seekFrame = 0;
  }
  const exactTime = Math.max(0, Math.min(Number($('seekBar').value) || pendingSeekTime,
    Number.isFinite(video.duration) ? video.duration : duration));
  const shouldResume = resumeAfterScrub;
  pendingSeekTime = exactTime;
  scrubbing = false;
  resumeAfterScrub = false;
  video.currentTime = exactTime;
  forceRedraw = true;
  syncTransport();
  if (shouldResume) {
    video.play().catch(() => setStatus('Позиция выбрана. Нажми «Продолжить» для воспроизведения.'));
  }
}

$('playPause').addEventListener('click', async () => {
  if (!videoAvailable) return;
  if (video.paused) {
    try { await video.play(); }
    catch (_) { setStatus('Браузер заблокировал воспроизведение. Нажми ещё раз.'); }
  } else {
    video.pause();
  }
  syncTransport();
});

$('restartPreview').addEventListener('click', async () => {
  if (!videoAvailable) return;
  const wasPlaying = !video.paused;
  video.currentTime = 0;
  forceRedraw = true;
  if (wasPlaying) {
    try { await video.play(); } catch (_) {}
  }
  syncTransport();
});

$('seekBar').addEventListener('pointerdown', beginScrub);
$('seekBar').addEventListener('keydown', beginScrub);
$('seekBar').addEventListener('input', () => {
  if (!scrubbing) beginScrub();
  scheduleScrubSeek();
});
$('seekBar').addEventListener('change', endScrub);
$('seekBar').addEventListener('pointerup', endScrub);
$('seekBar').addEventListener('pointercancel', endScrub);
$('seekBar').addEventListener('keyup', endScrub);

video.addEventListener('play', syncTransport);
video.addEventListener('pause', syncTransport);
video.addEventListener('timeupdate', syncTransport);

video.addEventListener('seeked', () => { forceRedraw = true; });
video.addEventListener('loadeddata', () => { forceRedraw = true; });
video.addEventListener('loadedmetadata', () => {
  duration = Math.min(25, video.duration || 18.4);
  $('duration').value = duration;
  updateControls();
});
video.addEventListener('ended', async () => {
  if (!exporting && !scrubbing) { video.currentTime = 0; try { await video.play(); } catch (_) {} }
  syncTransport();
});

async function loadFFmpeg() {
  if (ffmpeg) return ffmpeg;
  setStatus('Загружаю инструменты MP4-экспорта…');

  const [{ FFmpeg }, util] = await Promise.all([
    import('https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js'),
    import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/esm/index.js')
  ]);
  fetchFileFn = util.fetchFile;

  ffmpeg = new FFmpeg();
  ffmpeg.on('log', ({message}) => {
    if (message && /frame=|time=|Error/i.test(message)) setStatus(message.slice(-120));
  });
  const coreBase = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist';
  const sameOriginWorker = new URL('assets/ffmpeg/worker.js', document.baseURI).href;

  await ffmpeg.load({
    coreURL: coreBase + '/umd/ffmpeg-core.js',
    wasmURL: coreBase + '/esm/ffmpeg-core.wasm',
    classWorkerURL: sameOriginWorker
  });
  return ffmpeg;
}

$('export').addEventListener('click', async () => {
  if (busy) return;
  if (!videoAvailable) {
    setStatus('Фоновое видео ещё не готово к экспорту.');
    return;
  }

  busy = true;
  exporting = true;
  cancelAnimationFrame(previewRAF);
  $('export').disabled = true;
  $('playPause').disabled = true;
  $('seekBar').disabled = true;
  $('restartPreview').disabled = true;

  let stream = null;
  let ffmpegPromise = null;

  try {
    await document.fonts.ready;
    duration = Number($('duration').value);

    // Prefer a browser-native MP4 recorder to avoid WebM -> MP4 transcoding.
    const mp4Types = [
      'video/mp4;codecs="avc1.42E01E"',
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4'
    ];
    let outputMime = mp4Types.find(type =>
      MediaRecorder.isTypeSupported(type)
    ) || '';

    // VP8 is usually faster to encode than VP9. It is only an intermediate
    // format for browsers which cannot record MP4 natively.
    const webmTypes = [
      'video/webm;codecs=vp8',
      'video/webm'
    ];
    const fallbackMime = webmTypes.find(type =>
      MediaRecorder.isTypeSupported(type)
    ) || '';

    stream = canvas.captureStream(25);
    let recorder;

    try {
      if (!outputMime) throw new Error('Native MP4 recording is not supported.');
      recorder = new MediaRecorder(stream, {
        mimeType: outputMime,
        videoBitsPerSecond: 8000000
      });
    } catch (nativeError) {
      if (!fallbackMime) throw new Error('Браузер не поддерживает ни прямой MP4, ни WebM-запись.');
      outputMime = fallbackMime;
      recorder = new MediaRecorder(stream, {
        mimeType: outputMime,
        videoBitsPerSecond: 8000000
      });
      // Start loading the converter while the real-time recording is running.
      ffmpegPromise = loadFFmpeg();
      setStatus('Записываю видео; MP4-конвертер загружается параллельно…');
    }

    const chunks = [];
    recorder.ondataavailable = event => {
      if (event.data && event.data.size) chunks.push(event.data);
    };
    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = () => reject(new Error('Ошибка записи видео.'));
    });

    video.pause();
    video.currentTime = 0;
    await video.play();

    recorder.start(500);
    if (!ffmpegPromise) setStatus('Записываю MP4 напрямую…');
    else setStatus('Записываю видео; подготовка MP4 идёт параллельно…');

    const startedAt = performance.now();
    const frameInterval = 1000 / 25;
    let lastDrawAt = -frameInterval;

    await new Promise(resolve => {
      const render = now => {
        if (!exporting) {
          if (recorder.state === 'recording') recorder.stop();
          resolve();
          return;
        }

        const elapsed = Math.min(duration, (now - startedAt) / 1000);
        if (now - lastDrawAt >= frameInterval || elapsed >= duration) {
          draw(elapsed);
          lastDrawAt = now;
        }

        if (elapsed >= duration || video.ended) {
          if (recorder.state === 'recording') recorder.stop();
          video.pause();
          resolve();
        } else {
          requestAnimationFrame(render);
        }
      };
      requestAnimationFrame(render);
    });

    await stopped;
    const recordedBlob = new Blob(chunks, { type: outputMime });

    if (outputMime.startsWith('video/mp4')) {
      // Direct MP4: no WASM, no re-encoding, download the recorder output.
      const url = URL.createObjectURL(recordedBlob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'tn-intro.mp4';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus('Готово! MP4 создан напрямую без перекодирования.');
    } else {
      setStatus('Запись завершена. Финализирую MP4…');
      const engine = await ffmpegPromise;
      await engine.writeFile('tn-intro.webm', await fetchFileFn(recordedBlob));
      await engine.exec([
        '-i', 'tn-intro.webm',
        '-an',
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-tune', 'fastdecode',
        '-crf', '22',
        '-threads', '0',
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        'tn-intro.mp4'
      ]);
      const data = await engine.readFile('tn-intro.mp4');
      const url = URL.createObjectURL(new Blob([data.buffer], { type: 'video/mp4' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'tn-intro.mp4';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus('Готово! MP4 создан через ускоренный конвертер.');
    }
  } catch (error) {
    console.error(error);
    setStatus('Ошибка экспорта: ' + (error?.message || error));
  } finally {
    if (stream) stream.getTracks().forEach(track => track.stop());
    video.pause();
    video.currentTime = 0;
    exporting = false;
    busy = false;
    $('export').disabled = false;
    $('playPause').disabled = !videoAvailable;
    $('seekBar').disabled = !videoAvailable;
    $('restartPreview').disabled = !videoAvailable;
    forceRedraw = true;
    previewRAF = requestAnimationFrame(previewLoop);
    syncTransport();
    try { await video.play(); } catch (_) {}
  }
});
video.loop = false;
video.muted = true;
async function loadBackgroundVideo() {
  const path = new URL('assets/tn_clean_intro_v2_upload.mp4', document.baseURI);
  path.searchParams.set('v', '20261220-4');

  setStatus('Открываю фоновое видео…');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = path.href;

  await new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('error', onError);
    };
    const onLoaded = () => { cleanup(); resolve(); };
    const onError = () => {
      const mediaError = video.error;
      cleanup();
      reject(new Error('Не удалось прочитать фоновое MP4. Код браузера: ' +
        (mediaError?.code ?? 'неизвестен') + '.'));
    };
    video.addEventListener('loadeddata', onLoaded, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.load();
  });

  videoAvailable = true;
  syncTransport();
  duration = Math.min(25, video.duration || 18.4);
  $('duration').value = duration;
  forceRedraw = true;
  updateControls();

  // Muted autoplay usually works; if blocked, the preview button can start it.
  try {
    await video.play();
  } catch (_) {
    setStatus('Фон загружен. Нажми «Перезапустить предпросмотр».');
    return;
  }
  setStatus('Фон готов. Меняй текст — предпросмотр обновляется по кадрам видео.');
}
loadBackgroundVideo().catch(error => {
  console.warn(error);
  setStatus('Видео не загрузилось: ' + error.message + ' Загружаю резервный фон…');
  fallbackBackground.onload = () => { forceRedraw = true; draw(12); };
  fallbackBackground.onerror = () => setStatus('Не удалось загрузить видео и резервный фон.');
  fallbackBackground.src = 'assets/background.png';
});
previewRAF = requestAnimationFrame(previewLoop);
