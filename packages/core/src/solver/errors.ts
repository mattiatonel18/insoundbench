export type CircuitErrorCode =
  | 'duplicate-component'
  | 'duplicate-net'
  | 'unknown-component-type'
  | 'unknown-component'
  | 'unknown-pin'
  | 'unknown-net'
  | 'pin-in-multiple-nets'
  | 'pin-not-connected'
  | 'invalid-param'
  | 'subcircuit-not-flattened'
  | 'unknown-subcircuit'
  | 'subcircuit-cycle'
  | 'unsupported-model'
  | 'no-ground'
  | 'empty-circuit'
  | 'no-convergence';

/** A problem in the circuit description found while compiling or controlling it. */
export class CircuitError extends Error {
  readonly code: CircuitErrorCode;

  constructor(code: CircuitErrorCode, message: string) {
    super(message);
    this.name = 'CircuitError';
    this.code = code;
  }
}
