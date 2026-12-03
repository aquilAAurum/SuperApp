import { describe, expect, it } from 'vitest';
import { UpdateCheckGate } from './update-gate.ts';

/** A fake server list: each run reads `published` when it starts, then waits to be released. */
function harness() {
  const published: string[] = [];
  const releases: (() => void)[] = [];
  let runs = 0;
  const gate = new UpdateCheckGate(async () => {
    runs++;
    const seen = [...published];
    await new Promise<void>((r) => releases.push(r));
    return seen;
  });
  const release = async () => {
    releases.shift()?.();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { gate, published, release, runs: () => runs };
}

describe('UpdateCheckGate (ADR-009; P2-2 D08 J-4)', () => {
  it('background callers share one running check', async () => {
    const h = harness();
    const a = h.gate.shared();
    const b = h.gate.shared();
    expect(a).toBe(b);
    await h.release();
    expect(await a).toEqual([]);
    expect(h.runs()).toBe(1);
  });

  it('a tap during a running check waits for it, then reads the server again', async () => {
    const h = harness();
    const startup = h.gate.shared(); // read the list before 1.2.0 was published
    h.published.push('hello 1.2.0');
    const tap = h.gate.fresh();
    await h.release();
    expect(await startup).toEqual([]);
    await h.release();
    expect(await tap).toEqual(['hello 1.2.0']);
    expect(h.runs()).toBe(2);
  });

  it('a tap with no running check starts one, and background callers then share it', async () => {
    const h = harness();
    const tap = h.gate.fresh();
    await new Promise((r) => setTimeout(r, 0));
    const background = h.gate.shared();
    await h.release();
    expect(await tap).toEqual([]);
    expect(await background).toEqual([]);
    expect(h.runs()).toBe(1);
  });

  it('a failed running check does not fail the tap; the tap runs its own', async () => {
    let n = 0;
    const gate = new UpdateCheckGate(async () => {
      n++;
      if (n === 1) throw new Error('offline');
      return 'ok';
    });
    const startup = gate.shared();
    const tap = gate.fresh();
    await expect(startup).rejects.toThrow('offline');
    expect(await tap).toBe('ok');
    expect(n).toBe(2);
  });
});
