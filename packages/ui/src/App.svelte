<script lang="ts">
  import {
    LOCALES,
    detectLocale,
    isLocale,
    readStoredLocale,
    storeLocale,
    translate,
    type Locale,
    type MessageKey,
  } from './i18n';

  const version = __APP_VERSION__;
  const languageNames: Record<Locale, string> = { it: 'Italiano', en: 'English' };

  let locale = $state<Locale>(detectLocale(readStoredLocale(), navigator.languages));

  const t = (key: MessageKey, params?: Record<string, string>) => translate(locale, key, params);

  $effect(() => {
    document.documentElement.lang = locale;
  });

  function onLanguageChange(event: Event & { currentTarget: HTMLSelectElement }) {
    const value = event.currentTarget.value;
    if (isLocale(value)) {
      locale = value;
      storeLocale(value);
    }
  }
</script>

<main>
  <header>
    <h1>{t('app.title')}</h1>
    <label>
      <span>{t('language.label')}</span>
      <select onchange={onLanguageChange}>
        {#each LOCALES as code (code)}
          <option value={code} selected={code === locale}>{languageNames[code]}</option>
        {/each}
      </select>
    </label>
  </header>

  <section>
    <p class="tagline">{t('app.tagline')}</p>
    <p class="status">{t('app.status')}</p>
  </section>

  <footer>
    <span>{t('footer.version', { version })}</span>
    <span>{t('footer.license')}</span>
  </footer>
</main>

<style>
  :global(:root) {
    color-scheme: light dark;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  }

  :global(body) {
    margin: 0;
  }

  main {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    min-height: 100vh;
    max-width: 60rem;
    margin: 0 auto;
    padding: 1.5rem;
  }

  header,
  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  h1 {
    margin: 0;
    font-size: 1.5rem;
  }

  label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  section {
    flex: 1;
    padding: 3rem 0;
  }

  .tagline {
    font-size: 1.25rem;
  }

  footer {
    font-size: 0.875rem;
    opacity: 0.75;
  }
</style>
