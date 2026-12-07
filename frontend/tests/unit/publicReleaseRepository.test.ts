import {describe,it,expect,vi,afterEach} from 'vitest';
import {PublicReleaseRepository,RELEASE_RETRY_DELAY_MS} from '../../src/api/PublicReleaseRepository';
const envelope = (profile='official') => ({api_version:'v2',data:{release_id:'synthetic-release',profile,manifest:{},manifest_sha256:'a'.repeat(64),suppression_generation:1}});
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
describe('public download availability',()=>{
 it('validates a data release without requiring a map artifact and returns only its safe identity',async()=>{
  const fetcher=vi.fn().mockResolvedValue(response(envelope()));
  expect(await new PublicReleaseRepository(fetcher).current('official')).toEqual({releaseId:'synthetic-release',manifestSha256:'a'.repeat(64),suppressionGeneration:1});
  expect(fetcher).toHaveBeenCalledWith('/api/v2/releases/manifest?profile=official',expect.objectContaining({method:'GET',cache:'no-store',credentials:'omit'}));
 });
 it('distinguishes a missing release from service failure and malformed or mismatched manifests',async()=>{
  expect(await new PublicReleaseRepository(vi.fn().mockResolvedValue(response({},404))).current('official')).toBeNull();
  for(const result of [response({},503),response(envelope('community')),response({api_version:'v2',data:{release_id:'unvalidated'}})]) await expect(new PublicReleaseRepository(vi.fn().mockResolvedValue(result)).current('official')).rejects.toThrow('Release availability could not be checked. Try again.');
 });
 it('loads an explicitly selected historic release and exposes its map snapshot date',async()=>{
  const releaseId='v0-candidate-2026-10-04-r3';
  const body=envelope();
  body.data.release_id=releaseId;
  body.data.manifest={map_artifact:{generated_at:'2026-10-04T12:00:00Z'}};
  const fetcher=vi.fn().mockResolvedValue(response(body));
  expect(await new PublicReleaseRepository(fetcher).current('official',undefined,releaseId)).toEqual({releaseId,manifestSha256:'a'.repeat(64),suppressionGeneration:1,mapGeneratedAt:'2026-10-04T12:00:00Z'});
  expect(fetcher).toHaveBeenCalledWith(`/api/v2/releases/manifest?profile=official&release_id=${releaseId}`,expect.any(Object));
 });
});

describe('transient manifest recovery',()=>{
 afterEach(()=>vi.useRealTimers());
 it.each([408,500,502,503,504,'network'] as const)('recovers one %s failure with a fresh verified response',async status=>{
  vi.useFakeTimers();
  const fetcher=vi.fn();
  if(status==='network')fetcher.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  else fetcher.mockResolvedValueOnce(response({},status));
  fetcher.mockResolvedValueOnce(response(envelope()));
  const pending=new PublicReleaseRepository(fetcher).current('official');
  await vi.advanceTimersByTimeAsync(RELEASE_RETRY_DELAY_MS);
  expect(await pending).toMatchObject({releaseId:'synthetic-release',suppressionGeneration:1});
  expect(fetcher).toHaveBeenCalledTimes(2);
 });
 it('stops after the second failed request',async()=>{
  vi.useFakeTimers();
  const fetcher=vi.fn(async()=>response({},503));
  const pending=expect(new PublicReleaseRepository(fetcher).current('official')).rejects.toThrow('could not be checked');
  await vi.advanceTimersByTimeAsync(RELEASE_RETRY_DELAY_MS);await pending;
  expect(fetcher).toHaveBeenCalledTimes(2);expect(vi.getTimerCount()).toBe(0);
 });
 it('cancels the backoff when a visitor leaves and starts no second request',async()=>{
  vi.useFakeTimers();const controller=new AbortController();
  const fetcher=vi.fn(async()=>response({},503));
  const pending=new PublicReleaseRepository(fetcher).current('official',controller.signal).catch(error=>error);
  await vi.advanceTimersByTimeAsync(0);controller.abort();
  expect((await pending).name).toBe('AbortError');
  await vi.advanceTimersByTimeAsync(1000);expect(fetcher).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(0);
 });
 it('never retries unavailable, rate-limited, malformed or wrongly pinned releases',async()=>{
  const wrongPin={...envelope(),data:{...envelope().data,release_id:'another-release'}};
  for(const value of [response({},410),response({},429),new Response('invalid JSON'),response(envelope('community')),response(wrongPin)]){
   const fetcher=vi.fn(async()=>value);
   await expect(new PublicReleaseRepository(fetcher).current('official',undefined,'synthetic-release')).rejects.toThrow();
   expect(fetcher).toHaveBeenCalledTimes(1);
  }
  const missing=vi.fn(async()=>response({},404));
  expect(await new PublicReleaseRepository(missing).current('official')).toBeNull();expect(missing).toHaveBeenCalledTimes(1);
 });
});
