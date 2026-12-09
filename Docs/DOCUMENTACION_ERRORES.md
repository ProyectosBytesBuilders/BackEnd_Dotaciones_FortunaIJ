# Documentación de Errores y Guía de Pruebas en Postman — BackEnd Dotaciones FortunaIJ

Esta guía documenta **todos los códigos HTTP, formatos de respuesta, mensajes de error por módulo** y las instrucciones para ejecutar la suite de pruebas en **Postman** sobre el proyecto **Dotaciones FortunaIJ**.

---

## 1. Archivos de pruebas incluidos

El proyecto incluye los archivos en **dos formatos** para que funcionen tanto en **Postman v12 Local View** (estructura YAML nativa en `postman/`) como mediante **importación clásica** (`File -> Import` desde `postman-export/`):

| Ubicación | Formato | Uso recomendado |
| :--- | :--- | :--- |
| [postman/collections/Dotaciones FortunaIJ](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/postman/collections/Dotaciones%20FortunaIJ/.resources/definition.yaml) | Postman v12 YAML (`*.request.yaml`) | Se carga automáticamente en el **Local View** de Postman v12 (5 carpetas, **74 peticiones** con scripts `pm.test`). |
| [Dotaciones_FortunaIJ_Local.environment.yaml](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/postman/environments/Dotaciones_FortunaIJ_Local.environment.yaml) | Postman v12 YAML | Entorno local en **Local View** con `baseUrl`, credenciales y variables encadenadas (`clientToken`, `gerenteToken`, `supplierId`, `productId`). |
| [Dotaciones_FortunaIJ.postman_collection.json](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/postman-export/Dotaciones_FortunaIJ.postman_collection.json) | Postman Collection v2.1.0 JSON | Importación manual clásica en Postman (`File -> Import`) o ejecución con Newman. |
| [Dotaciones_FortunaIJ.postman_environment.json](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/postman-export/Dotaciones_FortunaIJ.postman_environment.json) | Postman Environment JSON | Entorno clásico para importar junto con la colección JSON. |

> **Nota sobre la colección previa:** El archivo raíz [bruno.postman_collection.json](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/bruno.postman_collection.json) únicamente contenía 3 peticiones de autenticación (y un comentario `//` inválido en JSON).

### Preparación rápida para ejecutar en Postman
1. Configurar `.env` (con `URI_MONGO`, `JWT_SECRET`, `SEED_GERENTE_NAME`, `SEED_GERENTE_EMAIL`, `SEED_GERENTE_PASSWORD`) y asegurar que MongoDB esté activo.
2. Crear el usuario `GERENTE_GENERAL` inicial ejecutando:
   ```bash
   npm run seed:gerente
   ```
3. Iniciar el servidor:
   ```bash
   npm run dev
   ```
4. Abrir el proyecto en Postman (Local View) o importar los JSON de `postman-export/`, seleccionar el entorno **Dotaciones FortunaIJ - Local**, ajustar `gerenteEmail` y `gerentePassword` para que coincidan con tu `.env`, y ejecutar la colección en orden (`00` → `04`) desde el **Collection Runner**.

---

## 2. Formatos estándar de respuesta de error

La API utiliza **tres formatos** de cuerpo JSON cuando ocurre un error:

### Formato A — Error general de controlador, middleware o sistema
```json
{
  "msg": "Descripción legible del error"
}
```
Usado por los middlewares de autenticación/autorización, errores globales (`404`/`400`/`500`) y la mayoría de validaciones en controladores.

### Formato B — Error de validación por campo (Mongoose o regla específica)
```json
{
  "<campo>": "Mensaje de error específico para ese campo"
}
```
Se devuelve cuando:
- Falla `passwordRegex` en registro (`{ "password": "..." }`).
- El `code` de un producto ya existe (`{ "code": "Ya existe un material registrado..." }`).
- `handleMongooseError` captura `ValidationError` (puede devolver múltiples claves si fallan varios campos), código `11000` (clave única duplicada en MongoDB) o `CastError`.

### Formato C — Error de stock insuficiente en salidas o producción
```json
{
  "msg": "Stock insuficiente para 'Tela Dril'. Disponible: 10, solicitado: 50",
  "availableStock": 10
}
```
Devuelto con código `400` en `POST /api/inventory/movements/exit` y `POST /api/inventory/movements/production`.

---

## 3. Tabla maestra de códigos HTTP

