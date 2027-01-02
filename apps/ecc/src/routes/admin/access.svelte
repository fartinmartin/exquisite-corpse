<script lang="ts">
  import { logout } from "#lib/auth/auth.remote.ts";
  import SignIn from "#lib/auth/sign-in.svelte";

  type Props = {
    /** The DID of a signed-in account that isn't on the allowlist; null for a guest. */
    signedInAs: string | null;
  };

  let { signedInAs }: Props = $props();
</script>

<div class="middle">
  <div class="paper door">
    {#if signedInAs}
      <h1>not an admin</h1>
      <p class="mono">{signedInAs} isn't on the admin list.</p>
      <form {...logout}>
        <input {...logout.fields.return.as("hidden", "/admin")} />
        <button class="stamp" type="submit">sign out</button>
      </form>
    {:else}
      <h1>admin sign-in</h1>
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
    gap: var(--space-md);
    width: min(100%, 460px);
    padding: var(--space-xl);
  }

  h1 {
    font-size: 1.5rem;
    font-weight: 600;
    letter-spacing: -0.01em;
    margin: 0 0 var(--space-xs);
  }

  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
</style>
