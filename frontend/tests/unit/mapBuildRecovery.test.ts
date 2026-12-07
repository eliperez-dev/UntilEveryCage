import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMapBuildRecovery, recoverMapBuild } from '../../src/app/mapBuildRecovery';

const reload = vi.fn();
const html = (src = '/assets/current.js') => new Response(`<script type="module" src="${src}"></script>`, { headers:{'content-type':'text/html'} });
beforeEach(() => {
  sessionStorage.clear(); reload.mockClear();
  document.head.innerHTML = '<script type="module" src="https://example.test/assets/current.js"></script>';
  vi.stubGlobal('window', {location:{origin:'https://example.test',href:'https://example.test/#/map',pathname:'/',search:'',reload}});
});
afterEach(() => { vi.unstubAllGlobals(); document.head.innerHTML = ''; });

describe('bounded lazy map recovery', () => {
  it('recovers a transient download in the same build once, then stops', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html()));
    const error = new TypeError('Failed to fetch dynamically imported module: https://example.test/assets/map.js');
    expect(await recoverMapBuild(() => true, error)).toBe(true);
    expect(await recoverMapBuild(() => true, error)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    clearMapBuildRecovery();
    expect(await recoverMapBuild(() => true, error)).toBe(true);
  });
  it('also recovers a changed deployment but leaves application exceptions alone', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html()));
    expect(await recoverMapBuild(() => true, new ReferenceError('Synthetic application failure'))).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => html('/assets/new-build.js')));
    expect(await recoverMapBuild(() => true)).toBe(true);
  });
  it('refreshes only the verified build assets before reloading a cached failure', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(html())
      .mockResolvedValueOnce(Response.json({entry:'assets/current.js',files:['assets/map.js','assets/map.css']}))
      .mockResolvedValueOnce(new Response('module')).mockResolvedValueOnce(new Response('styles'));
    vi.stubGlobal('fetch',fetcher);
    expect(await recoverMapBuild(() => true,new TypeError('Importing a module script failed.'))).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(4);
    for(const [url,options] of fetcher.mock.calls.slice(2)) {
      expect(new URL(String(url)).origin).toBe('https://example.test');
      expect(options.cache).toBe('reload');
    }
    expect(reload).toHaveBeenCalledOnce();
  });
  it.each([
    {entry:'assets/other.js',files:['assets/map.js']},
    {entry:'assets/current.js',files:['https://other.example/map.js']},
    {entry:'assets/current.js',files:['assets/../map.js']},
    {entry:'assets/current.js',files:Array(17).fill('assets/map.js')},
  ])('does not refresh assets from an invalid recovery manifest: %j',async manifest=>{
    const fetcher=vi.fn().mockResolvedValueOnce(html()).mockResolvedValueOnce(Response.json(manifest));
    vi.stubGlobal('fetch',fetcher);
    expect(await recoverMapBuild(()=>true,new TypeError('Importing a module script failed.'))).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('cancels the reload if the user navigates during the cache refresh',async()=>{
    let current=true;
    const fetcher=vi.fn().mockResolvedValueOnce(html())
      .mockResolvedValueOnce(Response.json({entry:'assets/current.js',files:['assets/map.js']}))
      .mockImplementationOnce(async()=>{current=false;return new Response('module');});
    vi.stubGlobal('fetch',fetcher);
    expect(await recoverMapBuild(()=>current,new TypeError('Importing a module script failed.'))).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
  it('does not reload after navigation or for an external entry script', async () => {
    let current = true;
    vi.stubGlobal('fetch', vi.fn(async () => {current = false; return html('/assets/new-build.js');}));
    expect(await recoverMapBuild(() => current)).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => html('https://other.example/assets/new-build.js')));
    expect(await recoverMapBuild(() => true)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
  it('leaves recovery manual when the document or its storage cannot be checked', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {throw new TypeError('Network failure');}));
    expect(await recoverMapBuild(() => true)).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => html('/assets/new-build.js')));
    vi.stubGlobal('sessionStorage', {getItem() {throw new DOMException('Blocked','SecurityError');}});
    expect(await recoverMapBuild(() => true)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
