<script lang="ts" module>
  import { createSuggestionCache } from "#lib/typeahead.ts";

  // One cache for the browser session, shared by every instance.
  const cache = createSuggestionCache();
</script>

<script lang="ts">
  import { Combobox } from "@ecc/components/combobox";
  import { normalizeQuery, searchActors } from "#lib/typeahead.ts";
  import type { HTMLInputAttributes } from "svelte/elements";
  let { input, field = $bindable() }: { input: HTMLInputAttributes; field?: HTMLInputElement } =
    $props();
</script>

<Combobox
  bind:field
  {input}
  {normalizeQuery}
  cached={(query) => cache.get(query)}
  search={(query, signal) => searchActors(query, { signal, cache })}
/>
