import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const buildVersion = process.env.UNKEEP_BUILD_VERSION?.trim() || 'dev';
const buildRevision = process.env.UNKEEP_BUILD_REVISION?.trim() || 'unknown';
const releaseRevision = /^[0-9a-f]{40}$/.test(buildRevision);

if (buildRevision !== 'unknown' && !releaseRevision) {
  throw new Error('UNKEEP_BUILD_REVISION must be "unknown" or a lowercase 40-character Git commit');
}

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      preprocess: vitePreprocess(),
      adapter: adapter({
        fallback: 'index.html'
      }),
      csp: {
        mode: 'hash',
        directives: {
          'default-src': ['self'],
          'base-uri': ['none'],
          'connect-src': ['self', 'https:'],
          'font-src': ['self'],
          'form-action': ['none'],
          // Link-preview thumbnails load from the linked site over HTTPS.
          'img-src': ['self', 'data:', 'blob:', 'https:'],
          'object-src': ['none'],
          'script-src': ['self'],
          'script-src-attr': ['none'],
          // Svelte components use a small number of deliberate style
          // attributes for note colours and safe-area layout.
          'style-src': ['self', 'unsafe-inline']
        }
      },
      // SvelteKit otherwise uses the build timestamp. Release containers bind the
      // service-worker cache identity to the immutable version and source commit;
      // ordinary local builds use one explicit non-release cache namespace.
      version: {
        name: releaseRevision ? `${buildVersion}-${buildRevision}` : 'dev'
      },
      alias: {
        '$lib': './src/lib',
        '$lib/*': './src/lib/*'
      }
    })
  ]
});
