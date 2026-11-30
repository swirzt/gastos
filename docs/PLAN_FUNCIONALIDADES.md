# Plan de Funcionalidades y Requerimientos — Sistema de Registro de Gastos

> **Estado:** Borrador funcional cerrado (agnóstico de lenguaje/stack).  
> **Origen de requerimientos:** Análisis de `Registro Gastos Mensuales.xlsx` (Abr 2025 – Nov 2026 + Fijos 2025/2026), `Deudas Tarjeta.xlsx` (Jun 2024 – Jul 2028) y definiciones del usuario.

---

## 1. Visión y Principios del Sistema

Aplicación web (**PWA Local-First**) para registrar, controlar y analizar finanzas personales en **Pesos (`ARS`) y Dólares (`USD`)**, unificando en un solo lugar:

1. **Movimientos diarios** (entradas, salidas, transferencias y cambio de moneda).
2. **Dinero real disponible** (Efectivo exacto, Digital total, USD y disponible real descontando resúmenes de tarjeta).
3. **Arqueo de billeteras y cierre mensual de Ganancias FCI**.
4. **Tarjetas de crédito y cuotas** (en ARS y USD, proyección futura y liquidación de resúmenes).
5. **Gastos fijos mensuales y anuales** (directos y debitados en tarjeta).
6. **Grupos / Juntadas y devoluciones linkeadas** (gastos compartidos y reembolsos diferidos).
7. **Estadísticas reales** (gasto bruto vs. neto, evolución mensual e inflación de fijos).

### Principios de diseño
- **Carga en el momento (< 5 segundos en móvil):** abrir, tocar `+`, ingresar monto, categoría y origen, guardar.
- **Offline-first real:** los datos viven localmente en el dispositivo y se sincronizan/respaldan en segundo plano contra el servidor local cuando hay conexión.
- **Sin fricción innecesaria:** no obliga a cargar cada transferencia entre billeteras digitales; se adapta al flujo real de cuentas remuneradas/FCI.
- **Preparado para crecer:** pensado inicialmente para uso personal (self-hosted en servidor local), pero con modelo de datos preparado desde el día 1 para multi-usuario y futura migración completa de los Excels históricos.

---

## 2. Decisiones de Producto Acordadas

| Tema | Decisión |
|---|---|
| **Saldos Digitales vs. Billeteras** | **Modo Híbrido (Digital Agrupado por defecto):** el saldo de **Efectivo** es exacto por movimiento. En **Digital** el libro controla el **total digital agrupado** (sin exigir transferencias entre MP ↔ NaranjaX ↔ Carrefour ni alertar saldos negativos por billetera). El detalle real por billetera se carga a mano en el **Arqueo**, que muestra el drift por rendimientos FCI y permite cerrar el mes generando automáticamente el ingreso `Ganancias FCI` el 1° del mes siguiente. |
| **Fijos ↔ Movimientos ↔ Tarjetas** | Cada gasto fijo define si es **Pago directo** (al marcarlo pagado ofrece crear automáticamente el movimiento diario para evitar doble carga) o **Débito automático en Tarjeta** (se vincula a una tarjeta, se suma automáticamente al resumen proyectado de esa tarjeta y se marca pagado todo junto al liquidar el resumen de la TC). |
| **Devoluciones y Juntadas** | Una devolución puede vincularse a **un gasto puntual**, a **una cuota de tarjeta** (ej. compra para tercero) o a un **Grupo/Juntada** con múltiples gastos de distintas categorías, aunque llegue días o semanas después. |
| **Migración de historial** | Se planifica un módulo de **importación única** para migrar ambos Excels (`Registro Gastos Mensuales.xlsx` y `Deudas Tarjeta.xlsx`) cuando el sistema esté maduro. El modelo de datos se diseña desde el inicio 100% compatible con esa migración. |
| **Cotización USD automática** | Para estimar el costo en pesos de los consumos en `USD` de tarjeta (y el disponible real), la app consultará una **API pública de cotización del dólar** (ej. DolarApi / Bluelytics) con **caché de 1 hora**, tipo de dólar configurable (`Oficial`, `MEP/Bolsa`, `Tarjeta`, `Blue`, `Cripto`), botón de refresco manual, fallback offline a la última cotización guardada y opción de valor manual fijo. |
| **Hosting y Multi-usuario** | Hosting futuro en el **servidor local**. Inicialmente personal (1 usuario), pero todas las entidades incluirán `userId` para habilitar múltiples usuarios más adelante. La estrategia de privacidad/cifrado para terceros queda documentada como hito futuro. |

