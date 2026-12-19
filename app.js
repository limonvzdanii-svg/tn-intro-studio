import { FFmpeg } from 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js';
import { fetchFile } from 'https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/esm/index.js';

const $ = id => document.getElementById(id);
const canvas = $('previewCanvas');
const ctx = canvas.getContext('2d');
const video = $('backgroundVideo');
const fallbackBackground = new Image();
fallbackBackground.src = 'assets/background.png';
const W = canvas.width, H = canvas.height;
let ffmpeg = null, busy = false, exporting = false, previewRAF = 0, videoAvailable = false;
let duration = 18.4;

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
  if (!exporting) { draw(); previewRAF = requestAnimationFrame(previewLoop); }
}
function setStatus(message) { $('status').textContent = message; }
function updateControls() {
  $('topSizeVal').textContent = $('topSize').value;
  $('mainSizeVal').textContent = $('mainSize').value;
  $('bottomSizeVal').textContent = $('bottomSize').value;
  $('durationVal').textContent = $('duration').value;
  duration = Number($('duration').value);
  draw();
}

['topText','mainText','bottomText','showBottom','font','topSize','mainSize','bottomSize','topColor','mainColor','bottomColor','duration']
  .forEach(id => $(id).addEventListener('input', updateControls));

$('preview').addEventListener('click', async () => {
  try { video.pause(); video.currentTime = 0; await video.play(); }
  catch (_) { setStatus('Предпросмотр ещё загружается.'); }
});

video.addEventListener('loadedmetadata', () => {
  duration = Math.min(25, video.duration || 18.4);
  $('duration').value = duration;
  updateControls();
});
video.addEventListener('ended', async () => {
  if (!exporting) { video.currentTime = 0; try { await video.play(); } catch (_) {} }
});

async function loadFFmpeg() {
  if (ffmpeg) return ffmpeg;
  setStatus('Загружаю FFmpeg для MP4-экспорта…');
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
  if (!videoAvailable) { setStatus('Для MP4-экспорта добавь assets/tn_clean_intro_v2_upload.mp4 в репозиторий.'); return; }
  busy = true; exporting = true; cancelAnimationFrame(previewRAF); $('export').disabled = true;
  let stream = null;
  try {
    await document.fonts.ready;
    const engine = await loadFFmpeg();
    duration = Number($('duration').value);
    video.pause(); video.currentTime = 0; await video.play();
    stream = canvas.captureStream(30);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
    const recorder = new MediaRecorder(stream, {mimeType:mime, videoBitsPerSecond:10000000});
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise((resolve,reject) => {
      recorder.onstop = resolve; recorder.onerror = () => reject(new Error('Ошибка записи видео.'));
    });
    recorder.start(250); setStatus('Записываю заставку…');
    const began = performance.now();
    await new Promise(resolve => {
      const frame = () => {
        const elapsed = Math.min(duration, (performance.now()-began)/1000);
        draw(elapsed);
        if (elapsed >= duration || video.ended) { recorder.stop(); video.pause(); resolve(); }
        else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    await stopped;
    setStatus('Конвертирую запись в MP4…');
    await engine.writeFile('tn-intro.webm', await fetchFile(new Blob(chunks,{type:mime})));
    await engine.exec(['-i','tn-intro.webm','-an','-c:v','libx264','-preset','ultrafast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart','tn-intro.mp4']);
    const data = await engine.readFile('tn-intro.mp4');
    const url = URL.createObjectURL(new Blob([data.buffer],{type:'video/mp4'}));
    const a = document.createElement('a'); a.href = url; a.download = 'tn-intro.mp4'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    setStatus('Готово! Сохранён файл tn-intro.mp4.');
  } catch (error) {
    console.error(error); setStatus('Ошибка экспорта: ' + (error?.message || error));
  } finally {
    if (stream) stream.getTracks().forEach(track => track.stop());
    video.pause(); video.currentTime = 0; exporting = false; busy = false;
    $('export').disabled = false; previewRAF = requestAnimationFrame(previewLoop);
    try { await video.play(); } catch (_) {}
  }
});

video.loop = false;
video.muted = true;
async function loadBackgroundVideo() {
  const path = new URL('assets/tn_clean_intro_v2_upload.mp4', document.baseURI);
  path.searchParams.set('v', '20261219-2');
  setStatus('Проверяю доступность видео на GitHub Pages…');

  const response = await fetch(path.href, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error('GitHub Pages вернул HTTP ' + response.status +
      ' при загрузке ' + path.pathname);
  }

  const sourceBlob = await response.blob();
  if (sourceBlob.size < 100000) {
    throw new Error('Сервер отдал только ' + sourceBlob.size +
      ' байт вместо полноценного MP4.');
  }

  // Force the correct media MIME type instead of relying on the host's header.
  const mediaBlob = new Blob([sourceBlob], { type: 'video/mp4' });
  const objectUrl = URL.createObjectURL(mediaBlob);
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  await new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('error', onError);
    };
    const onLoaded = () => { cleanup(); resolve(); };
    const onError = () => {
      const mediaError = video.error;
      cleanup();
      reject(new Error('Файл получен (' + sourceBlob.size.toLocaleString('ru-RU') +
        ' байт), но браузер не смог декодировать MP4. Код ошибки: ' +
        (mediaError?.code ?? 'неизвестен') + '.'));
    };
    video.addEventListener('loadeddata', onLoaded);
    video.addEventListener('error', onError);
    video.load();
  });

  videoAvailable = true;
  duration = Math.min(25, video.duration || 18.4);
  $('duration').value = duration;
  updateControls();

  // Autoplay may be blocked by browser policy; the media can still be previewed
  // with the restart control.
  try {
    await video.play();
  } catch (_) {
    setStatus('Видео загружено. Нажми «Перезапустить предпросмотр».');
    return;
  }
  setStatus('Видео загружено (' + (sourceBlob.size / 1048576).toFixed(2) +
    ' МБ). Меняй тексты и проверяй предпросмотр.');
}
loadBackgroundVideo().catch(error => {
  console.warn(error);
  if (fallbackBackground.complete && fallbackBackground.naturalWidth) {
    setStatus('Видео не загрузилось: ' + error.message);
    draw(12);
  } else {
    setStatus('Не удалось загрузить фон заставки.');
  }
});
previewRAF = requestAnimationFrame(previewLoop);
