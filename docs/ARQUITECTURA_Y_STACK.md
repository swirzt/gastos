# Arquitectura y Stack Tecnológico — Gastos

> **Entorno detectado en el servidor:** `.NET 10.0.404 (LTS)` · `Node v26.13.1` · `Docker 29.10`  
> **Documento funcional de referencia:** [PLAN_FUNCIONALIDADES.md](./PLAN_FUNCIONALIDADES.md)

---

## 1. Decisiones de Stack Recomendadas

### Backend: **.NET 10 (ASP.NET Core Web API "pelado") + EF Core + PostgreSQL**
**Recomendación: ir por .NET 10 pelado (sin ABP Framework).**

| Criterio | .NET 10 pelado (Recomendado) | ABP Framework |
|---|---|---|
| **Adecuación a Local-First + Sync** | Total: diseñamos una API de sincronización incremental (`push/pull`) + auth limpia sin pelear contra convenciones CRUD online-first. | Pensado para apps SaaS online-first con CRUD tradicional, OpenIddict y módulos empresariales. |
| **Auditabilidad del código** | 100% explícito y directo: ves cada endpoint, cada query de EF Core y cada regla sin capas ocultas ni proxies mágicos. | Mucha infraestructura generada y convenciones implícitas difíciles de seguir para un proyecto acotado. |
| **Consumo en tu servidor Docker** | Muy liviano (~60–100 MB RAM en producción, arranque en < 1 segundo). | Más pesado en memoria, contenedores auxiliares y tiempo de build. |
| **Multi-usuario futuro** | Con **ASP.NET Core Identity + JWT / Refresh Tokens** y un global query filter por `UserId` en EF Core ya queda listo sin sobre-ingeniería. | Incluye multi-tenancy completo, excesivo para esta app. |

**Paquetes clave en Backend:**
- **ASP.NET Core 10** (Minimal APIs o Controllers clásicos — *Controllers clásicos recomendados si estás acostumbrado a ABP porque son súper familiares y ordenados*).
- **Entity Framework Core 10 + `Npgsql.EntityFrameworkCore.PostgreSQL`** (con migraciones automáticas/controladas y `HasQueryFilter` por `UserId` y `DeletedAt == null`).
- **ASP.NET Core Identity + JWT Bearer** (auth segura, lista para multi-usuario).
- **FluentValidation** para validación de DTOs.
- **OpenAPI + Scalar** (documentación interactiva moderna para probar endpoints).
- **ClosedXML / ExcelDataReader** (en Fase 4, para el importador de `Registro Gastos Mensuales.xlsx` y `Deudas Tarjeta.xlsx`).

---

### Frontend: **Angular (Standalone + Signals + PWA) + Angular Material 3 + Tailwind CSS**
**Recomendación: Angular Material 3 (M3) + Tailwind CSS, SIN Ionic.**

| Criterio | Angular Material 3 + Tailwind (Recomendado) | Ionic + Angular |
|---|---|---|
| **Estética Material Design pastel/tonal** | **Material Design 3 (M3)** nació exactamente con esa línea: tarjetas muy redondeadas, superficies planas tonales en colores pasteles y acentos sobrios sin neones. | Usa estética híbrida iOS / Material clásico (M2) y Shadow DOM difícil de customizar a M3 puro. |
| **Experiencia Mobile-First + Desktop** | Patrón oficial M3 responsive: **Bottom Navigation Bar + FAB + Bottom Sheets** en móvil, y **Navigation Rail + grillas amplias** (Fijos 12m, Proyección cuotas) en desktop. | Se siente pensado solo para móvil; las tablas/grillas grandes de desktop suelen quedar incómodas. |
| **Complejidad y auditabilidad** | Angular estándar limpio (Standalone Components, Signals, Reactive Forms), sin capas extra ni lock-in. | Agrega su propio router, lifecycle (`ionViewWillEnter`) y Web Components con Shadow DOM. |
| **Futuro app nativa (por si acaso)** | Si algún día querés compilar APK/iOS, Angular + M3 también funciona directo con Capacitor. | Pensado principalmente para cuando sí o sí vas a compilar nativo desde el día 1. |

