const recoveryKey = 'uec-map-build-recovery';
let checking = false;

async function refreshFailedModuleCache(entry: URL, isCurrent: () => boolean): Promise<void> {
  // WebKit can retain a failed module download across a normal document reload.
  const base = new URL(import.meta.env.BASE_URL, window.location.href);
  const signal = AbortSignal.timeout(5000);
  try {
    const response = await fetch(new URL('map-recovery.json', base), { cache: 'no-store', signal });
    if (!response.ok) return;
    const manifest: unknown = await response.json();
    if (!manifest || typeof manifest !== 'object') return;
    const { entry: source, files } = manifest as { entry?: unknown; files?: unknown };
    const valid = (value: unknown): value is string => typeof value === 'string' && /^assets\/[\w.-]+\.(?:js|css)$/.test(value);
    if (!valid(source) || new URL(source, base).href !== entry.href || !Array.isArray(files)
      || !files.length || files.length > 16 || !files.every(valid) || !isCurrent()) return;
    await Promise.allSettled(files.map(async file => {
      const asset = await fetch(new URL(file, base), { cache: 'reload', signal });
      if (asset.ok) await asset.arrayBuffer();
    }));
  } catch { /* A single reload remains available if the refresh cannot complete. */ }
}

/** Browsers cache failed module imports; one fresh document can recover a transient download. */
export function isMapModuleDownloadFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css|loading (?:css )?chunk .+ failed/i.test(error.message);
}

/** A restored document can also reference assets removed during a deployment. */
export async function recoverMapBuild(isCurrent: () => boolean, error?: unknown): Promise<boolean> {
  if (checking) return false;
  const current = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src;
  if (!current || !isCurrent()) return false;
  checking = true;
  try {
    const response = await fetch(window.location.pathname + window.location.search, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'text/html' },
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return false;
    const html = new DOMParser().parseFromString(await response.text(), 'text/html');
    const source = html.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src');
    if (!source || !isCurrent()) return false;
    const latest = new URL(source, window.location.href);
    if (latest.origin !== window.location.origin || latest.href === current && !isMapModuleDownloadFailure(error)
      || sessionStorage.getItem(recoveryKey)) return false;
    if (latest.href === current) await refreshFailedModuleCache(latest, isCurrent);
    if (!isCurrent()) return false;
    sessionStorage.setItem(recoveryKey, latest.href);
    window.location.reload();
    return true;
  } catch {
    return false;
  } finally {
    checking = false;
  }
}

export function clearMapBuildRecovery(): void {
  try { sessionStorage.removeItem(recoveryKey); } catch { /* Storage may be unavailable. */ }
}
