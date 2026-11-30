# Gastos

Aplicación web **Local-First (PWA)** para el registro y control de finanzas personales en **Pesos (`ARS`) y Dólares (`USD`)**, diseñada para reemplazar planillas manuales de movimientos diarios, gastos fijos mensuales y cuotas de tarjetas de crédito.

Hosteada en servidor propio (Docker + Nginx reverse proxy), con funcionamiento 100% offline en el dispositivo y respaldo/sincronización en servidor con PostgreSQL.

---

## Objetivo del proyecto

1. **Registrar movimientos en el momento (< 5s desde el celular):** entradas, salidas, transferencias (`Digital ↔ Efectivo`) y cambio de moneda (`ARS ↔ USD`), con categorías y orígenes 100% configurables.
2. **Saber cuánto dinero real tenés disponible:** ver al abrir la app (con **ojito de privacidad**) tu **Efectivo** físico, **Digital Pesos** (y disponible neto descontando tarjetas) y **USD** (siempre digital).
3. **Simplificar el control de billeteras remuneradas (FCI):** arqueo manual por billetera que muestra el drift acumulado durante el mes y genera el cierre mensual de `Ganancias FCI` en un toque.
4. **Unificar Tarjetas de Crédito y Gastos Fijos:** cuotas en `ARS`/`USD`, proyección futura con cotización del dólar actualizada cada 1 hora vía API pública, fijos directos y fijos debitados en tarjeta.
5. **Controlar gastos compartidos (Juntadas):** agrupar gastos y vincular devoluciones diferidas días después para distinguir **gasto bruto vs. gasto neto real**.
6. **Escalar ordenadamente:** uso personal inicial en servidor propio, con modelo de datos preparado desde el día 1 (`UserId` + borrado lógico) para migración de Excels históricos y soporte multi-usuario futuro.

---

## Estado actual del proyecto

### Hoja de ruta

- [x] **Planificación y Arquitectura:** mapa funcional completo, modelo de datos y definición de stack.
- [x] **Fase 1 — Core Diario, Disponible y Arqueo FCI *(Completada)***
  - Solución backend `.NET 10` en 4 capas (`Domain`, `Application`, `Infrastructure`, `Api`) con EF Core 10, PostgreSQL, Identity/JWT y servicio de cotización USD (`dolarapi.com`) con caché de 1 hora.
  - Frontend `Angular` (Standalone + Signals + PWA) con diseño **Material Design 3 pastel** (Claro/Oscuro), almacenamiento local offline (**Dexie.js / IndexedDB**) y cola `syncOutbox`.
  - Pantalla **Inicio** con ojito de privacidad (`Efectivo → Digital Pesos → USD`), resumen mensual y últimos movimientos.
  - **Carga/Edición rápida (`+`)** de `Salida`, `Entrada`, `Transferencia` y `Cambio USD` (con cotización implícita).
  - **Movimientos** con navegación mensual, búsqueda y filtros combinables.
  - **Arqueo de billeteras & Cierre de mes FCI** (creación automática de `Ganancias FCI` el 1° del mes siguiente).
  - **Configuración** (CRUD con archivado de Categorías, Orígenes y Tarjetas, selector de Dólar API 1h + override manual, tema y Exportar/Importar Backup JSON).
  - Infraestructura Docker (`PostgreSQL 17` + `.NET 10` + `Nginx/Angular PWA`) y ejemplo de reverse proxy para Nginx.
- [x] **Fase 2 — Tarjetas de Crédito y Fijos Mensuales *(Completada)***
  - Esquema local `Dexie v2` + backup JSON v2 (retrocompatible con v1) para compras en tarjeta, cuotas, grupos de fijos, gastos fijos y registros mensuales/anuales.
  - Módulo **Tarjetas y Cuotas**: compras en 1 pago o N cuotas (`ARS`/`USD`, por total o valor de cuota, flag reembolsable), resúmenes mensuales integrados con fijos en tarjeta, **proyección futura** (6–24 meses con cotización USD API 1h y simulador por mes) y acción atómica **Pagar Resumen** (con impuestos/sellos y pago en USD o pesificado).
  - Descuento automático de resúmenes pendientes (`ARS` y `USD`) en el **Disponible Real** del Inicio.
  - Módulo **Fijos Mensuales y Anuales**: checklist mensual móvil, **grilla anual de 12 meses** con subtotales por grupo, gastos anuales, **variación % mensual / inflación acumulada**, pago directo con creación automática de movimiento y fijos con débito automático en tarjeta.
