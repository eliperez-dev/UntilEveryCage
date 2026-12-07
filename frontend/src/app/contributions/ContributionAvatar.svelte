<script lang="ts">
  import { language } from '../language';
  import { nameInitials } from './nameInitials';

  let { publicName, postId, compact = false }: {
    publicName?: string | null;
    postId?: string | undefined;
    compact?: boolean;
  } = $props();

  const palette = [
    ['#ddd5c5', '#44382b'],
    ['#ecd7c3', '#573721'],
    ['#dfd2db', '#4b3748'],
    ['#d2dccd', '#364630'],
    ['#cadade', '#2b444a'],
    ['#d4d8e6', '#37405a'],
    ['#e6d8c9', '#49382b'],
    ['#dbdcbf', '#40452e'],
  ] as const;

  const normalizedName = $derived(publicName?.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase());
  const seed = $derived(normalizedName ? 'name:' + normalizedName : postId ? 'post:' + postId.toLowerCase() : '');
  const [surface, ink] = $derived(palette[colorIndex(seed)] ?? palette[0]);
  const initials = $derived(nameInitials(publicName, $language));

  function colorIndex(value: string) {
    if (!value) return 0;
    let hash = 0x811c9dc5;
    for (const character of value) {
      hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 0x01000193);
    }
    return (hash >>> 0) % palette.length;
  }
</script>

<span
  class="avatar"
  class:compact
  aria-hidden="true"
  style:--avatar-surface={surface}
  style:--avatar-ink={ink}
><bdi>{initials}</bdi></span>

<style>
  .avatar {
    --avatar-size: var(--contribution-avatar-size, 2.6rem);
    display: inline-grid;
    flex: none;
    place-items: center;
    width: var(--avatar-size);
    height: var(--avatar-size);
    border: 1px solid var(--avatar-ink);
    border-radius: 50%;
    background: var(--avatar-surface);
    color: var(--avatar-ink);
    font-size: .74rem;
    font-weight: 700;
    line-height: 1;
    letter-spacing: -.04em;
    text-align: center;
  }

  .avatar.compact {
    --avatar-size: var(--contribution-avatar-size, 1.65rem);
    font-size: .56rem;
  }
</style>
