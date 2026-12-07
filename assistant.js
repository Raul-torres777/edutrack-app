// ============================================================================
// CENTRALBOT — ASISTENTE VIRTUAL DE SOPORTE DE LA PLATAFORMA CENTRALEDU LMS
// Estrictamente limitado a resolver dudas sobre el uso de la plataforma.
// Cero claves de API expuestas, respuesta instantánea (<150ms) y conciencia de rol.
// ============================================================================

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function levenshtein1(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++; j++;
    } else {
      edits++;
      if (edits > 1) return 2;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else { i++; j++; }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits;
}

const OFF_TOPIC_PATTERNS = [
  /\b(hazme|resuelveme|contestame|dame las respuestas|respuestas del examen|pasa las respuestas|escribe un ensayo|redactame|traduceme|resume este texto)\b/,
  /\b(cuanto es \d|ecuacion|derivada|integral|capital de|quien gano|clima|receta de|chiste|horoscopo|futbol|partido|pelicula|cancion|codigo en python|programame)\b/
];

const KNOWLEDGE_BASE = [
  {
    id: 'homework_upload',
    roles: ['student', 'all'],
    keywords: ['subir', 'tarea', 'pdf', 'entregar', 'entrega', 'archivo', 'actividad', 'subo', 'enviar tarea'],
    phrases: ['como subo una tarea', 'subir tarea', 'entregar tarea', 'subir pdf', 'reemplazar tarea'],
    title: 'Cómo subir o reemplazar una tarea en PDF',
    answer:
      '1. Entra a tu curso y selecciona la clase que solicita tarea, o ve directo a la pestaña <strong>Tareas</strong> (Kárdex).\n' +
      '2. Toca el botón <strong>Subir</strong> en la actividad correspondiente y elige tu archivo <strong>.PDF</strong> (máx. 10 MB).\n' +
      '3. Si necesitas corregirla antes de que sea calificada, simplemente vuelve a subir el PDF nuevo: el anterior se reemplaza automáticamente.',
    action: { label: 'Ir a Tareas y Kárdex', fn: "switchStudentSubtab('homework')", roles: ['student'] }
  },
  {
    id: 'kardex_grades',
    roles: ['student', 'all'],
    keywords: ['kardex', 'calificacion', 'calificaciones', 'promedio', 'nota', 'notas', 'puntos', 'ponderacion', 'evaluacion'],
    phrases: ['donde veo mis calificaciones', 'ver mi promedio', 'ver kardex', 'mis notas'],
    title: 'Consultar tu Kárdex, calificaciones y promedio',
    answer:
      'En la sección <strong>Tareas</strong> verás una tabla Kárdex por cada materia con:\n' +
      '• Cada elemento evaluable y su valor porcentual.\n' +
      '• Tu estado de entrega y calificación obtenida.\n' +
      '• El <strong>Total / Promedio de la Materia</strong> calculado automáticamente al final de cada tabla.',
    action: { label: 'Ver mi Kárdex', fn: "switchStudentSubtab('homework')", roles: ['student'] }
  },
  {
    id: 'homework_revision',
    roles: ['student', 'all'],
    keywords: ['burbuja', 'roja', 'retroalimentacion', 'comentario', 'comentarios', 'corregir', 'correccion', 'revision', 'exclamacion'],
    phrases: ['que significa la burbuja roja', 'pedir correccion', 'comentarios del maestro', 'ver retroalimentacion'],
    title: 'Retroalimentación y corrección de tareas (💬!)',
    answer:
      'Cuando ves la burbuja roja <strong>💬!</strong> en tu Kárdex, significa que tu instructor dejó comentarios o solicitó una corrección:\n' +
      '1. Toca la burbuja <strong>💬!</strong> para abrir el hilo de retroalimentación de esa tarea.\n' +
      '2. Ahí puedes leer las indicaciones, responder dudas sobre esa actividad y subir tu PDF corregido si se solicitó revisión.',
    action: { label: 'Abrir Tareas', fn: "switchStudentSubtab('homework')", roles: ['student'] }
  },
  {
    id: 'missing_courses',
    roles: ['student', 'all'],
    keywords: ['no veo', 'cursos', 'asignados', 'vacio', 'disponibles', 'aparecen', 'inscribirme', 'inscripcion', 'materia'],
    phrases: ['no veo mis cursos', 'no me aparecen cursos', 'como me inscribo a un curso', 'no tengo cursos'],
    title: '¿Por qué no veo cursos en mi panel?',
    answer:
      'Por seguridad institucional, cada estudiante solo ve las materias que le fueron asignadas explícitamente.\n' +
      '• Si tu cuenta es nueva, solicita a tu <strong>Instructor o Coordinador Escolar</strong> que te asigne tus cursos.\n' +
      '• Si ya te los asignaron, recarga la app o cierra sesión y vuelve a entrar para sincronizarlos al instante.',
    action: { label: 'Hablar con mi Instructor', fn: "switchStudentSubtab('chat')", roles: ['student'] }
  },
  {
    id: 'watch_video',
    roles: ['student', 'all'],
    keywords: ['video', 'clase', 'reproducir', 'ver clase', 'completar', 'leccion', 'progreso', 'avance', 'marcar'],
    phrases: ['como veo mis clases', 'no se reproduce el video', 'como marco clase completada', 'avanzar curso'],
    title: 'Ver clases en video y registrar tu avance',
    answer:
      '1. En <strong>Cursos</strong>, toca <strong>Comenzar Curso</strong> o <strong>Continuar Curso</strong>.\n' +
      '2. Selecciona una lección del temario y reproduce el video directamente en pantalla (sin comerciales).\n' +
      '3. Al terminar la clase, marca la lección como completada para que avance tu barra de progreso y se desbloquee el examen final.',
    action: { label: 'Ir a Mis Cursos', fn: "switchStudentSubtab('courses')", roles: ['student'] }
  },
  {
    id: 'live_sessions',
    roles: ['student', 'instructor', 'all'],
    keywords: ['vivo', 'zoom', 'calendario', 'sesion', 'sesiones', 'horario', 'reunion', 'clase en vivo'],
    phrases: ['donde estan las clases en vivo', 'entrar a zoom', 'ver calendario'],
    title: 'Clases en Vivo y Calendario (Zoom)',
    answer:
      'Entra a la pestaña <strong>En Vivo</strong> para consultar el calendario mensual con los días marcados en azul.\n' +
      '• Cuando una clase esté ocurriendo en ese momento, aparecerá un aviso rojo <strong>● EN VIVO</strong> con el botón directo para entrar a Zoom en un toque.',
    action: { label: 'Abrir En Vivo', fn: "switchStudentSubtab('calendar')", roles: ['student'] }
  },
  {
    id: 'exams',
    roles: ['student', 'all'],
    keywords: ['examen', 'examenes', 'quiz', 'cuestionario', 'aprobar', 'desbloquear', 'final'],
    phrases: ['como hago el examen', 'cuando se desbloquea el examen', 'examen final'],
    title: 'Presentar el Examen Final del curso',
    answer:
      'El <strong>Examen Final</strong> se habilita automáticamente cuando completas el <strong>100%</strong> de las lecciones del curso.\n' +
      '• Una vez desbloqueado, verás el botón <strong>Examen Final</strong> en la tarjeta del curso o al final del temario.\n' +
      '• La calificación se calcula automáticamente al enviar tus respuestas.',
    action: { label: 'Ver Mis Cursos', fn: "switchStudentSubtab('courses')", roles: ['student'] }
  },
  {
    id: 'certificates',
    roles: ['student', 'all'],
    keywords: ['certificado', 'certificados', 'diploma', 'reconocimiento', 'constancia', 'descargar', 'imprimir', 'codigo', 'folio'],
    phrases: ['como descargo mi certificado', 'donde veo mis certificados', 'obtener diploma'],
    title: 'Obtener y descargar tus Certificados',
    answer:
      'Al completar el 100% de un curso y aprobar su Examen Final, tu certificado oficial con código de verificación se genera automáticamente.\n' +
      '• Puedes verlo y descargarlo desde el botón verde <strong>Certificado</strong> en la tarjeta del curso, o en <strong>Mi Perfil</strong> (círculo con tu inicial arriba a la derecha).',
    action: { label: 'Abrir Mi Perfil', fn: 'openStudentProfileModal()', roles: ['student'] }
  },
  {
    id: 'academic_forum',
    roles: ['student', 'instructor', 'all'],
    keywords: ['foro', 'foros', 'duda', 'dudas', 'pregunta', 'preguntas', 'academica', 'vigente', 'espera', 'terminado'],
    phrases: ['como pregunto una duda', 'foro academico', 'nueva duda'],
    title: 'Foros de Dudas Académicas por materia',
    answer:
      'Dentro de la pestaña <strong>Tareas</strong> (en la parte inferior) encontrarás tus <strong>Foros de Dudas</strong> agrupados por materia.\n' +
      '• Toca <strong>+ Nueva Duda Académica</strong>, elige la materia y escribe tu consulta.\n' +
      '• Cada duda muestra su estado: <em>Vigente</em>, <em>En espera</em> o <em>Terminado</em>.',
    action: { label: 'Ir a Foros y Tareas', fn: "switchStudentSubtab('homework')", roles: ['student'] }
  },
  {
    id: 'instructor_chat',
    roles: ['student', 'instructor', 'all'],
    keywords: ['chat', 'mensaje', 'mensajes', 'hablar', 'escribir', 'profesor', 'maestro', 'instructor', 'contacto'],
    phrases: ['como hablo con mi maestro', 'enviar mensaje al instructor', 'abrir chat'],
    title: 'Chat directo con tu Instructor',
    answer:
      'Usa la pestaña <strong>Chat</strong> para enviar mensajes privados en tiempo real a los instructores de tus cursos, sin necesidad de compartir teléfonos personales.\n' +
      '• Los mensajes no leídos aparecen con un globito rojo en el ícono de Chat.',
    action: { label: 'Ir al Chat', fn: "switchStudentSubtab('chat')", roles: ['student'] }
  },
  {
    id: 'announcements',
    roles: ['student', 'instructor', 'all'],
    keywords: ['anuncio', 'anuncios', 'noticia', 'noticias', 'aviso', 'avisos', 'comunicado', 'tablon'],
    phrases: ['donde veo los anuncios', 'avisos de la escuela'],
    title: 'Tablón de Anuncios y Noticias',
    answer:
      'En la pestaña <strong>Anuncios</strong> encontrarás los comunicados generales de la institución y los avisos específicos de tus cursos.\n' +
      '• Cuando hay anuncios nuevos sin leer, verás el contador rojo en el ícono de megáfono.',
    action: { label: 'Ver Anuncios', fn: "switchStudentSubtab('announcements')", roles: ['student'] }
  },
  {
    id: 'profile_matricula',
    roles: ['student', 'all'],
    keywords: ['perfil', 'matricula', 'numero', 'espacio', 'cuota', 'mb', 'datos', 'telefono', 'correo'],
    phrases: ['donde veo mi matricula', 'abrir mi perfil', 'cuanto espacio tengo'],
    title: 'Mi Perfil, Matrícula y Cuota de PDFs',
    answer:
      'Toca el <strong>círculo con tu inicial</strong> en la esquina superior derecha para abrir <strong>Mi Perfil</strong>.\n' +
      'Ahí puedes consultar tu matrícula institucional, tus avances por materia, tus certificados obtenidos y cuánto espacio llevas usado de tu cuota de tareas PDF.',
    action: { label: 'Abrir Mi Perfil', fn: 'openStudentProfileModal()', roles: ['student', 'instructor', 'coordinator', 'admin'] }
  },
  {
    id: 'password_reset',
    roles: ['all'],
    keywords: ['contrasena', 'password', 'clave', 'olvide', 'recuperar', 'restablecer', 'cambiar clave', 'acceso'],
    phrases: ['olvide mi contrasena', 'como cambio mi contrasena', 'no puedo entrar'],
    title: 'Recuperar o restablecer tu contraseña',
    answer:
      '1. En la pantalla de inicio de sesión, toca el enlace <strong>¿Olvidaste tu contraseña?</strong>.\n' +
      '2. Ingresa tu correo electrónico registrado y te enviaremos un enlace seguro a tu bandeja de entrada (revisa también Spam).\n' +
      '3. Abre el enlace y escribe tu nueva contraseña.'
  },
  {
    id: 'register_account',
    roles: ['all'],
    keywords: ['registrarme', 'registro', 'crear cuenta', 'nueva cuenta', 'cuenta nueva', 'inscribir'],
    phrases: ['como me registro', 'como crear cuenta'],
    title: 'Crear una cuenta de Estudiante',
    answer:
      'En la pantalla principal toca la pestaña <strong>Registrarse</strong> y llena tu nombre completo, correo electrónico, celular, fecha de nacimiento (para tu matrícula) y contraseña.\n' +
      '• Si tu escuela ya te dio de alta desde Control Escolar, solo entra directo en <strong>Ingresar</strong> con el correo y contraseña inicial que te entregaron.'
  },
  {
    id: 'install_android',
    roles: ['all'],
    keywords: ['instalar', 'android', 'celular', 'app', 'aplicacion', 'descargar app', 'honor', 'samsung', 'telefono'],
    phrases: ['como instalo la app en android', 'descargar aplicacion', 'instalar en celular'],
    title: 'Instalar CentralEdu como App en Android',
    answer:
      '1. Abre CentralEdu en <strong>Google Chrome</strong> en tu celular Android.\n' +
      '2. Toca el botón <strong>Instalar App</strong> (ícono de descarga arriba) o el menú <strong>⋮</strong> de Chrome → <strong>Instalar aplicación / Agregar a pantalla principal</strong>.\n' +
      '3. Quedará con su ícono de CentralEdu en tu pantalla como una app nativa.'
  },
  {
    id: 'install_iphone',
    roles: ['all'],
    keywords: ['iphone', 'ios', 'ipad', 'apple', 'safari', 'pantalla de inicio'],
    phrases: ['como instalo en iphone', 'funciona en iphone', 'agregar a pantalla de inicio'],
    title: 'Instalar CentralEdu en iPhone o iPad',
    answer:
      '1. Abre la plataforma en <strong>Safari</strong> (en iPhone debe hacerse desde Safari).\n' +
      '2. Toca el botón <strong>Compartir</strong> (cuadro con flecha hacia arriba) en la parte inferior.\n' +
      '3. Selecciona <strong>Agregar a pantalla de inicio</strong> → <strong>Agregar</strong>.\n' +
      '• Al abrirla desde ese ícono, funciona a pantalla completa y además te permite activar notificaciones push.'
  },
  {
    id: 'push_notifications',
    roles: ['all'],
    keywords: ['notificacion', 'notificaciones', 'push', 'campana', 'campanita', 'alertas', 'avisos celular'],
    phrases: ['como activo notificaciones', 'no me llegan notificaciones', 'activar campanita'],
    title: 'Activar Notificaciones Push en tu dispositivo',
    answer:
      'Toca el ícono de la <strong>campanita 🔔</strong> en la barra superior y acepta el permiso de notificaciones.\n' +
      '• En <strong>iPhone (iOS 16.4+)</strong>, primero debes instalar la app con <em>Safari → Agregar a pantalla de inicio</em> y abrirla desde el ícono para que aparezca la campanita.'
  },
  {
    id: 'theme_toggle',
    roles: ['all'],
    keywords: ['oscuro', 'claro', 'tema', 'modo', 'luna', 'sol', 'color', 'blanco', 'negro'],
    phrases: ['cambiar a modo oscuro', 'modo claro', 'cambiar tema'],
    title: 'Cambiar entre Modo Claro y Modo Oscuro',
    answer:
      'Toca el ícono de la <strong>luna / sol</strong> en la barra superior para alternar entre tema oscuro y tema claro al instante. Tu preferencia se guarda automáticamente en tu dispositivo.'
  },
  {
    id: 'privacy_delete',
    roles: ['all'],
    keywords: ['privacidad', 'politica', 'eliminar cuenta', 'borrar cuenta', 'dar de baja', 'baja cuenta'],
    phrases: ['politica de privacidad', 'como elimino mi cuenta', 'borrar mi cuenta'],
    title: 'Política de Privacidad y Eliminación de Cuenta',
    answer:
      '• Puedes consultar la <strong>Política de Privacidad</strong> desde el enlace en la pantalla de inicio de sesión.\n' +
      '• Para solicitar la baja definitiva de tu cuenta, abre <strong>Mi Perfil</strong> y desplázate hasta el botón <strong>Solicitar eliminación de cuenta</strong>.',
    action: { label: 'Ver Política de Privacidad', fn: 'openPrivacyPolicyModal()', roles: ['all'] }
  },
  // --- INSTRUCTOR ---
  {
    id: 'ins_create_course',
    roles: ['instructor', 'admin'],
    keywords: ['crear curso', 'nuevo curso', 'portada', 'modulo', 'temario', 'leccion', 'editar curso', 'examen instructor'],
    phrases: ['como creo un curso', 'agregar clase', 'cambiar portada', 'crear examen'],
    title: 'Crear y editar cursos, portadas y exámenes (Instructor)',
    answer:
      '1. En el <strong>Panel Instructor → Mis Cursos</strong>, haz clic en <strong>+ Crear Nuevo Curso</strong>.\n' +
      '2. Agrega título, categoría, dificultad y sube una <strong>imagen de portada</strong> (se optimiza automáticamente).\n' +
      '3. Dentro del curso agrega módulos, clases (con video, PDF o tarea) y configura las preguntas del <strong>Examen Final</strong>.'
  },
  {
    id: 'ins_upload_drive',
    roles: ['instructor', 'admin'],
    keywords: ['drive', 'google drive', 'mp4', 'subir video', 'video sin anuncios', 'puente', 'grabar clase'],
    phrases: ['como subo un video', 'subir video a drive', 'videos sin comerciales'],
    title: 'Subir videos .MP4 y PDFs sin comerciales a Google Drive',
    answer:
      '1. Al agregar o editar una clase, elige el origen <strong>Subir archivo a Google Drive Escolar</strong>.\n' +
      '2. Selecciona tu video <strong>.MP4</strong> o documento <strong>.PDF</strong> desde tu computadora.\n' +
      '3. CentralEdu lo sube automáticamente a la carpeta de la materia en Drive con barra de progreso, lo reproduce sin anuncios y gasta <strong>0 MB</strong> del servidor.'
  },
  {
    id: 'ins_grade_homework',
    roles: ['instructor', 'admin'],
    keywords: ['calificar', 'revisar tareas', 'corregir alumno', 'entregas', 'calificacion alumno'],
    phrases: ['como califico tareas', 'pedir correccion a un alumno', 'revisar pdf'],
    title: 'Calificar tareas y pedir correcciones (Instructor)',
    answer:
      '1. Entra a <strong>Panel Instructor → Revisión de Tareas</strong>.\n' +
      '2. Abre el PDF del alumno y elige <strong>Calificar</strong> (ingresa nota + retroalimentación) o <strong>Corregir</strong> si deseas que mejore su entrega antes de la calificación definitiva.\n' +
      '3. También puedes conversar con el alumno dentro de la burbuja de comentarios de cada entrega.'
  },
  {
    id: 'ins_live_session',
    roles: ['instructor', 'admin'],
    keywords: ['programar clase', 'agendar', 'crear zoom', 'nueva sesion'],
    phrases: ['como programo una clase en vivo', 'agendar clase zoom'],
    title: 'Programar una Clase en Vivo (Zoom)',
    answer:
      '1. Ve a <strong>Panel Instructor → Clases en Vivo</strong> y haz clic en <strong>+ Programar Sesión</strong>.\n' +
      '2. Indica título, curso, fecha, hora, duración y enlace de Zoom.\n' +
      '3. La sesión aparecerá de inmediato en el calendario de tus alumnos y activará la alerta <strong>● EN VIVO</strong> cuando inicie.'
  },
  // --- ADMIN / COORDINATOR ---
  {
    id: 'admin_bulk_users',
    roles: ['admin', 'coordinator'],
    keywords: ['masiva', 'excel', 'csv', 'lista', 'importar', 'agregar usuarios', 'dar de alta', 'crear alumno', 'plantilla'],
    phrases: ['como cargo una lista de excel', 'agregar usuarios', 'carga masiva', 'importar alumnos'],
    title: 'Registrar 1 usuario o importar lista masiva desde Excel',
    answer:
      '1. En <strong>Panel Admin → Control Escolar y Usuarios</strong>, haz clic en el botón verde <strong>+ Agregar Usuarios</strong>.\n' +
      '2. Elige <strong>Agregar 1 Usuario</strong> o <strong>Lista Masiva (Excel / CSV)</strong> (puedes descargar la plantilla, subir un .CSV o copiar y pegar filas directo desde Excel).\n' +
      '3. Marca los cursos a asignar y al terminar descarga el <strong>Excel con Accesos</strong> (Matrícula, Correo y Contraseña inicial) para entregar a la escuela.',
    action: { label: 'Abrir + Agregar Usuarios', fn: 'openAdminAddUsersModal()', roles: ['admin', 'coordinator'] }
  },
  {
    id: 'admin_manage_users',
    roles: ['admin', 'coordinator'],
    keywords: ['asignar', 'suspender', 'bloquear', 'pago', 'baja', 'exportar', 'rol', 'coordinador', 'promover'],
    phrases: ['como asigno cursos', 'como bloqueo un alumno', 'suspender por falta de pago', 'exportar lista'],
    title: 'Asignar cursos, suspender por pagos y exportar reportes',
    answer:
      'En <strong>Control Escolar y Usuarios</strong> usa las pestañas por rol (<em>Estudiantes, Instructores, Coordinadores</em>):\n' +
      '• <strong>Asignar Cursos:</strong> individual con el botón de la fila o masivo seleccionando varios alumnos.\n' +
      '• <strong>Suspender / Reactivar:</strong> bloquea el acceso por falta de pago en 1 clic sin perder historial.\n' +
      '• <strong>Exportar Excel:</strong> descarga matrículas, cursos y avances en cualquier momento.'
  },
  {
    id: 'admin_storage',
    roles: ['admin'],
    keywords: ['almacenamiento', 'servidor', 'bolsa', 'gb', 'topes', 'cuota', 'espacio', 'puente drive'],
    phrases: ['como funciona el almacenamiento', 'topes por escuela', 'cuanto espacio queda'],
    title: 'Control de Almacenamiento y Topes (Super Admin)',
    answer:
      'En la parte superior del <strong>Panel Admin</strong> puedes monitorear el espacio real de tu servidor y la bolsa asignada a la escuela.\n' +
      '• Ajusta cuota por alumno (MB), máximo por PDF, bolsa escolar (GB) y la URL del puente de Google Drive, luego da clic en <strong>Guardar Topes</strong>.\n' +
      '• Mantén desmarcada la casilla de videos .MP4 locales para que los videos siempre vayan a Drive sin gastar espacio del servidor.'
  }
];

