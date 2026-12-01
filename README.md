# Los Olivos Indumentaria

Tienda estática servida por Node.js, con catálogo en SQLite, carga de imágenes y panel de inventario.

## Requisitos

- Node.js 18 o superior para ejecutar el servidor local
- npm

## Iniciar

```bash
npm install
npm run admin:setup
npm start
```

El comando de configuración pide la contraseña en la terminal, sin mostrarla, y guarda su hash y el secreto de sesión en `.env`. No compartas ni subas ese archivo. El usuario inicial del panel es `admin`; puedes definir otro con `ADMIN_USERNAME` antes de ejecutar la configuración.

- Tienda: `http://localhost:3000`
- Administración: `http://localhost:3000/admin.html`
- Catálogos: `mujeres.html`, `hombres.html`, `ninos.html`, `ninas.html`, `unisex-ninos.html` y `unisex-adultos.html`

## Productos e inventario

Desde el panel se pueden crear, editar, publicar, archivar o eliminar definitivamente productos, pegar enlaces públicos HTTPS a imágenes alojadas en un servicio externo (por ejemplo, Cloudflare R2), asignarlos a una de las seis categorías (mujer, hombre, niños, niñas, unisex niños o unisex adultos), configurar colores y talles de S a XXXL. En los catálogos se puede elegir color y talle, filtrar por color y talle, y ordenar por nombre o precio. También se pueden registrar reposiciones, ventas presenciales y ajustes. Cada cambio de existencias queda en el historial.

La base SQLite se guarda en `data/shop.sqlite`. Las portadas fijas del sitio están en `assets/` y se incluyen al compilar. Las imágenes nuevas de productos se sirven desde el almacenamiento externo indicado por sus enlaces. Los productos antiguos que todavía usan `/uploads/` requieren conservar ese directorio hasta migrar sus imágenes.

## Consultas de compra por WhatsApp

La bolsa arma un mensaje con los productos elegidos, categorías, colores, talles, cantidades, precios y total estimado para enviarlo a la tienda por WhatsApp. Si la cantidad supera el stock disponible, se muestra un aviso y no se agrega. Al abrir la consulta en WhatsApp, la bolsa se vacía para la próxima compra. La página no procesa pagos; la disponibilidad y el pedido deben confirmarse con la tienda.

## Despliegue

### Cloudflare Pages gratuito

El proyecto incluye un adaptador Pages Functions para la API y una migración D1; no se despliega `server.js` en Pages. El catálogo estático queda en Pages y los productos e inventario se guardan en D1, por lo que sobreviven a los despliegues.

1. Instala las dependencias con `npm install`; no hace falta instalar Wrangler ni Node 22.
2. En el panel de Cloudflare, crea una base de datos D1 y ejecuta el contenido de `migrations/0001_init.sql` en su consola SQL.
3. Si quieres importar la base local `data/shop.sqlite`, ejecuta `npm run d1:export` y ejecuta el SQL generado en `data/d1-import.sql` en la consola D1. Esto importa solo la base local; los datos que estén en Render deben descargarse por separado o volver a cargarse.
4. Crea un proyecto Pages conectado al repositorio. Usa `npm run build:pages` como comando de compilación y `dist` como directorio de salida.
5. En **Settings → Functions → D1 database bindings**, vincula la base como `DB`. Configura el binding en el entorno de producción (y también en Preview si vas a probar despliegues preliminares).
6. Ejecuta `npm run admin:setup` para configurar la contraseña y generar un hash compatible con Cloudflare. En **Settings → Variables and Secrets**, define `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` y `SESSION_SECRET` usando los valores de `.env`; guarda el hash y el secreto como secretos y no los subas al repositorio. El hash está ligado a `SESSION_SECRET`: si cambias ese secreto, genera ambos valores de nuevo con `npm run admin:setup`.
7. Despliega desde Pages y comprueba `https://<tu-sitio>/api/health`.

El servidor local tradicional sigue disponible con `npm start` y usa `data/shop.sqlite`; no emula las Pages Functions ni la base D1.

Las imágenes con enlaces HTTPS externos siguen funcionando. Los productos antiguos que usan rutas `/uploads/` necesitan que actualices sus imágenes a enlaces públicos HTTPS antes de migrar; Pages no conserva el directorio local `uploads/`.

D1 y Workers tienen cuotas gratuitas sujetas a límites de uso que pueden cambiar. Mantén copias de seguridad de tus datos. Si prefieres ejecutar la versión actual sin adaptarla, requiere un servicio Node con almacenamiento persistente; GitHub Pages por sí solo no puede ejecutar la API ni el panel.