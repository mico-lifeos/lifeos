import { toast } from '../ui/toast'

/** Registers the app-shell service worker and offers a reload when a new version is ready. */
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  const base = import.meta.env.BASE_URL
  navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).then(reg => {
    const offer = (w: ServiceWorker) => toast({ message: 'A new version of LifeOS is available.', duration: 0,
      action: { label: 'Reload', run: () => { w.postMessage('skipWaiting') } } })
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting)
    reg.addEventListener('updatefound', () => {
      const w = reg.installing
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w) })
    })
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
  }).catch(() => { /* app works without the service worker */ })
  // Reload only when an existing controller is replaced (an update), never on the first install.
  const hadController = !!navigator.serviceWorker.controller
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload() } })
}
