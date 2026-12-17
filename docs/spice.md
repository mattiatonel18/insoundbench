# SPICE netlists

Insoundbench reads SPICE netlists (the text format of LTspice, ngspice and others), so a circuit
that is already described that way does not have to be drawn again. This is done in two steps:
the **reader** (`packages/core/src/spice/parse.ts`), which turns the text into a description of the
cards, and the **import** that turns the description into a circuit file (not yet written).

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