- [x] **Fase 3 — Juntadas, Devoluciones Linkeadas y Estadísticas *(Completada)***
  - Esquema local `Dexie v3` + backup JSON v3 (retrocompatible con v1 y v2) para `ExpenseGroup` y `ReimbursementLink`.
  - Módulo **Juntadas y Devoluciones (`/juntadas`)**: agrupación de gastos compartidos (diarios y en tarjeta), vinculación diferida de devoluciones (nuevas o ya cargadas) a gastos, cuotas TC o grupos, lista unificada **"Me deben"** y prorrateo automático por categoría.
  - Módulo **Estadísticas (`/estadisticas`)**: switch **Bruto vs. Neto (Consumo Real)** con donut + barras por categoría con drill-down, tasa de ahorro %, evolución histórica (6m/12m) y evolución de liquidez (`Efectivo`, `Digital`, `USD`).
- [x] **Fase 4 — Sincronización con Server Local y Migración de Excels *(Completada)***
  - Motor de sincronización bidireccional incremental (`POST /api/sync/push` con idempotencia por `ClientMutationId`, orden topológico FK y LWW por `UpdatedAtUtc`, + `GET /api/sync/pull` con borrados lógicos) en `.NET 10 + PostgreSQL`.
  - Cliente de autenticación JWT + auto-sync en Angular (`SyncService`), indicador vivo de estado en el Shell, backup JSON v3 y exportación **CSV** compatible con Excel.
  - **Importador asistido de Excels (`/importar`)** 100% local en el navegador con previsualización y validación de totales para `Registro Gastos Mensuales.xlsx` (ARS + USD + Fijos Mensuales, omitiendo arrastres `Restante...` de meses posteriores) y `Deudas Tarjeta.xlsx` (ARS + USD).
- [ ] **Fase 5 — Multi-usuario y Privacidad Avanzada *(Siguiente)***
  - Gestión de múltiples usuarios y estrategia de privacidad/cifrado de datos para compartir la instancia.

---

## Documentación

- [Plan de Funcionalidades y Requerimientos](docs/PLAN_FUNCIONALIDADES.md)
- [Arquitectura y Stack Tecnológico](docs/ARQUITECTURA_Y_STACK.md)

---

## Stack Tecnológico

| Capa | Tecnología |
|---|---|
| **Frontend** | Angular (Standalone + Signals + PWA) · Angular Material 3 · Tailwind CSS · Dexie.js (IndexedDB) |
| **Backend** | .NET 10 (ASP.NET Core Web API) · Entity Framework Core 10 · ASP.NET Core Identity + JWT · Scalar/OpenAPI |
| **Base de datos** | PostgreSQL 17 (servidor) + IndexedDB (local offline) |
| **Infraestructura** | Docker Compose · Nginx (reverse proxy) |

---

## Estructura del repositorio

```text
gastos/
├── docs/         # Plan funcional y documento de arquitectura/stack
├── backend/      # Solución .NET 10 (Domain, Application, Infrastructure, Api) + Dockerfile
├── frontend/     # Angular Material 3 PWA Local-First + Dockerfile
└── docker/       # docker-compose.yml, nginx interno y ejemplo de reverse proxy del host
```

---

## Cómo ejecutar localmente

### Frontend (funciona 100% offline con IndexedDB)
```bash
cd frontend
pnpm install
pnpm start
# http://localhost:4200
```

### Tests y build de producción (Frontend)
```bash
cd frontend
pnpm test --watch=false
pnpm run build
```

### Backend (.NET 10 + PostgreSQL)
```bash
cd backend
dotnet build Gastos.slnx
dotnet run --project src/Gastos.Api
```

### Despliegue en producción (CI/CD por Pull desde GHCR)

El despliegue separa **CI en la nube** de **CD local por Pull** para no exponer tu servidor ni usar self-hosted runners en un repositorio público:

1. **Publicar release en GitHub** (dispara `.github/workflows/release.yml` → publica imágenes en GHCR):
   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```
2. **Configurar secretos una única vez en el servidor:**
   ```bash
   cd docker
   cp .env.example .env && chmod 600 .env
   # Completar POSTGRES_PASSWORD y JWT_KEY (ej: openssl rand -base64 48)
   ```
3. **Desplegar en el servidor** (hace backup automático de PostgreSQL + pull desde GHCR + healthcheck):
   ```bash
   cd docker
   ./deploy.sh v0.1.0
   ```

Ejemplo de configuración para el Nginx reverse proxy del host en [`docker/nginx.host.example.conf`](docker/nginx.host.example.conf). Para desarrollo local construyendo desde fuentes podés usar `docker compose up -d --build`.
