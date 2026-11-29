import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { defineConfig } from 'vite';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export default defineConfig({
	// Reuse the existing gateway source from the isolated SvelteKit app; no
	// handler logic is duplicated here. Mirrors tests/vitest.config.js aliases.
	resolve: {
		alias: [
			{ find: /^@\//, replacement: `${repoRoot}/src/` },
			{ find: /^open-sse\//, replacement: `${repoRoot}/open-sse/` },
			{ find: 'open-sse', replacement: `${repoRoot}/open-sse` }
		]
	},
	plugins: [
		sveltekit({
			adapter: adapter(),
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			}
		})
	]
});
