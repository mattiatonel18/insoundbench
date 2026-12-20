/**
 * The recordings of a dry electric guitar that come with the page: DryGuitarSamples by Mike Oliphant
 * (https://github.com/mikeoliphant/DryGuitarSamples), CC BY 4.0. They are files in `public/samples/`,
 * not part of the program, and the credit is in `public/samples/README.md` and the README.
 */
export const GUITAR_SAMPLE = '__sample__';
export const SAMPLE_COUNT = 7;
export const SAMPLE_REPOSITORY = 'https://github.com/mikeoliphant/DryGuitarSamples';
export const SAMPLE_LICENSE = 'https://creativecommons.org/licenses/by/4.0/';

/** Where the page serves sample `n` (1 to `SAMPLE_COUNT`), also when the site is under a path. */
export function sampleUrl(n: number): string {
  return `${import.meta.env.BASE_URL}samples/Sample${n}.wav`;
}
