<script lang="ts">
  import Seo from "#lib/seo.svelte";
  import type { ActionData } from "./$types";

  let { form }: { form: ActionData } = $props();
  let password = $state("");
  let field = $state<HTMLInputElement>();

  // A one-field page: put the cursor in it, without the a11y lint's autofocus.
  $effect(() => field?.focus());
</script>

<Seo title="admin" noindex />

<div class="middle">
  <form class="paper login" method="POST">
    <p class="mono eyebrow">the club's own door</p>
    <h1>who's there?</h1>

    <label class="field">
      <span class="mono">password</span>
      <input
        name="password"
        type="password"
        placeholder="the word"
        bind:value={password}
        autocomplete="current-password"
        class:bad={form?.error}
        bind:this={field}
      />
    </label>

    {#if form?.error}
      <p class="error mono" role="alert">{form.error}</p>
    {/if}

    <button class="stamp go" type="submit">log in</button>
  </form>
</div>

<style>
  .middle {
    display: flex;
    justify-content: center;
  }

  .login {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    width: min(100%, 420px);
    padding: 22px 26px 26px;
  }

  .eyebrow {
    margin: 0;
  }

  h1 {
    font-size: 1.5rem;
    font-weight: 600;
    letter-spacing: -0.01em;
    margin: -4px 0 4px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 3px;
    width: 100%;
  }

  input {
    width: 100%;
    padding: 6px 0;
    font: inherit;
    font-size: 1.0625rem;
    background: none;
    border-bottom: 1.5px dashed var(--sky-line);
    transition: border-color 150ms;
  }

  input:focus {
    outline: none;
    border-color: var(--blue);
  }

  input::placeholder {
    color: var(--ink-soft);
  }

  input.bad {
    border-color: var(--red);
  }

  .error {
    color: var(--red);
    margin: 0;
  }

  .go {
    margin-top: 6px;
    padding: 4px 16px;
    font-size: 0.875rem;
  }
</style>
