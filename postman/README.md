# Postman — API REST, trimestre V

Importar **Fortuna_IJ.postman_collection.json** y **Fortuna_IJ.postman_environment.json** con Import en Postman. Seleccionar el entorno Fortuna IJ - Local (configurar). La base es http://localhost:3000; no incluye credenciales. Introducir correo y contraseña de las cuentas de prueba localmente, mantener los valores de secretos sin compartir ni exportar. Las solicitudes de login guardan el JWT e ID en el entorno; se envía Authorization: Bearer automáticamente en cada petición privada según rol. No utilizar Runner sobre toda la colección: hay escenarios alternativos y operaciones destructivas. Usar exclusivamente una base de pruebas para POST/PUT/PATCH/DELETE. La colección cubre 57 operaciones de Express en 108 solicitudes, verificadas estáticamente por npm test; no todas fueron ejecutadas desde Postman.

## Evidencias mínimas de sustentación

| Solicitud | Resultado esperado |
|---|---|
| 10 Evidencias HTTP y CORS / 01 Health | 200 |
| 10 / 02 Registro inválido | 400 |
| 10 / 03 Privada sin JWT | 401 |
| 10 / 04 Ruta inexistente | 404 |
| 10 / 05 Preflight autorizado | 204 y cabecera Access-Control-Allow-Origin |
| 10 / 06 Origen prohibido | 403 |
| 1 Auth / Login según el rol | 200 y token, ocultar token antes de tomar captura |
| 2 Users / Listar activos | 200 con gerente, 403 con cliente |
| Backend/test/app.test.js | 500 controlado por fallo de persistencia simulado |

HTTP 500 se prueba mediante inyección de fallo del modelo en memoria; no se añade una ruta deliberadamente vulnerable ni se desconecta Atlas. Los códigos HTTP son el estado de la respuesta, no es necesario incluirlos dentro del cuerpo JSON. Ver COBERTURA-RUTAS.md. Para documentación interactiva, Postman permite abrir la descripción, cuerpos y ejemplos de cada solicitud importada. No se ha publicado una URL pública de documentación.