---

## 3. Mapa de Funcionalidades por Módulo

### Módulo 1 — Movimientos Diarios (Libro Continuo ARS / USD)
Reemplaza las pestañas mensuales de `Registro Gastos Mensuales.xlsx` eliminando el arrastre manual de saldos mes a mes.

- **Tipos de movimiento:**
  - `Salida` (egreso): descuenta del origen elegido.
  - `Entrada` (ingreso): suma al origen elegido.
  - `Transferencia` (misma moneda): mueve dinero entre dos orígenes (indispensable para `Digital ↔ Efectivo`, opcional entre billeteras digitales) sin distorsionar totales de ingresos/egresos.
  - `Cambio de moneda` (`ARS ↔ USD`): descuenta en una moneda y acredita en la otra, guardando la cotización implícita.
- **Campos del movimiento:**
  - Fecha (por defecto hoy).
  - Moneda (`ARS` | `USD`) y Monto (precisión decimal exacta / centavos).
  - Nombre / Descripción (con sugerencias por frecuencia de uso, ej. *"Carga Gas"*, *"Heladito"*).
  - Categoría (configurable).
  - Origen (Efectivo o billetera/banco configurable).
  - Vínculo opcional a **Grupo / Juntada** o **Gasto original** (cuando es devolución).
  - Nota opcional.
- **Consulta y gestión:**
  - Vista mensual por defecto (con selector rápido de mes/año) + filtro por rango de fechas.
  - Búsqueda por texto y filtros por moneda, tipo, categoría, origen y grupo.
  - Edición y borrado lógico (con opción de deshacer).

---

### Módulo 2 — Dinero Disponible, Arqueo de Billeteras y Cierre FCI
Responde al instante: *"¿cuánto efectivo tengo sin abrir la billetera?"* y *"¿cuánta plata real tengo después de pagar las tarjetas?"*.

- **Panel de Dinero Disponible (Home):**
  - **Botón de privacidad (ojito):** permite ocultar/mostrar todos los montos (`••••••`) al estilo billetera virtual, recordando la preferencia.
  - **Orden visual directo al abrir la app:**
    1. **Efectivo** (`ARS`) — saldo exacto en billetera física.
    2. **Digital Pesos** (`ARS`) — saldo digital (esperado / último arqueo) junto con el **Disponible Real Neto descontando resúmenes pendientes de tarjetas** y acceso directo al Arqueo.
    3. **USD** — siempre digital/banco *(los dólares nunca se manejan en efectivo físico)*, descontando resúmenes pendientes en USD si existen.
  - **Navegación por barra:** acceso directo a las demás secciones mediante barra inferior fija en móvil (*Bottom Navigation Bar*) y barra lateral compacta (*Navigation Rail*) en desktop.
- **Arqueo de Billeteras:**
  - Lista editable con el último saldo real cargado por billetera (`Carrefour`, `NaranjaX`, `MercadoPago`, `BBVA`, `Cuenta DNI`, `Ualá`, etc.).
  - Cálculo en vivo: `Diferencia = Suma Billeteras Reales − Digital Esperado`.
    - Indicador **verde (`+`)**: rendimiento FCI acumulado / saldo a favor.
    - Indicador **rojo (`-`)**: posible gasto olvidado de anotar.
  - Historial de snapshots de arqueo para trazabilidad.
- **Cierre de Mes (Balanceo de FCI):**
  - Acción guiada de fin de mes: toma la diferencia final positiva del arqueo y genera automáticamente el movimiento `Ganancias FCI` (`Entrada`, categoría `Inversion`, origen digital configurable) con fecha del **1° del mes siguiente** para dejar el libro balanceado.
