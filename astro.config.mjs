import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://han413-yr.github.io',
  markdown: {
    shikiConfig: {
      theme: 'github-dark',
      wrap: true,
    },
  },
});
