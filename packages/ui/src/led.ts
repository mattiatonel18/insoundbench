/**
 * How bright an LED of the front panel is, from the current that flows in it. The eye sees the
 * brightness of light on a log scale, and a real LED looks dim at 20 µA and full at about 10 mA.
 */

/** Current at which the LED starts to glow, in amperes. */
export const LED_DIM = 2e-5;
/** Current at which the LED is at full brightness, in amperes. */
export const LED_FULL = 1e-2;

/** Brightness from 0 (dark) to 1 (full) for a forward current in amperes. */
export function ledBrightness(amps: number): number {
  if (!Number.isFinite(amps) || amps <= LED_DIM) return 0;
  return Math.min(1, Math.log(amps / LED_DIM) / Math.log(LED_FULL / LED_DIM));
}
