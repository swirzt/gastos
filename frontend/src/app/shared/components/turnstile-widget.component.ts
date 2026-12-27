import {
  afterNextRender,
  Component,
  DestroyRef,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { loadTurnstile, type TurnstileApi } from '../../core/utils/turnstile-loader';

/** Widget de Cloudflare Turnstile. Emite el token vigente, o '' cuando deja de serlo. */
@Component({
  selector: 'app-turnstile-widget',
  standalone: true,
  template: `
    <div #container></div>
    @if (failed()) {
      <div class="text-xs" style="color: var(--m3-negative-fg)">
        No se pudo completar la verificación anti-robots. Revisá tu conexión.
        <button
          type="button"
          (click)="retry()"
          class="bg-transparent border-0 underline cursor-pointer text-xs font-semibold"
          style="color: inherit"
        >
          Reintentar
        </button>
      </div>
    }
  `,
})
export class TurnstileWidgetComponent {
  readonly siteKey = input.required<string>();
  readonly tokenChange = output<string>();
  readonly failed = signal(false);

  private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');
  private api: TurnstileApi | null = null;
  private widgetId: string | null = null;
  private destroyed = false;

  constructor() {
    afterNextRender(() => void this.render());
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      if (this.widgetId !== null) this.api?.remove(this.widgetId);
    });
  }

  /** El token es de un solo uso: hay que pedir otro después de cada intento. */
  reset(): void {
    this.tokenChange.emit('');
    if (this.widgetId !== null) this.api?.reset(this.widgetId);
  }

  retry(): void {
    this.failed.set(false);
    if (this.widgetId === null) void this.render();
    else this.reset();
  }

  private async render(): Promise<void> {
    try {
      this.api = await loadTurnstile();
    } catch {
      this.failed.set(true);
      return;
    }
    if (this.destroyed) return;
    this.widgetId = this.api.render(this.container().nativeElement, {
      sitekey: this.siteKey(),
      size: 'flexible',
      callback: (token) => {
        this.failed.set(false);
        this.tokenChange.emit(token);
      },
      'expired-callback': () => this.tokenChange.emit(''),
      'error-callback': () => {
        this.failed.set(true);
        this.tokenChange.emit('');
      },
    }) ?? null;
  }
}