**Paquetes clave en Frontend:**
- **Angular (última versión estable)** con Standalone Components, Signals y `@angular/pwa` (Service Worker + Web App Manifest instalable).
- **Angular Material (M3)** para componentes base (`MatCard`, `MatBottomSheet`, `MatDialog`, `MatTabs`, `MatChips`, `MatDatepicker`, `MatSnackBar`, `MatFormField`, `MatSlideToggle`).
- **Tailwind CSS v4** para layout rápido, espaciado, grids responsive y utilidades limpias sin pelear con CSS.
- **Dexie.js** para la base de datos local **IndexedDB** (offline-first instantáneo + `liveQuery` conectado a Signals).
- **Chart.js / ng2-charts** (o **Apache ECharts**) para los gráficos de Fase 3 (categorías bruto/neto, evolución mensual, inflación de fijos).

---

## 2. Sistema de Diseño Visual (Material Design 3 — Pastel & Sobrio)

### Reglas de estilo
- **Formas:** tarjetas con bordes bien redondeados (`16px`–`24px`), botones pill (`9999px`) y chips suaves.
- **Superficies planas:** sin sombras pesadas ni gradientes recargados; jerarquía lograda con **tonos de superficie** (`surface`, `surface-container-low`, `surface-container`).
- **Paleta pastel + acentos sobrios (cero colores chillones / neón):**
  - **Fondo base:** blanco cálido / gris piedra muy suave (`#F7F8FA`).
  - **Tarjetas:** blanco puro (`#FFFFFF`) o contenedores pastel suaves:
    - **Efectivo:** verde salvia pastel (`#E6F4EA` fondo / `#1E6B45` texto e ícono).
    - **Digital Pesos:** azul lavanda / pizarra pastel (`#E8EFFD` fondo / `#2B4C8C` texto e ícono).
    - **USD:** teal/menta desaturado pastel (`#E3F3F1` fondo / `#1B665E` texto e ícono).
  - **Acciones y estados importantes (llamativos pero elegantes):**
    - **Acción primaria / FAB `+`:** Índigo profundo (`#3F51B5` / `#4355B9`).
    - **Positivo / Pagado / FCI a favor:** Esmeralda sobrio (`#2E7D5B`).
    - **Negativo / Deuda / Alerta:** Terracota / Coral apagado (`#C64B4B`).
    - **Aviso / Próximo vencimiento:** Ámbar tostado (`#B87422`, jamás amarillo patito).
    - **Tarjetas de crédito:** colores asignables en gama pastel-media (ej. Terracota suave para BBVA, Azul acero o Ámbar suave para MP).

### Pantalla de Inicio (Home) y Navegación
```text
┌────────────────────────────────────┐
│  Gastos              [👁️]  [↻ Sync]│  ← Ojito oculta/muestra todos los montos
├────────────────────────────────────┤
│  ┌──────────────────────────────┐  │
│  │ 💵 Efectivo                  │  │  ← Verde salvia pastel, lectura directa
│  │    $ 42.500                  │  │
│  └──────────────────────────────┘  │
│  ┌──────────────────────────────┐  │
│  │ 💳 Digital Pesos   [Arqueo →]│  │  ← Azul pizarra pastel
│  │    $ 1.592.240,21            │  │
│  │    Libre sin tarjetas: $...  │  │  ← Descuenta resúmenes pendientes
│  └──────────────────────────────┘  │
│  ┌──────────────────────────────┐  │
│  │ 🇺🇸 USD (Digital)             │  │  ← Menta suave (nunca físico)
│  │    US$ 120,00                │  │
│  │    Pendiente TC: US$ 46 (~$…)│  │  ← Actualizado con dólar API 1h
│  └──────────────────────────────┘  │
│                                    │
│  Próximos vencimientos / Resumen   │
│  Últimos movimientos...            │
│                               [+]  │  ← FAB: Nuevo movimiento (< 5s)
├────────────────────────────────────┤
│ Inicio | Movim. | Tarj. | Fijos | +│  ← Bottom Bar (móvil) / Rail (desktop)
└────────────────────────────────────┘
```

- **Barra de navegación (5 ítems claros):**
  1. **Inicio** — Dinero actual (ojito) + resumen rápido.
  2. **Movimientos** — Libro mensual ARS/USD, filtros, búsqueda.
  3. **Tarjetas** — Resúmenes del mes, cuotas, proyección futura y dólar 1h.
  4. **Fijos** — Checklist mensual (móvil) / Grilla 12 meses (desktop).
  5. **Más** — Menú limpio hacia **Arqueo & Cierre FCI**, **Juntadas / Devoluciones**, **Estadísticas** y **Configuración** (en desktop, el Navigation Rail puede mostrarlos directamente expandidos).

---

