import { Component, computed, inject } from '@angular/core';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';
import { FinanceStoreService } from '../core/services/finance-store.service';
import { PrivacyService } from '../core/services/privacy.service';
import { SyncService } from '../core/services/sync.service';
import { ThemeService } from '../core/services/theme.service';
import { APP_BUILD_INFO, formatBuildLabel } from '../core/version';
import { AppIconComponent } from '../shared/components/app-icon.component';
import { TransactionFormSheetComponent } from '../shared/components/transaction-form-sheet.component';

interface NavItem {
  label: string;
  shortLabel: string;
  route: string;
  icon: string;
  mobileOnly?: boolean;
  desktopOnly?: boolean;
}

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, AppIconComponent],
  template: `
    <div class="min-h-dvh flex flex-col md:flex-row" style="background: var(--m3-bg); color: var(--m3-on-surface)">
      <!-- Desktop Navigation Rail -->
      <aside
        class="hidden md:flex md:flex-col md:w-64 md:shrink-0 md:sticky md:top-0 md:h-dvh p-4 justify-between"
        style="background: var(--m3-surface); border-right: 1px solid var(--m3-outline)"
      >
        <div>
          <div class="flex items-center gap-3 px-2 py-2 mb-6">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-2xl font-bold text-white"
              style="background: var(--m3-primary)"
            >
              <app-icon name="cash" [size]="20" />
            </div>
            <div>
              <div class="text-base font-bold leading-tight">Gastos</div>
              <div class="text-xs" style="color: var(--m3-on-surface-var)">Local-first · ARS / USD</div>
            </div>
          </div>

          <button
            type="button"
            (click)="openQuickAdd()"
            class="mb-5 flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold border-0 cursor-pointer transition hover:opacity-95"
            style="background: var(--m3-primary); color: var(--m3-primary-fg)"
          >
            <app-icon name="plus" [size]="18" />
            Nuevo movimiento
          </button>

          <nav class="space-y-1">
            @for (item of desktopNavItems; track item.route) {
              <a
                [routerLink]="item.route"
                routerLinkActive="nav-active"
                [routerLinkActiveOptions]="{ exact: item.route === '/' }"
                class="flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-semibold no-underline transition"
                style="color: var(--m3-on-surface-var)"
              >
                <app-icon [name]="item.icon" [size]="19" />
                <span>{{ item.label }}</span>
              </a>
            }
          </nav>
        </div>

        <div class="space-y-2 pt-4" style="border-top: 1px solid var(--m3-outline)">
          <div class="flex items-center justify-between px-2">
            <button
              type="button"
              (click)="onSyncPillClick()"
              class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold border-0 cursor-pointer"
              [style.background]="syncPillBg()"
              [style.color]="syncPillFg()"
              [title]="sync.isAuthenticated() ? 'Sincronizar ahora' : 'Configurar servidor de respaldo'"
            >
              <span class="h-1.5 w-1.5 rounded-full" [style.background]="syncPillFg()"></span>
              {{ sync.statusBadge().label }}
            </button>
            <div class="flex items-center gap-1">
              <button
                type="button"
                (click)="privacy.toggle()"
                class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
                [title]="privacy.hidden() ? 'Mostrar montos' : 'Ocultar montos'"
              >
                <app-icon [name]="privacy.hidden() ? 'eye-off' : 'eye'" [size]="17" />
              </button>
              <button
                type="button"
                (click)="theme.toggleLightDark()"
                class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
                title="Cambiar tema claro / oscuro"
              >
                <app-icon [name]="theme.isDark() ? 'sun' : 'moon'" [size]="17" />
              </button>
            </div>
          </div>
          <a
            routerLink="/configuracion"
            [queryParams]="{ tab: 'general' }"
            class="block px-2 text-[11px] font-medium no-underline hover:underline tabular-nums"
            style="color: var(--m3-on-surface-var)"
          >
            Versión {{ appVersionLabel }}
          </a>
        </div>
      </aside>

      <!-- Main Column -->
      <div class="flex-1 flex flex-col min-w-0">
        <!-- Mobile Top Bar -->
        <header
          class="sticky top-0 z-20 flex items-center justify-between px-4 py-3 md:hidden"
          style="background: var(--m3-bg)"
        >
          <div>
            <h1 class="text-xl font-bold tracking-tight leading-tight">{{ pageTitle() }}</h1>
            <div class="text-xs" style="color: var(--m3-on-surface-var)">{{ currentMonthLabel }}</div>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              (click)="onSyncPillClick()"
              class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold border-0 cursor-pointer"
              [style.background]="syncPillBg()"
              [style.color]="syncPillFg()"
            >
              <span class="h-1.5 w-1.5 rounded-full" [style.background]="syncPillFg()"></span>
              {{ sync.isAuthenticated() ? (store.pendingSyncCount() > 0 ? store.pendingSyncCount() : 'Sync') : 'Local' }}
            </button>
            <button
              type="button"
              (click)="theme.toggleLightDark()"
              class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-surface); color: var(--m3-on-surface)"
              aria-label="Cambiar tema"
            >
              <app-icon [name]="theme.isDark() ? 'sun' : 'moon'" [size]="18" />
            </button>
            <button
              type="button"
              (click)="privacy.toggle()"
              class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-surface); color: var(--m3-on-surface)"
              [attr.aria-label]="privacy.hidden() ? 'Mostrar montos' : 'Ocultar montos'"
            >
              <app-icon [name]="privacy.hidden() ? 'eye-off' : 'eye'" [size]="18" />
            </button>
          </div>
        </header>

        <!-- Content Area -->
        <main class="flex-1 w-full max-w-4xl mx-auto px-4 pb-28 pt-1 md:px-8 md:py-6">
          <router-outlet />
        </main>
      </div>

      <!-- Mobile Floating Action Button (+) -->
      <button
        type="button"
        (click)="openQuickAdd()"
        class="fixed right-4 bottom-20 z-30 flex h-14 w-14 items-center justify-center rounded-2xl border-0 shadow-lg cursor-pointer md:hidden active:scale-95 transition"
        style="background: var(--m3-primary); color: var(--m3-primary-fg)"
        aria-label="Nuevo movimiento"
      >
        <app-icon name="plus" [size]="26" />
      </button>

      <!-- Mobile Bottom Navigation Bar (Material 3) -->
      <nav
        class="fixed bottom-0 left-0 right-0 z-20 grid grid-cols-5 h-16 px-1 pt-1.5 pb-2 md:hidden"
        style="background: var(--m3-surface); border-top: 1px solid var(--m3-outline)"
        aria-label="Navegación principal"
      >
        @for (item of mobileNavItems; track item.route) {
          <a
            [routerLink]="item.route"
            routerLinkActive="mobile-nav-active"
            [routerLinkActiveOptions]="{ exact: item.route === '/' }"
            class="flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold no-underline"
            style="color: var(--m3-on-surface-var)"
          >
            <span class="nav-pill flex h-7 w-12 items-center justify-center rounded-full transition">
              <app-icon [name]="item.icon" [size]="19" />
            </span>
            <span>{{ item.shortLabel }}</span>
          </a>
        }
      </nav>
    </div>
  `,
  styles: `
    .nav-active {
      background: var(--m3-primary-container) !important;
      color: var(--m3-on-primary-container) !important;
    }
    .mobile-nav-active {
      color: var(--m3-on-primary-container) !important;
    }
    .mobile-nav-active .nav-pill {
      background: var(--m3-primary-container);
      color: var(--m3-on-primary-container);
    }
  `,
})
export class ShellComponent {
  readonly store = inject(FinanceStoreService);
  readonly privacy = inject(PrivacyService);
  readonly theme = inject(ThemeService);
  readonly sync = inject(SyncService);
  readonly appVersionLabel = formatBuildLabel(APP_BUILD_INFO);
  private readonly bottomSheet = inject(MatBottomSheet);
  private readonly router = inject(Router);

