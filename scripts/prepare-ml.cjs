const { createHash } = require('node:crypto');
const { mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const manifest = require('../resources/ml-manifest.json');

const directory = join(__dirname, '..', 'resources', 'ml');
const source = 'https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/';
const assets = Object.values(manifest).flatMap(entry => entry.chunks);

function matches(chunk, bytes) {
  return bytes.length === chunk.offsets[1] - chunk.offsets[0] &&
    createHash('sha256').update(bytes).digest('hex') === chunk.hash;
}

async function prepare(chunk) {
  const path = join(directory, chunk.hash);
  const existing = await readFile(path).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existing && matches(chunk, existing)) return;

  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(source + chunk.hash, { signal: AbortSignal.timeout(150_000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!matches(chunk, bytes)) throw new Error('Model checksum mismatch');
      const temp = path + '.' + process.pid + '.tmp';
      try {
        await writeFile(temp, bytes);
        await rename(temp, path);
      } finally {
        await rm(temp, { force: true });
      }
      return;
    } catch (error) {
      if (attempt === 2) throw new Error(chunk.hash.slice(0, 12) + ': ' + error.message);
      await delay(800 * (attempt + 1));
    }
  }
}

async function main() {
  await mkdir(directory, { recursive: true });
  const queue = [...assets];
  await Promise.all(Array.from({ length: 2 }, async () => {
    for (let chunk = queue.shift(); chunk; chunk = queue.shift()) await prepare(chunk);
  }));
  console.log('Offline background removal assets verified.');
}

main().catch(error => {
  console.error('Unable to prepare offline background removal. Run npm run prepare:ml to retry.', error.message);
  process.exitCode = 1;
});
