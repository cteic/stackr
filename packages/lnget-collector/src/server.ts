import { createServer, type Server } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { parseLngetSnapshot } from '@stackr/payment-activity/live';
import type { LngetReader } from './reader.js';
export { openLngetReader } from './reader.js';

function authorised(actual: string | undefined, token: string): boolean {
  if (!actual) return false;
  const expected = Buffer.from('Bearer ' + token);
  const supplied = Buffer.from(actual);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function createCollectorServer(reader: LngetReader, token: string): Server {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('A random collector token is required.');
  return createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.headers.origin !== undefined || request.headers['sec-fetch-site'] !== undefined) {
      response.writeHead(403).end('{"error":"forbidden"}');
      return;
    }
    if (!authorised(request.headers.authorization, token)) {
      response.writeHead(401).end('{"error":"unauthorised"}');
      return;
    }
    if (request.method !== 'GET' || request.url !== '/activity') {
      response.writeHead(404).end('{"error":"not_found"}');
      return;
    }
    try {
      response.end(JSON.stringify(parseLngetSnapshot(JSON.stringify(reader.snapshot()))));
    } catch {
      response.writeHead(503).end('{"error":"payment_records_unavailable"}');
    }
  });
}
