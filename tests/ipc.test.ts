import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSearch } from '../shared/ipc';
import { isTrustedFrame } from '../electron/main/ipc/trusted-frame';

test('validates renderer search input and applies a bounded default', () => {
  assert.deepEqual(parseSearch({ text: '  شاشة  ' }), { text: 'شاشة', limit: 25 });
  assert.deepEqual(parseSearch({ text: '', limit: 50 }), { text: '', limit: 50 });
  for (const invalid of [null, [], {}, { text: 10 }, { text: 'a', limit: -1 }, { text: 'a', limit: 101 }, { text: 'a', limit: 2.5 }, { text: 'x'.repeat(257) }]) {
    assert.throws(() => parseSearch(invalid), /طلب البحث/);
  }
  assert.throws(() => parseSearch({ text: 'x'.repeat(12_000) }), /طلب البحث/);
});

test('allows IPC only from the registered window, main frame and exact page', () => {
  const url = 'file:///local/inventory/index.html';
  assert.equal(isTrustedFrame({ windowMatches: true, mainFrame: true, url }, url), true);
  assert.equal(isTrustedFrame({ windowMatches: false, mainFrame: true, url }, url), false);
  assert.equal(isTrustedFrame({ windowMatches: true, mainFrame: false, url }, url), false);
  assert.equal(isTrustedFrame({ windowMatches: true, mainFrame: true, url: 'https://example.com' }, url), false);
});
