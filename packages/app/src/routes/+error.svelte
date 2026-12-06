<script lang="ts">
  import { page } from "$app/state";
  import Seo from "#lib/components/seo.svelte";

  const notFound = $derived(page.status === 404);
</script>

<Seo title={notFound ? "not found" : "error"} noindex />

<div class="middle">
  <div class="paper error">
    <p class="mono">oop,</p>
    <p>{notFound ? "this page does not exist!" : "an error occurred!"}</p>
    <p>best head back <a class="squiggle" href="/">home</a></p>
  </div>
</div>

<style>
  .error {
    width: min(100%, 420px);
    padding: 22px 26px;
    text-align: center;
  }

  .error p {
    margin: 0;
  }

  .error p + p {
    margin-top: 8px;
  }
</style>
