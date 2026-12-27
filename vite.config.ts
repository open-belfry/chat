import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
// @ts-ignore: the project has no Node types (only vite.config.ts runs in Node)
import { execSync } from 'node:child_process'
// @ts-ignore: as above
import { readFileSync } from 'node:fs'

declare const process: { env: Record<string, string | undefined> }

// The websites' library (src/lib/threads.ts, docs/event-applications.md §7) goes with every build:
// <outDir>/lib/threads-<hash>.js + threads.json, served at chat.<domain>/lib/ (tools/build-lib.mjs).
function websitesLib(): Plugin {
  let out = 'dist'
  return {
    name: 'websites-lib',
    apply: 'build',
    configResolved(c) { out = c.build.outDir },
    closeBundle() { execSync(`node tools/build-lib.mjs ${JSON.stringify(out)}`, { stdio: ['ignore', 'ignore', 'inherit'] }) },
  }
}

// The Belfry look (VITE_THEME=belfry) is the community's chat, named "Chat": its own page title,
// install name, colours and icon. Any other build keeps Open Source Village's.
function belfryNames(): Plugin {
  const on = process.env.VITE_THEME === 'belfry'
  return {
    name: 'belfry-names',
    transformIndexHtml(html) {
      if (!on) return html
      return html
        .replace(/<title>[^<]*<\/title>/, `<title>${process.env.VITE_MULTI === '1' ? 'Belfry' : 'Chat'}</title>`)
        .replace(/(apple-mobile-web-app-title" content=")[^"]*/, process.env.VITE_MULTI === '1' ? '$1Belfry' : '$&')
        .replace(/(<meta name="theme-color" content=")[^"]*/, '$1#ffffff')
        .replace('./icons/apple-touch-icon.png', process.env.VITE_MULTI === '1' ? './icons/app/towers-180.png' : './icons/belfry/apple-touch-icon.png')
        // the app for all communities has its own mark (UI-124), under names of its own: nobody's cache has an older one
        .replace('<link rel="icon" href="./icons/icon-192.png">', process.env.VITE_MULTI === '1' ? '<link rel="icon" type="image/png" sizes="16x16" href="./icons/app/towers-16.png">\n<link rel="icon" type="image/png" sizes="32x32" href="./icons/app/towers-32.png">\n<link rel="icon" type="image/png" sizes="192x192" href="./icons/app/towers-192.png">' : '<link rel="icon" href="./icons/belfry/icon-192.png">')
        // always at the root of chat.<domain>, also opened at a path (chat.<domain>/login/<username>,
        // served as is so the #l= secret survives): the page's own files from the root
        .replace(/(src|href)="\.\//g, '$1="/')
    },
    generateBundle() {
      if (!on) return
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: JSON.stringify({
          // the box puts its community's name in place of this one (`belfry apply`, app_brand: it
          // renames "Open Source Village"), as it does for the home-screen title: an installed chat
          // is "Belfry Brussels" in the dock, not one more "Chat"
          ...(process.env.VITE_MULTI === '1' ? { name: 'Belfry', short_name: 'Belfry' } : { name: 'Open Source Village', short_name: 'Village' }),
          id: '/', start_url: '/', scope: '/', display: 'standalone',
          // a click on the dock icon brings back the open window instead of a second one
          launch_handler: { client_mode: 'focus-existing' },
          background_color: '#ffffff', theme_color: '#ffffff',
          icons: process.env.VITE_MULTI === '1' ? [
            { src: 'icons/app/towers-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icons/app/towers-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'icons/app/towers-mask-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ] : [
            { src: 'icons/belfry/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icons/belfry/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            // the mark sits inside the maskable safe circle (radius 0.4): masks can't clip it
            { src: 'icons/belfry/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        }, null, 2),
      })
    },
  }
}

// base './' so the build works from any sub-path (e.g. /projects/osv-app/); the Belfry chat is
// always at the root of chat.<domain> and is opened at paths too (/login/<username>): '/'
// the chat's version, shown in About Belfry: the commit it is built from and the day
const version = (() => {
  let sha = 'dev'
  try { sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { /* not a git checkout */ }
  return `${sha} · ${new Date().toISOString().slice(0, 10)}`
})()

// app.<domain>, all communities in one app (VITE_MULTI=1): the shell is its index.html, a community's chat its frame.html
const MULTI = process.env.VITE_MULTI === '1'
// the app's own mark (tools/icons/app-towers.mjs); only its build has them
const ICONS = ['towers-180', 'towers-192', 'towers-512', 'towers-mask-512', 'towers-32', 'towers-16']
function multiPages(): Plugin {
  return {
    name: 'multi-pages', apply: 'build', enforce: 'post',
    generateBundle(_o, b) {
      for (const n of ICONS) this.emitFile({ type: 'asset', fileName: `icons/app/${n}.png`, source: readFileSync(`src/multi/icons/${n}.png`) })
      const m = b['multi.html']
      if (m) m.fileName = 'index.html'
      // kept whole on the device, but the big parts few open (the members map, the QR scanner's reader)
      const files = ['/index.html', '/frame.html', '/boot.js', '/manifest.webmanifest', '/icons/app/towers-192.png', ...Object.values(b).map((x) => '/' + x.fileName).filter((f) => f.startsWith('/assets/') && !/globe|MembersMap|jsQR/.test(f))]
      const list = [...new Set(files)].sort(), build = version.replace(/[^\w.-]+/g, '_') + '-' + Object.values(b).filter((x) => /(multi|frame)-.*js$/.test(x.fileName)).map((x) => x.fileName.replace(/.*-|\.js/g, '')).sort().join('-')
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync('src/multi/sw.js', 'utf8').replace('__BUILD__', build).replace('= __FILES__', '= ' + JSON.stringify(list)) })
    },
  }
}

export default defineConfig({
  base: process.env.VITE_THEME === 'belfry' ? '/' : './',
  plugins: [react(), belfryNames(), ...(MULTI ? [multiPages()] : [websitesLib()])],
  define: { __CHAT_VERSION__: JSON.stringify(version) },
  build: {
    rollupOptions: {
      ...(MULTI ? { input: { multi: 'multi.html', frame: 'frame.html' } } : {}),
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) return 'vendor-react'
          if (id.includes('/nostr-tools/') || id.includes('/@noble/') || id.includes('/idb/')) return 'vendor-nostr'
        },
      },
    },
  },
})
