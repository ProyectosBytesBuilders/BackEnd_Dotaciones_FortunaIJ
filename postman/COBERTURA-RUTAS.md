# Cobertura de documentación Postman

57 operaciones de Express representadas en 108 solicitudes. La cobertura de documentación no es cobertura de ejecución.

| Método | Ruta | Documentada |
|---|---|---|
| GET | `/health` | Sí |
| POST | `/api/auth/register` | Sí |
| POST | `/api/auth/login` | Sí |
| POST | `/api/auth/forgot-password` | Sí |
| POST | `/api/auth/reset-password` | Sí |
| GET | `/api/auth/renew-token` | Sí |
| PATCH | `/api/auth/profile` | Sí |
| PATCH | `/api/auth/password` | Sí |
| GET | `/api/cart` | Sí |
| POST | `/api/cart/items` | Sí |
| PATCH | `/api/cart/items/:productId` | Sí |
| DELETE | `/api/cart/items/:productId` | Sí |
| DELETE | `/api/cart` | Sí |
| GET | `/api/inventory/summary` | Sí |
| GET | `/api/inventory/alerts/low-stock` | Sí |
| GET | `/api/inventory/movements` | Sí |
| GET | `/api/inventory/movements/product/:productId` | Sí |
| POST | `/api/inventory/movements/entry` | Sí |
| POST | `/api/inventory/movements/exit` | Sí |
| POST | `/api/inventory/movements/production` | Sí |
| POST | `/api/inventory/movements/adjustment` | Sí |
| POST | `/api/inventory/check-availability` | Sí |
| POST | `/api/orders` | Sí |
| GET | `/api/orders/my` | Sí |
| PATCH | `/api/orders/:id/cancel` | Sí |
| GET | `/api/orders` | Sí |
| PATCH | `/api/orders/:id/status` | Sí |
| GET | `/api/orders/:id` | Sí |
| POST | `/api/pqrs` | Sí |
| GET | `/api/pqrs` | Sí |
| GET | `/api/pqrs/my` | Sí |
| PATCH | `/api/pqrs/my/:id` | Sí |
| DELETE | `/api/pqrs/my/:id` | Sí |
| GET | `/api/pqrs/:id` | Sí |
| PUT | `/api/pqrs/:id` | Sí |
| PATCH | `/api/pqrs/:id` | Sí |
| DELETE | `/api/pqrs/:id` | Sí |
| GET | `/api/products/catalog` | Sí |
| GET | `/api/products` | Sí |
| GET | `/api/products/:id` | Sí |
| POST | `/api/products` | Sí |
| PUT | `/api/products/:id` | Sí |
| PATCH | `/api/products/:id/min-stock` | Sí |
| DELETE | `/api/products/:id` | Sí |
| PATCH | `/api/products/:id/restore` | Sí |
| GET | `/api/suppliers` | Sí |
| GET | `/api/suppliers/:id` | Sí |
| POST | `/api/suppliers` | Sí |
| PUT | `/api/suppliers/:id` | Sí |
| DELETE | `/api/suppliers/:id` | Sí |
| PATCH | `/api/suppliers/:id/restore` | Sí |
| GET | `/api/users` | Sí |
| GET | `/api/users/:id` | Sí |
| POST | `/api/users` | Sí |
| PUT | `/api/users/:id` | Sí |
| PATCH | `/api/users/:id/status` | Sí |
| DELETE | `/api/users/:id` | Sí |

| GET | `/api/auth/profile-settings` | Sí |
| PATCH | `/api/auth/profile-settings` | Sí |
