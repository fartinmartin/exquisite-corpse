<script lang="ts">
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { logout } from "#lib/auth/auth.remote.ts";
  import { getViewerState } from "#lib/auth/viewer.svelte.ts";
  import { Menu } from "@ecc/components/menu";

  const viewer = getViewerState();
  let { account }: { account: string } = $props();
  let accountOpen = $state(false);
  afterNavigate(() => {
    accountOpen = false;
  });
</script>

<Menu bind:open={accountOpen} badge={account.charAt(0)} label={`account menu for @${account}`}>
  <span class="mono who">@{account}</span>
  <a class="squiggle" href={`/@${account}`}>your page</a>
  <form
    {...logout.enhance(async ({ submit }) => {
      accountOpen = false;
      const restore = viewer.signOutOptimistically();
      try {
        await submit();
      } catch {
        restore();
      }
    })}
  >
    <input {...logout.fields.return.as("hidden", page.url.pathname)} />
    <button class="squiggle" type="submit">sign out</button>
  </form>
</Menu>

<style>
  .who {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  form {
    display: contents;
  }
</style>
