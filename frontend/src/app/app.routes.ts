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
          import('./features/cards/cards.component').then((m) => m.CardsComponent),
      },
      {
        path: 'fijos',
        loadComponent: () =>
          import('./features/fixed/fixed.component').then((m) => m.FixedComponent),
      },
      {
        path: 'compartidos',
        loadComponent: () =>
          import('./features/groups/groups.component').then((m) => m.GroupsComponent),
      },
      {
        path: 'juntadas',
        redirectTo: 'compartidos',
        pathMatch: 'full',
      },
      {
        path: 'estadisticas',
        loadComponent: () =>
          import('./features/stats/stats.component').then((m) => m.StatsComponent),
      },
      {
        path: 'configuracion',
        loadComponent: () =>
          import('./features/settings/settings.component').then((m) => m.SettingsComponent),
      },
      {
        path: 'importar',
        loadComponent: () =>
          import('./features/import/import.component').then((m) => m.ImportComponent),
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
