# Receptor de clientes (Apps Script)
Actualiza y despliega este receptor **antes** de publicar los cambios de la página web.

1. Abre la planilla de Niebla > Extensiones > Apps Script, borra el contenido de `Código.gs` y pega todo `clientes.gs`; guarda.
2. Implementar > Gestionar implementaciones > selecciona la aplicación web existente > Editar (lápiz) > Versión: **Nueva versión** > Implementar. Así se mantiene la URL que usa el sitio.
   - Solo si es la primera implementación: Implementar > Nueva implementación > tipo «Aplicación web». Ejecutar como: **Yo**; Quién tiene acceso: **Cualquier usuario**. Implementar y autoriza con tu cuenta.
3. Autoriza el envío de correos: en el editor selecciona `revisarCumpleanos` y pulsa **Ejecutar**; revisa los permisos y autoriza. Si ese día hay cumpleaños, esta prueba enviará el aviso a Niebla.
4. Los encabezados `Clientes!N1` (`correo`) y `Clientes!O1` (`cumpleanos`) y la pestaña `Baraja` se crean automáticamente con el primer registro correspondiente. No dejes otros datos en las columnas N y O.
5. La URL debe terminar en `/exec` y ser la misma en `APPS_SCRIPT_URL` de `app.js` y `club.js`. Si cambia, actualízala en ambos; publica la página solo cuando esté aprobado.
6. **Aviso diario (opcional):** en Apps Script > Activadores (reloj) > Añadir activador > función `revisarCumpleanos` > origen del evento **Según tiempo** > temporizador de días > elige la hora > Guardar. Comprueba la zona horaria **America/Santiago** en Configuración del proyecto.
7. Por defecto solo Niebla recibe el aviso de cumpleaños en `NOTIFICAR_A`. Para saludar también por correo a cada cliente, cambia `ENVIAR_SALUDO_CLIENTE` a `true`, guarda y publica una nueva versión como en el paso 2.
8. Si cambias los premios, actualiza `BARAJA_PREMIOS` tanto en `app.js` como en `clientes.gs` y vuelve a desplegar. En `Baraja`, `enviado = NO` indica que el correo no se pudo enviar.
