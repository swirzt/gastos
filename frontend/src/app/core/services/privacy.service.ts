import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'gastos.privacy.hidden';

@Injectable({ providedIn: 'root' })
export class PrivacyService {
  readonly hidden = signal<boolean>(this.readInitial());

  toggle(): void {
    const next = !this.hidden();
    this.hidden.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }

  private readInitial(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }
}
