import { describe, expect, it } from 'vitest';
import { Editor, MAX_HISTORY, addComponent, moveComponent } from '../../src/editor';
import { kinds } from './helpers';

const add = (x: number) => (s: Parameters<typeof addComponent>[0]) =>
  addComponent(s, kinds, 'core/resistor', { x, y: 0 });

describe('Editor history', () => {
  it('undoes and redoes edits', () => {
    const e = new Editor();
    e.apply(add(0));
    e.apply(add(100));
    expect(e.schematic.components.length).toBe(2);
    expect(e.undo()).toBe(true);
    expect(e.schematic.components.length).toBe(1);
    expect(e.canRedo).toBe(true);
    expect(e.redo()).toBe(true);
    expect(e.schematic.components.length).toBe(2);
    expect(e.redo()).toBe(false);
  });

  it('forgets the redo list after a new edit', () => {
    const e = new Editor();
    e.apply(add(0));
    e.apply(add(100));
    e.undo();
    e.apply(add(200));
    expect(e.canRedo).toBe(false);
    expect(e.schematic.components.map((c) => c.x)).toEqual([0, 200]);
  });

  it('does not record an edit that changes nothing', () => {
    const e = new Editor();
    e.apply(add(0));
    expect(e.apply((s) => moveComponent(s, 'R1', { x: 0, y: 0 }))).toBe(false);
    e.undo();
    expect(e.canUndo).toBe(false);
  });

  it('keeps everything when an edit throws', () => {
    const e = new Editor();
    e.apply(add(0));
    expect(() => e.apply((s) => moveComponent(s, 'nope', { x: 1, y: 1 }))).toThrow();
    expect(e.schematic.components.length).toBe(1);
    expect(e.canRedo).toBe(false);
  });

  it('notifies listeners and stops when unsubscribed', () => {
    const e = new Editor();
    let calls = 0;
    const stop = e.subscribe(() => calls++);
    e.apply(add(0));
    e.undo();
    e.redo();
    expect(calls).toBe(3);
    stop();
    e.undo();
    expect(calls).toBe(3);
  });

  it('keeps a limited history', () => {
    const e = new Editor();
    for (let i = 0; i < MAX_HISTORY + 20; i++) e.apply((s) => moveOrAdd(s, i));
    let undone = 0;
    while (e.undo()) undone++;
    expect(undone).toBe(MAX_HISTORY);
  });

  it('load replaces the schematic and clears the history', () => {
    const e = new Editor();
    e.apply(add(0));
    const other = new Editor();
    other.apply(add(300));
    e.load(other.schematic);
    expect(e.schematic.components[0]!.x).toBe(300);
    expect(e.canUndo).toBe(false);
    expect(e.canRedo).toBe(false);
  });
});

function moveOrAdd(s: Parameters<typeof addComponent>[0], i: number) {
  return s.components.length === 0
    ? addComponent(s, kinds, 'core/resistor', { x: 0, y: 0 })
    : moveComponent(s, 'R1', { x: i + 1, y: 0 });
}
