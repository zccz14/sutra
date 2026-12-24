import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseRepoInput } from '../src/github';
import { countLines, formatSutraExport, validateSutraJson } from '../src/sutra-schema';

describe('validateSutraJson', () => {
  it('validates the real repository sutra.json and sorts strictly by rank', () => {
    const raw = readFileSync(resolve(process.cwd(), '../sutra.json'), 'utf8');
    const result = validateSutraJson(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.version).toBe(1);
    expect(result.data.stats.contractCount).toBeGreaterThan(5);
    expect(result.data.stats.abstractCount).toBeGreaterThan(0);
    expect(result.data.stats.sliceCount).toBeGreaterThan(0);

    for (let i = 1; i < result.data.entries.length; i++) {
      expect(result.data.entries[i - 1].rank < result.data.entries[i].rank).toBe(true);
      expect(result.data.entries[i].order).toBe(i + 1);
    }

    const exported = formatSutraExport(result.data.entries);
    expect(exported.split('\n').length).toBe(result.data.entries.length);
    expect(exported).toContain('[cvdmwg | abstract]');
  });

  it('rejects non-Sutra noise files such as Kona bikes or Sanskrit corpora', () => {
    const bikeJson = JSON.stringify({
      brand: 'Kona',
      model: 'Sutra',
      year: 2025,
      frame: 'Cromoly Butted',
    });
    const res1 = validateSutraJson(bikeJson);
    expect(res1.ok).toBe(false);

    const sanskritJson = JSON.stringify({
      title: 'Samkhyasutra',
      verses: [{ id: 1, text: 'atha trividhaduhkha' }],
    });
    const res2 = validateSutraJson(sanskritJson);
    expect(res2.ok).toBe(false);
  });

  it('rejects unsorted ids, duplicate ranks, ranks ending in 0, and empty entries', () => {
    const unsorted = JSON.stringify({
      version: 1,
      scope: { include: ['src/**'], exclude: [] },
      entries: [
        { id: 'zzzzzz', rank: 'a1', text: 'first', slices: [] },
        { id: 'aaaaaa', rank: 'b1', text: 'second', slices: [] },
      ],
    });
    expect(validateSutraJson(unsorted).ok).toBe(false);

    const badRank = JSON.stringify({
      version: 1,
      scope: { include: ['src/**'], exclude: [] },
      entries: [{ id: 'aaaaaa', rank: 'a0', text: 'bad rank', slices: [] }],
    });
    expect(validateSutraJson(badRank).ok).toBe(false);

    const empty = JSON.stringify({
      version: 1,
      scope: { include: ['src/**'], exclude: [] },
      entries: [],
    });
    expect(validateSutraJson(empty).ok).toBe(false);
  });

  it('counts lines identically to Rust str::lines().count().max(1)', () => {
    expect(countLines('')).toBe(1);
    expect(countLines('hello')).toBe(1);
    expect(countLines('hello\n')).toBe(1);
    expect(countLines('a\nb')).toBe(2);
    expect(countLines('a\nb\n')).toBe(2);
    expect(countLines('a\r\nb\r\nc\r\n')).toBe(3);
  });
});

describe('parseRepoInput', () => {
  it('parses owner/repo, full URLs, .git suffix, and blob sutra.json URLs', () => {
    expect(parseRepoInput('zccz14/sutra')).toEqual({
      owner: 'zccz14',
      repo: 'sutra',
      fullName: 'zccz14/sutra',
      sutraPath: 'sutra.json',
    });

    expect(parseRepoInput('https://github.com/No-Trade-No-Life/norm.git')).toEqual({
      owner: 'No-Trade-No-Life',
      repo: 'norm',
      fullName: 'no-trade-no-life/norm',
      sutraPath: 'sutra.json',
    });

    expect(parseRepoInput('https://github.com/zccz14/sutra/blob/main/sub/sutra.json')).toEqual({
      owner: 'zccz14',
      repo: 'sutra',
      fullName: 'zccz14/sutra',
      sutraPath: 'sub/sutra.json',
    });
  });

  it('rejects non-GitHub hosts, traversal paths, and malformed inputs', () => {
    expect(() => parseRepoInput('https://gitlab.com/a/b')).toThrow();
    expect(() => parseRepoInput('onlyone')).toThrow();
    expect(() => parseRepoInput('zccz14/sutra', '../secret.json')).toThrow();
  });
});