- **Preferencia opcional futura:** toggle para usuarios que quieran llevar saldo estricto por billetera individual registrando transferencias internas.

---

### Módulo 3 — Tarjetas de Crédito, Cuotas y Proyección
Reemplaza `Deudas Tarjeta.xlsx` y se integra en tiempo real con el Disponible Real y con los Fijos Mensuales.

- **Configuración de Tarjetas:**
  - Nombre (ej. `Tarjeta BBVA`, `Tarjeta MP`), color identificador, día de cierre habitual, día de vencimiento habitual, monedas (`ARS` / `USD`).
- **Carga de consumos en tarjeta:**
  - **Compra en 1 pago o en N cuotas:** descripción, tarjeta, categoría, moneda (`ARS` | `USD`), monto total o valor de cuota, cantidad de cuotas y fecha de compra / primer mes de resumen.
  - Generación automática del cronograma de cuotas (`cuota 1/6`, `2/6`, ..., `6/6`) hacia adelante.
  - **Opción "A cuenta de tercero / Reembolsable"** (ej. `Presto Pri`): permite vincular devoluciones mensuales a cada cuota o a la compra entera.
  - **Importación automática de Fijos con débito en tarjeta:** los gastos fijos configurados con tarjeta (ej. `Claude`, `ChatGPT+`, `Seguro Auto`, `Max`, `Prime Video`) aparecen automáticamente en el resumen proyectado de esa tarjeta.
- **Vistas de Tarjetas:**
  - **Resumen del mes actual (por tarjeta y total):** detalle de cuotas del mes, suscripciones/fijos en tarjeta, total `ARS`, total `USD`, **equivalente pesificado actualizado automáticamente** y estado (`Pendiente` / `Pagado`).
  - **Proyección futura mes a mes:** tabla/gráfico estilo `TABLA JUN 2024 - JUL 2028` mostrando compromisos futuros en `ARS`, `USD` y **Total Pesificado**.
- **Cotización automática de USD (API pública cada 1 hora):**
  - Consulta una API pública de dólar en Argentina (ej. `dolarapi.com`, sin API key) con **refresco automático cada 1 hora** (y botón de actualización manual).
  - Permite elegir qué cotización usar para estimar el pago de consumos en USD de tarjeta: **`Oficial`**, **`MEP / Bolsa`** (útil si comprás dólares en banco/broker para pagar el resumen en USD sin recargo), **`Tarjeta`** (si se deja pesificar), **`Cripto`** o **`Blue`**, usando precio de **venta**.
  - **Caché local offline:** guarda localmente la última cotización y su timestamp (*"Actualizado hace 24 min"*); si abrís la app sin internet, usa el último valor guardado sin bloquearse.
  - **Override manual:** permite fijar temporalmente una cotización manual (global o para un mes futuro en la proyección) si querés simular escenarios.
  - Al momento de pagar el resumen, el movimiento real siempre registra el monto exacto pagado (no depende de cambios posteriores de la cotización).
- **Liquidación — Botón "Pagar Resumen":**
  - Permite confirmar el total final del resumen y agregar **impuestos/sellos bancarios** (ej. `Impuestos Tarjeta MP`).
  - Al confirmar:
    1. Marca todas las cuotas de esa tarjeta y mes como **Pagadas**.
    2. Marca automáticamente como **Pagados** los **Gastos Fijos** vinculados a esa tarjeta para ese mes.
    3. Crea el/los movimientos de salida correspondientes en el libro diario (`ARS` y/o `USD`) desde el origen elegido (ej. `BBVA`, `MercadoPago`).
    4. Deja de descontar ese resumen del Disponible Real.

---

### Módulo 4 — Gastos Fijos Mensuales y Anuales
Reemplaza `Fijos Mensuales 2026` y simplifica la carga diaria.

