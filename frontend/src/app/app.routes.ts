import { type Routes } from '@angular/router';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  {
    path: '',
    component: ShellComponent,
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./features/home/home.component').then((m) => m.HomeComponent),
      },
      {
        path: 'movimientos',
        loadComponent: () =>
          import('./features/transactions/transactions.component').then(
            (m) => m.TransactionsComponent,
          ),
      },
      {
        path: 'arqueo',
        loadComponent: () =>
          import('./features/reconciliation/reconciliation.component').then(
            (m) => m.ReconciliationComponent,
          ),
      },
      {
        path: 'tarjetas',
        loadComponent: () =>
          import('./features/cards/cards-placeholder.component').then(
            (m) => m.CardsPlaceholderComponent,
          ),
      },
      {
        path: 'fijos',
        loadComponent: () =>
          import('./features/fixed/fixed-placeholder.component').then(
            (m) => m.FixedPlaceholderComponent,
          ),
      },
      {
        path: 'configuracion',
        loadComponent: () =>
          import('./features/settings/settings.component').then((m) => m.SettingsComponent),
      },
      {
        path: 'mas',
        loadComponent: () =>
          import('./features/more/more.component').then((m) => m.MoreComponent),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
