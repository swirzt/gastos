import { computed, effect, Injectable, signal } from '@angular/core';
import type { ThemeMode } from '../models/finance.models';

const STORAGE_KEY = 'gastos.theme.mode';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly mode = signal<ThemeMode>(this.readInitial());
  private readonly systemPrefersDark = signal<boolean>(this.detectSystemDark());

  readonly isDark = computed(() => {
    const m = this.mode();
    return m === 'dark' || (m === 'system' && this.systemPrefersDark());
  });

  constructor() {
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', (e) => this.systemPrefersDark.set(e.matches));
    }

    effect(() => {
      const dark = this.isDark();
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', dark);
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
          meta.setAttribute('content', dark ? '#141821' : '#F6F7FA');
        }
      }
    });
  }

  setMode(mode: ThemeMode): void {
    this.mode.set(mode);
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  }

  toggleLightDark(): void {
    this.setMode(this.isDark() ? 'light' : 'dark');
  }

  private readInitial(): ThemeMode {
    try {
      const val = localStorage.getItem(STORAGE_KEY);
      if (val === 'light' || val === 'dark' || val === 'system') return val;
    } catch {
      // ignore
    }
    return 'light';
  }

  private detectSystemDark(): boolean {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
}