function getActiveRole() {
  try {
    const raw = localStorage.getItem('edutrack_current_user');
    if (raw) {
      const u = JSON.parse(raw);
      if (u && u.role) return u.role;
    }
  } catch (e) {}
  return 'guest';
}

function getQuickChipsForRole(role) {
  if (role === 'admin' || role === 'coordinator') {
    return [
      '¿Cómo cargo una lista de Excel?',
      '¿Cómo asigno cursos?',
      '¿Cómo suspendo por falta de pago?',
      '¿Cómo funciona el almacenamiento?'
    ];
  }
  if (role === 'instructor') {
    return [
      '¿Cómo subo un video sin anuncios?',
      '¿Cómo califico tareas?',
      '¿Cómo programo una clase Zoom?',
      '¿Cómo creo un curso?'
    ];
  }
  if (role === 'student') {
    return [
      '¿Cómo subo una tarea PDF?',
      '¿Dónde veo mi Kárdex?',
      '¿Cómo descargo mi certificado?',
      '¿Cómo instalo la app en iPhone?'
    ];
  }
  return [
    '¿Cómo me registro?',
    'Olvidé mi contraseña',
    '¿Cómo instalo en Android?',
    '¿Cómo instalo en iPhone?'
  ];
}

function findBestAnswer(query, role) {
  const norm = normalizeText(query);
  if (!norm) return null;

  // Saludos simples
  if (/^(hola|buenos dias|buenas tardes|buenas noches|hey|que tal|buenas|saludos|palomita)\b/.test(norm) && norm.split(' ').length <= 4) {
    return {
      title: '¡Hola! Soy Palomita',
      answer:
        'Soy tu asistente virtual para ayudarte con cualquier duda sobre <strong>cómo usar la plataforma</strong> (cursos, tareas PDF, Kárdex, exámenes, certificados, notificaciones, clases en vivo o administración).\n\n' +
        'Escríbeme tu duda o toca uno de los accesos rápidos de abajo.'
    };
  }

  if (/^(gracias|muchas gracias|excelente|perfecto|listo|ok|vale)\b/.test(norm) && norm.split(' ').length <= 4) {
    return {
      title: '¡Con gusto!',
      answer: 'Aquí sigue Palomita para ayudarte cuando tengas cualquier otra duda sobre cómo usar CentralEdu.'
    };
  }

  // Bloqueo estricto de temas ajenos a la plataforma (tareas escolares, respuestas de examen, trivia)
  for (const rx of OFF_TOPIC_PATTERNS) {
    if (rx.test(norm)) {
      return {
        title: 'Soy Palomita · Solo soporte de la plataforma',
        answer:
          'Solo puedo ayudarte con dudas sobre el uso de CentralEdu, así que <strong>no resuelvo tareas, exámenes ni temas externos</strong>.\n' +
          '• Si tienes una duda sobre el contenido de una materia, usa el <strong>Foro de Dudas</strong> o el <strong>Chat con tu Instructor</strong>.\n' +
          '• Si necesitas ayuda con algún botón o función de CentralEdu, dime qué intentas hacer y te guío paso a paso.',
        action: role === 'student' ? { label: 'Ir al Chat con Instructor', fn: "switchStudentSubtab('chat')", roles: ['student'] } : null
      };
    }
  }

  const tokens = norm.split(' ').filter(t => t.length >= 2);
  let best = null;
  let bestScore = 0;

  for (const entry of KNOWLEDGE_BASE) {
    let score = 0;

    // Coincidencia de frases exactas (alto peso)
    for (const ph of entry.phrases || []) {
      const pNorm = normalizeText(ph);
      if (norm.includes(pNorm)) score += 10;
    }

    // Coincidencia de palabras clave (exacta, prefijo o 1 error de dedo)
    for (const kw of entry.keywords || []) {
      const kNorm = normalizeText(kw);
      if (kNorm.includes(' ')) {
        if (norm.includes(kNorm)) score += 6;
        continue;
      }
      for (const tok of tokens) {
        if (tok === kNorm) {
          score += 4;
        } else if (tok.length >= 4 && kNorm.length >= 4 && (tok.startsWith(kNorm) || kNorm.startsWith(tok))) {
          score += 2.5;
        } else if (tok.length >= 5 && kNorm.length >= 5 && levenshtein1(tok, kNorm) <= 1) {
          score += 2.2;
        }
      }
    }

    // Prioridad ligera si coincide con el rol actual
    if (score > 0 && entry.roles && (entry.roles.includes(role) || entry.roles.includes('all'))) {
      score += 1.2;
    }

    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }

  if (best && bestScore >= 3.2) {
    return best;
  }

  return {
    title: 'Solo puedo orientarte sobre CentralEdu',
    answer:
      'No identifiqué esa consulta como una función de la plataforma. Recuerda que únicamente ayudo con <strong>dudas de uso de CentralEdu</strong>, por ejemplo:\n' +
      '• Subir tareas PDF, ver Kárdex o burbuja de retroalimentación (💬!)\n' +
      '• Ver clases, Zoom en vivo, exámenes o descargar certificados\n' +
      '• Instalar la app en Android/iPhone, activar notificaciones o recuperar contraseña\n' +
      '• Subir videos a Drive o importar listas de Excel (Docentes / Admin)'
  };
}

