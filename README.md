# Los Olivos Indumentaria

Tienda estática servida por Node.js, con catálogo en SQLite, carga de imágenes y panel de inventario.

## Requisitos

- Node.js 18 o superior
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

La base SQLite se guarda en `data/shop.sqlite`. Las imágenes nuevas se sirven desde el almacenamiento externo indicado por sus enlaces. Los productos antiguos que todavía usan `/uploads/` requieren conservar ese directorio hasta migrar sus imágenes.

## Consultas de compra por WhatsApp

La bolsa arma un mensaje con los productos elegidos, categorías, colores, talles, cantidades, precios y total estimado para enviarlo a la tienda por WhatsApp. Si la cantidad supera el stock disponible, se muestra un aviso y no se agrega. Al abrir la consulta en WhatsApp, la bolsa se vacía para la próxima compra. La página no procesa pagos; la disponibilidad y el pedido deben confirmarse con la tienda.

## Despliegue

Antes de publicar en internet, usa HTTPS, define secretos únicos en variables de entorno, limita el acceso al panel y configura respaldos protegidos para `data/` y el almacenamiento externo de imágenes. Conserva `uploads/` mientras haya productos antiguos que dependan de esa carpeta. SQLite está pensado para una instancia pequeña; para varias instancias usa una base de datos de servidor.