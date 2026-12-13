<script lang="ts">
  import { Swap } from "../../lib/swap/index.ts";
  let active = $state(0);
</script>

<button class="stamp" onclick={() => (active = 1 - active)}
  ><Swap labels={["save", "saved"]} {active} /></button
>