  readonly mobileNavItems: NavItem[] = [
    { label: 'Inicio', shortLabel: 'Inicio', route: '/', icon: 'home' },
    { label: 'Movimientos', shortLabel: 'Movim.', route: '/movimientos', icon: 'list' },
    { label: 'Tarjetas', shortLabel: 'Tarjetas', route: '/tarjetas', icon: 'card' },
    { label: 'Fijos', shortLabel: 'Fijos', route: '/fijos', icon: 'calendar' },
    { label: 'Más', shortLabel: 'Más', route: '/mas', icon: 'grid' },
  ];

  readonly desktopNavItems: NavItem[] = [
    { label: 'Inicio', shortLabel: 'Inicio', route: '/', icon: 'home' },
    { label: 'Movimientos', shortLabel: 'Movim.', route: '/movimientos', icon: 'list' },
    { label: 'Arqueo & FCI', shortLabel: 'Arqueo', route: '/arqueo', icon: 'scale' },
    { label: 'Tarjetas', shortLabel: 'Tarjetas', route: '/tarjetas', icon: 'card' },
    { label: 'Fijos Mensuales', shortLabel: 'Fijos', route: '/fijos', icon: 'calendar' },
    { label: 'Compartidos', shortLabel: 'Compart.', route: '/compartidos', icon: 'users' },
    { label: 'Estadísticas', shortLabel: 'Estad.', route: '/estadisticas', icon: 'chart' },
    { label: 'Configuración', shortLabel: 'Config.', route: '/configuracion', icon: 'settings' },
  ];

  readonly currentMonthLabel = (() => {
    const raw = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(new Date());
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  })();

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: '/' },
  );

  readonly pageTitle = computed(() => {
    const url = this.currentUrl();
    if (url.startsWith('/movimientos')) return 'Movimientos';
    if (url.startsWith('/arqueo')) return 'Arqueo & FCI';
    if (url.startsWith('/tarjetas')) return 'Tarjetas';
    if (url.startsWith('/fijos')) return 'Fijos Mensuales';
    if (url.startsWith('/compartidos') || url.startsWith('/juntadas')) return 'Compartidos';
    if (url.startsWith('/estadisticas')) return 'Estadísticas';
    if (url.startsWith('/importar')) return 'Importar Excel';
    if (url.startsWith('/configuracion')) return 'Configuración';
    if (url.startsWith('/mas')) return 'Más';
    return 'Inicio';
  });

  syncPillBg(): string {
    const tone = this.sync.statusBadge().tone;
    if (tone === 'warn') return 'var(--m3-amber-bg)';
    if (tone === 'info') return 'var(--m3-digital-bg)';
    return 'var(--m3-positive-bg)';
  }

  syncPillFg(): string {
    const tone = this.sync.statusBadge().tone;
    if (tone === 'warn') return 'var(--m3-amber-fg)';
    if (tone === 'info') return 'var(--m3-digital-fg)';
    return 'var(--m3-positive-fg)';
  }

  onSyncPillClick(): void {
    if (this.sync.isAuthenticated()) {
      void this.sync.syncNow().catch(() => {});
    } else {
      void this.router.navigateByUrl('/configuracion');
    }
  }

  openQuickAdd(): void {
    this.bottomSheet.open(TransactionFormSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
    });
  }
}
