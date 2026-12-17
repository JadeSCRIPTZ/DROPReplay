import type { ApiError, JobState, ReplayData } from '@shared/types';
import type { ReplayBundle } from '../core/replay';
import { apiUrl } from './base';

export class ApiClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

const NETWORK_MSG = 'Could not reach the DROPReplay server. Start it with "npm start" (or "npm run dev"), and if you are using the hosted site make sure it is connected and CORS_ORIGIN allows this site.';

async function readError(res: Response): Promise<ApiClientError> {
  try {
    const body = (await res.json()) as ApiError;
    return new ApiClientError(body.error.code, body.error.message);
  } catch {
    return new ApiClientError('HTTP_' + res.status, `The server answered with an unexpected error (HTTP ${res.status}).`);
  }
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(url), { signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiClientError('NETWORK', NETWORK_MSG);
  }
  if (!res.ok) throw await readError(res);
  return (await res.json()) as T;
}

/** Upload with real byte progress (fetch cannot report upload progress). */
export function uploadReplay(file: File, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<{ jobId: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl('/api/replays'));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiClientError('NETWORK', NETWORK_MSG));
    xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'));
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) resolve(body as { jobId: string });
        else reject(new ApiClientError(body?.error?.code ?? 'UPLOAD_FAILED', body?.error?.message ?? 'Upload failed.'));
      } catch {
        reject(new ApiClientError('UPLOAD_FAILED', `Upload failed (HTTP ${xhr.status}).`));
      }
    };
    signal?.addEventListener('abort', () => xhr.abort());
    const form = new FormData();
    form.append('replay', file, file.name);
    xhr.send(form);
  });
}

export async function pollJob(jobId: string, onUpdate: (j: JobState) => void, signal?: AbortSignal): Promise<JobState> {
  for (;;) {
    const job = await getJson<JobState>(`/api/jobs/${jobId}`, signal);
    onUpdate(job);
    if (job.status === 'done') return job;
    if (job.status === 'error') throw new ApiClientError(job.error?.code ?? 'PARSE_FAILED', job.error?.message ?? 'The replay could not be parsed.');
    await new Promise((r) => setTimeout(r, 350));
  }
}

async function fetchTracks(jobId: string, signal?: AbortSignal): Promise<Float32Array> {
  let res: Response;
  try {
    res = await fetch(apiUrl(`/api/jobs/${jobId}/tracks`), { signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiClientError('NETWORK', NETWORK_MSG);
  }
  if (!res.ok) throw await readError(res);
  return new Float32Array(await res.arrayBuffer());
}

export type Stage = 'uploading' | 'parsing' | 'downloading' | 'done';
export interface ProcessStatus {
  stage: Stage;
  /** 0..1 over the whole pipeline. */
  progress: number;
  message: string;
}

/**
 * Whole pipeline: upload -> server parse -> download normalized data + tracks.
 * Progress is weighted 0-25% upload, 25-90% parsing, 90-100% download.
 */
export async function processReplayFile(file: File, onStatus: (s: ProcessStatus) => void, signal?: AbortSignal): Promise<ReplayBundle> {
  onStatus({ stage: 'uploading', progress: 0, message: 'Uploading…' });
  const { jobId } = await uploadReplay(file, (f) => onStatus({ stage: 'uploading', progress: f * 0.25, message: `Uploading… ${Math.round(f * 100)}%` }), signal);
  try {
    await pollJob(jobId, (j) => onStatus({ stage: 'parsing', progress: 0.25 + j.progress * 0.65, message: j.message }), signal);
    onStatus({ stage: 'downloading', progress: 0.92, message: 'Loading match data…' });
    const [data, buffer] = await Promise.all([getJson<ReplayData>(`/api/jobs/${jobId}/result`, signal), fetchTracks(jobId, signal)]);
    onStatus({ stage: 'done', progress: 1, message: 'Ready' });
    return { id: crypto.randomUUID(), data, buffer };
  } finally {
    // The browser keeps its own copy (library); free the server's memory.
    void fetch(apiUrl(`/api/jobs/${jobId}`), { method: 'DELETE' }).catch(() => undefined);
  }
}
