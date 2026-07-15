import type {
  InitResponse,
  ProgressUpdateRequest,
  ProgressUpdateResponse,
  TransmissionsResponse,
  TransmitRequest,
} from '../../shared/types';

// Devvit webviews are served same-origin with the app's server, so plain
// relative fetches reach the Express routes in src/server/index.ts directly —
// no base URL, no CORS, no API key wiring required.

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  return (await res.json()) as T;
}

export function fetchInit(): Promise<InitResponse> {
  return fetch('/api/init').then(json<InitResponse>);
}

export function fetchTransmissions(level: number): Promise<TransmissionsResponse> {
  return fetch(`/api/transmissions/${level}`).then(json<TransmissionsResponse>);
}

export function postProgress(payload: ProgressUpdateRequest): Promise<ProgressUpdateResponse> {
  return fetch('/api/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then(json<ProgressUpdateResponse>);
}

export function postTransmission(payload: TransmitRequest): Promise<{ ok: boolean }> {
  return fetch('/api/transmit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then(json<{ ok: boolean }>);
}
