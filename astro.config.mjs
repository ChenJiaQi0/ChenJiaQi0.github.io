import { defineConfig } from 'astro/config'
import { visit } from 'unist-util-visit'

// GitHub Actions provides owner/repository; local development stays at /.
const [owner, repository] = (process.env.GITHUB_REPOSITORY ?? '').split('/')
const isUserSite = repository?.toLowerCase() === `${owner}.github.io`.toLowerCase()

// A screenshot can occupy a whole article column or half a row inside a dialog.
function responsiveMarkdownImages() {
  return tree => visit(tree, 'element', node => {
    if (node.tagName === 'img') {
      node.properties.layout = 'constrained'
      node.properties.sizes ??= 'auto, (max-width: 760px) 100vw, 760px'
    }
  })
}

export default defineConfig({
  site: owner ? `https://${owner}.github.io` : undefined,
  base: repository && !isUserSite ? `/${repository}` : '/',
  output: 'static',
  markdown: { rehypePlugins: [responsiveMarkdownImages] },
  image: { breakpoints: [180, 240, 360, 480, 640, 800, 1080, 1440, 1920] },
  trailingSlash: 'always',
  // Avoid port 4321, which falls within this machine's Windows reserved ports.
  server: { port: 3000 },
  devToolbar: { enabled: false },
})
