# Catálogos del inventario

En **Configuraciones → Agregar modelo**, un administrador o técnico puede elegir Laptop, PC, Teléfono u Otros dispositivos y escribir libremente el nombre y la marca. La marca admite sugerencias del catálogo y texto nuevo; si no existe, se crea en la misma transacción que el modelo. Los lectores conservan acceso de consulta.

No existe una lista cerrada de fabricantes ni una expresión regular que limite nombres comerciales. Se aceptan Unicode, acentos y signos, con los límites de las columnas: 150 caracteres para modelo y 100 para marca. Se rechazan campos vacíos, caracteres de control, tipos ajenos a las cuatro secciones y campos adicionales.

`POST /api/catalogs/models` recibe `{ "name": "Modelo", "brand": "Marca", "type": "OTRO" }`. Requiere sesión, rol ADMIN o TECNICO, origen válido y token CSRF. La respuesta contiene `{ model, created }`: 201 para alta y 200 si el mismo modelo/tipo/marca ya existe. Un reintento no duplica el modelo ni su auditoría. Los modelos inactivos existentes mantienen su estado.

Las consultas usan parámetros. La API revalida al actor dentro de la transacción y registra `MODELO_CREADO` junto con el alta; si falla la auditoría, se revierten también el modelo y la marca nueva. Los IDs BIGINT se envían como cadenas decimales para conservar su precisión.

No se requiere una migración SQL nueva: utiliza las tablas `marcas`, `modelos` y `tipos_equipo` ya instaladas. Se publica mediante el workflow FTP existente en `/public_html/Daniel/inventarioIt/`.

Validación: pruebas de autenticación, CSRF, permisos, texto libre, límites de longitud, Unicode, duplicados y rollback con MariaDB 11.8.9. La vista se comprobó con datos ficticios locales; no se insertan marcas de prueba en producción.
