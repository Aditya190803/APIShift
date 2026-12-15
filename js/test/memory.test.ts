import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JsonMemoryStore } from '../src/memory';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'apishift-memory-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('JsonMemoryStore', () => {
  test('keeps every record when writes overlap', async () => {
    const store = new JsonMemoryStore(join(dir, 'nested', 'memory.jsonl'));

    await Promise.all(
      Array.from({ length: 50 }, (_, index) =>
        store.saveMessage({ role: 'user', content: `message ${index}` }),
      ),
    );

    const { history } = await store.load();
    expect(history).toHaveLength(50);
  });

  test('round-trips the summary and how many messages it covers', async () => {
    const store = new JsonMemoryStore(join(dir, 'memory.jsonl'));

    await store.saveMessage({ role: 'user', content: 'hello' });
    await store.saveSummary('user: hello', 1);

    expect(await store.load()).toEqual({
      history: [{ role: 'user', content: 'hello' }],
      summary: 'user: hello',
      summarizedCount: 1,
    });
  });

  test('reads files written before summarizedCount existed', async () => {
    const path = join(dir, 'memory.jsonl');
    await writeFile(
      path,
      `${JSON.stringify({ type: 'message', message: { role: 'user', content: 'a' } })}\n` +
        `${JSON.stringify({ type: 'summary', summary: 'old' })}\n`,
      'utf8',
    );

    const loaded = await new JsonMemoryStore(path).load();

    expect(loaded.summary).toBe('old');
    expect(loaded.summarizedCount).toBeUndefined();
    expect(await readFile(path, 'utf8')).toContain('"old"');
  });
});
