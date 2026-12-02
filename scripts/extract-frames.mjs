import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const ROOT = process.cwd();
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const HTML = `<!doctype html>
<html>
<body>
<script>
async function captureVideo(url, name, stepSec) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  await new Promise((res, rej) => {
    video.onloadedmetadata = res;
    video.onerror = () => rej(new Error('video load failed: ' + url));
  });
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  await video.play();
  const frames = [];
  let lastSaved = -1;
  await new Promise((res) => {
    const tick = async () => {
      const tt = video.currentTime;
      if (tt - lastSaved >= stepSec - 0.02 || video.ended) {
        lastSaved = tt;
        ctx.drawImage(video, 0, 0);
        const dataUrl = canvas.toDataURL('image/png');
        await fetch('/save?name=' + encodeURIComponent(name) + '&t=' + tt.toFixed(2).padStart(5, '0'), {
          method: 'POST',
          body: dataUrl
        });
        frames.push(tt.toFixed(2));
      }
      if (video.ended) return res();
      setTimeout(tick, 60);
    };
    tick();
  });
  return { name, width: video.videoWidth, height: video.videoHeight, duration: video.duration, count: frames.length };
}

(async () => {
  try {
    const r1 = await captureVideo('/video/roy', 'roy', 0.5);
    const r2 = await captureVideo('/video/valli', 'valli', 0.5);
    await fetch('/done', { method: 'POST', body: JSON.stringify({ r1, r2 }) });
  } catch (e) {
    await fetch('/done', { method: 'POST', body: JSON.stringify({ error: String(e) }) });
  }
})();
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(HTML);
    return;
  }
  if (u.pathname === '/video/roy' || u.pathname === '/video/valli') {
    const file = u.pathname === '/video/roy'
      ? path.join(ROOT, 'Model refs', 'Roy Paul.mov')
      : path.join(ROOT, 'Model refs', 'neethu.mov');
    const stat = fs.statSync(file);
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': stat.size });
    fs.createReadStream(file).pipe(res);
    return;
  }
  if (u.pathname === '/save') {
    const name = u.searchParams.get('name');
    const t = u.searchParams.get('t');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const b64 = Buffer.concat(chunks).toString('utf8').replace(/^data:image\/png;base64,/, '');
      const dir = path.join(ROOT, 'tmp-modelrefs', name);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `t_${t}.png`), Buffer.from(b64, 'base64'));
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }
  if (u.pathname === '/done') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      console.log('DONE:', Buffer.concat(chunks).toString('utf8'));
      res.writeHead(200);
      res.end('ok');
      setTimeout(() => process.exit(0), 200);
    });
    return;
  }
  res.writeHead(404);
  res.end();
});

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/`;
  console.log('Listening on', url);
  const child = execFile(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--autoplay-policy=no-user-gesture-required',
    '--user-data-dir=' + path.join(ROOT, 'tmp-modelrefs', 'chrome-profile'),
    url,
  ]);
  child.stderr?.on('data', () => {});
});
