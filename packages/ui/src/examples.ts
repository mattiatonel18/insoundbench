import { parseFile } from './file';
import type { CircuitFile } from './core';

/** The example circuits of the repository (`circuits/`), bundled with the page. */
const raw = import.meta.glob('../../../circuits/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>;

export interface Example {
  id: string;
  file: CircuitFile;
}

/** The examples that are valid circuit files, by file name. */
export function loadExamples(): Example[] {
  const out: Example[] = [];
  for (const [path, data] of Object.entries(raw)) {
    try {
      out.push({
        id: path.slice(path.lastIndexOf('/') + 1).replace(/\.json$/, ''),
        file: parseFile(JSON.stringify(data)),
      });
    } catch {
      // A file that is not a circuit is not an example.
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