let aiHelpInitialized = false;

function appendBubble(sender, title, htmlBody, action, role) {
  const list = document.getElementById('ai-help-messages');
  if (!list) return;

  const wrap = document.createElement('div');
  wrap.className = `ai-help-msg ${sender === 'user' ? 'is-user' : 'is-bot'}`;

  if (sender === 'user') {
    wrap.innerHTML = `<div class="ai-help-bubble">${escapeHtml(htmlBody)}</div>`;
  } else {
    const formatted = String(htmlBody || '').replace(/\n/g, '<br>');
    let actionBtn = '';
    if (action && action.fn && (!action.roles || action.roles.includes('all') || action.roles.includes(role))) {
      actionBtn = `
        <button type="button" class="ai-help-action-btn" onclick="runAiHelpAction(${JSON.stringify(action.fn).replace(/"/g, '&quot;')})">
          ${escapeHtml(action.label)} <i class="fas fa-arrow-right"></i>
        </button>
      `;
    }
    wrap.innerHTML = `
      <div class="ai-help-bubble">
        ${title ? `<div class="ai-help-bubble-title">${escapeHtml(title)}</div>` : ''}
        <div>${formatted}</div>
        ${actionBtn}
      </div>
    `;
  }

  list.appendChild(wrap);
  list.scrollTop = list.scrollHeight;
}

