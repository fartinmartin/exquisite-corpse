<script lang="ts">
  import SignIn from "#lib/fresh/sign-in.svelte";

  type Props = {
    /** The DID of a signed-in account that isn't on the allowlist; null for a guest. */
    signedInAs: string | null;
  };

  let { signedInAs }: Props = $props();
</script>

<div class="middle">
  <div class="paper door">
    <p class="mono eyebrow">the club's own door</p>
    {#if signedInAs}
      <h1>not this account</h1>
      <p class="mono">{signedInAs} isn't on the admin list.</p>
      <form method="POST" action="/logout?return=/admin">
        <button class="stamp" type="submit">sign out</button>
      </form>
    {:else}
      <h1>who's there?</h1>
      <SignIn returnTo="/admin" autofocus />
    {/if}
  </div>
</div>

<style>
  .middle {
    display: flex;
    justify-content: center;
  }

  .door {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    width: min(100%, 460px);
    padding: 22px 26px 26px;
  }

  .eyebrow {
    margin: 0;
  }

  h1 {
    font-size: 1.5rem;
    font-weight: 600;
    letter-spacing: -0.01em;
    margin: -4px 0 4px;
  }

  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
</style>