| Código | Significado | Origen principal en la API |
| :--- | :--- | :--- |
| **400 Bad Request** | Petición inválida | JSON mal formado (`entity.parse.failed`), campos faltantes o tipos no-string (prevención NoSQL injection), formato de `ObjectId` inválido, enums fuera de catálogo, valores numéricos negativos o `<= 0`, intento de editar `stock` vía `PUT`, stock insuficiente, ajuste sin diferencia, o errores de esquema Mongoose (`ValidationError` / `11000`). |
| **401 Unauthorized** | No autenticado | Ausencia del header `Authorization: Bearer <token>`, token JWT alterado/expirado, usuario eliminado/deshabilitado en BD, o credenciales incorrectas en `/login`. |
| **403 Forbidden** | Sin permisos | Usuario autenticado con un rol no permitido para la ruta (ej. rol `CLIENTE` intentando crear/modificar proveedores, productos o consultar `/api/inventory/*`). |
| **404 Not Found** | Recurso o ruta no encontrada | Endpoint inexistente en Express, o ID válido de MongoDB (`24` caracteres hex) cuyo documento no existe o no cumple el estado requerido (ej. ya está inactivo al hacer `DELETE` o ya está activo al hacer `PATCH .../restore`). |
| **500 Internal Server Error** | Error no controlado | Fallo inesperado de base de datos o error no capturado por `handleMongooseError` (ver sección 5 de hallazgos QA). |

---

## 4. Catálogo detallado de errores por módulo

### 4.1 Errores Globales y Middlewares ([src/index.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/index.js), [authenticate.middleware.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/middlewares/authenticate.middleware.js), [authorization.middleware.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/middlewares/authorization.middleware.js))

| Código | Condición | Respuesta JSON exacta |
| :--- | :--- | :--- |
| `400` | Body con JSON sintácticamente inválido (`entity.parse.failed`) | `{ "msg": "El cuerpo de la petición no es un JSON válido" }` |
| `404` | Ruta/método no registrado | `{ "msg": "Ruta <METHOD> <URL> no encontrada" }` |
| `401` | Sin header `Authorization` o sin prefijo `Bearer ` | `{ "msg": "Falta el token. Use el header Authorization: Bearer <token>" }` |
| `401` | Token inválido, alterado o expirado (`1h` de vigencia) | `{ "msg": "Token inválido o expirado" }` |
| `401` | El usuario del token fue eliminado o tiene `status: false` | `{ "msg": "Usuario no registrado o deshabilitado" }` |
| `401` | `authorizationMiddleware` invocado sin `req.userFound` | `{ "msg": "Debe autenticarse primero" }` |
| `403` | Rol del usuario fuera de `[GERENTE_GENERAL, ADMIN_INVENTARIO]` | `{ "msg": "El rol <ROLE> no está autorizado para realizar esta acción" }` |
| `500` | Excepción inesperada en `authMiddleware` o Express | `{ "msg": "No se pudo verificar la autenticación" }` / `{ "msg": "Error interno del servidor" }` |

---

### 4.2 Módulo de Autenticación (`/api/auth`) — [auth.controllers.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/controllers/auth.controllers.js)

#### `POST /api/auth/register`
| Código | Condición | Respuesta JSON |
| :--- | :--- | :--- |
| `400` | Falta `name`, `email` o `password` | `{ "msg": "Los campos name, email y password son obligatorios" }` |
| `400` | Alguno de los 3 campos no es `string` (ej. `{ "$ne": null }`) | `{ "msg": "Los campos name, email y password deben ser texto" }` |
| `400` | Contraseña no cumple `passwordRegex` (8-50 chars, sin espacios, mayúscula, minúscula, número, símbolo) | `{ "password": "La contraseña debe tener entre 8 y 50 caracteres, sin espacios, e incluir una mayúscula, una minúscula, un número y un símbolo" }` |
| `400` | `name` < 3 o > 50 caracteres (Mongoose) | `{ "name": "El nombre debe tener al menos 3 caracteres" }` |
| `400` | `email` no cumple formato `usuario@dominio.ext` (Mongoose) | `{ "email": "El correo electrónico no tiene un formato válido" }` |
| `400` | `email` ya registrado (Mongo `11000`) | `{ "email": "El email '<email>' ya se encuentra registrado" }` |
| `500` | Error interno de BD | `{ "msg": "No se pudo registrar el usuario" }` |

