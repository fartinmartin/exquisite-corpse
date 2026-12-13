<script lang="ts">
  import { CorpseSheet } from "../../lib/corpse-sheet/index.ts";
</script>

<CorpseSheet tilt={1}
  >{#snippet front()}<div class="paper" style="aspect-ratio:1">
      turn over
    </div>{/snippet}{#snippet back()}credits{/snippet}</CorpseSheet
>
