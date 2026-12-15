import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { APIShiftMessage, LoadedMemory, PersistentMemoryStore } from './types';

interface MemoryRecord {
  type: 'message' | 'summary';
  message?: APIShiftMessage;
  summary?: string;
  summarizedCount?: number;
}

export class JsonMemoryStore implements PersistentMemoryStore {
  constructor(private readonly path: string) {}

  async load(): Promise<LoadedMemory> {
    const content = await this.readContent();
    const history: APIShiftMessage[] = [];
    let summary = '';
    let summarizedCount: number | undefined;

    for (const line of content.split('\n')) {
      if (!line.trim()) continue;
      try {
        const record = JSON.parse(line) as MemoryRecord;
        if (record.type === 'message' && record.message) history.push(record.message);
        if (record.type === 'summary') {
          summary = record.summary ?? '';
          summarizedCount =
            Number.isInteger(record.summarizedCount) && (record.summarizedCount as number) >= 0
              ? record.summarizedCount
              : undefined;
        }
      } catch {
        // Ignore corrupted partial lines; JSONL keeps the rest useful.
      }
    }

    return { history, summary, summarizedCount };
  }

  async saveMessage(message: APIShiftMessage): Promise<void> {
    await this.append({ type: 'message', message });
  }

  async saveSummary(summary: string, summarizedCount?: number): Promise<void> {
    await this.append({ type: 'summary', summary, summarizedCount });
  }

  async clear(): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    await writeFile(this.path, '', 'utf8');
  }

  private async append(record: MemoryRecord): Promise<void> {
    // Append instead of read-and-rewrite: a rewrite costs the whole file on
    // every message and can drop a record when two writes overlap.
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(record)}\n`, 'utf8');
  }

  private async readContent(): Promise<string> {
    try {
      return await readFile(this.path, 'utf8');
    } catch (error: any) {
      if (error?.code === 'ENOENT') return '';
      throw error;
    }
  }
}