#### `POST /api/auth/login`
| Código | Condición | Respuesta JSON |
| :--- | :--- | :--- |
| `400` | Falta `email` o `password` | `{ "msg": "Los campos email y password son obligatorios" }` |
| `400` | `email` o `password` no son `string` | `{ "msg": "Los campos email y password deben ser texto" }` |
| `401` | Correo inexistente, usuario inactivo o contraseña errónea | `{ "msg": "Credenciales inválidas" }` |
| `500` | Error interno de BD | `{ "msg": "No se pudo iniciar sesión" }` |

#### `GET /api/auth/renew-token`
Solo emite errores `401` o `500` provenientes de `authMiddleware`.

---

### 4.3 Módulo de Proveedores (`/api/suppliers`) — [suppliers.controllers.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/controllers/suppliers.controllers.js)

Todas las rutas exigen `GERENTE_GENERAL` o `ADMIN_INVENTARIO` (`401`/`403` si falla).

| Endpoint | Código | Condición | Respuesta JSON |
| :--- | :--- | :--- | :--- |
| `POST /` | `400` | Falta `name` o `phone` o no son texto no vacío | `{ "msg": "Los campos name y phone son obligatorios y deben ser texto" }` |
| `POST /` | `400` | `suppliedMaterials` no es arreglo o está vacío | `{ "msg": "Debe indicar al menos un material en el arreglo suppliedMaterials" }` |
| `POST /` | `400` | Elementos de `suppliedMaterials` vacíos | `{ "msg": "Los materiales en suppliedMaterials deben ser textos válidos" }` |
| `POST /` | `400` | Validaciones Mongoose (`name` 2-100, `phone` 7-20, `email` regex, `nit` <=25, etc.) o duplicado `11000` en `name` / `nit` | `{ "<campo>": "<mensaje>" }` |
| `GET /:id` | `400` | `:id` no es ObjectId válido | `{ "msg": "El identificador del proveedor no es válido" }` |
| `GET /:id` | `404` | Proveedor no encontrado | `{ "msg": "Proveedor no encontrado" }` |
| `PUT /:id` | `400` | `:id` no es ObjectId válido | `{ "msg": "El identificador del proveedor no es válido" }` |
| `PUT /:id` | `404` | Proveedor no encontrado | `{ "msg": "Proveedor no encontrado" }` |
| `PUT /:id` | `400` | Campos inválidos (`name`, `nit`, `contactName`, `phone`, `email`, `address`, `suppliedMaterials`, `notes`) o errores Mongoose | `{ "msg": "..." }` o `{ "<campo>": "..." }` |
| `DELETE /:id` | `400` | `:id` no es ObjectId válido | `{ "msg": "El identificador del proveedor no es válido" }` |
| `DELETE /:id` | `404` | No existe o ya tiene `status: false` | `{ "msg": "Proveedor no encontrado o ya se encuentra inactivo" }` |
| `PATCH /:id/restore` | `400` | `:id` no es ObjectId válido | `{ "msg": "El identificador del proveedor no es válido" }` |
| `PATCH /:id/restore` | `404` | No existe o ya tiene `status: true` | `{ "msg": "Proveedor no encontrado o ya está activo" }` |

---

### 4.4 Módulo de Productos / Materiales (`/api/products`) — [products.controllers.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/controllers/products.controllers.js)

`GET /` y `GET /:id` requieren sesión activa (`401`). Las demás rutas requieren `GERENTE_GENERAL` o `ADMIN_INVENTARIO` (`401`/`403`).

