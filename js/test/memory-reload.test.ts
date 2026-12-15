import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APIShift, JsonMemoryStore } from '../src/index';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'apishift-reload-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const unusedModel = {} as any;

async function writeLog(path: string, records: object[]) {
  await writeFile(path, records.map((record) => JSON.stringify(record)).join('\n') + '\n', 'utf8');
}

function message(content: string) {
  return { type: 'message', message: { role: 'user', content } };
}

test('reload skips messages the summary already covers', async () => {
  const path = join(dir, 'memory.jsonl');
  await writeLog(path, [
    message('m0'),
    message('m1'),
    message('m2'),
    { type: 'summary', summary: 'user: m0\nuser: m1', summarizedCount: 2 },
    message('m3'),
  ]);

  const shift = new APIShift([unusedModel], { memoryStore: new JsonMemoryStore(path), maxHistoryLength: 4 });

  expect((await shift.getHistory()).map((entry) => entry.content)).toEqual(['m2', 'm3']);
  const context = await shift.getCompiledContext();
  const system = String(context[0].content);
  expect(system.split('\n').filter((line) => line === 'user: m0')).toHaveLength(1);
});

test('reload of an older log does not summarize trimmed messages again', async () => {
  const path = join(dir, 'memory.jsonl');
  await writeLog(path, [
    ...['m0', 'm1', 'm2', 'm3', 'm4', 'm5'].map(message),
    { type: 'summary', summary: 'user: m0\nuser: m1' },
  ]);

  const shift = new APIShift([unusedModel], { memoryStore: new JsonMemoryStore(path), maxHistoryLength: 4 });

  expect((await shift.getHistory()).map((entry) => entry.content)).toEqual(['m2', 'm3', 'm4', 'm5']);
  const context = await shift.getCompiledContext();
  expect(String(context[0].content).split('\n').filter((line) => line === 'user: m1')).toHaveLength(1);
});
