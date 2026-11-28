---
name: integrar-pagos-whatsapp
description: 'Integra medios de pago y contacto por WhatsApp en tiendas web. Úsala para añadir botones de pago, checkout, enlaces wa.me, mensajes de consulta o compra y validar el flujo en móvil. No asumas un proveedor ni credenciales.'
argument-hint: 'Indica el proveedor de pago, los métodos deseados y el número de WhatsApp con código de país, si ya están definidos.'
---

# Integrar pagos y contacto por WhatsApp

## Objetivo

Añadir a una tienda web un flujo claro para pagar y contactar por WhatsApp, respetando la arquitectura existente y sin manejar datos de tarjeta directamente en el sitio.

## Procedimiento

1. **Inspecciona el proyecto.** Identifica páginas de catálogo y producto, carrito, tecnologías, estilos compartidos y cualquier flujo de checkout existente. Determina si el sitio es estático o cuenta con backend. Conserva los patrones visuales y de navegación existentes.
2. **Aclara los datos que bloquean la implementación.** Confirma el país/moneda, proveedor y métodos de pago, cómo se determina el importe, dónde debe iniciar el pago y el número de WhatsApp en formato internacional. Si faltan datos, pregunta antes de inventarlos; puedes avanzar con una integración preparada para configuración, pero no publiques enlaces ficticios.
3. **Elige una integración adecuada.** Usa la documentación oficial vigente del proveedor. Para una tienda sin backend, prefiere un enlace o checkout alojado por el proveedor. Si se necesita crear sesiones de pago, validar importes o procesar webhooks, requiere un backend y secretos en variables de entorno; no pongas claves privadas en HTML, JavaScript del navegador ni repositorio.
4. **Implementa el flujo mínimo coherente.** Coloca controles reconocibles para cada método disponible y un contacto por WhatsApp cerca de la decisión de compra. El enlace de WhatsApp debe usar `https://wa.me/<numero>` con el número internacional sin `+`, espacios ni guiones, y un mensaje opcional codificado con `encodeURIComponent`. Incluye contexto útil en el mensaje solo si esos datos existen; no incluyas información sensible.
5. **Mantén la integridad del pago.** No recopiles ni almacenes datos de tarjeta propios. No presentes una redirección, clic del cliente o parámetro de URL como confirmación de pago. Muestra el estado pagado únicamente cuando lo confirme el proveedor mediante un mecanismo confiable (por ejemplo, webhook validado en el servidor); de otro modo, deja claro que el pago está pendiente de confirmación.
6. **Comprueba la experiencia y los enlaces.** Verifica que los botones tengan etiquetas claras, funcionen con teclado, sean utilizables en pantallas pequeñas y no rompan la navegación existente. Revisa el formato del número, la codificación del mensaje, destino de checkout y estados de éxito/cancelación disponibles. Ejecuta las pruebas o comprobaciones de build que ya use el proyecto.
7. **Cierra con un resumen verificable.** Indica qué métodos quedaron integrados, qué información o configuración sigue pendiente, dónde deben configurarse secretos de servidor y qué pruebas se ejecutaron. No afirmes que una transacción real funciona si no se comprobó en el entorno de pruebas del proveedor.

## Criterios de finalización

- Los datos reales del comercio y del proveedor se confirmaron o quedaron identificados como pendientes.
- El cliente puede abrir el checkout configurado y contactar al número correcto por WhatsApp.
- No se exponen secretos ni se manejan datos de tarjeta en el frontend.
- El estado de pago no se considera confirmado basándose solo en acciones del navegador.
- La experiencia funciona en móvil y se validaron los enlaces y pruebas disponibles.