function renderQuickChips() {
  const chipsBox = document.getElementById('ai-help-chips');
  if (!chipsBox) return;
  const role = getActiveRole();
  const chips = getQuickChipsForRole(role);
  chipsBox.innerHTML = chips.map(q =>
    `<button type="button" class="ai-help-chip" onclick="askAiHelpAssistant('${q.replace(/'/g, "\\'")}')">${escapeHtml(q)}</button>`
  ).join('');
}

window.runAiHelpAction = function(fnCode) {
  window.toggleAiHelpPanel(false);
  try {
    if (fnCode === 'openStudentProfileModal()' && typeof window.openStudentProfileModal === 'function') {
      window.openStudentProfileModal();
    } else if (fnCode === 'openPrivacyPolicyModal()' && typeof window.openPrivacyPolicyModal === 'function') {
      window.openPrivacyPolicyModal();
    } else if (fnCode === 'openAdminAddUsersModal()' && typeof window.openAdminAddUsersModal === 'function') {
      window.openAdminAddUsersModal();
    } else {
      const m = fnCode.match(/^switchStudentSubtab\('([a-z]+)'\)$/);
      if (m && typeof window.switchStudentSubtab === 'function') {
        window.switchStudentSubtab(m[1]);
      }
    }
  } catch (e) {
    console.warn('Error ejecutando acción del asistente:', e);
  }
};

