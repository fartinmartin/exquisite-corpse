<script lang="ts">
  import type { Collection } from "@ecc/firestore";
  import { integrityReport, repairReferences } from "./admin.remote";
  import CopyId from "./copy-id.svelte";

  type Props = {
    onreveal: (collection: Collection, id: string) => void;
  };

  let { onreveal }: Props = $props();

  // Loaded only when asked for: it reads every document's summary.
  let requested = $state(false);
  let busy = $state(false);
  let message = $state<string | null>(null);

  async function repair() {
    busy = true;
    message = null;
    try {
      const { repaired } = await repairReferences();
      message = `repaired ${repaired} section${repaired === 1 ? "" : "s"}`;
    } catch (cause) {
      message = cause instanceof Error ? cause.message : "repair failed";
    } finally {
      busy = false;
    }
  }
</script>

<section class="paper" id="health">
  <div class="integrity">
    <p class="mono eyebrow">data check</p>
    {#if !requested}
      <p class="note">checks that corpses and sections point at each other correctly. read-only until you repair.</p>
      <button class="stamp" onclick={() => (requested = true)}>run check</button>
    {:else}
      {@const report = await integrityReport()}
      <p class="note">
        {report.sections} sections ▪ {report.corpses} corpses ▪ checked {new Date(report.checkedAt).toLocaleTimeString()}
        <button class="link" onclick={() => integrityReport().refresh()}>re-run</button>
      </p>

      <h2>section → corpse references: {report.featuredIn.length} wrong</h2>
      {#if report.featuredIn.length}
        <p class="note">sections listing corpses that are gone or don't use them (or missing ones that do). safe to fix: it only rewrites the lists.</p>
        <ul>
          {#each report.featuredIn as item (item.sectionId)}
            <li>
              <CopyId id={item.sectionId} onopen={() => onreveal("sections", item.sectionId)} />
              {#if item.extra.length}
                <!-- keyed by index: a bad list can name the same corpse twice -->
                <small>extra: {#each item.extra as id, index (index)}<CopyId {id} />{/each}</small>
              {/if}
              {#if item.missing.length}
                <small>missing: {#each item.missing as id (id)}<CopyId {id} />{/each}</small>
              {/if}
            </li>
          {/each}
        </ul>
        <button class="stamp" disabled={busy} onclick={repair}>repair references</button>
      {/if}

      <h2>broken corpse panels: {report.brokenPanels.length}</h2>
      {#if report.brokenPanels.length}
        <p class="note">corpses whose panel points at a missing or wrong-type section. open one to hide or delete it.</p>
        <ul>
          {#each report.brokenPanels as item (item.corpseId + item.type)}
            <li>
              <CopyId id={item.corpseId} onopen={() => onreveal("corpses", item.corpseId)} />
              <small>
                {item.type} →
                {#if item.sectionId}<CopyId id={item.sectionId} />{/if}
                ({item.problem})
              </small>
            </li>
          {/each}
        </ul>
      {/if}

      <h2>sections in no corpse: {report.unused.length}</h2>
      {#if report.unused.length}
        <p class="note">not an error (left behind when a corpse is deleted). "make corpse" gives them a new one.</p>
        <ul>
          {#each report.unused as id (id)}
            <li><CopyId {id} onopen={() => onreveal("sections", id)} /></li>
          {/each}
        </ul>
      {/if}

      {#if message}<p class="mono status" role="status">{message}</p>{/if}
    {/if}
  </div>
</section>

<style>
  .integrity {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px 16px;
  }

  .eyebrow {
    margin: 0;
  }

  h2 {
    margin-top: 6px;
    font-family: var(--mono);
    font-size: 0.75rem;
    font-weight: 500;
  }

  .note,
  small {
    font-family: var(--mono);
    font-size: 0.6875rem;
    line-height: 1.55;
    color: var(--ink-soft);
  }

  .status {
    margin: 0;
    color: var(--blue);
  }

  ul {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.8125rem;
    max-height: 200px;
    overflow-y: auto;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 8px;
    overflow-wrap: anywhere;
  }

  li small {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 8px;
  }

  .link {
    color: var(--blue);
    text-decoration: underline dotted;
    cursor: pointer;
  }

  .stamp {
    align-self: flex-start;
    padding: 3px 12px;
    font-size: 0.75rem;
    cursor: pointer;
  }
</style>
