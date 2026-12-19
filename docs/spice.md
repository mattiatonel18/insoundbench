# SPICE netlists

Insoundbench reads SPICE netlists (the text format of LTspice, ngspice and others), so a circuit
that is already described that way does not have to be drawn again. This is done in two steps:
the **reader** (`packages/core/src/spice/parse.ts`), which turns the text into a description of the
cards, and the **import** (`packages/core/src/spice/import.ts`) that turns the description into a
circuit file. In the editor: **Import SPICE…** in the toolbar.

## What the reader understands

- Comments: a line that starts with `*`, and what follows `;` or ` $` on a line.
- Continuation lines that start with `+`.
- Numbers with the SPICE suffixes: `T` `G` `MEG` `K` `M` (milli!) `U` `N` `P` `F` `MIL`; the unit
  after a suffix is ignored (`10uF`, `1kOhm`).
- The first line is the title, as in SPICE, unless it starts with `.` or `*`.
- `.param name=value` (numbers, or an earlier name) and `{name}`.
- `.subckt name nodes… [params: k=v]` … `.ends`.
- `.model name type(k=v …)`.
- Element cards: `R` `C` `L` `D` `V` `I` `Q` `M` `E` `G` `F` `H` and `X` (the last word is the
  subcircuit). Nodes, models and subcircuits are not case sensitive.
- `.tran` `.ac` `.op` `.dc` `.options` and similar are ignored with a warning.

## What it does not

It does not throw: everything that is not understood is in the list of issues, with its line:
`unsupported-element`, `unsupported-directive` (for example `.include`, `.lib`, `.func`),
`bad-syntax`, `bad-number`, `unterminated-subckt`. Expressions (`{2*r}`), a `.subckt` inside a
`.subckt` and behavioural sources are not supported.

## What the import does

| SPICE                      | Insoundbench                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `R`, `C`, `L`              | resistor, capacitor, inductor                                                                                                               |
| `D` + `.model D`           | diode with a custom model (`IS`, `N`; default `1e-14`, `1`)                                                                                 |
| `Q` + `.model NPN/PNP`     | bipolar transistor with a custom model (`IS`, `BF`, `BR`, `VAF`; default `1e-16`, `100`, `1`, none); `RB`, `CJE`... are ignored with a note |
| `J` + `.model NJF/PJF`     | JFET with a custom model (`VTO`, `BETA`, `LAMBDA`; default `-2`, `1e-4`, `0`); `CGS`, `RD`... are ignored with a note                       |
| `M` + `.model NMOS/PMOS`   | MOSFET, level 1, bulk on the source (`VTO`, `KP`, `LAMBDA`, `W`, `L`; `K = KP W / L`); other parameters ignored with a note                 |
| `V` DC / `SIN(vo va freq)` | voltage source / sine source                                                                                                                |
| `I` DC                     | current source (SPICE direction, plus to minus)                                                                                             |
| `X` + `.subckt`            | subcircuit instance; a `.subckt` parameter used as a whole value becomes an exposed parameter                                               |
| node `0`                   | `gnd`                                                                                                                                       |

`.param` values are substituted. Ignored with a note: AC analysis values, diode `RS`/`CJO`/... and transistor `RB`/`CJE`/... when not zero.

**Anything else is refused**, and every refused line is listed with its number: MOSFETs with the bulk elsewhere than on the source, depletion parts and other levels,
E/G/F/H sources, unknown models or subcircuits, pulse sources, bad values (checked against the limits
of the component), duplicate names, a parameter shared by several values, and a netlist whose
subcircuits cannot be flattened. Nothing is imported partially.