## 3. Arquitectura Local-First + Sincronización con el Server

```mermaid
flowchart LR
    UI["Angular UI<br/>(Signals + Material 3)"] <--> DB_LOCAL["Dexie.js<br/>(IndexedDB Local)"]
    UI -->|"Caché 1h"| FX["Servicio Cotización USD<br/>(API pública vía Backend o directa)"]
    DB_LOCAL <-->|"Outbox + Delta Sync<br/>(cuando hay red)"| API[".NET 10 Web API<br/>(EF Core + Identity)"]
    API <--> PG[("PostgreSQL<br/>(Docker Volume)")]
    API -.->|"Caché 1h compartido"| DOLAR["DolarApi.com<br/>(API Pública)"]
```

### Cómo funciona el Offline-First + Backup en Server
1. **Escritura instantánea local:** cada alta/edición/borrado genera un `UUID` en el cliente, guarda en **IndexedDB (Dexie)** al instante y encola la operación en `sync_outbox`. La UI responde en **0 ms**, haya o no internet.
2. **Sincronización incremental (`POST /api/sync/push` + `GET /api/sync/pull?since=...`):**
   - Cuando hay conexión y sesión iniciada, el cliente envía las mutaciones pendientes (con `clientMutationId` para idempotencia) y baja cambios hechos desde otro dispositivo (ej. cargaste un gasto en el celular y abrís la PC).
   - Estrategia de conflicto simple y predecible: **Last-Write-Wins por registro** usando `updatedAt` UTC + borrado lógico (`deletedAt`).
3. **Cotización del dólar (cada 1 hora):**
   - El frontend consulta a tu propio backend (`GET /api/exchange-rates`) — o directo a `dolarapi.com` si estás en modo solo-local antes de levantar el backend — que cachea en memoria/DB por **1 hora**, evitando golpear la API pública en cada apertura y guardando el último valor en IndexedDB para uso offline.
4. **Modo 100% local en Fases 1–3:**
   - Permite construir y probar toda la app en Fases 1–3 usando IndexedDB desde el primer día, y conectar el sync contra `.NET + PostgreSQL` sin reescribir la UI (gracias a una capa de repositorios limpia en Angular).

---

## 4. Arquitectura del Código (Monorepo)

```text
gastos/
├── docs/
│   ├── PLAN_FUNCIONALIDADES.md
│   └── ARQUITECTURA_Y_STACK.md
├── backend/                          # Solución .NET 10 (Clean / Vertical-ish, sin sobre-ingeniería)
│   ├── Gastos.sln
│   └── src/
│       ├── Gastos.Api/               # Controllers, Auth JWT, Middleware, Program.cs
│       ├── Gastos.Application/       # Servicios de negocio, DTOs, Validators, Sync, Importadores Excel
│       ├── Gastos.Domain/            # Entidades, Enums, Reglas puras de dominio
│       └── Gastos.Infrastructure/    # EF Core DbContext, Configuraciones Fluent, Migraciones PG, DolarApi client
├── frontend/                         # Angular Standalone + Material 3 + Tailwind + Dexie PWA
│   └── src/app/
│       ├── core/                     # Dexie DB, Repositories, Sync Engine, Auth, ExchangeRateService, PrivacyService (ojito)
│       ├── shared/                   # Componentes M3 reutilizables (MoneyDisplay, CategoryChip, QuickTxSheet, etc.)
│       ├── layout/                   # Shell responsive (Bottom Bar móvil / Navigation Rail desktop + FAB)
│       └── features/
│           ├── home/                 # Inicio: Efectivo / Digital / USD + ojito
│           ├── transactions/         # Movimientos diarios + filtros
│           ├── reconciliation/       # Arqueo billeteras + Cierre FCI
│           ├── cards/                # Tarjetas, cuotas, proyección y Pagar Resumen
│           ├── fixed-expenses/       # Fijos mensuales/anuales (checklist + grilla 12m)
│           ├── groups/               # Juntadas y Devoluciones linkeadas ("Me deben")
│           ├── stats/                # Estadísticas Bruto vs Neto + evolución
│           └── settings/             # Categorías, Orígenes, Tarjetas, Backup/Sync, Importador Excel
└── docker/
    ├── docker-compose.yml            # db (PostgreSQL) + api (.NET 10) + web (Nginx + Angular build)
    ├── nginx.app.conf                # Nginx interno del container web (SPA + proxy /api -> api:8080)
    └── nginx.host.example.conf       # Ejemplo para tu reverse proxy del host (dominio propio)
```

