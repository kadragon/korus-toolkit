import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { defineConfig } from 'vite';

/** Each build mode names the entry in src/extension that it builds. */
export default defineConfig(({ mode: entry }) => {
  const classicScript = entry !== 'settings';

  return {
    plugins: [
      classicScript && {
        name: 'classic-extension-script',
        generateBundle(_options, bundle) {
          const chunk = bundle[`${entry}.js`];
          if (!chunk || chunk.type !== 'chunk' || !/^\(function\s*\(/u.test(chunk.code)) {
            this.error(`${entry} must be a scoped classic script`);
          }
          new Script(chunk.code, { filename: chunk.fileName });
        },
      },
      entry === 'training-attachment' && {
        name: 'pdfjs-license',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'pdfjs-LICENSE.txt',
            source: readFileSync('node_modules/pdfjs-dist/LICENSE'),
          });
        },
      },
    ],
    build: {
      emptyOutDir: entry === 'content-script',
      modulePreload: classicScript ? false : undefined,
      rollupOptions: {
        input: `src/extension/${entry}.ts`,
        // PDF.js uses import.meta in its Node and optional rendering paths.
        transform: entry === 'training-attachment' ? { define: { 'import.meta': '{}' } } : undefined,
        output: {
          codeSplitting: classicScript ? false : undefined,
          format: classicScript ? 'iife' : undefined,
          entryFileNames: `${entry}.js`,
        },
      },
    },
  };
});
