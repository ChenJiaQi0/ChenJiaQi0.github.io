import { defineConfig } from 'astro/config'

// GitHub Actions provides owner/repository; local development stays at /.
const [owner, repository] = (process.env.GITHUB_REPOSITORY ?? '').split('/')
const isUserSite = repository?.toLowerCase() === `${owner}.github.io`.toLowerCase()

export default defineConfig({
  site: owner ? `https://${owner}.github.io` : undefined,
  base: repository && !isUserSite ? `/${repository}` : '/',
  output: 'static',
  trailingSlash: 'always',
  // Avoid port 4321, which falls within this machine's Windows reserved ports.
  server: { port: 3000 },
  devToolbar: { enabled: false },
})
