<script lang="ts">
  import "../lib/css/index.css";
  let { children } = $props();
</script>

<svelte:head>
  <title>ECC components</title>
  <link
    rel="stylesheet"
    href="https://fonts.googleapis.com/css2?family=Recursive:CASL,MONO,wght@0..1,0..1,300..1000&display=swap"
  />
</svelte:head>
<main class="site">
  <a class="mono" href="/">ecc components</a>
  {@render children()}
</main>

<style>
  main {
    --gutter: 24px;
    padding: var(--gutter);
    display: flex;
    flex-direction: column;
    gap: 32px;
    align-items: flex-start;
  }
</style>
