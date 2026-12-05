# Club Dulce Sall — cambios de plan (fase de diseño)
Estado: propuesta técnica, sin operaciones de cobro ni cambios de suscripción habilitados.

## Primera etapa recomendada
- El titular accede desde su enlace personal Wallet o mediante un mecanismo de autenticación adecuado. La identificación pública por DNI no autoriza cambios de plan.
- Mostrar plan vigente, fecha de vencimiento, planes disponibles, importe mensual nuevo y fecha efectiva. No modificar el plan actual al mostrar la comparación.
- Primera versión: cambio en la próxima renovación. Se conservan los beneficios ya abonados hasta el vencimiento. Sin prorrateos, cobros de diferencia ni devoluciones automáticas.
- Antes de implementar la confirmación, verificar con la API productiva de Mercado Pago el comportamiento de actualización de una suscripción individual: importe, próxima fecha de débito, consentimiento requerido y respuesta al cambiar el importe. Si requiere nueva autorización, diseñar el traspaso sin solapar renovaciones.
- Guardar la solicitud de cambio con identificador idempotente, miembro, suscripción actual, plan anterior/nuevo, precios y beneficios capturados, fecha efectiva, consentimiento y estado. No aplicar beneficios nuevos hasta verificar el pago correspondiente.
- Evitar carreras con webhooks, cancelaciones, cobros manuales y cambios de precios. Conservar el historial financiero y los sellos.
- Ante un cobro rechazado, cancelación, timeout o discrepancia, dejar estado explícito y no iniciar otro débito automáticamente. La conciliación debe poder resolver la solicitud.
- Probar ascenso y descenso de plan, repetición de eventos, pago rechazado, cancelación anterior al cambio y ausencia de cobro doble. Sólo después habilitar el botón de cambio.

## Segunda etapa opcional
Cambio inmediato con diferencia proporcional, previa definición de la política comercial y de cómo considerar beneficios ya utilizados. No se implementa en esta actualización.
