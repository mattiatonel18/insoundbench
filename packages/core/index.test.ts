import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from '../src/index';

describe('core', () => {
  it('exposes its package name', () => {
    expect(PACKAGE_NAME).toBe('@insoundbench/core');
  });
});
