// Transcribes saved bookmark videos with Google Speech-to-Text (Chirp 3), like the Omi pipeline: audio is
// extracted with ffmpeg, staged in the Omi GCS bucket, batch-recognized with automatic language detection, then
// deleted from GCS. Billed by Google per audio minute (~$0.016/min). Used by `npm run bookmarks:transcripts` and by
// the bookmark worker's daily pass (daily-videos.ts); run by plain node, never bundled into the Journal's server.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { v2 as speechV2 } from '@google-cloud/speech';
import { Storage } from '@google-cloud/storage';
import { readTranscripts, withLock, writeJson } from './store.ts';

/** One saved video to transcribe: its media key, its file on disk and its length if known. */
export interface TranscribeItem {
  key: string;
  file: string;
  seconds: number;
}

const projectId = () =>
  process.env.GOOGLE_CLOUD_PROJECT ||
  process.env.GOOGLE_VERTEX_PROJECT ||
  process.env.GCP_PROJECT_ID ||
  '';
// Inline results allow one file per BatchRecognize request, so files run as parallel requests.
const BATCH = 1,
  PARALLEL = 4,
  TIMEOUT_MS = 30 * 60_000;

/** Whether Google Speech credentials are configured (see the Omi setup in .env). */
export const speechConfigured = () => !!projectId() && !!process.env.GOOGLE_APPLICATION_CREDENTIALS;

function run(command: string, argv: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, argv, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (c) => (stderr += c));
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} failed: ${stderr.slice(-300)}`)),
    );
  });
}

function hasAudio(file: string) {
  return new Promise<boolean>((resolve) => {
    const child = spawn('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'a',
      '-show_entries',
      'stream=index',
      '-of',
      'csv=p=0',
      file,
    ]);
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.on('close', () => resolve(out.trim().length > 0));
  });
}

/**
 * Transcribes each item and records it in transcripts.json as it finishes. A silent video (no audio track) is
 * recorded as no speech. Returns how many were recorded and, by key, why the others failed.
 */
export async function transcribeVideos(queue: TranscribeItem[], onLine: (line: string) => void = () => {}) {
  const project = projectId();
  if (!speechConfigured()) throw new Error('Google Speech credentials are not configured (see the Omi setup in .env).');
  const location = process.env.OMI_STT_LOCATION || 'us',
    model = process.env.OMI_STT_MODEL || 'chirp_3',
    bucketName = process.env.OMI_STT_GCS_BUCKET || `${project}-omi-stt`;
  const speech = new speechV2.SpeechClient({ apiEndpoint: `${location}-speech.googleapis.com` });
  const bucket = new Storage({ projectId: project }).bucket(bucketName);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bookmark-stt-'));
  let transcribed = 0;
  const failed: { key: string; reason: string }[] = [];
  try {
    const starts = Array.from({ length: Math.ceil(queue.length / BATCH) }, (_, i) => i * BATCH);
    const worker = async () => {
      for (let b = starts.shift(); b !== undefined; b = starts.shift()) {
        // Silent videos (no audio track) have nothing to transcribe; record them as no speech.
        const items = queue.slice(b, b + BATCH),
          silent: typeof items = [];
        for (const q of items) if (!(await hasAudio(q.file))) silent.push(q);
        if (silent.length) {
          await withLock(() => {
            const transcripts = readTranscripts();
            for (const q of silent) {
              transcripts[q.key] = {
                text: '',
                model: 'none (no audio track)',
                transcribedAt: new Date().toISOString(),
              };
              onLine(`${q.key}: no audio track`);
            }
            writeJson('transcripts.json', transcripts);
          });
          transcribed += silent.length;
          if (silent.length === items.length) continue;
        }
        const batch = items
          .filter((q) => !silent.includes(q))
          .map((q) => ({
            ...q,
            object: `bookmark-video-audio/${q.key.replace(':', '-')}-${randomUUID().slice(0, 8)}.flac`,
            local: path.join(work, `${q.key.replace(':', '-')}.flac`),
          }));
        try {
          for (const q of batch) {
            await run('ffmpeg', [
              '-hide_banner',
              '-loglevel',
              'error',
              '-y',
              '-i',
              q.file,
              '-vn',
              '-ac',
              '1',
              '-ar',
              '16000',
              '-c:a',
              'flac',
              q.local,
            ]);
            await bucket.upload(q.local, {
              destination: q.object,
              metadata: { contentType: 'audio/flac' },
            });
          }
          const uri = (q: (typeof batch)[number]) => `gs://${bucketName}/${q.object}`;
          const [operation] = await speech.batchRecognize({
            recognizer: `projects/${project}/locations/${location}/recognizers/_`,
            config: {
              autoDecodingConfig: {},
              model,
              languageCodes: ['auto'],
              features: { enableAutomaticPunctuation: true, maxAlternatives: 1 },
            },
            files: batch.map((q) => ({ uri: uri(q) })),
            recognitionOutputConfig: { inlineResponseConfig: {} },
          });
          const deadline = Date.now() + TIMEOUT_MS;
          let result: { results?: Record<string, unknown> } | undefined;
          while (!result) {
            const progress = await speech.checkBatchRecognizeProgress(operation.name!);
            if (progress.done) {
              if (progress.latestResponse?.error)
                throw new Error(JSON.stringify(progress.latestResponse.error));
              result = (progress.result || {}) as { results?: Record<string, unknown> };
              break;
            }
            if (Date.now() > deadline) throw new Error('Speech operation timed out.');
            await new Promise((r) => setTimeout(r, 15_000));
          }
          const results = (result?.results || {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
          await withLock(() => {
            const transcripts = readTranscripts();
            for (const q of batch) {
              const file = results[uri(q)];
              if (!file || file.error) {
                const reason = file?.error?.message || 'no result';
                failed.push({ key: q.key, reason });
                onLine(`failed ${q.key}: ${reason}`);
                continue;
              }
              const parts = (file.inlineResult?.transcript?.results || []) as any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
              const text = parts
                .map((r) => r.alternatives?.[0]?.transcript?.trim() || '')
                .filter(Boolean)
                .join('\n');
              const language = parts.find((r) => r.languageCode)?.languageCode;
              transcripts[q.key] = {
                text,
                ...(language ? { language } : {}),
                model,
                transcribedAt: new Date().toISOString(),
              };
              transcribed++;
              onLine(
                `${q.key}: ${text ? `${text.length} chars${language ? ` (${language})` : ''}` : 'no speech'}`,
              );
            }
            writeJson('transcripts.json', transcripts);
          });
        } catch (e) {
          const reason = (e as Error).message.slice(0, 300);
          for (const q of batch) failed.push({ key: q.key, reason });
          onLine(`failed ${batch.map((q) => q.key).join(', ')}: ${reason}`);
        } finally {
          for (const q of batch) {
            await bucket
              .file(q.object)
              .delete()
              .catch(() => {});
            fs.rmSync(q.local, { force: true });
          }
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return { transcribed, failed };
}