| Endpoint | Código | Condición | Respuesta JSON |
| :--- | :--- | :--- | :--- |
| `POST /` | `400` | Falta `code`, `name`, `category`, `material` o `color` | `{ "msg": "Los campos code, name, category, material y color son obligatorios y deben ser texto" }` |
| `POST /` | `400` | `category` fuera de `TELAS, HILOS, INSUMOS, CAMISAS, JEANS, BOTAS, OVEROLES, CHAQUETAS, BORDADOS, OTROS` | `{ "msg": "Categoría inválida. Valores permitidos: ..." }` |
| `POST /` | `400` | `unit` fuera de `UNIDAD, METRO, ROLLO, PAR, CAJA, KILOGRAMO, PAQUETE` | `{ "msg": "Unidad inválida. Valores permitidos: ..." }` |
| `POST /` | `400` | `stock`, `minStock` o `unitPrice` < 0 o no numérico | `{ "msg": "Los campos stock, minStock y unitPrice deben ser valores numéricos mayores o iguales a 0" }` |
| `POST /` | `400` | `code` ya registrado | `{ "code": "Ya existe un material registrado con el código '<CODE>'" }` |
| `POST /` | `400` | `supplier` con formato ObjectId inválido | `{ "msg": "El identificador del proveedor no es válido" }` |
| `POST /` | `404` | `supplier` no existe o está inactivo | `{ "msg": "El proveedor especificado no existe o está inactivo" }` |
| `GET /` | `400` | Query `supplier` con formato ObjectId inválido | `{ "msg": "El filtro de proveedor no tiene un formato válido" }` |
| `GET /:id` | `400` | `:id` no es ObjectId válido | `{ "msg": "El identificador del material no es válido" }` |
| `GET /:id` | `404` | No encontrado (o inactivo si consulta un `CLIENTE`) | `{ "msg": "Material o dotación no encontrado" }` |
| `PUT /:id` | `400` | `:id` no es ObjectId válido | `{ "msg": "El identificador del material no es válido" }` |
| `PUT /:id` | `400` | Se envía `stock` en el body | `{ "msg": "No se permite modificar el stock directamente. Utilice los endpoints de entrada, salida o ajuste en /api/inventory/movements" }` |
| `PUT /:id` | `404` | Material o proveedor asociado no encontrado | `{ "msg": "Material o dotación no encontrado" }` / `{ "msg": "El proveedor especificado no existe o está inactivo" }` |
| `PUT /:id` | `400` | Validación de campos o `code` duplicado | `{ "msg": "..." }` o `{ "code": "..." }` |
| `PATCH /:id/min-stock` | `400` | `:id` inválido o `minStock` faltante / `< 0` | `{ "msg": "El identificador del material no es válido" }` / `{ "msg": "El campo minStock es obligatorio y debe ser un número mayor o igual a 0" }` |
| `PATCH /:id/min-stock` | `404` | Material inexistente o inactivo | `{ "msg": "Material no encontrado o inactivo" }` |
| `DELETE /:id` | `400` | `:id` inválido | `{ "msg": "El identificador del material no es válido" }` |
| `DELETE /:id` | `404` | Material inexistente o ya desactivado | `{ "msg": "Material no encontrado o ya fue eliminado" }` |
| `PATCH /:id/restore` | `400` | `:id` inválido | `{ "msg": "El identificador del material no es válido" }` |
| `PATCH /:id/restore` | `404` | Material inexistente o ya activo | `{ "msg": "Material no encontrado o ya está activo" }` |

---

### 4.5 Módulo de Inventario, Movimientos y Alertas (`/api/inventory`) — [inventory.controllers.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/controllers/inventory.controllers.js)

Todas las rutas requieren `GERENTE_GENERAL` o `ADMIN_INVENTARIO` (`401`/`403`).

| Endpoint | Código | Condición | Respuesta JSON |
| :--- | :--- | :--- | :--- |
| `POST /movements/entry` | `400` | `productId` inválido | `{ "msg": "El campo productId es obligatorio y debe ser un ID válido" }` |
| `POST /movements/entry` | `400` | `quantity` no numérico o `<= 0` | `{ "msg": "La cantidad (quantity) debe ser un número mayor a 0" }` |
| `POST /movements/entry` | `400` | `reason` vacío o faltante | `{ "msg": "El motivo de la entrada (reason) es obligatorio" }` |
| `POST /movements/entry` | `400` | `unitCost` `< 0` o no numérico | `{ "msg": "El costo unitario (unitCost) debe ser mayor o igual a 0" }` |
| `POST /movements/entry` | `400` | `supplierId` inválido | `{ "msg": "El identificador del proveedor no es válido" }` |
| `POST /movements/entry` | `404` | Proveedor o material inexistente / inactivo | `{ "msg": "El proveedor indicado no existe o está inactivo" }` / `{ "msg": "Material no encontrado o se encuentra inactivo" }` |
| `POST /movements/exit` | `400` | `productId` inválido / `quantity <= 0` / falta `reason` | `{ "msg": "..." }` |
| `POST /movements/exit` | `404` | Material inexistente o inactivo | `{ "msg": "Material no encontrado o se encuentra inactivo" }` |
| `POST /movements/exit` | `400` | `quantity > stock` disponible | `{ "msg": "Stock insuficiente para '<name>'. Disponible: <n>, solicitado: <m>", "availableStock": <n> }` |
| `POST /movements/production` | `400` | Falta `colorUsed` (además de validaciones de `productId`, `quantity`, stock) | `{ "msg": "El color del material utilizado en producción (colorUsed) es obligatorio" }` |
| `POST /movements/production` | `404` | Material inexistente o inactivo | `{ "msg": "Material no encontrado o se encuentra inactivo" }` |
| `POST /movements/adjustment` | `400` | `newStock < 0` / falta `reason` / `newStock === stock` actual | `{ "msg": "El stock físico ingresado (<n>) es igual al stock actual en sistema" }` |
| `POST /movements/adjustment` | `404` | Material inexistente o inactivo | `{ "msg": "Material no encontrado o se encuentra inactivo" }` |
| `GET /movements` | `400` | Query `productId` o `performedBy` inválido | `{ "msg": "El filtro productId no es válido" }` / `{ "msg": "El filtro performedBy no es válido" }` |
| `GET /movements/product/:productId` | `400` | `:productId` inválido | `{ "msg": "El identificador del material no es válido" }` |
| `GET /movements/product/:productId` | `404` | Material inexistente | `{ "msg": "Material no encontrado" }` |
| `POST /check-availability` | `400` | `items` no es arreglo o está vacío | `{ "msg": "Debe enviar un arreglo items con al menos un elemento { productId, quantity }" }` |
| `POST /check-availability` | `400` | Algún ítem sin `productId` válido o `quantity <= 0` | `{ "msg": "Cada ítem debe contener un productId válido y una quantity numérica mayor a 0" }` |

