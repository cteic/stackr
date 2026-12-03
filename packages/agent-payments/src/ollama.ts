import { request } from 'node:http';

export interface ModelInfo {
  digest: string;
  thinking: boolean;
}
export interface ChatTransport {
  (body: Record<string, unknown>): Promise<unknown>;
}

function localJson(
  path: '/api/tags' | '/api/show' | '/api/chat',
  body?: Record<string, unknown>,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : undefined;
    const connection = request(
      {
        hostname: '127.0.0.1',
        port: 11434,
        path,
        method: payload ? 'POST' : 'GET',
        headers: payload
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
          : {},
      },
      response => {
        if (response.statusCode !== 200) {
          response.resume();
          reject(new Error('Local model request failed.'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 2_000_000) {
            response.destroy();
            reject(new Error('Local model response is too large.'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('error', () => reject(new Error('Local model request failed.')));
        response.on('end', () => {
          try {
            const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            resolve(value);
          } catch {
            reject(new Error('Invalid local model response.'));
          }
        });
      },
    );
    connection.setTimeout(60_000, () =>
      connection.destroy(new Error('Local model request timed out.')),
    );
    connection.on('error', () => reject(new Error('Local model request failed.')));
    connection.end(payload);
  });
}

function objectValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function inspectLocalModel(model: string): Promise<ModelInfo> {
  const [tags, details] = await Promise.all([
    localJson('/api/tags'),
    localJson('/api/show', { model }),
  ]);
  if (
    !objectValue(tags) ||
    !Array.isArray(tags.models) ||
    !objectValue(details) ||
    !Array.isArray(details.capabilities) ||
    !details.capabilities.includes('tools')
  )
    throw new Error('An installed local model with tool support is required.');
  const entry: unknown = tags.models.find(value => objectValue(value) && value.name === model);
  if (
    !objectValue(entry) ||
    typeof entry.digest !== 'string' ||
    !/^[0-9a-f]{64}$/.test(entry.digest)
  )
    throw new Error('The local model identity is unavailable.');
  return { digest: entry.digest, thinking: details.capabilities.includes('thinking') };
}

export function chatWithLocalModel(body: Record<string, unknown>): Promise<unknown> {
  return localJson('/api/chat', body);
}
