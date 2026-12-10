# Cambios de la revisión (2 de diciembre de 2026)

## Usuarios
- `PATCH /:id/status`, `PUT /:id`, `DELETE /:id` y `GET /:id` usan ahora `dbGetUserByIdIncludingInactive`: ya se puede reactivar y editar usuarios inactivos.
- `GET /api/users` acepta `?status=true|false|all` y `?role=`.
- Validación de `ObjectId` en todas las rutas con `:id` (antes algunas daban 500).
- La protección del último gerente solo cuenta cuando el usuario afectado está activo.
- Usa `authorizationMiddleware` común en lugar de un middleware local.
- Saltos de línea normalizados a LF.

## Seguridad y configuración
- `helmet`, límite general y límites estrictos en login, registro y radicación de PQRS (`rate-limit.middleware.js`).
- `JWT_EXPIRES_IN` ahora sí se usa (por defecto 1h).
- `URI_MONGO` obligatoria; se eliminó la conexión silenciosa a localhost.
- Nombre de base de datos unificado en `.env.example`: `pqrsdotacionesfortunaij`.
- Se agregó `.gitattributes` (LF).

## Pedidos e inventario
- Cada venta registra una SALIDA en el Kardex y cada cancelación una ENTRADA.
- Si falla el vaciado del carrito después de crear el pedido, ya no se devuelve el stock.

## PQRS y respuestas JSON
- Los controladores de PQRS usan `pqrs.services.js` (antes estaba sin uso) y validan longitudes.
- Formato único de error: `{ msg, errors? }` (`handleMongooseError` lo produce; se eliminó `statusCode` de PQRS).

## Scripts, Bruno y documentación
- Nuevo `src/scripts/seed-productos-prueba.js` (el script de `package.json` apuntaba a un archivo inexistente).
- Colección de Bruno regenerada por módulos, con entorno `local`, secretos como variables y verificación de códigos HTTP; sin JWT ni contraseñas escritos. Se migró la colección de PQRS y se eliminó `bruno-pqrs-referencia`.
- README actualizado.

## Acciones que debes hacer tú
- Ejecutar `npm install` (nuevas dependencias `helmet` y `express-rate-limit`; actualiza `package-lock.json`).
- Cambiar la contraseña de Atlas y el `JWT_SECRET` si el zip anterior (que incluía `.env`) se compartió.
- Rellenar los secretos del entorno `local` en Bruno.
