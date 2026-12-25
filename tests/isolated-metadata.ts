import { buildSync } from 'esbuild';
import type { readPageMetadata } from '../src/lib/bookmark';

// Chrome serializes a function from the extension's esbuild output. Using
// tsx's copy instead captures test-only helpers such as __name.
const bundle = buildSync({
  stdin: { contents: "export { readPageMetadata } from './src/lib/bookmark'", resolveDir: process.cwd() },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'fixture',
  target: ['chrome116', 'firefox140', 'safari17'],
});
const compiled = new Function(bundle.outputFiles[0].text + '\nreturn fixture.readPageMetadata;')();
export const isolatedMetadata = new Function(
  'document',
  'tags',
  'thumbnail',
  'return (' + compiled.toString() + ')(null,true,tags,undefined,thumbnail)',
) as (doc: unknown, tags?: boolean, thumbnail?: boolean) => ReturnType<typeof readPageMetadata>;
