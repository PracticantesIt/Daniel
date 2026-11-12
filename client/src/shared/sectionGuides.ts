import type { ModuleKey } from './modules';

export interface SectionGuideStep {
  readonly title: string;
  readonly description: string;
}

export interface SectionGuideDefinition {
  readonly title: string;
  readonly steps: readonly [SectionGuideStep, SectionGuideStep, SectionGuideStep];
}

function equipmentGuide(
  title: string,
  currency: 'MXN' | 'USD',
  searchFields: string,
): SectionGuideDefinition {
  return {
    title,
    steps: [
      {
        title: 'Encuentra el equipo',
        description:
          'Busca por ' +
          searchFields +
          '. Selecciona una fila para consultar sus datos o editarlos, según tus permisos.',
      },
      {
        title: 'Captura sin salir del formulario',
        description:
          'Con permiso de edición, usa Agregar equipo o Actualizar equipo. Puedes escribir para buscar modelos, áreas y ubicaciones, y agregar las opciones que falten.',
      },
      {
        title: 'Prepara la hoja de resguardo',
        description:
          'En Resguardo, revisa fecha, modelo y precio en ' +
          currency +
          '. Elige un precio guardado o escribe uno manual y utiliza Generar y descargar PDF.',
      },
    ],
  };
}

const guides: Readonly<Record<ModuleKey, SectionGuideDefinition>> = {
  home: {
    title: 'Tu punto de partida',
    steps: [
      {
        title: 'Elige dónde trabajar',
        description:
          'Entra a Laptops, PCs, Teléfonos u Otros dispositivos desde las tarjetas o el menú. Cada sección muestra sus propios equipos.',
      },
      {
        title: 'Encuentra y abre un registro',
        description:
          'Usa la búsqueda del inventario y selecciona una fila. Los campos se cargan para consulta o edición, según el acceso de tu cuenta.',
      },
      {
        title: 'Completa la tarea',
        description:
          'Guarda los cambios del equipo o abre Resguardo para preparar su PDF. Base de conocimiento reúne las áreas, los modelos y los lugares.',
      },
    ],
  },
  laptops: equipmentGuide('Trabaja con laptops', 'USD', 'Id, serie, modelo o responsable'),
  pcs: equipmentGuide('Trabaja con PCs', 'USD', 'Id, serie, modelo o responsable'),
  telefonos: equipmentGuide('Trabaja con teléfonos', 'MXN', 'Id, IMEI, número, modelo o responsable'),
  otros: equipmentGuide(
    'Trabaja con otros dispositivos',
    'USD',
    'Id, modelo o responsable',
  ),
  conocimiento: {
    title: 'Administra los datos del inventario',
    steps: [
      {
        title: 'Elige el catálogo',
        description:
          'Áreas, Modelos y Lugares tienen su propia tabla. Selecciona una fila para cargar sus datos en el formulario de esa columna.',
      },
      {
        title: 'Agrega o actualiza',
        description:
          'Con permiso de edición, escribe el nombre y usa Agregar. Para modificar el registro seleccionado, utiliza Actualizar. Los modelos también tienen tipo y marca.',
      },
      {
        title: 'Retira una opción cuando haga falta',
        description:
          'Eliminar retira la opción activa y conserva los equipos que la utilizan. Puedes encontrarla en Mostrar inactivos y recuperarla con Actualizar.',
      },
    ],
  },
  configuraciones: {
    title: 'Configura los catálogos y precios',
    steps: [
      {
        title: 'Abre el catálogo que necesitas',
        description:
          'Selecciona Modelos, Marcas, Áreas, Ubicaciones o Precios. Usa la búsqueda para localizar el dato que quieres consultar o editar.',
      },
      {
        title: 'Amplía las opciones',
        description:
          'Con permiso de edición, agrega un modelo con su tipo y marca, o crea un área o una ubicación. Las opciones estarán disponibles al registrar equipos.',
      },
      {
        title: 'Guarda precios para reutilizarlos',
        description:
          'En Precios puedes guardar varios importes por modelo. El resguardo de teléfonos usa MXN y el de cómputo USD; el sistema no convierte las monedas.',
      },
    ],
  },
  historico: {
    title: 'Consulta qué cambió',
    steps: [
      {
        title: 'Localiza el cambio',
        description:
          'Utiliza la búsqueda y los filtros de fecha Desde y Hasta para encontrar los movimientos que necesitas revisar.',
      },
      {
        title: 'Abre el detalle',
        description:
          'Selecciona Ver cambio para consultar la información anterior y posterior, junto con la cuenta y la fecha del movimiento.',
      },
      {
        title: 'Conserva una copia de la consulta',
        description:
          'Exportar página CSV descarga las filas de la página visible. El histórico es de consulta y sus eventos no se editan ni se eliminan.',
      },
    ],
  },
  activos: {
    title: 'Documenta el ciclo de un activo',
    steps: [
      { title: 'Abre un activo', description: 'Busca equipos existentes o agrega información, software y otros activos en el registro.' },
      { title: 'Completa su clasificación', description: 'Registra propietario, clasificación e impacto. Desde un activo de información puedes vincular sus activos de apoyo.' },
      { title: 'Documenta las evidencias', description: 'Usa Pendientes para localizar fichas y movimientos que requieren atención. En Bajas de personal registra devoluciones y confirmaciones de retiro de accesos con el folio de RH.' },
    ],
  },
  reasignaciones: {
    title: 'Sigue los cambios de custodio',
    steps: [
      { title: 'Revisa las fechas', description: 'Abre un equipo en Reasignaciones para ver quién lo recibió y cuándo se cerró cada asignación.' },
      { title: 'Consulta los equipos a cargo', description: 'Por responsable reúne las asignaciones vigentes de cada persona para facilitar la devolución.' },
      { title: 'Revisa coincidencias', description: 'Posibles duplicados agrupa códigos o series parecidos. En Nombres repetidos puedes comparar las áreas y los Id de los responsables.' },
    ],
  },
  admins: {
    title: 'Gestiona el acceso administrativo',
    steps: [
      {
        title: 'Consulta las cuentas',
        description:
          'Este apartado es exclusivo para administradores. Busca una cuenta y filtra por estado para ver quién tiene acceso.',
      },
      {
        title: 'Crea un administrador',
        description:
          'Usa Agregar administrador, escribe el usuario y confirma una contraseña de al menos 8 caracteres. Después selecciona Crear administrador.',
      },
      {
        title: 'Mantén los accesos al día',
        description:
          'Editar permite actualizar los datos y el estado de una cuenta. Al desactivarla se retira su acceso al sistema.',
      },
    ],
  },
};

export function getSectionGuide(moduleKey: ModuleKey): SectionGuideDefinition {
  return guides[moduleKey];
}
