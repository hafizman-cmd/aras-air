import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import sharp from 'sharp';
import { malaySteps } from './malay-steps.mjs';

function installPointer(mobile) {
  const pointer = document.createElement('div');
  pointer.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none;z-index:2147483647;filter:drop-shadow(0 2px 3px #0006)';
  pointer.innerHTML = '<div style="width:32px;height:32px;border-radius:50%;background:#ffc45288;border:3px solid white;transform:translate(-50%,-50%)"></div>';
  const place = (x, y) => {
    pointer.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  };
  place(innerWidth * .46, innerHeight * .6);
  if (mobile) pointer.style.opacity = '0';
  if (mobile) document.body.append(pointer);
  window.guidePoint = (x, y) => {
    place(x, y);
    if (mobile) pointer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, fill: 'forwards' });
  };
  window.guidedPress = (x, y, rect) => {
    const ring = document.createElement('div');
    ring.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:3px solid #ffbf39;box-shadow:0 0 0 1px #153b34aa;border-radius:50%;width:32px;height:32px';
    ring.style.left = x + 'px';
    ring.style.top = y + 'px';
    document.body.append(ring);
    ring.animate([
      { transform: 'translate(-50%,-50%) scale(.65)', opacity: 1 },
      { transform: 'translate(-50%,-50%) scale(2.4)', opacity: 0 },
    ], 620).finished.then(() => ring.remove());
    if (mobile) pointer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: 'forwards' });
    if (rect) {
      const outline = ring.cloneNode();
      Object.assign(outline.style, {
        left: rect.x - 3 + 'px', top: rect.y - 3 + 'px', borderRadius: '10px',
        width: rect.width + 6 + 'px', height: rect.height + 6 + 'px',
      });
      document.body.append(outline);
      outline.animate([{ opacity: 1 }, { opacity: 0 }], 390).finished.then(() => outline.remove());
    }
  };
}

