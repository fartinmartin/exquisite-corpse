<script lang="ts">
  import { DoodleField } from "../../lib/doodle-field/index.ts";
</script>

<DoodleField
  doodleState={{ held: null, released: null, scattered: false }}
  doodles={Array.from({ length: 12 }, (_, i) => ({ id: String(i), thumb: "/ink.svg" }))}
/>
