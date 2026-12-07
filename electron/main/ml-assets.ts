import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Protocol } from 'electron';
import manifest from '../../resources/ml-manifest.json';

export const mlProtocol = 'inventory-ml';
const manifestText = JSON.stringify(manifest);
const chunks = new Set(Object.values(manifest).flatMap(entry => entry.chunks.map(chunk => chunk.hash)));

export function serveMlAssets(protocol: Protocol, projectPath: string): void {
  protocol.handle(mlProtocol, async (request) => {
    const url = new URL(request.url);
    const name = url.pathname.slice(1);
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    if (url.hostname !== 'assets' || request.method !== 'GET' || url.search) return new Response(null, { status: 404 });
    if (name === 'resources.json') return new Response(manifestText, {
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
    if (!chunks.has(name)) return new Response(null, { status: 404 });
    try {
      const file = await readFile(join(projectPath, 'resources', 'ml', name));
      return new Response(Uint8Array.from(file), {
        headers: { ...headers, 'Content-Type': 'application/octet-stream' },
      });
    } catch {
      return new Response(null, { status: 404, headers });
    }
  });
}
