import {
  type ApplicationConfig,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  inject,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { FinanceStoreService } from './core/services/finance-store.service';
import { NumberFormatService } from './core/services/number-format.service';
import { SyncService } from './core/services/sync.service';
import { ThemeService } from './core/services/theme.service';
import { loadAnalytics } from './core/utils/analytics';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideAppInitializer(async () => {
      inject(ThemeService);
      inject(NumberFormatService);
      const store = inject(FinanceStoreService);
      const sync = inject(SyncService);
      await store.init();
      sync.triggerBackgroundSync(0);
      void loadAnalytics();
    }),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
