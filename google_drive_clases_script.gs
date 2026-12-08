/**
 * ============================================================================
 * PUENTE DE SUBIDA DIRECTA A GOOGLE DRIVE ESCOLAR — CENTRALEDU LMS
 * ============================================================================
 * INSTRUCCIONES RÁPIDAS (2 MINUTOS):
 * 1. Entra a https://script.google.com con la cuenta de Gmail/Google Drive donde
 *    se guardarán los videos y documentos de las clases, y haz clic en "Nuevo proyecto".
 * 2. En el menú izquierdo, haz clic en el botón "+" junto a "Servicios",
 *    selecciona "Drive API" y haz clic en "Agregar".
 * 3. Borra el código de ejemplo, pega TODO este archivo y guarda (icono de disquete).
 * 4. Arriba a la derecha haz clic en "Implementar" -> "Nueva implementación":
 *    - Tipo: "Aplicación web"
 *    - Ejecutar como: "Yo"
 *    - Quién tiene acceso: "Cualquier persona"
 *    Haz clic en "Implementar", autoriza tu cuenta (Configuración avanzada -> Ir al proyecto)
 *    y copia la "URL de la aplicación web" (termina en /exec).
 * 5. Pega esa URL en CentralEdu -> Pestaña Admin -> Control de Almacenamiento ->
 *    "URL Puente Google Drive Escolar" y presiona "Guardar Topes". ¡Listo!
 * ============================================================================
 */

const SECRET_TOKEN = 'centraledu-drive-2026';
const ROOT_FOLDER_NAME = 'CentralEdu - Clases Escolares';

function doGet() {
  // Referencia explícita a DriveApp para asegurar permisos completos al autorizar
  const rootName = ROOT_FOLDER_NAME;
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: rootName, status: 'activo' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);

    if (!body || body.token !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: 'Token de seguridad inválido.' });
    }

    if (body.action === 'initUpload') {
      return handleInitResumableUpload(body);
    }

    if (body.action === 'finalizeUpload') {
      return handleFinalizeUpload(body);
    }

    return jsonResponse({ ok: false, error: 'Acción no reconocida: ' + body.action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function getOrCreateSubfolder(parentFolder, folderName) {
  const cleanName = String(folderName || 'General').trim() || 'General';
  const iter = parentFolder.getFoldersByName(cleanName);
  if (iter.hasNext()) {
    return iter.next();
  }
  return parentFolder.createFolder(cleanName);
}

function handleInitResumableUpload(body) {
  const courseName = String(body.courseName || 'General').trim();
  const fileName = String(body.fileName || ('Clase-' + Date.now() + '.mp4')).trim();
  const mimeType = String(body.mimeType || 'video/mp4').trim();
  const origin = String(body.origin || '').trim();

  // 1. Obtener o crear carpeta raíz y subcarpeta de la materia en Google Drive
  const rootIter = DriveApp.getFoldersByName(ROOT_FOLDER_NAME);
  const rootFolder = rootIter.hasNext() ? rootIter.next() : DriveApp.createFolder(ROOT_FOLDER_NAME);
  const courseFolder = getOrCreateSubfolder(rootFolder, courseName);
  const folderId = courseFolder.getId();

  // 2. Crear sesión de subida directa (Resumable Upload) sin límite de 50 MB
  //    copyRequiresWriterPermission: true bloquea descarga, copiado e impresión para estudiantes
  const metadata = {
    name: fileName,
    parents: [folderId],
    mimeType: mimeType,
    copyRequiresWriterPermission: true
  };

  const headers = {
    Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
    'X-Upload-Content-Type': mimeType
  };
  if (origin) {
    headers.Origin = origin;
  }

  const response = UrlFetchApp.fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
    {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      headers: headers,
      payload: JSON.stringify(metadata),
      muteHttpExceptions: true
    }
  );

  const code = response.getResponseCode();
  const resHeaders = response.getAllHeaders();
  const uploadUrl = resHeaders.Location || resHeaders.location || '';

  if (code < 200 || code >= 300 || !uploadUrl) {
    return jsonResponse({
      ok: false,
      error: 'No se pudo iniciar sesión en Drive API (Verifica haber agregado el servicio "Drive API" en Servicios +): ' + response.getContentText()
    });
  }

  return jsonResponse({
    ok: true,
    uploadUrl: uploadUrl,
    folderId: folderId,
    fileName: fileName
  });
}

function handleFinalizeUpload(body) {
  let file = null;

  if (body.fileId) {
    file = DriveApp.getFileById(String(body.fileId));
  } else if (body.folderId && body.fileName) {
    const folder = DriveApp.getFolderById(String(body.folderId));
    const files = folder.getFilesByName(String(body.fileName));
    if (files.hasNext()) {
      file = files.next();
    }
  }

  if (!file) {
    return jsonResponse({ ok: false, error: 'No se localizó el archivo recién subido en Google Drive.' });
  }

  // Configurar permiso automático: Cualquier persona con el enlace puede ver (0 comerciales en reproductor)
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const id = file.getId();

  // Bloquear descarga, impresión y copiado para todos los espectadores/estudiantes
  lockFileAgainstDownload(id);

  return jsonResponse({
    ok: true,
    fileId: id,
    viewUrl: 'https://drive.google.com/file/d/' + id + '/view',
    previewUrl: 'https://drive.google.com/file/d/' + id + '/preview',
    downloadBlocked: true
  });
}

function lockFileAgainstDownload(fileId) {
  try {
    UrlFetchApp.fetch(
      'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId),
      {
        method: 'patch',
        contentType: 'application/json; charset=UTF-8',
        headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
        payload: JSON.stringify({ copyRequiresWriterPermission: true }),
        muteHttpExceptions: true
      }
    );
  } catch (e) {}
}

/**
 * EJECUTAR UNA VEZ DESDE EL EDITOR DE APPS SCRIPT (botón "Ejecutar")
 * Bloquea la descarga en TODOS los videos y PDFs que ya hayas subido antes
 * dentro de la carpeta "CentralEdu - Clases Escolares".
 */
function protegerTodosLosArchivosExistentes() {
  const rootIter = DriveApp.getFoldersByName(ROOT_FOLDER_NAME);
  if (!rootIter.hasNext()) return;
  const rootFolder = rootIter.next();
  let count = 0;

  function processFolder(folder) {
    const files = folder.getFiles();
    while (files.hasNext()) {
      const f = files.next();
      lockFileAgainstDownload(f.getId());
      count++;
    }
    const subs = folder.getFolders();
    while (subs.hasNext()) {
      processFolder(subs.next());
    }
  }

  processFolder(rootFolder);
  Logger.log('Archivos protegidos contra descarga: ' + count);
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
