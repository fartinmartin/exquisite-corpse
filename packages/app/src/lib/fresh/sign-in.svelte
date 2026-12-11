<script lang="ts">
  type Props = {
    /** Where to come back to after signing in. */
    returnTo: string;
    /** Called when the form is dismissed (header only). */
    oncancel?: () => void;
    autofocus?: boolean;
  };

  let { returnTo, oncancel, autofocus = false }: Props = $props();

  let field = $state<HTMLInputElement>();
  $effect(() => {
    if (autofocus) field?.focus();
  });
</script>

<!-- a plain GET form: the sign-in starts on the server and goes to the artist's own PDS -->
<form class="sign-in" method="GET" action="/login">
  <input type="hidden" name="return" value={returnTo} />
  <label>
    <span class="mono">your atproto handle</span>
    <input
      name="handle"
      bind:this={field}
      placeholder="you.bsky.social"
      autocomplete="username"
      autocapitalize="off"
      spellcheck="false"
      required
    />
  </label>
  <button class="stamp" type="submit">sign in</button>
  {#if oncancel}<button class="squiggle mono" type="button" onclick={oncancel}>never mind</button>{/if}
</form>

<style>
  .sign-in {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 10px 14px;
  }

  label {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  input[name="handle"] {
    min-width: 14ch;
    padding: 4px 0;
    font: inherit;
    font-size: 0.9375rem;
    background: none;
    border-bottom: 1.5px dashed var(--sky-line);
    transition: border-color 150ms;
  }

  input[name="handle"]:focus {
    outline: none;
    border-color: var(--blue);
  }

  input[name="handle"]::placeholder {
    color: var(--ink-soft);
  }
</style>