window.askAiHelpAssistant = function(presetText) {
  const input = document.getElementById('ai-help-input');
  const text = typeof presetText === 'string' ? presetText.trim() : (input ? input.value.trim() : '');
  if (!text) return;
  if (input && typeof presetText !== 'string') input.value = '';

  const role = getActiveRole();
  appendBubble('user', '', text, null, role);

  // Pequeña pausa natural para sensación fluida de asistente
  setTimeout(() => {
    const res = findBestAnswer(text, role);
    if (res) {
      appendBubble('bot', res.title, res.answer, res.action || null, role);
    }
  }, 160);
};

window.toggleAiHelpPanel = function(forceState) {
  const panel = document.getElementById('ai-help-panel');
  const fab = document.getElementById('ai-help-fab');
  if (!panel) return;
  const nextOpen = typeof forceState === 'boolean' ? forceState : !panel.classList.contains('open');
  panel.classList.toggle('open', nextOpen);
  if (fab) fab.classList.toggle('is-open', nextOpen);

  if (nextOpen) {
    renderQuickChips();
    const list = document.getElementById('ai-help-messages');
    if (list && !aiHelpInitialized) {
      aiHelpInitialized = true;
      const role = getActiveRole();
      const roleLabel = role === 'admin'
        ? 'Administrador'
        : (role === 'coordinator' ? 'Coordinador' : (role === 'instructor' ? 'Instructor' : 'Estudiante'));
      appendBubble(
        'bot',
        '¡Hola! Soy Palomita',
        `Soy tu asistente virtual de CentralEdu${role !== 'guest' ? ` (modo <strong>${roleLabel}</strong>)` : ''}.\n` +
        'Pregúntame cualquier duda sobre <strong>cómo usar la plataforma</strong> o toca una sugerencia abajo.',
        null,
        role
      );
    }
    const input = document.getElementById('ai-help-input');
    if (input && window.innerWidth > 768) {
      setTimeout(() => input.focus(), 180);
    }
  }
};

export function initPlatformAssistant() {
  renderQuickChips();
}