export async function previewReport(page, url, ffmpeg, work, output, mobile, malayClips) {
  const ms = Boolean(malayClips);
  const messages = ms ? (await import('../src/lib/malay-messages.ts')).malayMessages : {};
  const t = key => messages[key] ?? key;
  if (ms) {
    await page.context().addCookies([{ name: 'aras-air-language', value: 'ms', url: new URL(url).origin }]);
  }
  const { width, height } = page.viewportSize();
  const button = name => page.getByRole('button', { name: t(name), exact: true });
  const field = name => page.getByLabel(t(name), { exact: true });
  const map = page.locator('.map-frame .leaflet-container');
  await page.goto(url);
  if (ms) await page.locator('html[lang="ms-MY"]').waitFor();
  await button('Report').waitFor();
  await map.waitFor();
  await wait(1200);
  await page.evaluate(installPointer, mobile);
  const session = await page.context().newCDPSession(page);
  const frames = [];
  const captions = [];
  const shots = [];
  session.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ time: metadata.timestamp, image: Buffer.from(data, 'base64') });
    void session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  const first = once(session, 'Page.screencastFrame');
  await session.send('Page.startScreencast', { format: 'jpeg', quality: 96 });
  await first;
  const raw = await sharp(frames[0].image).metadata();
  console.log(output, raw.width, raw.height);
  if (raw.width !== width * 2 || raw.height !== height * 2) throw new Error('Expected a 2x screencast');
  const now = () => Date.now() / 1000 - frames[0].time;
  const moves = [];

  async function finishSpeech() {
    const previous = captions.at(-1);
    if (!ms || !previous) return;
    const end = previous.time + malayClips.get(previous.label).seconds + .4;
    if (end > now()) await wait((end - now()) * 1000);
  }

  async function caption(key) {
    await finishSpeech();
    const label = ms ? malaySteps[key][0] : key;
    console.log(label);
    captions.push({ label, time: now() });
    await wait(500);
  }

  async function focusAndClick(locator, { zoom = 1.35, holdMs = 700, point, type, option, photo } = {}) {
    await locator.waitFor();
    if (!point) {
      await locator.evaluate((el, center) => el.scrollIntoView({
        behavior: 'smooth', block: center ? 'center' : 'nearest',
      }), Boolean(option || photo || type));
      await wait(520);
    }
    const box = await locator.boundingBox();
    const x = box.x + (point?.x ?? box.width / 2);
    const y = box.y + (point?.y ?? box.height / 2);
    // Leave room for the outline on controls next to a viewport edge.
    const horizontalLimit = Math.min(x, width - x) / (box.width / 2 + 8);
    const verticalLimit = Math.min(y, height - y) / (box.height / 2 + 8);
    zoom = Math.max(1, Math.min(zoom, horizontalLimit, verticalLimit));
    if (mobile && box.width > width * .8) zoom = 1;
    const shot = { x: x / width, y: y / height, start: now(), zoom: mobile ? Math.min(zoom, 1.1) : zoom };
    if (zoom > 1) shots.push(shot);
    if (mobile) {
      await page.evaluate(([x, y]) => window.guidePoint(x, y), [x, y]);
      await wait(550);
    } else {
      moves.push(shot);
      await Promise.all([page.mouse.move(x, y), wait(550)]);
    }
    await wait(160);
    if (mobile && zoom > 1) {
      shot.end = now();
      await wait(550);
    }
    await page.evaluate(args => window.guidedPress(...args), [x, y, point ? null : box]);
    await wait(180);
    if (option) {
      await locator.selectOption({ label: option });
      await locator.evaluate(el => el.animate([
        { outline: '3px solid #ffbf39', backgroundColor: '#fff2cc' },
        { outline: '3px solid transparent', backgroundColor: '#fff' },
      ], 1400));
    } else if (photo) await locator.locator('input[type=file]').setInputFiles(photo);
    else if (mobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    if (type) {
      await locator.press('Control+a');
      await locator.pressSequentially(type, { delay: 55 });
    }
    await wait(holdMs);
    if (!mobile && zoom > 1) {
      shot.end = now();
      await wait(600);
    }
  }

  async function choose(label, value) {
    const option = t(value);
    const select = page.locator('#dispatch-panel label')
      .filter({ has: page.getByText(t(label), { exact: true }) }).locator('select');
    await focusAndClick(select, { option, zoom: 1, holdMs: 1800 });
    if (await select.locator('option:checked').textContent() !== option) {
      throw new Error(`Expected ${label} to show ${option}`);
    }
  }

  async function showPhoto(name, holdMs) {
    const image = page.getByRole('img', { name, exact: true }).first();
    await image.waitFor();
    await image.evaluate(async el => {
      await el.decode();
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    await wait(holdMs);
  }

  await caption('Start a flood report');
  await focusAndClick(button('Report'));
  await caption('Find your location');
  await focusAndClick(button('Set on map'));
  await focusAndClick(button('Find my location'));
  await page.getByText(t('Showing your location'), { exact: true }).waitFor();
  await wait(900);
  await caption('Pin the flooded spot');
  const bounds = await map.boundingBox();
  await focusAndClick(map, { point: { x: bounds.width * .54, y: bounds.height * .47 }, zoom: 1, holdMs: 1250 });
  await focusAndClick(button('Use this location'));
  await caption('Choose the flood level');
  await choose('Report type', 'Knee-deep flood');
  await caption('Enter the street and details');
  const street = 'Jalan Kenanga';
  await focusAndClick(field('Street, lorong or landmark'), { type: street, zoom: 1 });
  await focusAndClick(field('What happened?'), { type: ms ? 'Jalan ditenggelami air' : 'Water covers the road', zoom: 1 });
  await focusAndClick(field('Depth (cm)'), { type: '45', zoom: 1 });
  await caption('Set road access');
  await choose('Road access', 'Impassable');
  await caption('Set the report duration');
  await choose('Report expires after', t('{0} hours').replace('{0}', '2'));
  await caption('Open additional details');
  await focusAndClick(page.locator('summary').filter({ hasText: t('Additional details and photo') }), { zoom: 1 });
  const detour = ms ? 'Lencongan belum disahkan' : 'No confirmed detour';
  const notes = ms ? 'Air sudah sampai ke pagar rumah.' : 'Water reaches the gates on both sides.';
  await caption('Add a detour and notes');
  await focusAndClick(field('Detour or lorong'), { type: detour, zoom: 1 });
  await focusAndClick(field('Field notes'), { type: notes, zoom: 1 });
  await caption('Add your name (optional)');
  await focusAndClick(field('Reporter name'), { type: ms ? 'Demo Aras Air' : 'Aras Air demo', zoom: 1 });
  await caption('Attach a flood photo');
  await focusAndClick(page.locator('.upload-photo').filter({ hasText: t('Choose from gallery') }), {
    photo: join(work, '..', 'preview-flood.png'), zoom: 1,
  });
  await showPhoto(t('Attached photo'), 2400);
  await caption('Submit your report');
  await focusAndClick(button('Submit report'));
  await page.getByRole('heading', { name: street, exact: true }).waitFor();
  const panel = page.locator('#dispatch-panel');
  await panel.locator('dd').filter({ hasText: t('Impassable') }).waitFor();
  await panel.getByText(detour, { exact: true }).waitFor();
  await panel.getByText(notes, { exact: true }).waitFor();
  await caption('Check the reported access');
  await wait(3600);
  await caption('Review the notes and photo');
  await showPhoto(t('Field photo at {0}').replace('{0}', street), 4800);
  await finishSpeech();
  const duration = now();
  await session.send('Page.stopScreencast');
  await session.detach();
  await render(ffmpeg, work, output, frames, shots, moves, captions, duration, mobile);
  return captions;
}

async function render(ffmpeg, work, output, frames, shots, moves, captions, duration, mobile) {
  const size = mobile ? '780x1688' : '1920x1080';
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', 'pipe:0'];
  // Keep the target at the same relative position throughout each eased crop.
  const during = (shot, value) => `if(between(ot,${shot.start},${shot.end + .55}),${value},0)`;
  const zoom = shots.map(shot => {
    const ramp = `min(1,min((ot-${shot.start})/.55,(${shot.end + .55}-ot)/.55))`;
    return during(shot, `${shot.zoom - 1}*(1-pow(1-${ramp},3))`);
  }).join('+');
  const anchor = axis => shots.map(shot => during(shot, shot[axis])).join('+');
  const filters = [`[0:v]zoompan=z='1+${zoom}':x='(iw-iw/zoom)*(${anchor('x')})':y='(ih-ih/zoom)*(${anchor('y')})':d=1:s=${size}:fps=30,setsar=1[v0]`];
  for (const [index, step] of captions.entries()) {
    const file = join(work, `caption-${index}.png`);
    const pill = `<svg width="680" height="84" xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="678" height="82" rx="41" fill="#10372f" fill-opacity=".96" stroke="#ffffff66"/>
      <circle cx="45" cy="42" r="27" fill="#ffcb61"/>
      <g font-family="Arial" font-size="34" font-weight="bold">
      <text x="45" y="54" text-anchor="middle" fill="#10372f">${index + 1}</text>
      <text x="370" y="54" text-anchor="middle" fill="white">${step.label}</text></g></svg>`;
    await sharp(Buffer.from(pill)).png().toFile(file);
    args.push('-i', file);
    const end = captions[index + 1]?.time ?? duration;
    const left = mobile ? '(W-w)/2' : 'W*.12';
    const top = mobile && index > 0 ? '230' : 'H-h-32';
    filters.push(`[v${index}][${index + 1}:v]overlay=${left}:${top}:enable='gte(t,${step.time})*lt(t,${end})'[v${index + 1}]`);
  }
  let last = 'v' + captions.length;
  if (!mobile) {
    const cursorFile = join(work, 'cursor.png');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="56" viewBox="0 0 30 36"><path d="M2 2L26 20L15 21L21 32L15 34L9 23L2 30Z" fill="#102e28" stroke="white" stroke-width="2.5" stroke-linejoin="round"/></svg>';
    await sharp(Buffer.from(svg)).png().toFile(cursorFile);
    args.push('-i', cursorFile);
    function coordinate(axis, initial) {
      let previous = initial;
      const offsets = moves.map(move => {
        const distance = move[axis] - previous;
        previous = move[axis];
        return `(${distance})*(1-cos(PI*clip((t-${move.start})/.55,0,1)))/2`;
      });
      return [initial, ...offsets].join('+');
    }
    filters.push(`[${last}][${captions.length + 1}:v]overlay=x='W*(${coordinate('x', .46)})-3':y='H*(${coordinate('y', .6)})-3'[guided]`);
    last = 'guided';
  }
  args.push('-filter_complex', filters.join(';'), '-map', `[${last}]`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(work, output));
  const encoder = spawn(ffmpeg, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] });
  const done = once(encoder, 'close');
  let index = 0;
  for (let frame = 0; frame < duration * 30; frame++) {
    while (index + 1 < frames.length && frames[index + 1].time - frames[0].time <= frame / 30) index++;
    if (!encoder.stdin.write(frames[index].image)) await once(encoder.stdin, 'drain');
  }
  encoder.stdin.end();
  const [code] = await done;
  if (code !== 0) throw new Error('Preview encoding failed');
}