- **Definición de cada Gasto Fijo:**
  - Nombre (ej. `Ros - Alquiler`, `Ros - Expensas`, `Monotributo`, `Seguro Auto`, `Claude`).
  - Grupo configurable con color (`Servicios / Vivienda`, `Impuestos`, `Suscripciones / Tarjeta`, etc.).
  - Frecuencia: `Mensual` o `Anual` (ej. `ARBA`, `Aguas`, `Tasa desarrollo`).
  - Moneda (`ARS` | `USD`).
  - **Modalidad de pago:**
    - `Pago directo`: categoría y origen por defecto (al marcar pagado ofrece crear el movimiento diario en 1 click).
    - `Débito en tarjeta`: tarjeta vinculada (se refleja en el resumen de la TC y se marca pagado al pagar el resumen).
  - Día de vencimiento habitual (`1..31`).
  - Notas de referencia (ej. N° de NIS / N° de cliente; *sin campos para contraseñas en texto plano*).
  - Estado `Activo` / `Dado de baja` (conserva historial de meses pasados como `SN - Luz`, `SN - Gas`, sin ensuciar meses nuevos).
- **Vistas:**
  - **Móvil — Checklist del mes actual:** agrupado por `Pendientes / Próximos a vencer` y `Pagados`, con acciones rápidas de marcar pagado / N/A.
  - **Desktop — Grilla Anual (12 meses):** filas por gasto fijo × columnas Enero..Diciembre con colores de estado (`Pagado`, `Pendiente / Deuda`, `N/A`), más bloque separado de gastos anuales.
- **Métricas de Fijos:**
  - Total mensual, subtotales por grupo (`Total Servicios`, `Total Tarjeta`, etc.) y Total Anual acumulado (mensuales + anuales).
  - **Variación porcentual mensual** por ítem (ej. aumentos de `Seguro Auto` o `Alquiler`) y por grupo (`Variación Mensual Servicios`).

---

### Módulo 5 — Grupos (Juntadas / Eventos) y Devoluciones Linkeadas
Resuelve gastos compartidos con amigos, viajes y reembolsos que llegan días después.

- **1. Vínculo directo Devolución ↔ Gasto (1-a-N / diferido):**
  - Al registrar una devolución (ej. *"Parte Valen Ibu"* o *"Cuota Celular Pri"*), se puede buscar y vincular a uno o más gastos previos (movimiento diario o cuota de tarjeta), sin importar la fecha del gasto original.
  - El gasto original muestra: `Pagado`, `Devuelto` y **`Costo neto real`**.
  - Campo opcional de persona (`de quién`) y flag opcional **"Esperando devolución"** en gastos para consultar una lista rápida de **"Me deben"**.
- **2. Grupos / Eventos (Juntadas):**
  - Crear un grupo (ej. *"Juntada Padel + Comida 14/11"*, *"Viaje VGB"*).
  - Asociar múltiples gastos tuyos (incluso de distintas categorías, días u orígenes — efectivo, MP, tarjeta) **y** múltiples devoluciones posteriores (ej. cuando cada amigo te transfiere todo junto por padel + comida).
  - **Resumen del Grupo:**
    - Total pagado por vos (desglosado por categoría).
    - Total recuperado (lista de devoluciones recibidas).
    - **Tu costo neto real**.
    - *(Opcional)* Monto esperado a recuperar / división entre N personas → muestra cuánto falta cobrar y si el grupo está `Abierto` o `Saldado`.
- **3. Regla de cálculo en Estadísticas (Bruto vs. Neto):**
  - **Modo Bruto:** refleja la salida real de dinero del bolsillo/cuenta.
  - **Modo Neto (Consumo Real):**
    - Devolución vinculada a un gasto puntual → resta de la categoría de ese gasto.
    - Devolución vinculada a un **Grupo multi-categoría** → se prorratea automáticamente según el peso porcentual de cada categoría dentro del grupo (ej. si el grupo tuvo 40% `Actividad` y 60% `Comida`, cada devolución descuenta 40% de `Actividad` y 60% de `Comida`).

---

