import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { malaySteps } from './malay-steps.mjs';

const lines = {
  'Start a flood report': 'Select Report to get started.',
  'Find your location': 'Choose Set on map, then Find my location.',
  'Pin the flooded spot': 'Pin the flooded spot, then choose Use this location.',
  'Choose the flood level': 'Choose knee-deep flood.',
  'Enter the street and details': 'Enter the street, describe the flooding, and add the water depth.',
  'Set road access': 'Set road access to impassable.',
  'Set the report duration': 'Set the report to expire in two hours.',
  'Open additional details': 'Open additional details.',
  'Add a detour and notes': 'Add any known detours and describe what you see.',
  'Add your name (optional)': 'You can also add your name.',
  'Attach a flood photo': 'Choose Add photo, then check the thumbnail.',
  'Submit your report': 'Submit your report.',
  'Check the reported access': 'Check the published road access.',
  'Review the notes and photo': 'Scroll down to review your notes and photo.',
};

const timingPath = (root, name) => join(root, '.data', `preview-${name}.json`);

async function fingerprint(video) {
  return createHash('sha256').update(await readFile(video)).digest('hex');
}

export async function saveTiming(root, name, video, captions) {
  const data = { sha256: await fingerprint(video), captions };
  await writeFile(timingPath(root, name), JSON.stringify(data, null, 2));
}

function run(program, args) {
  const result = spawnSync(program, args, { encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || program + ' failed');
  return result;
}

async function speak(work) {
  const clips = Object.values(lines).map((text, index) => ({ text, path: join(work, 'step-' + index) }));
  try {
    for (const clip of clips) {
      run('edge-tts', ['--voice', 'en-US-AndrewNeural', '--text', clip.text, '--write-media', clip.path + '.mp3']);
    }
    return clips.map(clip => clip.path + '.mp3');
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    console.log('Using Windows System.Speech:', error.message);
  }
  const script = join(work, 'speech.ps1');
  await writeFile(join(work, 'lines.json'), JSON.stringify(clips));
  await writeFile(script, `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voice.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Male,
    [System.Speech.Synthesis.VoiceAge]::Adult, 0, [cultureinfo]'en-US')
  Write-Output $voice.Voice.Name
  $clips = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'lines.json') | ConvertFrom-Json
  foreach ($clip in $clips) {
    $voice.SetOutputToWaveFile($clip.path + '.wav')
    $voice.Speak($clip.text)
    $voice.SetOutputToNull()
  }
} finally { $voice.Dispose() }
`);
  console.log(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', script]).stdout.trim());
  return clips.map(clip => clip.path + '.wav');
}

export async function prepareSpeech(root, ffmpeg, work, malay) {
  const script = malay ? Object.fromEntries(Object.values(malaySteps)) : lines;
  const files = malay ? [] : await speak(work);
  const local = join(root, '.data', 'tts', 'Scripts', 'edge-tts.exe');
  const edge = existsSync(local) ? local : 'edge-tts';
  const probe = ffmpeg.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
  const duration = file => Number(run(probe, ['-v', 'error', '-show_entries', 'format=duration',
    '-of', 'default=nw=1:nk=1', file]).stdout);
  const clips = new Map();
  for (const [index, label] of Object.keys(script).entries()) {
    const file = malay ? join(work, `osman-${index}.mp3`) : files[index];
    if (malay) {
      run(edge, ['--voice', 'ms-MY-OsmanNeural', '--rate=-5%', '--text', script[label], '--write-media', file]);
    }
    const analysis = run(ffmpeg, ['-hide_banner', '-i', file, '-af', 'loudnorm=print_format=json', '-f', 'null', '-']);
    const stats = JSON.parse(analysis.stderr.match(/\{[^{}]*"input_i"[^{}]*\}/)[0]);
    const gain = -18 - Number(stats.input_i);
    if (!Number.isFinite(gain)) throw new Error('No speech for ' + label);
    clips.set(label, { file, gain, seconds: duration(file) });
  }
  return { clips, duration };
}

export async function narrate(root, ffmpeg, work, profiles, { clips, duration }, malay) {
  for (const { name } of profiles) {
    const video = join(malay ? work : root, `preview-${name}.mp4`);
    const { sha256, captions } = JSON.parse(await readFile(timingPath(root, name), 'utf8'));
    if (sha256 !== await fingerprint(video)) throw new Error('Stale caption timings for ' + name);
    const length = duration(video);
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', video];
    const filters = [];
    const channels = [];
    for (const [index, { label, time }] of captions.entries()) {
      const clip = clips.get(label);
      if (!clip) throw new Error('Missing narration for ' + label);
      const delay = Math.round(time * 1000) + 80;
      const gap = (captions[index + 1]?.time ?? length) - delay / 1000 - clip.seconds;
      console.log(name, label, time.toFixed(2), 'gap', gap.toFixed(2));
      if (gap < 0) throw new Error('Speech exceeds caption for ' + label);
      args.push('-i', clip.file);
      channels.push(`[step${index}]`);
      filters.push(`[${index + 1}:a]aresample=48000,volume=${clip.gain}dB,adelay=${delay}:all=1[step${index}]`);
    }
    filters.push(channels.join('') + `amix=inputs=${channels.length}:normalize=0,alimiter=limit=0.76:level=0:latency=1,apad,atrim=duration=${length}[speech]`);
    const output = `preview-${name}${malay ? '' : '-vo'}.mp4`;
    const encoded = join(work, 'narrated-' + output);
    run(ffmpeg, [...args, '-filter_complex', filters.join(';'), '-map', '0:v', '-map', '[speech]',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', encoded]);
    await rename(encoded, join(root, output));
  }
}
