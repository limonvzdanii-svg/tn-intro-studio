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

function fitMainFont(text, requestedSize, maxWidth) {
  ctx.font = '800 ' + requestedSize + 'px ' + fontFamily();
  const measured = Math.max(1, ctx.measureText(text || ' ').width);
  return measured > maxWidth ? requestedSize * (maxWidth / measured) : requestedSize;
}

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

  const entrance = easeOut((seconds - 9.5) / 0.9);
  if (entrance <= 0) { updateClock(seconds); return; }

  const top = $('topText').value.trim();
  const main = $('mainText').value.trim();
  const bottom = $('bottomText').value.trim();

  ctx.save();
  ctx.globalAlpha = entrance;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (top) {
    const size = Number($('topSize').value);
    ctx.font = '500 ' + size + 'px ' + fontFamily();
    ctx.fillStyle = 'rgba(255,255,255,.96)';
    ctx.shadowColor = 'rgba(255,255,255,.65)';
    ctx.shadowBlur = 9;
    ctx.fillText(top, W/2, 430 + (1-entrance)*24, 1500);
    ctx.shadowBlur = 0;
  }

  if (main) {
    const requested = Number($('mainSize').value);
    const fitted = fitMainFont(main, requested, 650);
    ctx.save();
    ctx.translate(W/2, 542 + (1-entrance)*32);
    ctx.scale(.88 + .12*entrance, .88 + .12*entrance);
    ctx.font = '800 ' + fitted + 'px ' + fontFamily();
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2.2, fitted*.026);
    ctx.strokeStyle = 'rgba(255,255,255,.96)';
    ctx.shadowColor = 'rgba(255,255,255,.6)';
    ctx.shadowBlur = 10;
    ctx.strokeText(main, 0, 0, 650);
    ctx.restore();
  }

  if ($('showBottom').checked && bottom) {
    const size = Number($('bottomSize').value);
    ctx.font = '400 ' + size + 'px ' + fontFamily();
    ctx.fillStyle = 'rgba(255,255,255,.94)';
    ctx.shadowColor = 'rgba(255,255,255,.45)';
    ctx.shadowBlur = 8;
    ctx.fillText(bottom, W/2, 676 + (1-entrance)*24, 1250);
    ctx.shadowBlur = 0;
  }

  ctx.restore();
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

['topText','mainText','bottomText','showBottom','font','topSize','mainSize','bottomSize','duration']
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
