import { describe, expect, it } from 'vitest';
import {
  ScopeBuffer,
  captureReady,
  computeScopeView,
  findTriggerStart,
  measure,
  AutoScale,
  suggestVoltsPerDiv,
  tracePoints,
  windowSamples,
  type ScopeSettings,
} from '../src/scope';
import { drawScope, type ScopeContext } from '../src/scopeDraw';

function sine(length: number, period: number, amplitude = 1, offset = 0, from = 0): Float32Array {
  return Float32Array.from(
    { length },
    (_, i) => offset + amplitude * Math.sin((2 * Math.PI * (i + from)) / period),
  );
}

describe('ScopeBuffer', () => {
  it('keeps the frames in order and the last samples only', () => {
    const buffer = new ScopeBuffer(10);
    buffer.push(['a'], 0, [Float32Array.from([1, 2, 3, 4, 5, 6])]);
    buffer.push(['a'], 6, [Float32Array.from([7, 8, 9, 10, 11, 12])]);
    expect(Array.from(buffer.trace('a')!)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('starts again when a frame is missing or the nets change', () => {
    const buffer = new ScopeBuffer(10);
    buffer.push(['a'], 0, [Float32Array.from([1, 2])]);
    buffer.push(['a'], 5, [Float32Array.from([3, 4])]);
    expect(Array.from(buffer.trace('a')!)).toEqual([3, 4]);
    buffer.push(['a', 'b'], 7, [Float32Array.from([5]), Float32Array.from([6])]);
    expect(buffer.nets).toEqual(['a', 'b']);
    expect(Array.from(buffer.trace('b')!)).toEqual([6]);
    expect(buffer.trace('zzz')).toBeNull();
  });

  it('keeps only the end of a frame larger than the capacity', () => {
    const buffer = new ScopeBuffer(3);
    buffer.push(['a'], 0, [Float32Array.from([1, 2, 3, 4, 5])]);
    expect(Array.from(buffer.trace('a')!)).toEqual([3, 4, 5]);
  });

  it('refuses a capacity that is not a positive integer', () => {
    expect(() => new ScopeBuffer(0)).toThrow(RangeError);
  });
});

describe('trigger', () => {
  it('finds a rising crossing with a whole screen after it', () => {
    const samples = sine(2000, 100);
    const start = findTriggerStart(samples, 400, { edge: 'rising', level: 0 })!;
    expect(start).not.toBeNull();
    expect(start + 400).toBeLessThanOrEqual(samples.length);
    // The crossing is 10% after the left edge, and the signal rises there.
    const at = start + 40;
    expect(samples[at - 1]!).toBeLessThan(0.0001);
    expect(samples[at]!).toBeGreaterThanOrEqual(0);
  });

  it('finds a falling crossing', () => {
    const samples = sine(2000, 100);
    const start = findTriggerStart(samples, 400, { edge: 'falling', level: 0 })!;
    const at = start + 40;
    expect(samples[at - 1]!).toBeGreaterThan(0);
    expect(samples[at]!).toBeLessThanOrEqual(0);
  });

  it('gives nothing when it is off or the level is never crossed', () => {
    const samples = sine(2000, 100);
    expect(findTriggerStart(samples, 400, { edge: 'off', level: 0 })).toBeNull();
    expect(findTriggerStart(samples, 400, { edge: 'rising', level: 5 })).toBeNull();
  });
});

describe('measure', () => {
  it('measures peak to peak, mean and rms of the AC part', () => {
    const samples = sine(1000, 100, 2, 3);
    const m = measure(samples, 0, 1000);
    expect(m.peakToPeak).toBeCloseTo(4, 2);
    expect(m.mean).toBeCloseTo(3, 3);
    expect(m.rms).toBeCloseTo(2 / Math.SQRT2, 3);
  });

  it('gives zeros for an empty range', () => {
    expect(measure(new Float32Array(4), 10, 5).peakToPeak).toBe(0);
  });
});

describe('scales', () => {
  it('chooses the smallest volts per division that fits the peak', () => {
    expect(suggestVoltsPerDiv(0.5)).toBe(0.2);
    expect(suggestVoltsPerDiv(4.5)).toBe(2);
    expect(suggestVoltsPerDiv(1000)).toBe(10);
  });

  it('counts the samples of the screen', () => {
    expect(windowSamples(0.001, 48000)).toBe(480);
  });
});

describe('tracePoints', () => {
  it('gives the samples when there are few, spread over the width', () => {
    const p = tracePoints(Float32Array.from([0, 1, 0]), 0, 3, 100);
    expect(Array.from(p)).toEqual([0, 0, 50, 1, 100, 0]);
  });

  it('keeps the lowest and highest sample of each column when there are many', () => {
    const samples = new Float32Array(1000);
    samples[503] = 7;
    samples[10] = -5;
    const p = tracePoints(samples, 0, 1000, 10);
    expect(p.length).toBe(40);
    expect(Math.max(...Array.from(p).filter((_, i) => i % 2 === 1))).toBe(7);
    expect(Math.min(...Array.from(p).filter((_, i) => i % 2 === 1))).toBe(-5);
  });

  it('subtracts the offset', () => {
    const p = tracePoints(Float32Array.from([3, 4]), 0, 2, 10, 3);
    expect(Array.from(p)).toEqual([0, 0, 10, 1]);
  });
});

describe('computeScopeView', () => {
  const settings: ScopeSettings = {
    timePerDiv: 0.001,
    voltsPerDiv: 'auto',
    coupling: 'dc',
    trigger: { edge: 'rising', level: 0 },
  };

  it('waits for enough samples', () => {
    const buffer = new ScopeBuffer(20000);
    buffer.push(['a'], 0, [sine(100, 50)]);
    expect(computeScopeView(buffer, settings, 48000, 500)).toBeNull();
  });

  it('shows a triggered screen with every trace and an automatic scale', () => {
    const buffer = new ScopeBuffer(20000);
    buffer.push(['a', 'b'], 0, [sine(4000, 100, 1), sine(4000, 100, 0.1)]);
    const view = computeScopeView(buffer, settings, 48000, 500)!;
    expect(view.triggered).toBe(true);
    expect(view.count).toBe(480);
    expect(view.traces.map((t) => t.net)).toEqual(['a', 'b']);
    expect(view.voltsPerDiv).toBe(0.5);
    expect(view.traces[1]!.measurement.peakToPeak).toBeCloseTo(0.2, 2);
  });

  it('centers a biased signal in AC coupling', () => {
    const buffer = new ScopeBuffer(20000);
    buffer.push(['a'], 0, [sine(4000, 100, 0.1, 4.5)]);
    const ac = computeScopeView(buffer, { ...settings, coupling: 'ac' }, 48000, 500)!;
    expect(ac.traces[0]!.offset).toBeCloseTo(4.5, 2);
    expect(ac.voltsPerDiv).toBe(0.05);
    const dc = computeScopeView(buffer, { ...settings, coupling: 'dc' }, 48000, 500)!;
    expect(dc.voltsPerDiv).toBe(2);
  });

  it('shows the latest samples, untriggered, if the trigger finds nothing', () => {
    const buffer = new ScopeBuffer(20000);
    buffer.push(['a'], 0, [sine(4000, 100, 1)]);
    const view = computeScopeView(
      buffer,
      { ...settings, trigger: { edge: 'rising', level: 9 } },
      48000,
      500,
    )!;
    expect(view.triggered).toBe(false);
    expect(view.start).toBe(4000 - 480);
  });
});

describe('drawScope', () => {
  function fake(): { ctx: ScopeContext; calls: string[] } {
    const calls: string[] = [];
    const ctx: ScopeContext = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      fillRect: () => calls.push('fillRect'),
      beginPath: () => calls.push('beginPath'),
      moveTo: () => calls.push('moveTo'),
      lineTo: () => calls.push('lineTo'),
      closePath: () => calls.push('closePath'),
      stroke: () => calls.push('stroke'),
      fill: () => calls.push('fill'),
    };
    return { ctx, calls };
  }

  it('draws only the grid without a view', () => {
    const { ctx, calls } = fake();
    drawScope(ctx, 500, 320, null);
    expect(calls[0]).toBe('fillRect');
    expect(calls.filter((c) => c === 'stroke').length).toBe(2);
  });

  it('draws a line for each trace and the trigger arrow', () => {
    const buffer = new ScopeBuffer(20000);
    buffer.push(['a', 'b'], 0, [sine(4000, 100), sine(4000, 100)]);
    const settings: ScopeSettings = {
      timePerDiv: 0.001,
      voltsPerDiv: 1,
      coupling: 'dc',
      trigger: { edge: 'rising', level: 0 },
    };
    const view = computeScopeView(buffer, settings, 48000, 500)!;
    const { ctx, calls } = fake();
    drawScope(ctx, 500, 320, view, settings.trigger);
    expect(calls.filter((c) => c === 'stroke').length).toBe(4);
    expect(calls).toContain('fill');
  });
});

describe('captureReady (what "single" waits for)', () => {
  const rate = 48000;
  const settings = (edge: 'off' | 'rising' | 'falling', level = 0): ScopeSettings => ({
    timePerDiv: 0.001,
    voltsPerDiv: 'auto',
    coupling: 'dc',
    trigger: { edge, level },
  });
  // A screen is 10 ms / 100 = 480 samples at 1 ms per division.
  const fill = (samples: Float32Array): ScopeBuffer => {
    const buffer = new ScopeBuffer(24000);
    buffer.push(['out'], 0, [samples]);
    return buffer;
  };

  it('is not ready without nets or without a whole screen', () => {
    expect(captureReady(new ScopeBuffer(100), settings('off'), rate)).toBe(false);
    expect(captureReady(fill(sine(300, 100)), settings('off'), rate)).toBe(false);
  });

  it('with the trigger off, is ready as soon as the screen is full', () => {
    expect(captureReady(fill(sine(480, 100)), settings('off'), rate)).toBe(true);
  });

  it('with the trigger on, waits for a crossing that leaves a whole screen after it', () => {
    // Always below the level: no crossing, however long.
    expect(captureReady(fill(new Float32Array(2000).fill(-1)), settings('rising', 0), rate)).toBe(
      false,
    );
    // A step up at sample 100, and 480 samples after it: ready.
    const step = new Float32Array(600).fill(-1);
    step.fill(1, 100);
    expect(captureReady(fill(step), settings('rising', 0), rate)).toBe(true);
    // The same step, but the wrong edge.
    expect(captureReady(fill(step), settings('falling', 0), rate)).toBe(false);
    // The step is too late to leave a whole screen after it.
    const late = new Float32Array(560).fill(-1);
    late.fill(1, 500);
    expect(captureReady(fill(late), settings('rising', 0), rate)).toBe(false);
  });
});

describe('AutoScale', () => {
  it('starts at the volts per division that fits the peak', () => {
    expect(new AutoScale().update(0.5, 0)).toBe(suggestVoltsPerDiv(0.5));
  });

  it('opens at once when the trace goes off the screen', () => {
    const scale = new AutoScale();
    scale.update(0.5, 0); // 0.2 V/div
    expect(scale.update(3, 100)).toBe(suggestVoltsPerDiv(3));
  });

  it('keeps its scale while the peak wobbles, and zooms in only after a while', () => {
    const scale = new AutoScale();
    const start = scale.update(1, 0);
    let now = 0;
    // The peak falls to a third: a smaller scale fits, but not for long enough yet.
    for (; now < 2000; now += 50) expect(scale.update(0.3, now)).toBe(start);
    let last = start;
    for (; now < 4000; now += 50) last = scale.update(0.3, now);
    expect(last).toBeLessThan(start);
  });

  it('wobbling near a limit does not make it change', () => {
    const scale = new AutoScale();
    const seen = new Set<number>();
    for (let now = 0; now < 10000; now += 50) {
      seen.add(scale.update(now % 200 < 100 ? 0.92 : 1.05, now));
    }
    expect(seen.size).toBeLessThanOrEqual(2);
    let changes = 0;
    let previous = -1;
    const again = new AutoScale();
    for (let now = 0; now < 10000; now += 50) {
      const v = again.update(now % 200 < 100 ? 0.92 : 1.05, now);
      if (v !== previous) changes++;
      previous = v;
    }
    expect(changes).toBeLessThanOrEqual(2);
  });

  it('takes a larger scale after the peak has asked for it for a moment', () => {
    const scale = new AutoScale();
    const start = scale.update(0.5, 0);
    // Just over the margin, but still on the screen: it waits.
    const peak = start * 3.8;
    expect(scale.update(peak, 100)).toBe(start);
    let now = 100;
    let v = start;
    for (; now < 1000; now += 50) v = scale.update(peak, now);
    expect(v).toBeGreaterThan(start);
  });

  it('forgets after a pause (a new screen starts fresh)', () => {
    const scale = new AutoScale();
    scale.update(5, 0);
    expect(scale.update(0.02, 5000)).toBe(suggestVoltsPerDiv(0.02));
  });
});
