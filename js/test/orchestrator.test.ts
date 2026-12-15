import { describe, expect, test } from 'bun:test';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { APIShift } from '../src/index';

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 2, text: 2, reasoning: undefined },
};

function rateLimitError(retryAfterSeconds = '7') {
  return new APICallError({
    message: 'Too Many Requests',
    url: 'https://example.invalid/v1/chat',
    requestBodyValues: {},
    statusCode: 429,
    responseHeaders: { 'retry-after': retryAfterSeconds },
    isRetryable: true,
  });
}

function streamOf(parts: any[]) {
  return {
    stream: new ReadableStream({
      start(controller) {
        for (const part of parts) controller.enqueue(part);
        controller.close();
      },
    }),
  };
}

function textStreamModel(chunks: string[]) {
  return new MockLanguageModelV4({
    doStream: async () =>
      streamOf([
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 't1' },
        ...chunks.map((delta) => ({ type: 'text-delta', id: 't1', delta })),
        { type: 'text-end', id: 't1' },
        { type: 'finish', usage, finishReason: { unified: 'stop', raw: 'stop' } },
      ]),
  });
}

function rateLimitedModel() {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw rateLimitError();
    },
    doGenerate: async () => {
      throw rateLimitError();
    },
  });
}

async function collect(stream: AsyncIterable<string>) {
  const chunks: string[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks.join('');
}

function cooldownLeftMs(shift: APIShift, name: string) {
  const entry = (shift as any).models.find((model: any) => model.name === name);
  return entry.cooldownUntil - Date.now();
}

describe('stream failover', () => {
  test('moves to the next key when the first key is rate limited before any output', async () => {
    const shift = new APIShift([
      { model: rateLimitedModel(), name: 'key-1', provider: 'mock', keyIndex: 0 },
      { model: textStreamModel(['Hello', ' world']), name: 'key-2', provider: 'mock', keyIndex: 1 },
    ]);

    const result = await shift.streamText({ prompt: 'hi', maxRetries: 0 });

    expect(await collect(result.textStream)).toBe('Hello world');
    expect(shift.lastRoute?.name).toBe('key-2');
    expect(shift.lastRoute?.attempts).toBe(2);
  });

  test('honours the Retry-After header of the rate-limited key', async () => {
    const shift = new APIShift(
      [
        { model: rateLimitedModel(), name: 'key-1', provider: 'mock', keyIndex: 0 },
        { model: textStreamModel(['ok']), name: 'key-2', provider: 'mock', keyIndex: 1 },
      ],
      { defaultCooldownMs: 60_000 },
    );

    const result = await shift.streamText({ prompt: 'hi', maxRetries: 0 });
    await collect(result.textStream);

    const left = cooldownLeftMs(shift, 'key-1');
    expect(left).toBeGreaterThan(5_000);
    expect(left).toBeLessThanOrEqual(7_000);
  });

  test('keeps the AI SDK result getters such as text', async () => {
    const shift = new APIShift([{ model: textStreamModel(['a', 'b']), name: 'key-1' }]);

    const result = await shift.streamText({ prompt: 'hi' });

    expect(await collect(result.textStream)).toBe('ab');
    expect(await result.text).toBe('ab');
  });

  test('raises an error that happens after output started instead of ending silently', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () =>
        streamOf([
          { type: 'stream-start', warnings: [] },
          { type: 'text-start', id: 't1' },
          { type: 'text-delta', id: 't1', delta: 'partial' },
          { type: 'error', error: new Error('connection dropped') },
        ]),
    });
    const shift = new APIShift([{ model, name: 'key-1' }]);

    const result = await shift.streamText({ prompt: 'hi', maxRetries: 0 });

    await expect(collect(result.textStream)).rejects.toThrow('connection dropped');
  });

  test('throws when every key is rate limited', async () => {
    const shift = new APIShift([
      { model: rateLimitedModel(), name: 'key-1', provider: 'mock', keyIndex: 0 },
      { model: rateLimitedModel(), name: 'key-2', provider: 'mock', keyIndex: 1 },
    ]);

    await expect(shift.streamText({ prompt: 'hi', maxRetries: 0 })).rejects.toThrow();
  });
});

describe('streamMessage', () => {
  test('stores the streamed reply in history', async () => {
    const shift = new APIShift([
      { model: rateLimitedModel(), name: 'key-1', provider: 'mock', keyIndex: 0 },
      { model: textStreamModel(['Paris']), name: 'key-2', provider: 'mock', keyIndex: 1 },
    ]);

    const result = await shift.streamMessage('Capital of France?', { maxRetries: 0 });
    expect(await collect(result.textStream)).toBe('Paris');

    const history = await shift.getHistory();
    expect(history.at(-1)).toEqual({ role: 'assistant', content: 'Paris' });
  });
});

describe('generateText failover', () => {
  test('moves to the next key on a rate limit and honours Retry-After', async () => {
    const ok = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'done' }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
        warnings: [],
      }),
    });
    const shift = new APIShift([
      { model: rateLimitedModel(), name: 'key-1', provider: 'mock', keyIndex: 0 },
      { model: ok, name: 'key-2', provider: 'mock', keyIndex: 1 },
    ]);

    const result = await shift.generateText({ prompt: 'hi', maxRetries: 0 });

    expect(result.text).toBe('done');
    expect(shift.lastRoute?.name).toBe('key-2');
    expect(cooldownLeftMs(shift, 'key-1')).toBeLessThanOrEqual(7_000);
  });
});
