import type { ModuleKey } from './modules';

export interface SectionGuideStep {
  readonly title: string;
  readonly description: string;
}

export interface SectionGuideDefinition {
  readonly title: string;
  readonly steps: readonly [SectionGuideStep, ...SectionGuideStep[]];
}

function equipmentGuide(
  title: string,
  currency: 'MXN' | 'USD',
  purchaseFields: string,
): SectionGuideDefinition {
  return {
    title,
    steps: [
      {
        title: 'Registrar compra',
        description:
          'Busca el equipo antes de darlo de alta. Captura '+purchaseFields+' y la fecha de compra. Se guardará en Almacén.',
      },
      {
        title: 'Asignar un equipo disponible',
        description:
          'Elige el equipo y registra responsable, nómina, área y lugar. Pulsa Guardar asignación.',
      },
      {
        title: 'Hoja de resguardo',
        description:
          'Abre Resguardo en la fila del equipo. Revisa la fecha, el modelo y el precio en '+currency+
          '. Para firmar por correo, pulsa Generar resguardo digital.',
      },
      {
        title: 'Enviar para firma',
        description:
          'En Firmas del resguardo, envía el enlace por correo. Cuando todos los responsables firmen, consulta Resguardos firmados.',
      },
    ],
  };
}

export const equipmentGuides = {
  LAPTOP: equipmentGuide('Registro y entrega de laptops','USD','el modelo y el número de serie'),
  PC: equipmentGuide('Registro y entrega de PCs','USD','el modelo y el número de serie'),
  TELEFONO: equipmentGuide('Registro y entrega de teléfonos','MXN','el modelo, la serie y el IMEI'),
  OTRO: equipmentGuide('Registro y entrega de otros dispositivos','USD','el modelo y los datos del dispositivo'),
};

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
  laptops: equipmentGuides.LAPTOP,
  pcs: equipmentGuides.PC,
  telefonos: equipmentGuides.TELEFONO,
  otros: equipmentGuides.OTRO,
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
  licencias: {
    title: 'Administra las licencias',
    steps: [
      { title:'Registra la licencia', description:'Captura producto, modalidad, vigencia, cupos o cobertura y referencia de compra.' },
      { title:'Controla los cupos', description:'Abre una licencia para asignar a una persona o equipo. Confirma el retiro antes de liberar su cupo.' },
      { title:'Conserva las vigencias', description:'Revisa las próximas a vencer. Usa Renovar para agregar un periodo y consulta el histórico desde la misma ficha.' },
    ],
  },
  ayuda: {
    title: 'Entiende el recorrido de un equipo',
    steps: [
      { title: 'Elige una etapa', description: 'Selecciona una de las seis etapas, de la compra a la baja, o deja que el recorrido avance solo. Puedes pausarlo cuando quieras.' },
      { title: 'Revisa dónde se hace', description: 'Cada etapa indica la sección y la acción que la completan, con un enlace directo.' },
      { title: 'Confirma tu base', description: 'Verifica si trabajas en Base vieja o Base nueva. Cada una tiene su color y su prefijo de folio.' },
    ],
  },
  activos: {
    title: 'Documenta el ciclo de un activo',
    steps: [
      { title: 'Abre un activo', description: 'Busca por responsable o equipo en Registro. Usa Generar acta para seleccionar varias devoluciones de la misma persona.' },
      { title: 'Consulta el histórico', description: 'Filtra los movimientos y cambios por responsable, serial, área o fecha. Abre los detalles de un movimiento para revisar su evidencia.' },
      { title: 'Documenta las evidencias', description: 'Usa Pendientes para localizar fichas que requieren atención. Abre la ficha del equipo para devolverlo, imprimir el comprobante para RH o registrar una baja segura.' },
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
