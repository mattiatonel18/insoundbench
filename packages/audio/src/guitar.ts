/**
 * Virtual guitar: six plucked strings (Karplus-Strong), an input for circuits when no guitar is
 * at hand. A string is a delay line with a low-pass in the loop; the delay sets the pitch (an
 * all-pass gives the fraction of a sample) and the loop gain how long it rings.
 */

/** Standard tuning, low E to high E, in hertz. */
export const STRING_HERTZ: readonly number[] = [82.41, 110, 146.83, 196, 246.94, 329.63];

/** The highest fret of the virtual guitar (an octave above the open string). */
export const MAX_FRET = 12;

/** Pitch of a string pressed at a fret, in hertz: each fret is a semitone. */
export function fretHertz(string: number, fret: number): number {
  const open = STRING_HERTZ[string];
  if (open === undefined) throw new RangeError(`There is no string ${string}`);
  if (!Number.isInteger(fret) || fret < 0 || fret > MAX_FRET) {
    throw new RangeError(`There is no fret ${fret}`);
  }
  return open * 2 ** (fret / 12);
}

/** Peak level of one plucked string at full velocity, in volts (a guitar pickup gives 0.1 to 1 V). */
const STRING_LEVEL = 0.35;
/** Loop gain: how much of the signal comes round again. Lower strings ring longer. */
const LOOP_GAIN = 0.9965;

class GuitarString {
  private line: Float64Array = new Float64Array(2);
  private length = 2;
  private position = 0;
  private previous = 0;
  private allpassCoeff = 0;
  private allpassInput = 0;
  private allpassOutput = 0;
  private active = false;

  constructor(
    private readonly sampleRate: number,
    private hertz: number,
  ) {}

  get ringing(): boolean {
    return this.active;
  }

  /** Starts the string: the delay line is filled with noise, softer for a lower velocity. */
  pluck(velocity: number, random: () => number, hertz = this.hertz): void {
    this.hertz = hertz;
    // The loop delays by N samples, the average filter by 0.5, the all-pass by d in [0.5, 1.5).
    const total = this.sampleRate / this.hertz - 0.5;
    const n = Math.floor(total - 0.5);
    const d = total - n;
    this.length = n;
    this.allpassCoeff = (1 - d) / (1 + d);
    this.line = new Float64Array(n);
    // Low-passed noise: a softer pluck is duller.
    let smooth = 0;
    const brightness = 0.35 + 0.65 * velocity;
    for (let i = 0; i < n; i++) {
      smooth += brightness * (random() * 2 - 1 - smooth);
      this.line[i] = smooth * velocity * STRING_LEVEL * 2;
    }
    this.position = 0;
    this.previous = 0;
    this.allpassInput = 0;
    this.allpassOutput = 0;
    this.active = true;
  }

  next(): number {
    if (!this.active) return 0;
    const out = this.line[this.position]!;
    const averaged = 0.5 * (out + this.previous);
    this.previous = out;
    // First-order all-pass for the fraction of a sample of delay.
    const shifted = this.allpassCoeff * (averaged - this.allpassOutput) + this.allpassInput;
    this.allpassInput = averaged;
    this.allpassOutput = shifted;
    this.line[this.position] = shifted * LOOP_GAIN;
    this.position = this.position + 1 === this.length ? 0 : this.position + 1;
    if (Math.abs(out) < 1e-6 && Math.abs(shifted) < 1e-6) this.active = false;
    return out;
  }
}

export class GuitarSynth {
  private readonly strings: GuitarString[];
  private seed = 12345;

  constructor(sampleRate: number) {
    if (!Number.isFinite(sampleRate) || sampleRate < 8000) {
      throw new RangeError(`sampleRate must be at least 8000, got ${sampleRate}`);
    }
    this.strings = STRING_HERTZ.map((hertz) => new GuitarString(sampleRate, hertz));
  }

  /**
   * Plucks a string (0 is the lowest), pressed at `fret` (0 is the open string, up to `MAX_FRET`).
   * `velocity` goes from 0 to 1. Plucking again restarts it.
   */
  pluck(string: number, velocity = 0.8, fret = 0): void {
    const s = this.strings[string];
    if (s === undefined) throw new RangeError(`There is no string ${string}`);
    const hertz = fretHertz(string, fret);
    s.pluck(Math.min(1, Math.max(0.05, velocity)), () => this.random(), hertz);
  }

  /** Fills `output` with the sum of the strings. */
  process(output: Float32Array): void {
    for (let n = 0; n < output.length; n++) {
      let sum = 0;
      for (const s of this.strings) sum += s.next();
      output[n] = sum;
    }
  }

  /** Small deterministic generator, so the sound of a pluck can be tested. */
  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
}
