<script lang="ts">
  import { goto } from "$app/navigation";
  import { integrityReport } from "./health.remote.ts";
  import { browseHref } from "../admin-items.ts";
  import CopyId from "../copy-id.svelte";

  // Loaded only when asked for: it reads every document's summary.
  let requested = $state(false);
</script>

<section class="paper" id="health">
  <div class="integrity">
    <p class="mono eyebrow">data check</p>
    {#if !requested}
      <p class="note">checks that every corpse still shows all three of its sections. read-only.</p>
      <button class="stamp" onclick={() => (requested = true)}>run check</button>
    {:else}
      {@const report = await integrityReport()}
      <p class="note">
        {report.sections} sections ▪ {report.corpses} corpses ▪ checked {new Date(
          report.checkedAt,
        ).toLocaleTimeString()}
        <button class="link" onclick={() => integrityReport().refresh()}>re-run</button>
      </p>

      <h2>broken corpse panels: {report.brokenPanels.length}</h2>
      {#if report.brokenPanels.length}
        <p class="note">
          corpses whose panel points at a missing or wrong-type section. open one to hide or delete
          it.
        </p>
        <ul>
          {#each report.brokenPanels as item (item.corpseId + item.type)}
            <li>
              <CopyId
                id={item.corpseId}
                onopen={() => goto(browseHref("corpses", { id: item.corpseId }))}
              />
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
        <p class="note">
          not an error (left behind when a corpse is deleted). "make corpse" gives them a new one.
        </p>
        <ul>
          {#each report.unused as id (id)}
            <li><CopyId {id} onopen={() => goto(browseHref("sections", { id }))} /></li>
          {/each}
        </ul>
      {/if}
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
