<script lang="ts">
  import type { Snippet } from "svelte";
  import { page } from "$app/state";
  import { logout } from "#lib/auth/auth.remote.ts";
  import Access from "./access.svelte";
  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();

  const LINKS = [
    { href: "/admin", label: "overview", hint: "where the site is, and what is in it" },
    {
      href: "/admin/browse",
      label: "browse",
      hint: "every section and corpse: hide, delete, make corpses",
    },
    { href: "/admin/activity", label: "activity", hint: "what has been done here, and undo" },
    { href: "/admin/health", label: "data check", hint: "corpses that lost a section" },
  ];

  function current(href: string) {
    if (href === "/admin") return page.url.pathname === "/admin";
    return page.url.pathname.startsWith(href);
  }

  const here = $derived(LINKS.find((link) => current(link.href)));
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
    <div class="desk">
      <!-- the one sheet: pages inside it are sections of it, separated by space, never sheets on a sheet -->
      <div class="ledger paper">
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
          {#if here}
            <div class="title">
              <h1>{here.label}</h1>
              <p class="mono hint">{here.hint}</p>
            </div>
          {/if}
          {@render children()}
        </main>
      </div>
    </div>
  {/if}
</div>

<style>
  .admin-shell {
    --gutter: max(clamp(20px, 4vw, 32px), min(4vw, 48px));
    /*
     * One 4px scale for all admin spacing. Inside a control: xs. Between related
     * items: sm and md. Between groups in a section: lg and xl. Around a section
     * and the sheet: 2xl and 3xl. Nothing else.
     */
    --space-xs: 4px;
    --space-sm: 8px;
    --space-md: 12px;
    --space-lg: 16px;
    --space-xl: 24px;
    --space-2xl: 32px;
    --space-3xl: 48px;
    display: flex;
    flex-direction: column;
    min-height: 100svh;
  }

  header {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: var(--space-md);
    padding: var(--space-xl) var(--gutter) 0;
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
    gap: var(--space-lg);
    font-family: var(--mono);
    font-size: 0.8125rem;
  }

  form {
    display: inline;
  }

  button.squiggle {
    cursor: pointer;
  }

  /* one sheet that runs to the bottom of the screen: the sidebar is its binding, not floating words */
  .desk {
    flex: 1;
    display: flex;
    width: 100%;
    max-width: 1240px;
    margin-inline: auto;
    padding: var(--space-xl) var(--gutter) var(--space-3xl);
    position: relative;
    z-index: 1;
  }

  .ledger {
    flex: 1;
    display: grid;
    grid-template-columns: 11rem minmax(0, 1fr);
  }

  aside {
    background: color-mix(in srgb, var(--sky) 45%, var(--paper));
    padding: var(--space-xl) 0;
  }

  aside nav {
    position: sticky;
    top: var(--space-xl);
    display: flex;
    flex-direction: column;
  }

  /* whole rows, so the target is easy to hit; here is a tint and weight, not a stripe */
  aside a {
    padding: var(--space-sm) var(--space-lg);
    font-family: var(--mono);
    font-size: 0.8125rem;
    color: var(--ink-soft);
    text-decoration: none;
    transition:
      color var(--duration-fast),
      background-color var(--duration-fast);
  }

  aside a:hover {
    color: var(--ink);
    background: rgba(0, 100, 255, 0.05);
  }

  aside a[aria-current="page"] {
    color: var(--blue);
    font-weight: 600;
    background: var(--sky);
  }

  aside a:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: -4px;
  }

  .ledger main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-xl);
    padding: var(--space-xl) var(--space-2xl) var(--space-3xl);
  }

  .title h1 {
    margin: 0;
    font-size: 1.5rem;
    font-weight: 600;
    letter-spacing: -0.01em;
    line-height: 1.15;
  }

  .hint {
    margin: var(--space-xs) 0 0;
    font-size: 0.75rem;
    color: var(--ink-soft);
  }

  .login-main {
    flex: 1;
    width: 100%;
    max-width: 1120px;
    margin-inline: auto;
    padding: var(--space-xl) var(--gutter) var(--space-3xl);
  }

  @media (max-width: 800px) {
    .desk {
      padding-top: var(--space-lg);
      padding-inline: var(--space-md);
    }

    .ledger {
      grid-template-columns: 1fr;
      align-content: start;
    }

    /* the rail becomes a tab strip across the top of the sheet */
    aside {
      padding: 0;
    }

    aside nav {
      position: static;
      flex-direction: row;
      overflow-x: auto;
    }

    aside a {
      display: flex;
      align-items: center;
      min-height: 44px;
      padding: 0 var(--space-lg);
      white-space: nowrap;
    }

    .ledger main {
      padding: var(--space-lg) var(--space-lg) var(--space-2xl);
    }
  }
</style>
