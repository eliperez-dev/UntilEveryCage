<script lang="ts">
  import { language, tr } from '../language';
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const id = params.get('subscription_id') ?? '', token = params.get('token') ?? '';
  const action = params.get('action') === 'confirm' ? 'confirm' : params.get('action') === 'unsubscribe' ? 'unsubscribe' : '';
  const valid = !!action && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) && /^[0-9a-f]{64}$/.test(token);
  let busy = $state(false), done = $state(false), failed = $state(false), expired = $state(false);
  async function apply() {
    if (!valid || busy) return;
    busy = true; failed = false;
    try {
      const response = await fetch(`/api/community/subscriptions/${action}`, {
        method: 'POST', cache: 'no-store', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription_id: id, token }),
      });
      if (response.status === 404 || response.status === 410) { expired = true; return; }
      if (!response.ok) throw new Error();
      const value: unknown = await response.json();
      if (!value || typeof value !== 'object' || (value as Record<string, unknown>)[action === 'confirm' ? 'confirmed' : 'unsubscribed'] !== true) throw new Error();
      done = true;
      // Remove the secret after use without triggering a route/remount.
      history.replaceState(history.state, '', location.pathname + location.search + '#/email-preferences');
    } catch { failed = true; } finally { busy = false; }
  }
</script>
<section class="thread-preferences">
  <h1>{tr('Email preferences', $language)}</h1>
  {#if done}
    <p role="status">{tr(action === 'confirm' ? 'Post updates are now enabled until you unsubscribe.' : 'Updates to this post have been stopped.', $language)}</p>
  {:else if !valid || expired}
    <p role="alert">{tr('This post updates link is invalid or expired.', $language)}</p>
    <a href="#/contribution-status">{tr('Track submission', $language)}</a>
  {:else}
    <p>{tr(action === 'confirm' ? 'Confirm to receive approved replies to this post.' : 'Stop emails about approved replies to this post.', $language)}</p>
    <button disabled={busy} onclick={() => void apply()}>{tr(busy ? 'Updating…' : action === 'confirm' ? 'Confirm post updates' : 'Stop post updates', $language)}</button>
  {/if}
  {#if failed}<p role="alert">{tr('The community service is unavailable. Please try again later.', $language)}</p>{/if}
  <a href="#/community">{tr('Community', $language)}</a>
</section>
<style>
  .thread-preferences { max-width:38rem; margin:2rem auto; padding:1rem; font:.875rem/1.6 var(--ui-font); color:var(--ink); }
  h1 { font-size:1.4rem; }
  button { font:inherit; min-height:2.75rem; padding:.6rem 1rem; background:var(--ink); color:var(--page); border:1px solid var(--ink); cursor:pointer; }
  a { display:block; margin-top:1rem; color:var(--ink); }
  [role=alert] { color:var(--form-error,#b42318); }
</style>