### Módulo 6 — Estadísticas y Reportes
- **Resumen del Mes (`ARS` y `USD`):** Ingresos, Egresos, Balance neto (ahorro/déficit) y tasa de ahorro.
- **Distribución por Categoría:** gráfico de barras/torta con switch **Bruto / Neto**, excluyendo transferencias internas, con drill-down al detalle de movimientos.
- **Evolución Histórica:**
  - Ingresos vs. Egresos vs. Balance mes a mes.
  - Evolución de liquidez (`Efectivo`, `Digital`, `USD`).
  - Evolución e inflación mensual de **Gastos Fijos** (por grupo y por ítem).
  - Proyección de **compromisos de Tarjeta de Crédito** en los próximos meses (`ARS`, `USD` y pesificado).
- **Consolidado opcional:** vista combinada en una moneda usando un tipo de cambio de referencia configurable.

---

### Módulo 7 — Configuración, Local-First, Backup y Migración
- **Catálogos configurables por usuario:**
  - **Categorías:** crear, editar, color/ícono, flujo sugerido (`in | out | both`), reordenar y archivar sin perder historial.
  - **Orígenes / Billeteras:** crear, editar, tipo (`cash | digital | bank`), monedas (`ARS`, `USD`), color/ícono, incluir en arqueo, archivar.
  - **Tarjetas de crédito:** crear, editar cierre/vencimiento, color, archivar.
  - **Grupos de gastos fijos:** crear, editar, color.
- **Local-First (PWA) + Backup en Servidor Local:**
  - Persistencia local en el navegador (IndexedDB) para apertura y registro instantáneo sin internet.
  - Cola de sincronización automática en segundo plano contra el servidor local + indicador de estado (`Sincronizado` / `Pendiente offline` / `Último backup`).
  - Acciones manuales: **"Respaldar ahora"** y **"Restaurar desde servidor"** (para usar desde celular y PC).
  - Snapshots periódicos de backup en el servidor.
- **Exportación e Importación:**
  - Exportar backup completo en **JSON** y reportes en **CSV / XLSX**.
  - **Importador dedicado (Fase 4):** migración asistida de `Registro Gastos Mensuales.xlsx` y `Deudas Tarjeta.xlsx` con previsualización, mapeo de categorías/orígenes/tarjetas y validación de totales antes de confirmar.

---

## 4. Flujos Críticos de Usuario

```mermaid
flowchart TD
    A[Gasto en el momento] --> B[Botón + → Monto, Categoría, Origen]
    B --> C{¿Es parte de juntada o compartible?}
    C -- Sí --> D[Asociar a Grupo / Marcar esperando devolución]
    C -- No --> E[Guardar local offline → Sync en segundo plano]
    D --> E

    F[Días después: amigo transfiere] --> G[Nueva Entrada: Devolución]
    G --> H[Linkear a Gasto puntual, Cuota TC o Grupo]
    H --> I[Actualiza neto del gasto/grupo y estadísticas netas]

    J[Marcar Gasto Fijo] --> K{Modalidad del Fijo}
    K -- Pago directo --> L[Marcar Pagado + crear movimiento diario prellenado]
    K -- Débito en TC --> M[Ya aparece en resumen TC → se paga junto con el resumen]

    N[Vence resumen de Tarjeta] --> O[Revisar cuotas + fijos TC + impuestos]
    O --> P[Botón Pagar Resumen]
    P --> Q[Cuotas = Pagadas + Fijos TC = Pagados + Crea salida en libro]

    R[Fin de mes: Arqueo] --> S[Cargar saldos reales de billeteras]
    S --> T[Ver Drift FCI verde/rojo]
    T --> U[Cerrar mes → Crea ingreso Ganancias FCI el 1° del mes siguiente]
```

---

## 5. Modelo Conceptual de Datos (Agnóstico de DB / Lenguaje)

Todas las tablas incluyen `userId`, `createdAt`, `updatedAt` y `deletedAt` (borrado lógico para sincronización confiable offline ↔ server y soporte multi-usuario futuro).