---

## 5. Hallazgos de QA y posibles fallos detectados en el código

Durante la inspección del código fuente para elaborar esta batería de pruebas se identificaron **5 comportamientos de riesgo o inconsistencias**:

1. **Ajuste de inventario (`POST /api/inventory/movements/adjustment`) sin `handleMongooseError` y con actualización no atómica:**
   - En [inventory.controllers.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/controllers/inventory.controllers.js#L235-L267), el controlador valida `isNonEmptyString(reason)` (`length >= 1`), pero [inventory-movement.model.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/models/inventory-movement.model.js#L69) exige `minlength: 3`.
   - En [inventory-movements.services.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/services/inventory-movements.services.js#L159-L180), primero se actualiza `ProductModel` y luego se crea `InventoryMovementModel`. Si se envía `"reason": "OK"` (2 caracteres), el stock del producto **se modifica en MongoDB**, luego falla la creación del movimiento por `ValidationError` y el `catch` (sin `handleMongooseError`) responde **`500 Internal Server Error`** dejando el stock alterado sin registro en Kardex.

2. **Filtro de fechas inválido en `GET /api/inventory/movements` devuelve `500` en lugar de `400`:**
   - En [inventory-movements.services.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/services/inventory-movements.services.js#L208-L216), `startDate` y `endDate` se pasan directo a `new Date(...)` sin validar si resultan en `Invalid Date`. Un valor como `?startDate=fecha-invalida` provoca un `CastError` en Mongoose y retorna `500` en lugar de `400`.

3. **Inconsistencia en validación de `suppliedMaterials` en `PUT /api/suppliers/:id`:**
   - En [suppliers.controllers.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/controllers/suppliers.controllers.js#L201-L210), si se envía `"suppliedMaterials": ["   "]` (arreglo no vacío de strings en blanco), el filtro lo vacía a `[]` y llega hasta Mongoose devolviendo `{ "suppliedMaterials": "..." }`, mientras que `POST /api/suppliers` devuelve `{ "msg": "Los materiales en suppliedMaterials deben ser textos válidos" }`.

4. **Ítems duplicados en `POST /api/inventory/check-availability`:**
   - En [inventory-movements.services.js](file:///c:/Users/PC/Proyectos/~Dotaciones-Fortuna-IJ/BackEnd_Dotaciones_FortunaIJ/src/services/inventory-movements.services.js#L350-L380), si `items` contiene el mismo `productId` en dos entradas distintas (ej. `6` + `6` cuando el stock es `10`), cada entrada se compara por separado contra `10` y ambas reportan `hasEnoughStock: true`.

5. **Dos formatos distintos de error `400` en el mismo endpoint:**
   - En `/api/auth/register` y `/api/products`, algunas validaciones devuelven `{ "msg": "..." }` y otras `{ "password": "..." }` o `{ "code": "..." }`. El FrontEnd y los scripts de prueba deben verificar la presencia de cualquiera de estas claves.
