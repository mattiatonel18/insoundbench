import { emptySchematic } from './schematic';
import type { Schematic } from './schematic';

/** Changes of the schematic to undo, at most. */
export const MAX_HISTORY = 200;

/**
 * Holds the current schematic and the history for undo and redo. An edit is a function that
 * returns a new schematic; if it returns the same one, nothing is recorded.
 */
export class Editor {
  private current: Schematic;
  private past: Schematic[] = [];
  private future: Schematic[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(initial: Schematic = emptySchematic) {
    this.current = initial;
  }

  get schematic(): Schematic {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Applies an edit. Returns false if it changed nothing. If it throws, nothing changes. */
  apply(edit: (s: Schematic) => Schematic): boolean {
    const next = edit(this.current);
    if (next === this.current) return false;
    this.past.push(this.current);
    if (this.past.length > MAX_HISTORY) this.past.shift();
    this.future = [];
    this.current = next;
    this.notify();
    return true;
  }

  /**
   * Applies an edit without recording it in the history: for values that change while playing
   * (knobs), where one drag would otherwise fill the history. Undo skips these changes.
   */
  applyLive(edit: (s: Schematic) => Schematic): boolean {
    const next = edit(this.current);
    if (next === this.current) return false;
    this.current = next;
    this.notify();
    return true;
  }

  undo(): boolean {
    const previous = this.past.pop();
    if (previous === undefined) return false;
    this.future.push(this.current);
    this.current = previous;
    this.notify();
    return true;
  }

  redo(): boolean {
    const next = this.future.pop();
    if (next === undefined) return false;
    this.past.push(this.current);
    this.current = next;
    this.notify();
    return true;
  }

  /** Replaces the schematic (opening a file) and forgets the history. */
  load(schematic: Schematic): void {
    this.current = schematic;
    this.past = [];
    this.future = [];
    this.notify();
  }

  /** Calls `listener` after every change. Returns the function that stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
