<script lang="ts">
  import type { Snippet } from "svelte";
  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();
</script>

<div class="admin-shell">
  <header>
    <a class="mark" href="/">exquisite corpse club</a>
    <span class="stamp admin-stamp">admin</span>
    <nav>
      <a class="squiggle" href="/">view site</a>
      {#if data.authed}
        <form method="POST" action="/admin/logout">
          <button class="squiggle" type="submit">sign out</button>
        </form>
      {/if}
    </nav>
  </header>

  <main>
    {@render children()}
  </main>
</div>

<style>
  .admin-shell {
    --gutter: max(clamp(20px, 4vw, 32px), min(4vw, 48px));
    display: flex;
    flex-direction: column;
    min-height: 100svh;
  }

  header {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 12px;
    padding: 22px var(--gutter) 0;
    position: relative;
    z-index: 1;
  }

  .mark {
    font-weight: 600;
    font-size: 1rem;
    text-decoration: none;
    letter-spacing: -0.01em;
  }

  /* a stamp, not a link: this is where you are */
  .admin-stamp {
    --r: -2deg;
    padding: 1px 7px;
    font-size: 0.6875rem;
    color: var(--ink-soft);
    border-color: var(--sky-line);
    pointer-events: none;
  }

  nav {
    margin-left: auto;
    display: flex;
    align-items: baseline;
    gap: 18px;
    font-family: var(--mono);
    font-size: 0.8125rem;
  }

  nav form {
    display: inline;
  }

  button.squiggle {
    cursor: pointer;
  }

  main {
    flex: 1;
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 1120px;
    margin-inline: auto;
    padding: 26px var(--gutter) 80px;
    position: relative;
    z-index: 1;
  }
</style>
