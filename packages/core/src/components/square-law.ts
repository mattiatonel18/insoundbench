/**
 * Drain current and its slopes for the N-channel square law (Shichman-Hodges, SPICE level 1) with
 * `vds >= 0`. `vto` is the threshold of `vgs` (negative for a JFET, positive for an enhancement
 * MOSFET) and `beta` is half the transconductance parameter `K = KP W / L`: cut-off below `vto`,
 * triode `beta vds (2 (vgs - vto) - vds) (1 + lambda vds)` and saturation
 * `beta (vgs - vto)^2 (1 + lambda vds)`.
 *
 * The result is written to `out`: the current, its slope with respect to `vgs` and with respect to
 * `vds`.
 */
export function channel(
  vgs: number,
  vds: number,
  vto: number,
  beta: number,
  lambda: number,
  out: Float64Array,
): void {
  const vov = vgs - vto;
  if (vov <= 0) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return;
  }
  const clm = 1 + lambda * vds;
  if (vds < vov) {
    const core = vds * (2 * vov - vds);
    out[0] = beta * core * clm;
    out[1] = 2 * beta * vds * clm; // d/dvgs
    out[2] = beta * (2 * (vov - vds) * clm + core * lambda); // d/dvds
  } else {
    out[0] = beta * vov * vov * clm;
    out[1] = 2 * beta * vov * clm;
    out[2] = beta * vov * vov * lambda;
  }
}
