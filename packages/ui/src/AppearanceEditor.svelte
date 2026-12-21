<script lang="ts">
  /**
   * The look of the pedal that is being drawn: the color of the case, the knobs, what is behind them,
   * the footswitch and the name printed on it. A change is handed to the owner as the new look
   * (nothing when no choice is left).
   */
  import { withLook } from './appearance';
  import { BACKPLATES, FOOTSWITCH_STYLES, KNOB_STYLES } from './core';
  import type { PedalAppearance } from './core';
  import { translate, type Locale, type MessageKey } from './i18n';

  interface Props {
    locale: Locale;
    appearance: PedalAppearance | undefined;
    /** Name of the circuit, shown as the placeholder of the printed name. */
    circuitName: string;
    onchange: (next: PedalAppearance | undefined) => void;
  }
  let { locale, appearance, circuitName, onchange }: Props = $props();
  const t = (key: string) => translate(locale, key as MessageKey);

  const change = (field: Parameters<typeof withLook>[1]) => onchange(withLook(appearance, field));

  /** The value of a select, with the empty one meaning "the skin's own". */
  const pick = (event: Event & { currentTarget: HTMLSelectElement }) =>
    event.currentTarget.value === '' ? undefined : event.currentTarget.value;
</script>

<fieldset class="look">
  <legend>{t('look.title')}</legend>

  <label>
    {t('look.caseColor')}
    <span class="color">
      <input
        type="color"
        value={appearance?.caseColor ?? '#2b3138'}
        oninput={(e) => change({ caseColor: e.currentTarget.value })}
      />
      <button
        type="button"
        disabled={appearance?.caseColor === undefined}
        onclick={() => change({ caseColor: undefined })}>{t('look.default')}</button
      >
    </span>
  </label>

  <label>
    {t('look.knobs')}
    <select
      value={appearance?.knobStyle ?? ''}
      onchange={(e) => change({ knobStyle: pick(e) as PedalAppearance['knobStyle'] })}
    >
      <option value="">{t('look.default')}</option>
      {#each KNOB_STYLES as style (style)}
        <option value={style}>{t(`look.knobs.${style}`)}</option>
      {/each}
    </select>
  </label>

  <label>
    {t('look.backplate')}
    <select
      value={appearance?.backplate ?? ''}
      onchange={(e) => change({ backplate: pick(e) as PedalAppearance['backplate'] })}
    >
      <option value="">{t('look.default')}</option>
      {#each BACKPLATES as plate (plate)}
        <option value={plate}>{t(`look.backplate.${plate}`)}</option>
      {/each}
    </select>
  </label>

  <label>
    {t('look.footswitch')}
    <select
      value={appearance?.footswitch ?? ''}
      onchange={(e) => change({ footswitch: pick(e) as PedalAppearance['footswitch'] })}
    >
      <option value="">{t('look.default')}</option>
      {#each FOOTSWITCH_STYLES as style (style)}
        <option value={style}>{t(`look.footswitch.${style}`)}</option>
      {/each}
    </select>
  </label>

  <label>
    {t('look.label')}
    <input
      type="text"
      maxlength="32"
      placeholder={circuitName}
      value={appearance?.label ?? ''}
      onchange={(e) => change({ label: e.currentTarget.value })}
    />
  </label>

  <button type="button" disabled={appearance === undefined} onclick={() => onchange(undefined)}
    >{t('look.reset')}</button
  >
</fieldset>

<style>
  .look {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    border: 1px solid var(--border, currentColor);
    border-radius: 4px;
    margin: 0.5rem 0;
  }

  .look label {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .color {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
</style>
