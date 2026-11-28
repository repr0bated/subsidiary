<script lang="ts">
  import { modeLabel, modesFor, type ChatMode } from './modes';
  import type { Session } from '../app/session';
  import type { Receipt } from '../door/types';
  // The registry supplies credential classes and exact selectable runtime profiles.
  // A pick is one call: chat_router.SetSelection or project.select_context (requirement 4).
  // Nothing is retried: a failed pick shows its outcome and the user picks again.
  let { session = null, subsidiary = true }: { session?: Session | null; subsidiary?: boolean } = $props();
  type Provider = {
    provider_id: string;
    native_provider_id?: string | null;
    name?: string | null;
    credential?: string;
    configured: boolean;
    enabled: boolean;
  };
  type NativeProfile = { reference: string; model: string; oauth: boolean; selectable: boolean };
  type Choice = { id: string; name: string; profile: NativeProfile };
  const modes = $derived(modesFor(subsidiary));
  let current = $state('');
  let choices = $state<Choice[]>([]);
  let provider = $state('');
  let model = $state('');
  let note = $state('');
  const choice = $derived(choices.find((entry) => entry.id === provider));
  function unwrap(r: Receipt): Record<string, unknown> {
    const x = (r.result ?? {}) as Record<string, unknown>;
    return (x.result as Record<string, unknown>) ?? x;
  }
  function failed(r: Receipt): string {
    if (r.success !== false) return '';
    const error = unwrap(r).error;
    return typeof error === 'string' && error ? error : (r.outcome ?? 'refused');
  }
  $effect(() => {
    const s = session;
    if (!s) return;
    void load(s);
  });
  async function load(s: Session) {
    try {
      const [definitions, inventory, context] = await Promise.allSettled([
        s.listProviders(), s.listNativeProfiles(), s.getContext()
      ]);
      if (session !== s) return;
      const read = (result: PromiseSettledResult<Receipt>) => {
        if (result.status === 'rejected') throw result.reason;
        const error = failed(result.value);
        if (error) throw new Error(error);
        return unwrap(result.value);
      };
      if (context.status === 'fulfilled' && !failed(context.value)) {
        current = String(unwrap(context.value).mode ?? '');
      }
      const providers = (read(definitions).providers as Provider[] | undefined) ?? [];
      const profiles = (read(inventory).providers as NativeProfile[] | undefined) ?? [];
      choices = providers.flatMap((entry) => {
        if (!entry.configured || !entry.enabled || entry.credential === 'off') return [];
        const profile = profiles.find((item) =>
          item.reference === entry.native_provider_id && item.selectable &&
          item.oauth === (entry.credential === 'oauth') && item.model && item.model !== '<unset>'
        );
        return profile ? [{ id: entry.provider_id, name: entry.name ?? entry.provider_id, profile }] : [];
      });
      if (choices.length === 0) note = 'No provider has a selectable model configured.';
      read(context);
    } catch (e) {
      note = `Could not read the options: ${(e as Error).message}`;
    }
  }
  async function pickMode(m: ChatMode) {
    if (!session) return;
    try {
      const r = await session.selectContext(m);
      const bad = failed(r);
      note = bad ? `Mode not changed: ${bad}` : '';
      if (!bad) current = m;
    } catch (e) {
      note = `Mode not changed: ${(e as Error).message}`;
    }
  }
  async function pickModel() {
    if (!session || !choice || model !== choice.profile.model) return;
    try {
      const r = await session.setSelection(choice.profile.reference, model);
      const bad = failed(r);
      note = bad ? `Model not changed: ${bad}` : `Model set to ${model}.`;
    } catch (e) {
      note = `Model not changed: ${(e as Error).message}`;
    }
  }
</script>
<div class="picker">
  <fieldset class="group">
    <legend class="display">Chat mode</legend>
    {#each modes as m (m)}
      <label class="mode" class:on={m === current}>
        <input type="radio" name="mode" value={m} checked={m === current} disabled={!session} onchange={() => pickMode(m)} />
        {modeLabel(m, subsidiary)}
      </label>
    {/each}
  </fieldset>
  <fieldset class="group">
    <legend class="display">Model</legend>
    <label>Provider
      <select bind:value={provider} disabled={!session || choices.length === 0} onchange={() => (model = '')}>
        <option value="" disabled>Choose a provider</option>
        {#each choices as entry (entry.id)}<option value={entry.id}>{entry.name}</option>{/each}
      </select>
    </label>
    <label>Model
      <select bind:value={model} disabled={!choice}>
        <option value="" disabled>Choose a model</option>
        {#if choice}<option value={choice.profile.model}>{choice.profile.model}</option>{/if}
      </select>
    </label>
    <button type="button" class="set display" disabled={!session || !provider || !model} onclick={pickModel}>Set model</button>
  </fieldset>
  {#if !session}<p class="note">Not connected yet.</p>{:else if note}<p class="note" role="status">{note}</p>{/if}
</div>
<style>
  .picker { display: flex; flex-wrap: wrap; gap: 0.6rem; margin: 0.6rem; }
  .group { border: var(--outline); margin: 0; padding: 0.5rem 0.7rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem 0.8rem; background: var(--paper); }
  legend { padding: 0 0.3rem; background: var(--pop-yellow); border: 3px solid var(--ink); }
  .mode { display: inline-flex; gap: 0.3rem; align-items: center; }
  .on { font-weight: 700; }
  select { margin-left: 0.3rem; max-width: 16rem; }
  .set { border: 3px solid var(--ink); background: var(--pop-yellow); padding: 0.2rem 0.7rem; cursor: pointer; }
  .set:disabled { opacity: 0.5; cursor: not-allowed; }
  .note { flex-basis: 100%; margin: 0; font-weight: 700; }
</style>