---

## 5. Topología de Despliegue (Self-Hosted)

```text
Internet / Red Local
        │
        ▼ (HTTPS 443 — tu dominio en reverse proxy)
┌───────────────────────────────┐
│  Nginx Reverse Proxy (Host)   │  ← Tu Nginx actual con TLS/Let's Encrypt
└───────────────┬───────────────┘
                │ proxy_pass http://127.0.0.1:<puerto-local>
                ▼
┌──────────────────────────────────────────────────────────┐
│  Docker Compose (red interna privada `gastos-net`)       │
│                                                          │
│  ┌────────────────────┐      ┌────────────────────────┐  │
│  │  web (Nginx)       │/api  │  api (.NET 10)         │  │
│  │  Angular PWA build ├─────►│  EF Core + Identity    │  │
│  └────────────────────┘      └───────────┬────────────┘  │
│                                          │               │
│                               ┌──────────▼────────────┐  │
│                               │  db (PostgreSQL 17)   │  │
│                               │  Volumen persistente  │  │
│                               └───────────────────────┘  │
└──────────────────────────────────────────────────────────┘
```

- **Ventaja clave:** tu Nginx reverse proxy del host solo necesita **un único `proxy_pass`** hacia el contenedor `web`, porque el Nginx interno del proyecto sirve el Angular PWA (con headers correctos para `ngsw.json` sin cacheo agresivo) y redirige `/api/*` al contenedor `.NET 10`. PostgreSQL jamás queda expuesto al exterior.

### Estrategia CI/CD segura (Repo público → Server local)
Se adopta un modelo **CI en la nube (GHCR) + CD por Pull manual por Tag/Release** (sin self-hosted runners ni puertos SSH/webhooks abiertos):
1. **CI (`.github/workflows/ci.yml`):** corre en VMs efímeras `ubuntu-latest` en PRs y `main` con permisos `contents: read`. Solo valida build y tests de `.NET 10` y `Angular`.
2. **Release (`.github/workflows/release.yml`):** corre únicamente cuando se crea un **tag `v*`** (ej. `git tag v0.1.0 && git push origin v0.1.0`) o por disparo manual en `main`. Verifica CI y publica imágenes en `ghcr.io/swirzt/gastos-api` y `ghcr.io/swirzt/gastos-web`.
3. **Deploy local (`docker/deploy.sh` + `docker/docker-compose.prod.yml`):**
   - Secretos (`POSTGRES_PASSWORD`, `JWT_KEY`) viven únicamente en `docker/.env` (`chmod 600`), nunca en el repo.
   - Antes de actualizar, hace `pg_dump` automático comprimido en `docker/backups/` (conserva los últimos 14).
   - Descarga la versión elegida desde GHCR (`./deploy.sh v0.1.0`), levanta los contenedores endurecidos (*non-root*, `no-new-privileges:true`, límites de memoria) y verifica `/api/health`.
4. **Endurecimiento en GitHub:** proteger rama `main` (solo `swirzt` mergea) y activar *"Require approval for all outside collaborators"* en GitHub Actions para PRs de forks.

---

## 6. Orden de Implementación Sugerido

1. **Scaffold inicial del monorepo:** solución `.NET 10` (`Domain`, `Application`, `Infrastructure`, `Api` + `docker-compose.yml` con PostgreSQL) y proyecto `Angular` (Material 3 tema pastel + Tailwind + Dexie + PWA + Shell con barra de navegación + Home con ojito).
2. **Fase 1 (MVP Diario):** Categorías/Orígenes precargados y editables, carga rápida de Movimientos (`ARS`/`USD`, Transferencias, Cambio USD), Home con Efectivo/Digital/USD + ojito, y Arqueo de billeteras + Cierre FCI.
3. **Fase 2 (Tarjetas + Fijos + Dólar API 1h):** Módulo de Tarjetas y Cuotas con cotización USD cada 1h + botón *Pagar Resumen*, y Fijos Mensuales/Anuales (directos + débito en tarjeta).
4. **Fase 3 (Juntadas + Devoluciones Linkeadas + Estadísticas):** Grupos, devoluciones diferidas 1-a-N, lista "Me deben" y gráficos Bruto vs. Neto.
5. **Fase 4 (Auth + Sync Server + Migración Excel):** Auth JWT + Sync bidireccional contra `.NET/PostgreSQL`, deploy Docker en servidor propio e importadores de ambos Excels.
