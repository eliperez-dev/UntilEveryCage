<script lang="ts">
 import {language,tr} from '../language';
 import ThreadEmailPreferences from './ThreadEmailPreferences.svelte';
 let busy=$state(false),done=$state(false),error=$state('');
 const params=new URLSearchParams(window.location.hash.split('?')[1]??'');
 const id=params.get('submission_id')??'',token=params.get('token')??'';
 const valid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)&&/^[0-9a-f]{64}$/.test(token);
 async function stop(){busy=true;error='';try{
  const response=await fetch('/api/community/email/unsubscribe',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({submission_id:id,token})});
  if(!response.ok)throw Error();const result=await response.json();if(result.unsubscribed!==true)throw Error();done=true;
 }catch{error='Email preferences could not be updated. Please try again.';}finally{busy=false;}}
</script>
<svelte:head><title>{tr('Email preferences',$language)} · Until Every Cage</title><meta name="referrer" content="no-referrer" /></svelte:head>
{#if params.has('subscription_id')}<ThreadEmailPreferences />{:else}
<section class="email-preferences"><h1>{tr('Email preferences',$language)}</h1>
 {#if done}<p role="status">{tr('Emails about this submission have been stopped. Your contribution and tracking link are unchanged.',$language)}</p>
 {:else if !valid}<p role="alert">{tr('This email preferences link is invalid. Open the link from your submission email.',$language)}</p>
 {:else}<p>{tr('Stop submission status updates and private moderator follow-ups for this submission.',$language)}</p><button disabled={busy} onclick={()=>void stop()}>{tr(busy?'Updating…':'Stop emails about this submission',$language)}</button>{/if}
 {#if error}<p role="alert">{tr(error,$language)}</p>{/if}<a href="#/community">{tr('Community',$language)}</a>
</section>
{/if}
<style>.email-preferences{max-width:38rem;margin:2rem auto;padding:1rem;font:.875rem/1.6 var(--ui-font);color:var(--ink)}h1{font-size:1.4rem}button{font:inherit;min-height:2.75rem;padding:.6rem 1rem;background:var(--ink);color:var(--page);border:1px solid var(--ink);cursor:pointer}a{display:block;margin-top:1rem;color:var(--ink)}[role=alert]{color:var(--form-error,#b42318)}</style>
