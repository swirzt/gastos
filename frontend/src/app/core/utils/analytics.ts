const BEACON_URL = 'https://static.cloudflareinsights.com/beacon.min.js';

/**
 * Carga Cloudflare Web Analytics solo si el servidor que hospeda la app tiene un token.
 * Usa siempre el mismo origen (no la URL de sync elegida por el usuario).
 */
export async function loadAnalytics(): Promise<void> {
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (!res.ok) return;
    const { cloudflareAnalyticsToken: token } = (await res.json()) as {
      cloudflareAnalyticsToken?: string | null;
    };
    if (!token) return;

    const script = document.createElement('script');
    script.type = 'module';
    script.src = BEACON_URL;
    script.dataset['cfBeacon'] = JSON.stringify({ token });
    document.body.appendChild(script);
  } catch {
    // Offline o sin API: la app funciona igual, sin analytics.
  }
}
