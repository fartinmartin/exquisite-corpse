<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";
  type Props = HTMLButtonAttributes & { variant?: "stamp" | "squiggle" };
  let { variant = "stamp", type = "button", class: classes, children, ...attrs }: Props = $props();
</script>

<button {...attrs} {type} class={[variant, classes]}>{@render children?.()}</button>
