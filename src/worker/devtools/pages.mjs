// DevTools pages: their routes, tab titles and urls.

// In the order of the Dart-Code sidebar (mirrored in src/panel/devtools.tsx). `id` is the DevTools route.
export const DEVTOOLS_PAGES = [
  { id: 'inspector', title: 'Flutter Inspector' },
  { id: 'performance', title: 'Performance' },
  { id: 'cpu-profiler', title: 'CPU Profiler' },
  { id: 'memory', title: 'Memory' },
  { id: 'network', title: 'Network' },
  { id: 'logging', title: 'Logging' },
  { id: 'app-size', title: 'App Size' },
  { id: 'deep-links', title: 'Deep Links' },
  { id: 'dtd', title: 'DTD Tools' }
]

// Pages DevTools can show without a running app (Dart-Code isStaticTool).
export const STATIC_PAGES = ['deep-links']

// Tab titles like the Dart-Code views: "Flutter DevTools: Inspector", extensions by name.
export const pageTitle = (page) => {
  const known = DEVTOOLS_PAGES.find((p) => p.id === page)
  return `Flutter DevTools: ${known ? known.title.replace(/^Flutter /, '') : page.replace(/_ext$/, '')}`
}

// A DevTools page url as Dart-Code builds it (manager.ts buildDevToolsUrl): path = page, query = uri and flags.
// `base` is the root of a DevTools server, or the link `flutter run` printed (it may end in /devtools/ behind a token).
export function pageUrl(base, page, { vmServiceUri, ide = false } = {}) {
  if (typeof base !== 'string' || !/^[A-Za-z0-9_-]+$/.test(page)) return null
  let url
  try {
    url = new URL(base)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  url.search = ''
  url.hash = ''
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  url.pathname += page
  if (vmServiceUri) url.searchParams.set('uri', vmServiceUri)
  // Dart-Code getDefaultQueryParams: `ide` is the legacy name, dashTool and dashIdeName the new ones.
  if (ide) {
    url.searchParams.set('ide', 'VSCode')
    url.searchParams.set('dashTool', 'orca')
    url.searchParams.set('dashIdeName', 'Orca')
  }
  return url.toString()
}
