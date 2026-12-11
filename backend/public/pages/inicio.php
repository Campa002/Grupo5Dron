<div class="inicio-pagina">
    <header class="mb-4">
        <p class="etiqueta">Grupo 5 · EEST N° 1 Vicente López</p>
        <h1 class="h3 fw-bold text-uppercase">Control del dron</h1>
        <p class="text-body-secondary mb-0 solo-apk">Conectá el celular al WiFi del Tello y entrá a la cabina. No hace falta internet ni cuenta.</p>
        <p class="text-body-secondary mb-0 solo-web">Acá practicás con un dron simulado: la cabina es la misma que la de la app.</p>
    </header>

    <p class="alert alert-info small solo-web" data-aviso-web></p>
    <a href="#/dron" class="btn btn-primary btn-lg w-100 py-3 mb-3">Entrar a la cabina</a>
    <p class="small text-body-secondary mb-4">Video, botones de mando<span class="con-seguimiento">, inclinación del celular y seguimiento de personas u objetos</span>.</p>

    <div class="con-seguimiento mb-5">
        <a href="#/seguimiento" class="btn btn-outline-primary w-100 mb-2">Probar seguimiento con la cámara</a>
        <p class="small text-body-secondary mb-0">Sin el dron: el celular hace de dron y dice qué haría. No mueve el dron.</p>
    </div>

    <!-- Modo técnico: pantallas de prueba y diagnóstico -->
    <div class="solo-tecnico">
        <p class="etiqueta">Modo técnico</p>
        <div class="list-group">
            <a href="#/prueba-tello" class="list-group-item list-group-item-action py-3">
                <span class="d-block fw-semibold">Prueba Tello</span>
                <span class="d-block small text-body-secondary">Revisa la conexión, la batería, los datos y el video sin despegar.</span>
            </a>
            <a href="#/sensores" class="list-group-item list-group-item-action py-3">
                <span class="d-block fw-semibold">Sensores</span>
                <span class="d-block small text-body-secondary">Inclinación en vivo y diagnóstico de los sensores del celular.</span>
            </a>
        </div>
    </div>

    <!-- Qué versión está instalada (la escribe el CI en js/version.js; app.js la completa) -->
    <p class="small text-body-secondary mt-5 mb-0" data-version-app></p>
</div>