```mermaid
erDiagram
    USER ||--o{ ORIGIN : "posee"
    USER ||--o{ CATEGORY : "posee"
    USER ||--o{ CREDIT_CARD : "posee"
    USER ||--o{ TRANSACTION : "registra"
    USER ||--o{ EXPENSE_GROUP : "crea"
    USER ||--o{ FIXED_EXPENSE : "configura"
    USER ||--o{ RECONCILIATION : "realiza"

    ORIGIN ||--o{ TRANSACTION : "origen / destino"
    CATEGORY ||--o{ TRANSACTION : "clasifica"
    EXPENSE_GROUP ||--o{ TRANSACTION : "agrupa gastos"
    TRANSACTION ||--o{ REIMBURSEMENT_LINK : "devolucion"
    TRANSACTION ||--o{ REIMBURSEMENT_LINK : "gasto objetivo"
    EXPENSE_GROUP ||--o{ REIMBURSEMENT_LINK : "grupo objetivo"

    CREDIT_CARD ||--o{ CARD_PURCHASE : "registra"
    CARD_PURCHASE ||--o{ CARD_INSTALLMENT : "genera cuotas"
    CARD_INSTALLMENT ||--o{ REIMBURSEMENT_LINK : "cuota reembolsable"
    TRANSACTION |o--o{ CARD_INSTALLMENT : "paga resumen"

    FIXED_GROUP ||--o{ FIXED_EXPENSE : "agrupa"
    CREDIT_CARD |o--o{ FIXED_EXPENSE : "debito automatico"
    FIXED_EXPENSE ||--o{ FIXED_ENTRY : "meses / años"
    TRANSACTION |o--o| FIXED_ENTRY : "pago directo o resumen TC"

    RECONCILIATION ||--o{ RECONCILIATION_ITEM : "saldos por billetera"
    ORIGIN ||--o{ RECONCILIATION_ITEM : "billetera"
    TRANSACTION |o--o| RECONCILIATION : "ajuste Ganancias FCI"
```

### Entidades principales
1. **`USER`**: `id`, `email/username`, `displayName`, `preferences` (moneda base, tipo de dólar preferido `oficial | bolsa | tarjeta | blue | cripto`, override manual de dólar opcional, modo estricto billeteras on/off).
2. **`ORIGIN`**: `id`, `userId`, `name`, `kind` (`cash | digital | bank`), `currencies` (`ARS` para `cash`; `ARS` y/o `USD` para `digital`/`bank`), `includeInReconciliation`, `color`, `archived`.
3. **`CATEGORY`**: `id`, `userId`, `name`, `defaultFlow` (`in | out | both`), `color`, `icon`, `archived`.
4. **`TRANSACTION`**: `id`, `userId`, `date`, `type` (`in | out | transfer | exchange`), `description`, `categoryId`, `originId`, `destinationOriginId?`, `currency`, `amountMinorUnits` (centavos), `destinationCurrency?`, `destinationAmountMinorUnits?`, `groupId?`, `expectingReimbursement`, `notes`.
5. **`EXPENSE_GROUP`**: `id`, `userId`, `name`, `date`, `status` (`open | settled`), `expectedReimbursementMinorUnits?`, `notes`.
6. **`REIMBURSEMENT_LINK`**: `id`, `userId`, `reimbursementTransactionId`, `targetTransactionId?`, `targetCardInstallmentId?`, `targetGroupId?`, `allocatedAmountMinorUnits`, `personName?`.
7. **`CREDIT_CARD`**: `id`, `userId`, `name`, `color`, `closingDay`, `dueDay`, `currencies`, `archived`.
8. **`CARD_PURCHASE`**: `id`, `userId`, `creditCardId`, `description`, `categoryId`, `currency`, `totalAmountMinorUnits`, `installmentsCount`, `firstStatementYear`, `firstStatementMonth`, `isReimbursable`, `groupId?`.
9. **`CARD_INSTALLMENT`**: `id`, `userId`, `purchaseId`, `statementYear`, `statementMonth`, `installmentNumber`, `amountMinorUnits`, `status` (`pending | paid`), `paymentTransactionId?`.
10. **`FIXED_GROUP`**: `id`, `userId`, `name`, `color`, `sortOrder`.
11. **`FIXED_EXPENSE`**: `id`, `userId`, `name`, `groupId`, `frequency` (`monthly | annual`), `currency`, `paymentMode` (`direct | credit_card`), `defaultCategoryId?`, `defaultOriginId?`, `creditCardId?`, `dueDay?`, `notes`, `active`.
12. **`FIXED_ENTRY`**: `id`, `userId`, `fixedExpenseId`, `year`, `month` (`1..12` o `0` anual), `status` (`paid | pending | na`), `amountMinorUnits?`, `linkedTransactionId?`.
13. **`RECONCILIATION`** & **`RECONCILIATION_ITEM`**: `id`, `userId`, `date`, `expectedDigitalMinorUnits`, `actualDigitalMinorUnits`, `driftMinorUnits`, `isMonthClose`, `fciTransactionId?` + detalle `(originId, actualAmountMinorUnits)`.
14. **`EXCHANGE_RATE_CACHE`** *(local + opcional en server)*: `rateType` (`oficial | bolsa | tarjeta | blue | cripto`), `buy`, `sell`, `source`, `fetchedAt`, `expiresAt` (TTL 1 hora).

