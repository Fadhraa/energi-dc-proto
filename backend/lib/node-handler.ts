import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.js';
import type { RequestHandler } from './types.js';

const app = createApp();
type IncomingRequest = IncomingMessage & { body?: unknown };

/** Shared adapter for Node's local HTTP server and Vercel's Node request signature. */
export async function nodeHandler(req: IncomingRequest, res: ServerResponse, handler: RequestHandler = app): Promise<void> {
  try {
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
    }
    const method = req.method || 'GET';
    let body: string | undefined;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      if (req.body !== undefined) {
        body = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body);
      } else {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const rawChunk of req) {
          const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(String(rawChunk));
          size += chunk.byteLength;
          if (size > 8192) {
            res.writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' });
            res.end('{"error":"payload_terlalu_besar"}'); return;
          }
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks).toString('utf8');
      }
      if (body === undefined || Buffer.byteLength(body) > 8192) {
        res.writeHead(413, { 'Content-Type': 'application/json' }); res.end('{"error":"payload_terlalu_besar"}'); return;
      }
    }
    const request = new Request(new URL(req.url || '/', 'http://backend.local'), { method, headers, body });
    const response = await handler(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end('{"error":"server_error"}');
  }
}
