<script lang="ts">
  import type { Snippet } from "svelte";
  import { page } from "$app/state";
  import { logout } from "#lib/auth/auth.remote.ts";
  import Access from "./access.svelte";
  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();

  const LINKS = [
    { href: "/admin", label: "overview" },
    { href: "/admin/browse", label: "browse" },
    { href: "/admin/activity", label: "activity" },
    { href: "/admin/health", label: "data check" },
  ];

  function current(href: string) {
    if (href === "/admin") return page.url.pathname === "/admin";
    return page.url.pathname.startsWith(href);
  }
</script>

<div class="admin-shell">
  <header>
    <a class="mark" href="/">exquisite corpse club</a>
    <span class="stamp admin-stamp">admin</span>
    <nav class="top" aria-label="site">
      <a class="squiggle" href="/">view site</a>
      {#if data.authed}
        <form {...logout}>
          <input {...logout.fields.return.as("hidden", "/")} />
          <button class="squiggle" type="submit">sign out</button>
        </form>
      {/if}
    </nav>
  </header>

  {#if !data.authed}
    <main class="login-main">
      <Access signedInAs={data.signedInAs} />
    </main>
  {:else}
    <div class="body">
      <aside>
        <nav aria-label="admin">
          {#each LINKS as link (link.href)}
            <a href={link.href} aria-current={current(link.href) ? "page" : undefined}
              >{link.label}</a
            >
          {/each}
        </nav>
      </aside>

      <main>
        {@render children()}
      </main>
    </div>
  {/if}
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

  .top {
    margin-left: auto;
    display: flex;
    align-items: baseline;
    gap: 18px;
    font-family: var(--mono);
    font-size: 0.8125rem;
  }

  form {
    display: inline;
  }

  button.squiggle {
    cursor: pointer;
  }

  .body {
    flex: 1;
    display: grid;
    grid-template-columns: 160px minmax(0, 1fr);
    align-content: start;
    gap: 28px;
    width: 100%;
    max-width: 1240px;
    margin-inline: auto;
    padding: 26px var(--gutter) 80px;
    position: relative;
    z-index: 1;
  }

  aside {
    position: sticky;
    top: 20px;
    align-self: start;
  }

  aside nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  /* navigation is a rail, not a filter chip: a rule, not an underline */
  aside a {
    padding: 5px 0 5px 10px;
    font-family: var(--mono);
    font-size: 0.8125rem;
    color: var(--ink-soft);
    text-decoration: none;
    border-left: 1.5px solid transparent;
    transition:
      color var(--duration-fast),
      border-color var(--duration-fast);
  }

  aside a:hover {
    color: var(--ink);
  }

  aside a[aria-current="page"] {
    color: var(--blue);
    border-color: var(--blue);
  }

  aside a:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 2px;
  }

  main {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .login-main {
    flex: 1;
    width: 100%;
    max-width: 1120px;
    margin-inline: auto;
    padding: 26px var(--gutter) 80px;
  }

  @media (max-width: 800px) {
    .body {
      grid-template-columns: 1fr;
      gap: 12px;
      padding-top: 16px;
    }

    aside {
      position: static;
    }

    aside nav {
      flex-direction: row;
      gap: 16px;
      overflow-x: auto;
      padding-bottom: 2px;
    }

    aside a {
      padding: 4px 1px;
      border-left: 0;
      border-bottom: 1.5px solid transparent;
      white-space: nowrap;
    }

    aside a[aria-current="page"] {
      border-color: var(--blue);
    }
  }
</style>