---

## 6. Requerimientos No Funcionales

- **UX Mobile-First:** flujo de carga de gasto usable con una mano, sin demoras de red, instalable como PWA en celular y desktop.
- **Integridad monetaria:** montos almacenados como enteros en centavos (`amountMinorUnits`) para evitar imprecisiones de coma flotante.
- **Offline & Sync resiliente:** cada operación se persiste localmente primero con `updatedAt` y `clientMutationId` (idempotencia al sincronizar), evitando duplicados si se corta internet a mitad de un backup.
- **Seguridad y Privacidad (presente y futuro):**
  - **Corto plazo (uso personal en server local):** autenticación con sesión segura y HTTPS/red privada (ej. Tailscale/VPN o reverse proxy con TLS), backups periódicos automatizados.
  - **Mediano/largo plazo (multi-usuario):** aislamiento estricto por `userId` a nivel de API/DB y evaluación de **cifrado en el cliente (E2EE / clave derivada por usuario)** para los datos financieros antes de subirlos al servidor, de modo que incluso compartiendo el servidor con amigos/familia nadie pueda leer los gastos de otro usuario.

---

## 7. Hoja de Ruta por Fases

| Fase | Alcance | Valor entregado |
|---|---|---|
| **Fase 1 — Core Diario & Disponible (MVP)** | Catálogos configurables (`Categorías`, `Orígenes`, `Tarjetas`), Movimientos (`ARS`/`USD`, Transferencias, Cambio USD), Panel de **Disponible**, **Arqueo de billeteras + Cierre FCI**, almacenamiento local offline (PWA). | Ya podés reemplazar la carga diaria del Excel desde el celular. |
| **Fase 2 — Tarjetas de Crédito & Fijos Mensuales** | Módulo de **Tarjetas y Cuotas** (`ARS`/`USD`, proyección futura, **cotización USD automática cada 1h vía API pública** + override manual, botón *Pagar resumen*, descuento automático en Disponible Real) + **Fijos Mensuales y Anuales** (grilla 12m, checklist móvil, pago directo con alta de movimiento y fijos vinculados a tarjeta). | Reemplazás por completo `Deudas Tarjeta.xlsx` y `Fijos Mensuales 2026`. |
| **Fase 3 — Juntadas, Devoluciones Linkeadas & Estadísticas** | Grupos/Juntadas, linkeo de devoluciones a gastos/cuotas/grupos (días después), vista *"Me deben"*, y Dashboard de **Estadísticas** (Bruto vs. Neto prorrateado, evolución histórica e inflación de fijos). | Claridad real de cuánto gastás vos vs. lo que adelantás para otros. |
| **Fase 4 — Backup en Server Local & Migración Excel** | Backend de sincronización/backup en tu servidor local, restauración multi-dispositivo, exportaciones (JSON/CSV/XLSX) e **importador de `Registro Gastos Mensuales.xlsx` y `Deudas Tarjeta.xlsx`**. | Respaldo automático en tu server + todo tu historial desde 2024/2025 migrado. |
| **Fase 5 — Multi-usuario & Privacidad Avanzada** | Registro/gestión de usuarios, aislamiento completo y definición de estrategia de privacidad/cifrado de datos para compartir la app con terceros. | App lista para invitar a otras personas con tranquilidad. |
