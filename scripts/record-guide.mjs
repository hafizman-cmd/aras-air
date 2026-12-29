import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { previewReport } from './preview-report.mjs';
import { narrate, prepareSpeech, saveTiming } from './voiceover.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const flash = '/zone/shah-alam-sri-muda';
const monsoon = '/zone/kelantan-pasir-mas';
const missing = '/zone/guide-missing-zone';
const inZone = { latitude: 3.0307, longitude: 101.5354 };
const outsideZone = { latitude: 3.0647, longitude: 101.5773 };
const photoStreet = 'Jalan Kenanga (guide example)';
const nearbyStreet = 'Jalan Melur (guide example)';

const profiles = [
  { name: 'desktop', width: 1280, height: 720, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
  { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
];

async function findFfmpeg() {
  const names = [process.env.FFMPEG_PATH || 'ffmpeg'];
  if (!process.env.FFMPEG_PATH && process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const packages = join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    for (const name of await readdir(packages).catch(() => [])) {
      if (!name.startsWith('Gyan.FFmpeg_')) continue;
      const folder = join(packages, name);
      for (const version of await readdir(folder).catch(() => [])) {
        names.push(join(folder, version, 'bin', 'ffmpeg.exe'));
      }
    }
  }
  for (const name of names) {
    const result = spawnSync(name, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true });
    if (result.status === 0 && /\blibx264\b/.test(result.stdout)) return name;
  }
  throw new Error('Set FFMPEG_PATH to an FFmpeg executable with the libx264 encoder.');
}

async function getPort() {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function startApp(store) {
  const port = await getPort();
  const origin = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-H', '127.0.0.1', '-p', String(port)], {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1', DATA_PROVIDER: 'local', LOCAL_STORE_PATH: store, NEXT_PUBLIC_APP_URL: origin },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let serverLog = '';
  app.on('error', (error) => { serverLog += `\n${error.message}`; });
  for (const stream of [app.stdout, app.stderr]) {
    stream.on('data', (chunk) => { serverLog = (serverLog + chunk).slice(-16_000); });
  }
  const stop = () => {
    if (!app.pid || app.exitCode !== null) return;
    if (process.platform === 'win32') {
      spawnSync('taskkill.exe', ['/pid', String(app.pid), '/T', '/F'], { windowsHide: true });
    } else {
      app.kill('SIGTERM');
    }
  };

  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (app.exitCode !== null) throw new Error('Next.js exited before startup.');
      try {
        const res = await fetch(origin, { signal: AbortSignal.timeout(4000) });
        if (res.ok) {
          await res.text();
          return { origin, stop, logs: () => serverLog };
        }
      } catch {
        // Wait for the private server to bind and compile the home page.
      }
      await delay(400);
    }
    throw new Error('Next.js did not start in time.');
  } catch (error) {
    stop();
    throw new Error(`${error.message}\n${serverLog}`, { cause: error });
  }
}

