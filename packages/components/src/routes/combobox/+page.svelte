<script lang="ts">
  import { Combobox } from "../../lib/combobox/index.ts";
</script>

<Combobox
  input={{ placeholder: "type a handle", "aria-label": "handle" }}
  normalizeQuery={(value) => value || null}
  cached={() => undefined}
  search={async (query) =>
    ["ada.test", "ali.test"]
      .filter((handle) => handle.startsWith(query))
      .map((handle) => ({ did: handle, handle }))}
/>
