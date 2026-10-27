<?php
require_once __DIR__ . '/../db/autenticacion.php';

if (!isset($_SESSION['usuario_id'])) {
    header('Location: LoginUsuario.php');
    exit;
}

$mensajes = [
    'insertado' => ['Usuario insertado correctamente.', false],
    'datos' => ['Escribe un usuario y una contraseña válidos.', true],
    'error' => ['No se pudo completar la operación. Revisa la conexión y la tabla de la base de datos.', true],
    'metodo' => ['Envía el formulario para continuar.', true],
    'actualizado' => ['Cambios guardados correctamente.', false],
];
$estado = $_GET['estado'] ?? '';
$aviso = is_string($estado) ? ($mensajes[$estado] ?? null) : null;
?>
<!doctype html>
<html lang="es">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Usuarios</title>
    <style>
        * { box-sizing: border-box; }
        body {
            min-height: 100vh;
            margin: 0;
            display: grid;
            place-items: center;
            padding: 24px;
            background: #f3f4f6;
            color: #1f2937;
            font: 16px/1.5 system-ui, sans-serif;
        }
        main {
            width: min(100%, 900px);
            padding: 28px;
            border-radius: 12px;
            background: #fff;
            box-shadow: 0 8px 24px #00000012;
        }
        h1 { margin: 0 0 20px; font-size: 1.5rem; }
        label { display: block; margin: 14px 0 6px; font-weight: 600; }
        input, button {
            width: 100%;
            min-height: 44px;
            padding: 10px 12px;
            border: 1px solid #d1d5db;
            border-radius: 7px;
            font: inherit;
        }
        button {
            margin-top: 20px;
            border: 0;
            background: #2563eb;
            color: #fff;
            cursor: pointer;
            font-weight: 600;
        }
        button:disabled { cursor: wait; opacity: .65; }
        .mensaje { margin: 16px 0 0; color: #15803d; }
        .error { color: #b91c1c; }
        .barra-sesion { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
        .barra-sesion form { margin: 0; }
        .boton-secundario { width: auto; margin: 0; }
        .seccion-usuarios { margin-top: 36px; }
        .tabla-contenedor { overflow-x: auto; }
        table { width: 100%; border-collapse: collapse; text-align: left; }
        th, td { padding: 10px; border-bottom: 1px solid #e5e7eb; }
        td input { min-width: 150px; }
        td button { min-width: 90px; margin: 0; }
        #estado-tabla { min-height: 24px; }
        @media (max-width: 560px) {
            main { padding: 20px; }
            th, td { padding: 8px; }
        }
    </style>
</head>
<body>
    <main>
        <div class="barra-sesion">
            <h1>Insertar usuario</h1>
            <form action="../db/loginUsuario.php" method="post">
                <input type="hidden" name="accion" value="salir">
                <input type="hidden" name="token_csrf" value="<?= htmlspecialchars(tokenCsrf(), ENT_QUOTES, 'UTF-8') ?>">
                <button class="boton-secundario" type="submit">Cerrar sesión</button>
            </form>
        </div>
        <form action="../db/insertarUsuario.php" method="post">
            <input type="hidden" name="accion" value="insertar">
            <input type="hidden" name="token_csrf" value="<?= htmlspecialchars(tokenCsrf(), ENT_QUOTES, 'UTF-8') ?>">
            <label for="usuario">Usuario</label>
            <input id="usuario" name="usuario" type="text" maxlength="100" autocomplete="username" required>

            <label for="contrasena">Contraseña</label>
            <input id="contrasena" name="contrasena" type="password" autocomplete="new-password" required>

            <button type="submit">Insertar</button>
        </form>

        <?php if ($aviso !== null): ?>
            <p class="mensaje<?= $aviso[1] ? ' error' : '' ?>" role="status">
                <?= htmlspecialchars($aviso[0], ENT_QUOTES, 'UTF-8') ?>
            </p>
        <?php endif; ?>

        <section class="seccion-usuarios" aria-labelledby="titulo-usuarios">
            <h2 id="titulo-usuarios">Usuarios registrados</h2>
            <p id="estado-tabla" role="status" aria-live="polite">Cargando usuarios...</p>
            <div class="tabla-contenedor">
                <table>
                    <thead>
                        <tr>
                            <th scope="col">ID</th>
                            <th scope="col">Usuario</th>
                            <th scope="col">Nueva contraseña</th>
                            <th scope="col">Acciones</th>
                        </tr>
                    </thead>
                    <tbody id="lista-usuarios"></tbody>
                </table>
            </div>
        </section>
    </main>
    <script>
        const listaUsuarios = document.querySelector('#lista-usuarios');
        const estadoTabla = document.querySelector('#estado-tabla');
        const urlUsuarios = '../db/insertarUsuario.php';

        async function obtenerTokenCsrf() {
            const respuesta = await fetch(`${urlUsuarios}?accion=token`, {
                credentials: 'same-origin',
                cache: 'no-store'
            });
            const resultado = await respuesta.json();
            if (!respuesta.ok || !resultado.success || !resultado.token_csrf) {
                throw new Error(resultado.message || 'La sesión expiró. Recarga la página e inicia sesión de nuevo.');
            }

            return resultado.token_csrf;
        }

        async function cargarUsuarios() {
            estadoTabla.classList.remove('error');
            estadoTabla.textContent = 'Cargando usuarios...';

            try {
                const respuesta = await fetch(`${urlUsuarios}?accion=listar`, {
                    credentials: 'same-origin',
                    cache: 'no-store'
                });
                const resultado = await respuesta.json();
                if (!respuesta.ok || !resultado.success) {
                    throw new Error(resultado.message || 'No se pudieron cargar los usuarios.');
                }

                listaUsuarios.replaceChildren();
                for (const usuario of resultado.usuarios) {
                    const fila = document.createElement('tr');
                    const celdaId = document.createElement('td');
                    celdaId.textContent = usuario.id;
                    fila.append(celdaId);

                    const celdaNombre = document.createElement('td');
                    const campoNombre = document.createElement('input');
                    campoNombre.type = 'text';
                    campoNombre.maxLength = 100;
                    campoNombre.value = usuario.nombre;
                    campoNombre.setAttribute('aria-label', `Nombre del usuario ${usuario.id}`);
                    celdaNombre.append(campoNombre);
                    fila.append(celdaNombre);

                    const celdaContrasena = document.createElement('td');
                    const campoContrasena = document.createElement('input');
                    campoContrasena.type = 'password';
                    campoContrasena.autocomplete = 'new-password';
                    campoContrasena.placeholder = 'Dejar sin cambio';
                    campoContrasena.setAttribute('aria-label', `Nueva contraseña del usuario ${usuario.id}`);
                    celdaContrasena.append(campoContrasena);
                    fila.append(celdaContrasena);

                    const celdaAccion = document.createElement('td');
                    const botonGuardar = document.createElement('button');
                    botonGuardar.type = 'button';
                    botonGuardar.textContent = 'Guardar';
                    botonGuardar.addEventListener('click', () => guardarUsuario(
                        usuario.id,
                        campoNombre,
                        campoContrasena,
                        botonGuardar
                    ));
                    celdaAccion.append(botonGuardar);

                    const botonEliminar = document.createElement('button');
                    botonEliminar.type = 'button';
                    botonEliminar.textContent = 'Eliminar';
                    botonEliminar.style.backgroundColor = '#b91c1c';
                    botonEliminar.addEventListener('click', () => eliminarUsuario(
                        usuario.id,
                        usuario.nombre,
                        botonEliminar
                    ));
                    celdaAccion.append(botonEliminar);
                    fila.append(celdaAccion);
                    listaUsuarios.append(fila);
                }

                estadoTabla.textContent = resultado.usuarios.length
                    ? ''
                    : 'Todavía no hay usuarios registrados.';
            } catch (error) {
                estadoTabla.textContent = error.message || 'No se pudieron cargar los usuarios.';
                estadoTabla.classList.add('error');
            }
        }

        async function guardarUsuario(id, campoNombre, campoContrasena, boton) {
            boton.disabled = true;
            estadoTabla.classList.remove('error');
            estadoTabla.textContent = 'Guardando cambios...';

            try {
                const datos = new FormData();
                datos.set('token_csrf', await obtenerTokenCsrf());
                datos.set('accion', 'editar');
                datos.set('id', id);
                datos.set('usuario', campoNombre.value);
                datos.set('contrasena', campoContrasena.value);

                const respuesta = await fetch(urlUsuarios, {
                    method: 'POST',
                    body: datos,
                    credentials: 'same-origin'
                });
                const resultado = await respuesta.json();
                if (!respuesta.ok || !resultado.success) {
                    throw new Error(resultado.message || 'No se pudieron guardar los cambios.');
                }

                await cargarUsuarios();
                estadoTabla.textContent = resultado.message;
            } catch (error) {
                estadoTabla.textContent = error.message || 'No se pudieron guardar los cambios.';
                estadoTabla.classList.add('error');
            } finally {
                boton.disabled = false;
            }
        }

        async function eliminarUsuario(id, nombre, boton) {
            if (!window.confirm(`¿Seguro que quieres eliminar al usuario "${nombre}"? Esta acción no se puede deshacer.`)) {
                return;
            }

            boton.disabled = true;
            estadoTabla.classList.remove('error');
            estadoTabla.textContent = 'Eliminando usuario...';

            try {
                const datos = new FormData();
                datos.set('token_csrf', await obtenerTokenCsrf());
                datos.set('accion', 'eliminar');
                datos.set('id', id);

                const respuesta = await fetch(urlUsuarios, {
                    method: 'POST',
                    body: datos,
                    credentials: 'same-origin'
                });
                const resultado = await respuesta.json();
                if (!respuesta.ok || !resultado.success) {
                    throw new Error(resultado.message || 'No se pudo eliminar el usuario.');
                }

                await cargarUsuarios();
                estadoTabla.textContent = resultado.message;
            } catch (error) {
                estadoTabla.textContent = error.message || 'No se pudo eliminar el usuario.';
                estadoTabla.classList.add('error');
            } finally {
                boton.disabled = false;
            }
        }

        cargarUsuarios();
    </script>
</body>
</html>