async function demoPhoto() {
  const art = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
    <path fill="#d3ddd9" d="M0 0h640v170H0z"/><path fill="#708079" d="M0 155h640v205H0z"/>
    <path fill="#535e60" d="M266 151h99l209 209H54z"/>
    <path stroke="#ece4bd" stroke-width="4" stroke-dasharray="13 13" d="M315 160v178"/>
    <path fill="#91adb0" d="M75 265q107-39 214-4t190-5l80 84H47z"/>
    <path fill="none" stroke="#c2dadd" stroke-width="4" d="M116 278q84-19 163 4m-58 28q81-19 160 4m18-24q58 10 98-7"/>
    <rect x="24" y="23" width="187" height="43" rx="6" fill="#183c36"/>
    <text x="38" y="52" fill="#fff" font-family="Arial,sans-serif" font-weight="bold" font-size="21">DEMO IMAGE</text>
  </svg>`;
  return sharp(Buffer.from(art)).jpeg({ quality: 88 }).toBuffer();
}

function pointerOverlay() {
  document.addEventListener('pointerdown', (event) => {
    const ring = document.createElement('div');
    Object.assign(ring.style, {
      position: 'fixed', zIndex: '2147483647', pointerEvents: 'none',
      left: `${event.clientX}px`, top: `${event.clientY}px`, width: '26px', height: '26px',
      border: '2px solid #f6bb49', borderRadius: '50%', boxShadow: '0 0 0 2px #173d34',
    });
    const surface = document.querySelector('dialog[open]') ?? document.body;
    surface.append(ring);
    ring.animate([
      { transform: 'translate(-50%, -50%) scale(.75)', opacity: 1 },
      { transform: 'translate(-50%, -50%) scale(1.45)', opacity: 0 },
    ], { duration: 560, fill: 'forwards' }).finished.then(() => ring.remove());
  }, true);
}

async function walk(page, context, origin, photo, mobile) {
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const heading = (name) => page.getByRole('heading', { name, exact: typeof name === 'string' });
  const field = (name) => page.getByLabel(name, { exact: true });
  const read = (milliseconds = 1350) => delay(milliseconds);
  const overview = () => tap(button(mobile ? 'Collapse' : 'Back to overview'));
  const expandOverview = () => mobile ? tap(button('Expand')) : Promise.resolve();
  const panel = page.locator('#dispatch-panel');
  const map = page.locator('.map-frame .leaflet-container');

  async function reveal(locator) {
    await locator.evaluate((element) => {
      element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    });
    await delay(370);
  }

  async function tap(locator) {
    await reveal(locator);
    if (mobile) await locator.tap();
    else await locator.click();
    await delay(430);
  }

  async function type(locator, value) {
    await reveal(locator);
    await locator.fill('');
    if (value) await locator.pressSequentially(value, { delay: 35 });
    await delay(225);
  }

  async function select(label, value) {
    const locator = panel.locator('label').filter({ has: page.getByText(label, { exact: true }) }).locator('select');
    await reveal(locator);
    await locator.selectOption(value);
    await delay(390);
  }

  async function go(path) {
    const res = await page.goto(new URL(path, origin).href, { waitUntil: 'domcontentloaded' });
    if (!res || (!res.ok() && path !== missing)) throw new Error(`Navigation failed for ${path}: ${res?.status()}`);
    await read(700);
    return res;
  }

  async function scene(title, run) {
    console.log(`  ${title}`);
    try {
      await run();
    } catch (error) {
      throw new Error(`Scene failed: ${title} (${page.url()})`, { cause: error });
    }
  }

  async function fillReport(street, description, withPhoto) {
    await select('Report type', 'flood_ankle');
    await type(field('Street, lorong or landmark'), street);
    await type(field('What happened?'), description);
    await type(field('Depth (cm)'), '18');
    await select('Road access', 'high_clearance');
    await select('Report expires after', '120');
    if (withPhoto) {
      await tap(page.locator('summary').filter({ hasText: 'Additional details and photo' }));
      await type(field('Detour or lorong'), 'Example detour via Lorong Kenanga');
      await type(field('Field notes'), 'Demonstration only. Check official updates before travelling.');
      await type(field('Reporter name'), 'Aras Air demo');
      const gallery = page.locator('.upload-photo').filter({ hasText: 'Choose from gallery' });
      await reveal(gallery);
      await gallery.locator('input[type=file]').setInputFiles({ name: 'demo-field-photo.jpg', mimeType: 'image/jpeg', buffer: photo });
      await page.getByRole('img', { name: 'Attached photo' }).waitFor();
      await read(1400);
    }
    await tap(button(withPhoto ? 'Submit report' : 'Submit outside a zone'));
    await heading(street).waitFor();
    await read(2400);
  }

  await scene('First visit and language', async () => {
    await go('/');
    const guide = page.locator('#dispatch-guide');
    await heading('Choose a zone or zoom in for local reports.').waitFor();
    await map.waitFor();
    await read(4300);
    await tap(guide.getByRole('button', { name: 'Quick guide', exact: true }));
    await heading('Quick guide').waitFor();
    await tap(button('Got it'));
    await tap(button('Quick guide'));
    await read(1900);
    await tap(button('Dismiss guide'));
    await tap(button('Bahasa Melayu'));
    await page.waitForFunction(() => document.documentElement.lang === 'ms-MY');
    await read(2100);
    await tap(button('English'));
    await page.waitForFunction(() => document.documentElement.lang === 'en-MY');
  });

  await scene('National map and GPS', async () => {
    await tap(button('Zoom in'));
    const box = await map.boundingBox();
    const start = { x: box.x + box.width * .43, y: box.y + box.height * .44 };
    const end = { x: start.x + 66, y: start.y + 32 };
    if (mobile) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      for (let i = 1; i <= 12; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove', touchPoints: [{ x: start.x + i * 5.5, y: start.y + i * 32 / 12 }],
        });
        await delay(20);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 20 });
      await page.mouse.up();
    }
    await read(900);
    await tap(button('Zoom out'));
    await tap(button('Find my location'));
    await page.getByText('Showing your location', { exact: true }).waitFor();
    await read(2700);
  });

  await scene('Report details, filters and votes', async () => {
    await tap(map.getByRole('button', { name: /Deep flood, Persiaran Budiman/ }));
    await heading(/Persiaran Budiman/).waitFor();
    await read(1500);
    await reveal(heading('Detour'));
    await read(1850);
    await reveal(heading('Field notes'));
    await read(1600);
    await tap(button(/^Still active/));
    await page.getByText('Confirmed still active.', { exact: true }).waitFor();
    await read(1400);
    await tap(button('Reports'));
    const search = field('Search reports by street or description');
    await type(search, 'Jalan Makmur');
    await select('Status', 'active');
    await select('Report type', 'flood_knee');
    await tap(panel.locator('.report-row').filter({ hasText: 'Jalan Makmur' }));
    await heading('Jalan Makmur 25/64').waitFor();
    await read(1500);
    await tap(button(/^Mark cleared/));
    await page.getByText('Marked cleared vote saved.', { exact: true }).waitFor();
    await read(1700);
    await tap(button('Reports'));
    await type(search, '');
    await select('Report type', 'all');
    await select('Status', 'cleared');
    await read(1850);
    await overview();
  });

  await scene('Zone directory, Flash and Monsoon', async () => {
    await tap(page.locator('.zone-switch'));
    await heading('Flood zones').waitFor();
    await page.evaluate(() => {
      const note = document.createElement('aside');
      note.id = 'recording-zone-note';
      note.setAttribute('role', 'note');
      Object.assign(note.style, {
        margin: '12px 0', padding: '13px 15px', border: '1px solid #89a99c',
        borderRadius: '10px', background: '#e0f1e9', color: '#173d34',
        font: '600 15px/1.45 system-ui, sans-serif',
      });
      note.textContent = 'No zone yet where you live? Post in Nearby reports. When enough reports are pinned close together, admins can review the cluster and create a new zone.';
      document.querySelector('#dispatch-panel').append(note);
    });
    await reveal(page.locator('#recording-zone-note'));
    await read(7200);
    await page.locator('#recording-zone-note').evaluate((note) => note.remove());
    await tap(panel.getByRole('link', { name: /Taman Sri Muda/ }));
    await page.waitForURL(`**${flash}`);
    await heading('Zone overview').waitFor();
    await read(2400);
    await tap(button(/^Monsoon/));
    await page.waitForURL(`**${monsoon}`);
    await read(2600);
    await tap(page.locator('.zone-switch'));
    await tap(panel.getByRole('link', { name: /Pasir Mas/ }));
    await read(1000);
    await go(`/?zone=${flash.split('/').at(-1)}`);
    await heading('Zone overview').waitFor();
    await read(1400);
    await go(flash);
    await read(1600);
  });

  await scene('Share a zone and preview its card', async () => {
    await expandOverview();
    await tap(button('Share link'));
    await button('Link copied').waitFor();
    await read(950);
    await tap(button('Copy FB/WA summary'));
    await button('Summary copied').waitFor();
    await read(1200);
    const card = panel.getByRole('link', { name: /Preview share card/ });
    await reveal(card);
    const href = await card.getAttribute('href');
    const res = await go(href);
    if (!res.headers()['content-type']?.includes('image/png')) throw new Error('The share card was not rendered as PNG.');
    await page.locator('img').waitFor();
    await read(4000);
    await go(flash);
  });

  await scene('Post a report and open its photo', async () => {
    await tap(button('Report'));
    await tap(button('Set on map'));
    await heading('Set report location').waitFor();
    await tap(button('Use my GPS'));
    await page.getByText('Showing your location', { exact: true }).waitFor();
    await read(900);
    const box = await map.boundingBox();
    const position = { x: Math.round(box.width * .54), y: Math.round(box.height * .47) };
    if (mobile) await map.tap({ position });
    else await map.click({ position });
    await read(1100);
    await tap(button('Use this location'));
    await fillReport(photoStreet, 'Demo: standing water near the kerb', true);
    await tap(button('Reports'));
    await type(field('Search reports by street or description'), 'Jalan Kenanga');
    await tap(panel.locator('.report-row').filter({ hasText: photoStreet }));
    const image = page.getByRole('img', { name: `Field photo at ${photoStreet}` });
    await image.waitFor();
    await reveal(image);
    await read(3000);
    await overview();
  });

  await scene('Offline snapshot and queued vote', async () => {
    await expandOverview();
    await tap(button(/^(Save reports|Save for offline)$/));
    const remove = button('Remove offline snapshot');
    await remove.waitFor();
    await read(1800);
    await tap(button(/^(Refresh saved reports|Refresh snapshot|Save for offline)$/));
    await remove.waitFor();
    await read(1900);
    await context.setOffline(true);
    await page.getByText(/Offline.*Reports sync when you reconnect/).waitFor();
    await read(2500);
    await tap(button(/^Browse reports/));
    await type(field('Search reports by street or description'), 'Jalan Kenanga');
    await tap(panel.locator('.report-row').filter({ hasText: photoStreet }));
    await tap(button(/^Still active/));
    await page.getByText(/vote queued for auto-sync/i).waitFor();
    await read(2400);
    const synced = page.waitForResponse((res) => res.request().method() === 'POST' && /\/vote$/.test(res.url()) && res.ok());
    await context.setOffline(false);
    await synced;
    await page.getByText(/Synced 1 queued update/).waitFor();
    await read(1700);
    await overview();
    await expandOverview();
    await tap(remove);
    await page.getByText('Offline snapshot removed.', { exact: true }).waitFor();
    await read(1600);
  });

  await scene('Post outside a zone and find Nearby reports', async () => {
    await tap(page.locator('.zone-switch'));
    await tap(panel.getByRole('link', { name: 'All reports' }));
    await page.waitForURL(`${origin}/`);
    await heading('All reports').waitFor();
    await context.setGeolocation(outsideZone);
    await tap(button('Report'));
    await tap(button('Set on map'));
    await tap(button('Use my GPS'));
    await page.getByText('Showing your location', { exact: true }).waitFor();
    await read(1000);
    await tap(button('Use this location'));
    await page.getByText('This pin will appear in Nearby reports.', { exact: true }).waitFor();
    await read(1650);
    await fillReport(nearbyStreet, 'Demo: shallow water along the roadside', false);
    await overview();
    await expandOverview();
    await tap(button('Nearby reports'));
    await heading('Nearby reports').waitFor();
    await read(1300);
    await tap(panel.locator('.report-row').filter({ hasText: nearbyStreet }));
    await heading(nearbyStreet).waitFor();
    await read(2100);
    await overview();
  });

  await scene('Emergency information and app feedback', async () => {
    await tap(button('Emergency contacts, 999'));
    await heading('Emergency contacts').waitFor();
    await page.getByRole('link', { name: 'Call 999', exact: true }).waitFor();
    await read(2300);
    await reveal(heading('APM / NADMA'));
    await read(2300);
    await tap(button('Feedback'));
    const dialog = page.getByRole('dialog');
    for (const name of ['Report a problem', /Something didn.t work/, 'An error appeared']) {
      await tap(dialog.getByRole('radio', { name }));
    }
    await type(dialog.getByRole('textbox'), 'Guide example: the map took a while to load.');
    await read(1200);
    await tap(button('Send feedback'));
    await heading('Feedback sent').waitFor();
    await read(2400);
    await tap(button('Done'));
  });

  await scene('Recover from a missing zone link', async () => {
    await go(missing);
    await heading('Dispatch zone does not exist').waitFor();
    await read(3500);
    await tap(page.getByRole('link', { name: /OPEN PASIR MAS/i }));
    await page.waitForURL(`**${monsoon}`);
    await read(2300);
    await tap(page.locator('.zone-switch'));
    await tap(panel.getByRole('link', { name: 'All reports' }));
    await page.waitForURL(`${origin}/`);
    await read(3000);
  });
}

function convert(ffmpeg, input, output, width, height) {
  return new Promise((resolve, reject) => {
    const command = spawn(ffmpeg, [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', input,
      '-vf', `fps=30,scale=${width}:${height}:flags=lanczos,setsar=1`,
      '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', output,
    ], { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
    command.once('error', reject);
    command.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`FFmpeg exited with code ${code}.`)));
  });
}

async function record(browser, ffmpeg, work, photo, profile, preview, malayClips) {
  const { name, width, height, ...device } = profile;
  const app = await startApp(join(work, `${name}-store.json`));
  let context;
  let page;
  try {
    const viewport = { width, height };
    context = await browser.newContext({
      ...device, viewport, screen: viewport, locale: malayClips ? 'ms-MY' : 'en-MY', timezoneId: 'Asia/Kuala_Lumpur',
      permissions: ['geolocation', 'clipboard-read', 'clipboard-write'], geolocation: inZone,
      ...(preview ? { deviceScaleFactor: 2 } : { recordVideo: { dir: work, size: viewport } }),
    });
    if (!preview) await context.addInitScript(pointerOverlay);
    page = await context.newPage();
    page.setDefaultTimeout(18_000);
    if (preview) {
      const output = `preview-${name}.mp4`;
      const captions = await previewReport(page, app.origin + flash, ffmpeg, work, output, device.isMobile, malayClips);
      await saveTiming(root, name, join(work, output), captions);
      if (!malayClips) await rename(join(work, output), join(root, output));
      console.log(`Saved ${output}`);
      return;
    }
    const recording = page.video();
    const start = Date.now();
    console.log(`Recording ${name} (${width}×${height})`);
    await walk(page, context, app.origin, photo, device.isMobile);
    await context.close();
    const encoded = join(work, `guide-${name}.mp4`);
    await convert(ffmpeg, await recording.path(), encoded, width, height);
    await rename(encoded, join(root, `guide-${name}.mp4`));
    console.log(`Saved guide-${name}.mp4 (${Math.round((Date.now() - start) / 1000)} seconds to record and encode)`);
  } catch (error) {
    await page?.screenshot({ path: join(work, `${name}-failure.png`), timeout: 2500 }).catch(() => {});
    await writeFile(join(work, `${name}-server.log`), app.logs());
    throw error;
  } finally {
    await context?.close();
    app.stop();
  }
}

async function main() {
  const malay = process.argv.includes('--ms');
  const preview = malay || process.argv.includes('--preview');
  const voiceover = malay || process.argv.includes('--voiceover');
  const requested = process.argv.slice(2).filter(arg => !['--preview', '--voiceover', '--ms'].includes(arg));
  const selected = profiles.filter(({ name }) => !requested.length || requested.includes(name))
    .map(profile => malay ? { ...profile, name: profile.name + '-ms' } : profile);
  if (requested.some((name) => !profiles.some((profile) => profile.name === name))) {
    throw new Error('Usage: node scripts/record-guide.mjs [--preview] [--voiceover] [--ms] [desktop] [mobile]');
  }
  const ffmpeg = await findFfmpeg();
  const data = join(root, '.data');
  await mkdir(data, { recursive: true });
  const work = await mkdtemp(join(data, 'record-guide-'));
  const browser = voiceover && !preview ? null : await chromium.launch({
    headless: true,
    // CDP captures the compositor surface at the browser's native scale.
    args: preview ? ['--force-device-scale-factor=2'] : [],
  });
  try {
    const speech = voiceover ? await prepareSpeech(root, ffmpeg, work, malay) : null;
    if (browser) {
      const photo = preview ? null : await demoPhoto();
      for (const profile of selected) await record(browser, ffmpeg, work, photo, profile, preview, malay ? speech.clips : null);
    }
    if (voiceover) await narrate(root, ffmpeg, work, selected, speech, malay);
    const resolvedWork = await realpath(work);
    if (dirname(resolvedWork) !== join(await realpath(root), '.data')) {
      throw new Error(`Scratch directory is outside the project's .data directory: ${resolvedWork}`);
    }
    await rm(resolvedWork, { recursive: true, force: true });
  } catch (error) {
    console.error(`Recording diagnostics: ${work}`);
    throw error;
  } finally {
    await browser?.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
