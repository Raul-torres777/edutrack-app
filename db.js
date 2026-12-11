// Configuración de Supabase
const SUPABASE_URL = 'https://fegbjrmzgxpdllianhfy.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Evh8a4ODcKE72arLSSeStw_Flous6TL';

let supabaseClient = null;

// 1. Verificar si Supabase JS UMD está cargado en window
if (typeof window !== 'undefined' && window.supabase && typeof window.supabase.createClient === 'function') {
  try {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  } catch (err) {
    console.warn('Error al instanciar window.supabase:', err);
  }
}

// 2. Fallback dummy client si Supabase no se encuentra para garantizar que db.js no rompa la app
if (!supabaseClient) {
  const dummyQuery = () => ({
    select: () => Promise.resolve({ data: [], error: null }),
    insert: () => Promise.resolve({ data: [], error: null }),
    update: () => Promise.resolve({ data: [], error: null }),
    delete: () => Promise.resolve({ data: [], error: null }),
    eq: function() { return this; },
    limit: function() { return this; },
    single: function() { return Promise.resolve({ data: null, error: null }); }
  });

  supabaseClient = {
    from: dummyQuery,
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      signInWithPassword: () => Promise.resolve({ data: null, error: new Error('Supabase no disponible') }),
      signOut: () => Promise.resolve({ error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } })
    }
  };
}

export const supabase = supabaseClient;

// Utilidad para simular latencia opcional (Supabase ya tiene latencia de red real)
const delay = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms));

// Mapeador para adaptar usuarios de base de datos a formato frontend (camelCase)
function mapUser(user) {
  if (!user) return null;
  return {
    ...user,
    fullName: user.full_name || user.username || '',
    assignedCourses: user.assigned_courses || [],
    registeredAt: user.registered_at,
    birthDate: user.birth_date || '',
    matricula: user.matricula || '',
    schoolId: user.school_id || 'default',
    isBlocked: Boolean(user.is_blocked)
  };
}

function mapSchool(row) {
  if (!row) return null;
  return {
    id: row.id || 'default',
    slug: row.slug || 'centraledu',
    name: row.name || 'CentralEdu',
    customDomain: (row.custom_domain || '').trim(),
    logoUrl: (row.logo_url || '').trim(),
    primaryColor: (row.primary_color || '').trim(),
    driveFolderName: (row.drive_folder_name || '').trim(),
    planName: row.plan_name || 'Plan Inicial',
    maxStudents: Number(row.max_students) || 50,
    videoQuotaGB: Number(row.video_quota_gb) || 150,
    pdfQuotaMB: Number(row.pdf_quota_mb) || 10240,
    studentQuotaMB: Number(row.student_quota_mb) || 100,
    maxPdfFileMB: Number(row.max_pdf_file_mb) || 10,
    maxVideoFileMB: Number(row.max_video_file_mb) || 1024,
    isActive: row.is_active !== false,
    createdAt: row.created_at || null
  };
}

function slugifySchoolName(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || ('escuela-' + Date.now().toString().slice(-4));
}

function formatDDMMYYFromDate(dateObj) {
  const dd = String(dateObj.getDate()).padStart(2, '0');
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const yy = String(dateObj.getFullYear()).slice(-2);
  return `${dd}${mm}${yy}`;
}

function formatDDMMYYFromISO(isoDateStr) {
  const parts = String(isoDateStr || '').trim().split('-');
  if (parts.length === 3) {
    const yy = parts[0].slice(-2).padStart(2, '0');
    const mm = parts[1].padStart(2, '0');
    const dd = parts[2].slice(0, 2).padStart(2, '0');
    return `${dd}${mm}${yy}`;
  }
  return '000000';
}

function generateNextMatricula(existingUsers = [], birthDateStr = '') {
  const regPart = formatDDMMYYFromDate(new Date());
  const birthPart = formatDDMMYYFromISO(birthDateStr);
  let maxSeq = Array.isArray(existingUsers) ? existingUsers.length : 0;
  (existingUsers || []).forEach(u => {
    const m = String(u?.matricula || '').trim();
    if (/^\d{16}$/.test(m)) {
      const seq = parseInt(m.slice(-4), 10);
      if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  });
  return `${regPart}${birthPart}${String(maxSeq + 1).padStart(4, '0')}`;
}

// Inicialización de la base de datos en la nube (Semilla)
async function initDB() {
  try {
    // Verificar si la tabla de cursos existe y responder con gracia
    const { data, error } = await supabase.from('courses').select('id').limit(1);
    if (error) {
      if (error.code === 'PGRST116' || error.message.includes('does not exist') || error.message.includes('relation')) {
        console.warn('⚠️ Supabase Warning: Las tablas de la base de datos aún no se han creado. Por favor, ejecuta el script SQL en el SQL Editor de tu panel de Supabase.');
        return;
      }
      console.error('Error al verificar cursos en Supabase:', error);
      return;
    }

    // Insertar cursos semilla si la tabla está vacía
    const { count, error: countError } = await supabase
      .from('courses')
      .select('id', { count: 'exact', head: true });

    if (countError) throw countError;

    if (count === 0) {
      console.log('La tabla "courses" en Supabase está vacía. Insertando cursos semilla...');
      const { error: insertError } = await supabase.from('courses').insert(INITIAL_COURSES);
      if (insertError) {
        console.error('Error al insertar cursos semilla:', insertError);
      } else {
        console.log('Cursos semilla insertados en Supabase con éxito.');
      }
    }
  } catch (err) {
    console.error('Error inesperado en initDB:', err);
  }
}

// Ejecutar inicialización en segundo plano
initDB();

/**
 * Módulo de Base de Datos - API Asíncrona conectada a Supabase
 */
export const db = {
  // Exponer el cliente para uso de app.js (ej. AuthStateListener)
  supabase,

  // ==================== CONTEXTO MULTI-ESCUELA Y MARCA BLANCA ====================
  _activeSchoolId: 'default',
  _activeSchool: null,
  _schoolsSchemaReady: true,

  _isMissingSchoolSchemaError(err) {
    if (!err) return false;
    const msg = String(err.message || err.details || err.hint || '').toLowerCase();
    return (
      msg.includes('school_id') ||
      (msg.includes('schools') && (msg.includes('does not exist') || msg.includes('could not find') || msg.includes('schema cache'))) ||
      msg.includes('resolve_school_branding')
    );
  },

  _defaultSchoolObject() {
    return {
      id: 'default',
      slug: 'centraledu',
      name: 'CentralEdu',
      customDomain: '',
      logoUrl: '',
      primaryColor: '',
      driveFolderName: '',
      planName: 'Plan Inicial',
      maxStudents: 50,
      videoQuotaGB: 150,
      pdfQuotaMB: 10240,
      studentQuotaMB: 100,
      maxPdfFileMB: 10,
      maxVideoFileMB: 1024,
      isActive: true
    };
  },

  getActiveSchoolId() {
    return this._activeSchoolId || 'default';
  },

  getActiveSchool() {
    return this._activeSchool || this._defaultSchoolObject();
  },

  getActiveDriveFolderName() {
    const s = this.getActiveSchool();
    if (!s || s.id === 'default') return (s && s.driveFolderName) || '';
    return (s.driveFolderName || s.name || s.slug || s.id).trim();
  },

  setActiveSchoolContext(schoolOrId) {
    if (!schoolOrId) {
      this._activeSchoolId = 'default';
      this._activeSchool = this._defaultSchoolObject();
    } else if (typeof schoolOrId === 'string') {
      this._activeSchoolId = schoolOrId.trim() || 'default';
      if (!this._activeSchool || this._activeSchool.id !== this._activeSchoolId) {
        this._activeSchool = { ...this._defaultSchoolObject(), id: this._activeSchoolId };
      }
    } else {
      const mapped = schoolOrId.customDomain !== undefined ? schoolOrId : mapSchool(schoolOrId);
      this._activeSchoolId = mapped.id || 'default';
      this._activeSchool = mapped;
    }
    this._cachedDriveUsage = null;
    this._cachedDriveUsageTs = 0;
    return this._activeSchool;
  },

  async resolveSchoolBranding({ domain = '', slug = '' } = {}) {
    try {
      const cleanDomain = String(domain || '').trim().toLowerCase().replace(/^www\./, '');
      const cleanSlug = String(slug || '').trim().toLowerCase();
      const { data, error } = await supabase.rpc('resolve_school_branding', {
        p_domain: cleanDomain,
        p_slug: cleanSlug
      });
      if (error) {
        if (this._isMissingSchoolSchemaError(error)) {
          this._schoolsSchemaReady = false;
        }
        return this._defaultSchoolObject();
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (row && row.id) {
        this._schoolsSchemaReady = true;
        return mapSchool(row);
      }
    } catch (e) {}
    return this._defaultSchoolObject();
  },

  async getSchools() {
    try {
      const { data, error } = await supabase
        .from('schools')
        .select('*')
        .order('created_at', { ascending: true });
      if (error) {
        if (this._isMissingSchoolSchemaError(error)) {
          this._schoolsSchemaReady = false;
          return [this._defaultSchoolObject()];
        }
        throw error;
      }
      this._schoolsSchemaReady = true;
      const list = (data || []).map(mapSchool);
      return list.length > 0 ? list : [this._defaultSchoolObject()];
    } catch (e) {
      console.warn('Error obteniendo escuelas:', e);
      return [this._defaultSchoolObject()];
    }
  },

  async getSchoolById(schoolId) {
    const targetId = String(schoolId || 'default').trim() || 'default';
    try {
      const { data, error } = await supabase
        .from('schools')
        .select('*')
        .eq('id', targetId)
        .maybeSingle();
      if (error) {
        if (this._isMissingSchoolSchemaError(error)) {
          this._schoolsSchemaReady = false;
        }
        return targetId === 'default' ? this._defaultSchoolObject() : null;
      }
      if (data) return mapSchool(data);
    } catch (e) {}
    return targetId === 'default' ? this._defaultSchoolObject() : null;
  },

  async saveSchool(schoolData) {
    const cleanName = String(schoolData.name || '').trim();
    if (!cleanName) throw new Error('El nombre de la escuela es obligatorio.');

    const isDefault = schoolData.id === 'default';
    const cleanSlug = isDefault
      ? 'centraledu'
      : slugifySchoolName(schoolData.slug || cleanName);
    const id = schoolData.id || ('school-' + cleanSlug + '-' + Date.now().toString().slice(-4));
    const cleanDomain = String(schoolData.customDomain || schoolData.custom_domain || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/^www\./, '');
    const defaultDriveFolder = isDefault ? '' : cleanName.replace(/[\\/:*?"<>|]+/g, ' ').trim();

    const record = {
      id,
      slug: cleanSlug,
      name: cleanName,
      custom_domain: cleanDomain,
      logo_url: String(schoolData.logoUrl !== undefined ? schoolData.logoUrl : (schoolData.logo_url || '')).trim(),
      primary_color: String(schoolData.primaryColor !== undefined ? schoolData.primaryColor : (schoolData.primary_color || '')).trim(),
      drive_folder_name: isDefault
        ? String(schoolData.driveFolderName || '').trim()
        : (String(schoolData.driveFolderName || schoolData.drive_folder_name || '').trim() || defaultDriveFolder),
      plan_name: String(schoolData.planName || schoolData.plan_name || 'Plan Inicial').trim(),
      max_students: Math.max(5, Number(schoolData.maxStudents || schoolData.max_students) || 50),
      video_quota_gb: Math.max(1, Number(schoolData.videoQuotaGB || schoolData.video_quota_gb) || 150),
      pdf_quota_mb: Math.max(100, Number(schoolData.pdfQuotaMB || schoolData.pdf_quota_mb) || 10240),
      student_quota_mb: Math.max(5, Number(schoolData.studentQuotaMB || schoolData.student_quota_mb) || 100),
      max_pdf_file_mb: Math.max(1, Number(schoolData.maxPdfFileMB || schoolData.max_pdf_file_mb) || 10),
      max_video_file_mb: Math.max(50, Number(schoolData.maxVideoFileMB || schoolData.max_video_file_mb) || 1024),
      is_active: schoolData.isActive !== false
    };

    const { data, error } = await supabase
      .from('schools')
      .upsert(record)
      .select('*')
      .maybeSingle();

    if (error) {
      if (this._isMissingSchoolSchemaError(error)) {
        throw new Error('Primero debes ejecutar el script supabase_multischool_setup.sql en el SQL Editor para activar el modo Multi-Escuela.');
      }
      throw new Error(error.message || 'No se pudo guardar la escuela.');
    }

    const saved = mapSchool(data || record);
    if (this._activeSchoolId === saved.id) {
      this.setActiveSchoolContext(saved);
    }
    return saved;
  },

  async deleteSchool(schoolId) {
    if (!schoolId || schoolId === 'default') {
      throw new Error('No se puede eliminar la escuela principal base.');
    }
    const { error } = await supabase.from('schools').delete().eq('id', schoolId);
    if (error) throw error;
    if (this._activeSchoolId === schoolId) {
      this.setActiveSchoolContext('default');
    }
    return true;
  },

  async _selectTenantRows(table, builderFn) {
    const sid = this.getActiveSchoolId();
    if (this._schoolsSchemaReady) {
      const q = builderFn(supabase.from(table).select('*').eq('school_id', sid));
      const { data, error } = await q;
      if (!error) return { data: data || [], error: null };
      if (!this._isMissingSchoolSchemaError(error)) return { data: null, error };
      this._schoolsSchemaReady = false;
    }
    const fallbackQ = builderFn(supabase.from(table).select('*'));
    const { data, error } = await fallbackQ;
    return { data: data || [], error };
  },

  async _writeTenantRecord(table, method, record) {
    const payload = this._schoolsSchemaReady
      ? { ...record, school_id: record.school_id || this.getActiveSchoolId() }
      : { ...record };
    const exec = (rec) => method === 'upsert'
      ? supabase.from(table).upsert(rec)
      : supabase.from(table).insert([rec]);

    const res = await exec(payload);
    if (res.error && this._isMissingSchoolSchemaError(res.error)) {
      this._schoolsSchemaReady = false;
      const clean = { ...payload };
      delete clean.school_id;
      return await exec(clean);
    }
    return res;
  },

  // --- AUTENTICACIÓN Y USUARIOS ---

  async getUsers() {
    const { data, error } = await this._selectTenantRows('users', q =>
      q.order('registered_at', { ascending: false })
    );
    if (error) throw error;
    return (data || []).map(mapUser);
  },

  async updateStudentName(userId, newName) {
    const cleanName = newName.trim();
    if (!cleanName) throw new Error('El nombre no puede estar vacío.');

    const { error } = await supabase
      .from('users')
      .update({ username: cleanName })
      .eq('id', userId);

    if (error) throw error;

    try {
      await supabase
        .from('certificates')
        .update({ student_name: cleanName })
        .eq('user_id', userId);
    } catch (e) {
      console.warn('No se pudieron actualizar certificados:', e);
    }

    return true;
  },

  async updateUserRole(userId, newRole) {
    if (!['instructor', 'student', 'admin', 'coordinator'].includes(newRole)) throw new Error('Rol no válido.');

    try {
      const { data, error } = await supabase
        .from('users')
        .update({ role: newRole })
        .eq('id', userId)
        .select('*');

      if (error) console.warn('Supabase updateUserRole warning:', error);
      return data;
    } catch (e) {
      console.warn('Error en updateUserRole:', e);
      return [{ id: userId, role: newRole }];
    }
  },

  async getAdmins() {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('role', 'admin')
      .order('registered_at', { ascending: false });
    if (error) throw error;
    return (data || []).map(mapUser);
  },

  async registerStudent(userData) {
    const fullName = userData.fullName ? userData.fullName.trim() : (userData.username ? userData.username.trim() : '');
    const username = fullName || (userData.email ? userData.email.split('@')[0] : 'Estudiante');
    const email = userData.email ? userData.email.trim().toLowerCase() : '';
    const phone = userData.phone ? userData.phone.trim() : '';
    const birthDate = userData.birthDate ? userData.birthDate.trim() : '';
    const password = userData.password;

    if (username.toLowerCase() === 'administrador' || email === 'raul20centavos@gmail.com') {
      throw new Error('Este nombre de usuario o correo está reservado para administración.');
    }

    // Validar duplicados y calcular matrícula consecutiva segura vía RPC (funciona con RLS activo)
    let generatedMatricula = '';
    let hasMatriculaCol = true;
    let rpcHandled = false;

    try {
      const { data: prepRows, error: prepErr } = await supabase.rpc('prepare_student_registration', {
        p_email: email,
        p_phone: phone,
        p_birth_date: birthDate
      });
      if (!prepErr && Array.isArray(prepRows) && prepRows.length > 0) {
        rpcHandled = true;
        if (prepRows[0].email_exists) {
          throw new Error('El correo electrónico ya está registrado. Por favor inicia sesión con tu correo.');
        }
        if (prepRows[0].phone_exists) {
          throw new Error('El número de teléfono ya está registrado.');
        }
        generatedMatricula = String(prepRows[0].next_matricula || '').trim();
      }
    } catch (rpcErr) {
      if (rpcErr && rpcErr.message && (rpcErr.message.includes('ya está registrado'))) {
        throw rpcErr;
      }
    }

    if (!rpcHandled) {
      let existingUsers = [];
      const { data: usersWithMat, error: getError } = await supabase.from('users').select('username, email, phone, matricula');
      if (getError) {
        hasMatriculaCol = false;
        const { data: usersBasic, error: basicErr } = await supabase.from('users').select('username, email, phone');
        if (basicErr) throw basicErr;
        existingUsers = usersBasic || [];
      } else {
        existingUsers = usersWithMat || [];
      }

      const duplicate = existingUsers.find(u =>
        (email && u.email && u.email.toLowerCase() === email) ||
        (phone && u.phone === phone)
      );

      if (duplicate) {
        if (email && duplicate.email && duplicate.email.toLowerCase() === email) {
          throw new Error('El correo electrónico ya está registrado. Por favor inicia sesión con tu correo.');
        }
        if (phone && duplicate.phone === phone) {
          throw new Error('El número de teléfono ya está registrado.');
        }
      }
      generatedMatricula = generateNextMatricula(existingUsers, birthDate);
    }

    if (!generatedMatricula) {
      generatedMatricula = generateNextMatricula([], birthDate);
    }

    // 1. Registrar en Supabase Auth nativo
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email: email || undefined,
      password: password,
      options: {
        data: {
          username: username,
          full_name: fullName,
          phone: phone,
          birth_date: birthDate,
          matricula: generatedMatricula,
          role: 'student'
        }
      }
    });

    if (authError) throw authError;
    if (!authData.user) throw new Error('No se pudo completar el registro de autenticación.');

    // 2. Insertar en la tabla pública de perfiles (public.users) usando el UUID de Auth
    const newUser = {
      id: authData.user.id,
      username: username,
      email,
      phone,
      password: "(encriptada)",
      role: 'student',
      birth_date: birthDate || null,
      matricula: generatedMatricula,
      assigned_courses: [],
      school_id: userData.schoolId || this.getActiveSchoolId(),
      registered_at: new Date().toISOString()
    };

    if (hasMatriculaCol) {
      const { error: insertError } = await this._writeTenantRecord('users', 'insert', newUser);
      if (insertError) {
        const msg = String(insertError.message || '').toLowerCase();
        if (msg.includes('matricula') || msg.includes('birth_date')) {
          const fallbackUser = { ...newUser };
          delete fallbackUser.matricula;
          delete fallbackUser.birth_date;
          const { error: fallbackErr } = await this._writeTenantRecord('users', 'insert', fallbackUser);
          if (fallbackErr) throw fallbackErr;
        } else {
          throw insertError;
        }
      }
    } else {
      const fallbackUser = { ...newUser };
      delete fallbackUser.matricula;
      delete fallbackUser.birth_date;
      const { error: fallbackErr } = await this._writeTenantRecord('users', 'insert', fallbackUser);
      if (fallbackErr) throw fallbackErr;
    }

    return mapUser(newUser);
  },

  // Alta de usuario desde Panel de Administrador / Coordinación (sin cerrar la sesión del Admin)
  async adminCreateUser(userData) {
    const fullName = String(userData.fullName || userData.username || '').trim();
    const email = String(userData.email || '').trim().toLowerCase();
    const phone = String(userData.phone || '').trim();
    const birthDate = String(userData.birthDate || '').trim();
    const password = String(userData.password || '').trim();
    const role = ['student', 'instructor', 'coordinator'].includes(userData.role) ? userData.role : 'student';
    const assignedCourses = Array.isArray(userData.assignedCourses) ? userData.assignedCourses.filter(Boolean) : [];

    if (!fullName) throw new Error('El nombre completo es obligatorio.');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Correo electrónico inválido.');
    if (password.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');
    if (email === 'raul20centavos@gmail.com' || fullName.toLowerCase() === 'administrador') {
      throw new Error('Ese correo o nombre está reservado para el administrador principal.');
    }

    // Verificar tope de alumnos del plan escolar (cuando Multi-Escuela está activo)
    if (role === 'student') {
      try {
        const activeSchool = this.getActiveSchool();
        const maxStudents = Number(activeSchool && activeSchool.maxStudents) || 0;
        if (maxStudents > 0) {
          const currentStudents = await this.getStudents().catch(() => []);
          if (currentStudents.length >= maxStudents) {
            throw new Error(`La escuela "${activeSchool.name || 'actual'}" alcanzó su límite de ${maxStudents} alumnos del plan contratado. Amplía el tope en Gestión Multi-Escuela.`);
          }
        }
      } catch (limErr) {
        if (limErr && limErr.message && limErr.message.includes('alcanzó su límite')) throw limErr;
      }
    }

    // 1. Verificar duplicados y obtener matrícula consecutiva segura
    let generatedMatricula = '';
    try {
      const { data: prepRows, error: prepErr } = await supabase.rpc('prepare_student_registration', {
        p_email: email,
        p_phone: phone,
        p_birth_date: birthDate
      });
      if (!prepErr && Array.isArray(prepRows) && prepRows.length > 0) {
        if (prepRows[0].email_exists) {
          throw new Error('El correo ya está registrado.');
        }
        if (phone && prepRows[0].phone_exists) {
          throw new Error('El teléfono ya está registrado.');
        }
        generatedMatricula = String(prepRows[0].next_matricula || '').trim();
      }
    } catch (e) {
      if (e && e.message && e.message.includes('ya está registrado')) throw e;
    }

    if (!generatedMatricula) {
      const existing = await this.getUsers().catch(() => []);
      if (existing.some(u => (u.email || '').toLowerCase() === email)) {
        throw new Error('El correo ya está registrado.');
      }
      generatedMatricula = generateNextMatricula(existing, birthDate);
    }

    // 2. Crear cuenta en Auth usando un cliente aislado sin persistencia para NO cerrar la sesión del Admin
    if (typeof window === 'undefined' || !window.supabase || typeof window.supabase.createClient !== 'function') {
      throw new Error('Servicio de autenticación no disponible en este navegador.');
    }

    const ephemeralClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'centraledu_admin_ephemeral_signup'
      }
    });

    const { data: authData, error: authError } = await ephemeralClient.auth.signUp({
      email,
      password,
      options: {
        data: {
          username: fullName,
          full_name: fullName,
          phone,
          birth_date: birthDate,
          matricula: generatedMatricula,
          role
        }
      }
    });

    if (authError) {
      const msg = String(authError.message || '');
      if (msg.toLowerCase().includes('already registered') || msg.toLowerCase().includes('already exists')) {
        throw new Error('El correo ya está registrado en el sistema de acceso.');
      }
      if (msg.toLowerCase().includes('rate limit') || authError.status === 429) {
        throw new Error('Límite temporal de altas por hora alcanzado. Espera unos minutos y reintenta los faltantes.');
      }
      throw new Error(msg || 'No se pudo crear el acceso del usuario.');
    }

    if (!authData || !authData.user || !authData.user.id) {
      throw new Error('No se recibió el identificador de la cuenta creada.');
    }

    // 3. Insertar perfil en public.users usando la sesión autorizada del Admin/Coordinador
    const newUser = {
      id: authData.user.id,
      username: fullName,
      email,
      phone,
      password: '(encriptada)',
      role,
      birth_date: birthDate || null,
      matricula: generatedMatricula,
      assigned_courses: assignedCourses,
      school_id: userData.schoolId || this.getActiveSchoolId(),
      is_blocked: false,
      registered_at: new Date().toISOString()
    };

    const { error: insertError } = await this._writeTenantRecord('users', 'insert', newUser);
    if (insertError) {
      const msg = String(insertError.message || '').toLowerCase();
      if (msg.includes('matricula') || msg.includes('birth_date')) {
        const fallbackUser = { ...newUser };
        delete fallbackUser.matricula;
        delete fallbackUser.birth_date;
        const { error: fallbackErr } = await this._writeTenantRecord('users', 'insert', fallbackUser);
        if (fallbackErr) throw fallbackErr;
      } else if (msg.includes('row-level security')) {
        throw new Error('Falta ejecutar la política users_insert_admin_coord en el SQL Editor para permitir altas desde el panel.');
      } else {
        throw insertError;
      }
    }

    return mapUser(newUser);
  },

  async getStudents() {
    const { data, error } = await this._selectTenantRows('users', q =>
      q.eq('role', 'student').order('registered_at', { ascending: false })
    );
    if (error) throw error;
    return (data || []).map(mapUser);
  },

  async setUserBlocked(userId, isBlocked) {
    const { data, error } = await supabase
      .from('users')
      .update({ is_blocked: Boolean(isBlocked) })
      .eq('id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapUser(data) : { id: userId, isBlocked: Boolean(isBlocked), is_blocked: Boolean(isBlocked) };
  },

  async assignCoursesToStudent(studentId, courseIds) {
    try {
      const { data, error } = await supabase
        .from('users')
        .update({ assigned_courses: courseIds })
        .eq('id', studentId)
        .select('*')
        .maybeSingle();
      if (error) console.warn('Supabase assignCoursesToStudent warning:', error);
      return data ? mapUser(data) : { id: studentId, assignedCourses: courseIds };
    } catch (e) {
      console.warn('Error en assignCoursesToStudent:', e);
      return { id: studentId, assignedCourses: courseIds };
    }
  },

  async authenticateUser(identifier, password) {
    if (!identifier || !password) {
      throw new Error('Por favor ingresa tu usuario y contraseña.');
    }

    // Protección anti-fuerza bruta: máximo 5 intentos fallidos por minuto
    const rateKey = 'edutrack_login_rl';
    try {
      const rl = JSON.parse(sessionStorage.getItem(rateKey) || '{"count":0,"lockedUntil":0}');
      if (rl.lockedUntil && Date.now() < rl.lockedUntil) {
        const secs = Math.ceil((rl.lockedUntil - Date.now()) / 1000);
        throw new Error(`Demasiados intentos fallidos. Espera ${secs} segundos antes de volver a intentar.`);
      }
    } catch (rlErr) {
      if (rlErr && rlErr.message && rlErr.message.includes('Demasiados intentos')) throw rlErr;
    }

    const recordFailedAttempt = () => {
      try {
        const rl = JSON.parse(sessionStorage.getItem(rateKey) || '{"count":0,"lockedUntil":0}');
        const nextCount = (rl.count || 0) + 1;
        const lockedUntil = nextCount >= 5 ? Date.now() + 60000 : 0;
        sessionStorage.setItem(rateKey, JSON.stringify({ count: lockedUntil ? 0 : nextCount, lockedUntil }));
      } catch {}
    };

    const clearFailedAttempts = () => {
      try { sessionStorage.removeItem(rateKey); } catch {}
    };

    const idClean = identifier.trim();
    let targetEmail = '';
    let isBlockedFlag = false;

    // 1. Resolver correo electrónico de forma segura vía RPC (sin exponer la tabla de alumnos a anónimos)
    if (idClean.includes('@')) {
      targetEmail = idClean.toLowerCase();
    }

    try {
      const { data: rpcRows, error: rpcErr } = await supabase.rpc('resolve_login_email', {
        p_identifier: idClean
      });
      if (!rpcErr && Array.isArray(rpcRows) && rpcRows.length > 0 && rpcRows[0].email) {
        targetEmail = String(rpcRows[0].email).trim().toLowerCase();
        isBlockedFlag = Boolean(rpcRows[0].is_blocked);
      }
    } catch (rpcFallbackErr) {}

    // Fallback de transición si aún no se ejecuta resolve_login_email en SQL
    if (!targetEmail) {
      if (idClean.toLowerCase() === 'admin' || idClean.toLowerCase() === 'administrador') {
        targetEmail = 'raul20centavos@gmail.com';
      } else {
        try {
          const { data: users } = await supabase.from('users').select('username, email, phone, is_blocked');
          if (Array.isArray(users) && users.length > 0) {
            const normInput = idClean.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, '');
            const found = users.find(u => {
              const uNameNorm = (u.username || '').toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, '');
              const uEmailNorm = (u.email || '').toLowerCase().trim();
              const uEmailHandle = uEmailNorm.split('@')[0];
              const uPhone = (u.phone || '').trim();
              return (
                uNameNorm === normInput ||
                uEmailNorm === idClean.toLowerCase() ||
                uEmailHandle === normInput ||
                (uPhone && uPhone === idClean)
              );
            });
            if (found && found.email) {
              targetEmail = found.email.trim().toLowerCase();
              isBlockedFlag = Boolean(found.is_blocked);
            }
          }
        } catch {}
      }
    }

    if (!targetEmail) {
      recordFailedAttempt();
      throw new Error('Credenciales incorrectas. Verifica tu usuario/correo y contraseña.');
    }

    if (isBlockedFlag) {
      throw new Error('Tu acceso ha sido suspendido temporalmente (falta de pago o baja). Comunícate con administración para reactivarlo.');
    }

    // 2. Autenticación real y obligatoria en el servidor (contraseña encriptada, cero contraseñas en código)
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: targetEmail,
      password: password
    });

    if (authError || !authData || !authData.user) {
      recordFailedAttempt();
      const msg = (authError && authError.message) ? authError.message : '';
      if (msg.includes('Email not confirmed')) {
        throw new Error('Tu correo aún no ha sido confirmado. Revisa tu bandeja de entrada o solicita al administrador confirmar tu cuenta.');
      }
      if (msg.includes('Invalid login credentials')) {
        throw new Error('Contraseña incorrecta. Verifica tu contraseña o haz clic en "¿Olvidaste tu contraseña?".');
      }
      throw new Error(msg || 'Error de autenticación.');
    }

    // 3. Cargar perfil autoritativo desde public.users usando la sesión JWT recién firmada
    let profileRow = null;
    try {
      const { data: byId } = await supabase
        .from('users')
        .select('*')
        .eq('id', authData.user.id)
        .maybeSingle();
      profileRow = byId || null;

      if (!profileRow && targetEmail) {
        const { data: byEmail } = await supabase
          .from('users')
          .select('*')
          .ilike('email', targetEmail)
          .maybeSingle();
        profileRow = byEmail || null;
      }
    } catch (e) {}

    if (profileRow && profileRow.is_blocked) {
      await supabase.auth.signOut().catch(() => {});
      throw new Error('Tu acceso ha sido suspendido temporalmente (falta de pago o baja). Comunícate con administración para reactivarlo.');
    }

    clearFailedAttempts();

    if (profileRow) {
      const { password: _, ...userWithoutPassword } = mapUser(profileRow);
      return userWithoutPassword;
    }

    const isPrimaryAdmin = targetEmail === 'raul20centavos@gmail.com';
    return {
      id: authData.user.id,
      username: isPrimaryAdmin ? 'Administrador' : (authData.user.user_metadata?.full_name || targetEmail.split('@')[0]),
      fullName: isPrimaryAdmin ? 'Administrador' : (authData.user.user_metadata?.full_name || targetEmail.split('@')[0]),
      email: targetEmail,
      phone: authData.user.user_metadata?.phone || '',
      role: isPrimaryAdmin ? 'admin' : 'student',
      assignedCourses: []
    };
  },

  // Flujo nativo de recuperación por correo
  async sendPasswordResetEmail(email) {
    const redirectTo = window.location.origin + window.location.pathname;

    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: redirectTo
    });
    if (error) throw error;
    return true;
  },

  // Cambiar contraseña del usuario actualmente logueado
  async updateLoggedInUserPassword(newPassword) {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    return true;
  },

  // Limpiar / borrar contraseña en texto plano por seguridad
  async clearPlaintextPassword(userId) {
    const { error } = await supabase
      .from('users')
      .update({ password: "(encriptada)" })
      .eq('id', userId);
    if (error) throw error;
    return true;
  },

  // Método legacy por compatibilidad (si se llamara en otro lado)
  async updateUserPassword(identifier, newPassword) {
    const idClean = identifier.trim().toLowerCase();
    
    if (idClean === 'raul20centavos@gmail.com' || idClean === 'administrador') {
      throw new Error('La contraseña del Administrador está protegida y no se puede recuperar por este medio.');
    }

    const { data: users, error } = await supabase.from('users').select('*');
    if (error) throw error;
    
    const user = users.find(u => 
      u.username.toLowerCase() === idClean ||
      (u.email && u.email.toLowerCase() === idClean) ||
      u.phone === idClean
    );

    if (!user) {
      throw new Error('No se encontró ningún usuario con ese identificador.');
    }

    const { error: updateError } = await supabase
      .from('users')
      .update({ password: newPassword })
      .eq('id', user.id);
    
    if (updateError) throw updateError;
    return true;
  },

  // --- CURSOS ---
  
  async getCourses() {
    const { data, error } = await this._selectTenantRows('courses', q =>
      q.order('created_at', { ascending: true })
    );
    if (error) throw error;
    return data || [];
  },

  async getCourseById(id) {
    const { data, error } = await supabase
      .from('courses')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async createCourse(courseData) {
    const payload = {
      id: 'course-' + Date.now(),
      title: courseData.title,
      description: courseData.description,
      instructor: courseData.instructor || 'Instructor Principal',
      category: courseData.category || 'General',
      difficulty: courseData.difficulty || 'Principiante',
      duration: courseData.duration || '0 horas',
      thumbnail: courseData.thumbnail || 'linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%)',
      modules: courseData.modules || [],
      quiz: courseData.quiz || []
    };

    const { error } = await this._writeTenantRecord('courses', 'insert', payload);
    if (error) {
      console.error('Error creando curso en Supabase:', error);
    }
    
    payload.formTitle = courseData.formTitle || 'Formulario de Evaluación y Comprensión';
    return payload;
  },

  async updateCourse(courseId, courseData) {
    const current = await this.getCourseById(courseId);
    
    const payload = {
      title: courseData.title,
      description: courseData.description,
      instructor: courseData.instructor,
      category: courseData.category,
      difficulty: courseData.difficulty,
      thumbnail: courseData.thumbnail,
      modules: courseData.modules || (current ? current.modules : []),
      quiz: courseData.quiz || (current ? current.quiz : [])
    };

    const { data, error } = await supabase
      .from('courses')
      .update(payload)
      .eq('id', courseId)
      .select('*')
      .maybeSingle();

    if (error) {
      console.error('Error actualizando curso en Supabase:', error);
    }

    const updatedCourse = {
      ...(data || current || {}),
      ...payload,
      id: courseId,
      formTitle: courseData.formTitle || (current ? current.formTitle : null) || 'Formulario de Evaluación y Comprensión'
    };

    return updatedCourse;
  },

  async deleteCourse(courseId) {
    // 1. Eliminar progreso asociado en la base de datos
    await supabase.from('progress').delete().eq('course_id', courseId);
    // 2. Eliminar resultados de cuestionarios asociados
    await supabase.from('quiz_results').delete().eq('course_id', courseId);
    // 3. Eliminar certificados asociados
    await supabase.from('certificates').delete().eq('course_id', courseId);
    // 4. Eliminar el curso
    const { error } = await supabase
      .from('courses')
      .delete()
      .eq('id', courseId);
    if (error) throw error;
    return true;
  },


  async addModuleToCourse(courseId, moduleTitle) {
    const course = await this.getCourseById(courseId);
    if (!course) throw new Error('Curso no encontrado');

    const newModule = {
      title: moduleTitle,
      lessons: []
    };
    
    const updatedModules = [...(course.modules || []), newModule];

    const { data, error } = await supabase
      .from('courses')
      .update({ modules: updatedModules })
      .eq('id', courseId)
      .select('*')
      .single();
    if (error) throw error;
    return data;
  },

  async addLessonToCourse(courseId, moduleIndex, lessonData) {
    const course = await this.getCourseById(courseId);
    if (!course) throw new Error('Curso no encontrado');
    
    if (!course.modules || !course.modules[moduleIndex]) throw new Error('Módulo no existe');

    const newLesson = {
      id: 'lesson-' + Date.now(),
      title: lessonData.title,
      type: lessonData.type, // 'video' o 'document'
      url: lessonData.url, // URL del video/documento
      duration: lessonData.duration || '5:00',
      notes: lessonData.notes || ''
    };

    const updatedModules = JSON.parse(JSON.stringify(course.modules));
    updatedModules[moduleIndex].lessons.push(newLesson);
    
    // Recalcular duración aproximada total del curso
    let totalLessonsCount = 0;
    updatedModules.forEach(m => totalLessonsCount += m.lessons.length);
    const updatedDuration = `${Math.ceil(totalLessonsCount * 0.4)} horas`;

    const { data, error } = await supabase
      .from('courses')
      .update({ modules: updatedModules, duration: updatedDuration })
      .eq('id', courseId)
      .select('*')
      .single();
    if (error) throw error;
    return data;
  },

  // --- PROGRESO DEL ESTUDIANTE (AISLADO POR USUARIO) ---

  async getProgress(userId) {
    if (!userId) return {};
    const { data, error } = await supabase
      .from('progress')
      .select('*')
      .eq('user_id', userId);
    if (error) throw error;

    const result = {};
    (data || []).forEach(row => {
      result[row.course_id] = {
        completedLessons: row.completed_lessons || [],
        completed: row.completed || false
      };
    });
    return result;
  },

  async getCourseProgress(courseId, userId) {
    if (!userId) return { percent: 0, completedLessons: [], quizUnlocked: false };
    
    const { data, error } = await supabase
      .from('progress')
      .select('*')
      .eq('user_id', userId)
      .eq('course_id', courseId)
      .maybeSingle();
    if (error) throw error;

    const completedLessons = data ? (data.completed_lessons || []) : [];
    
    const course = await this.getCourseById(courseId);
    if (!course) return { percent: 0, completedLessons: [], quizUnlocked: false };

    let totalLessonsCount = 0;
    course.modules.forEach(m => {
      totalLessonsCount += m.lessons.length;
    });

    if (totalLessonsCount === 0) return { percent: 0, completedLessons: [], quizUnlocked: true };

    const completedCount = completedLessons.length;
    const percent = Math.min(Math.round((completedCount / totalLessonsCount) * 100), 100);

    return {
      percent,
      completedLessons,
      quizUnlocked: percent >= 100
    };
  },

  async toggleLessonComplete(courseId, lessonId, userId) {
    if (!userId) return null;
    
    const { data, error } = await supabase
      .from('progress')
      .select('*')
      .eq('user_id', userId)
      .eq('course_id', courseId)
      .maybeSingle();
    if (error) throw error;

    let completedLessons = data ? (data.completed_lessons || []) : [];
    const index = completedLessons.indexOf(lessonId);
    if (index === -1) {
      completedLessons.push(lessonId);
    } else {
      completedLessons.splice(index, 1);
    }

    if (data) {
      const { error: updateError } = await supabase
        .from('progress')
        .update({ completed_lessons: completedLessons, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('course_id', courseId);
      if (updateError) throw updateError;
    } else {
      const { error: insertError } = await this._writeTenantRecord('progress', 'insert', {
        user_id: userId,
        course_id: courseId,
        completed_lessons: completedLessons,
        completed: false,
        updated_at: new Date().toISOString()
      });
      if (insertError) throw insertError;
    }

    return this.getCourseProgress(courseId, userId);
  },

  // --- REINICIAR AVANCE Y PRUEBAS ---

  async resetUserCourseProgress(userId, courseId = null) {
    if (!userId) return { percent: 0, completedLessons: [], quizUnlocked: false };

    console.log('[RESET] Iniciando reinicio de avance para userId:', userId, 'courseId:', courseId);

    // 1. Recopilar todos los identificadores posibles para este usuario (ID, Email, Username)
    const userIds = [userId];
    try {
      const { data: userRecords } = await supabase.from('users').select('*');
      if (userRecords) {
        const matchingUser = userRecords.find(u => 
          u.id === userId || 
          (u.email && u.email.toLowerCase() === userId.toLowerCase()) ||
          (u.username && u.username.toLowerCase() === userId.toLowerCase())
        );
        if (matchingUser) {
          if (matchingUser.id && !userIds.includes(matchingUser.id)) userIds.push(matchingUser.id);
          if (matchingUser.email && !userIds.includes(matchingUser.email)) userIds.push(matchingUser.email);
          if (matchingUser.email && !userIds.includes(matchingUser.email.toLowerCase())) userIds.push(matchingUser.email.toLowerCase());
          if (matchingUser.username && !userIds.includes(matchingUser.username)) userIds.push(matchingUser.username);
        }
      }
    } catch (e) {
      console.warn('[RESET] Error resolviendo identificadores de usuario:', e);
    }

    console.log('[RESET] IDs encontrados para el usuario:', userIds);

    // 1.5 Liberar archivos PDF del alumno en Supabase Storage para recuperar espacio
    try {
      await this.cleanupStudentStorageFiles(userIds, courseId);
    } catch (stCleanErr) {
      console.warn('[RESET] Aviso al limpiar PDFs del alumno en Storage:', stCleanErr);
    }

    // 2. Borrar registros en el servidor enviando el token JWT real de la sesión (compatible con RLS)
    const tables = ['progress', 'quiz_results', 'certificates', 'lesson_feedbacks', 'homework_submissions'];
    let bearerToken = SUPABASE_KEY;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session && session.access_token) bearerToken = session.access_token;
    } catch {}
    const headers = {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${bearerToken}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=minimal'
    };

    for (const uid of userIds) {
      console.log('[RESET] Procesando UID:', uid);
      for (const table of tables) {
        try {
          let url = `${SUPABASE_URL}/rest/v1/${table}?user_id=eq.${encodeURIComponent(uid)}`;
          if (courseId) {
            url += `&course_id=eq.${encodeURIComponent(courseId)}`;
          }
          const response = await fetch(url, { method: 'DELETE', headers });
          console.log(`[RESET] DELETE ${table} para UID ${uid}: status ${response.status}`);
          if (!response.ok && response.status !== 404) {
            const errText = await response.text();
            console.warn(`[RESET] DELETE ${table} respuesta no-OK:`, errText);
          }
        } catch (fetchErr) {
          console.warn(`[RESET] Error fetch DELETE ${table}:`, fetchErr);
          // Fallback: intentar vía cliente Supabase
          try {
            let q = supabase.from(table).delete().eq('user_id', uid);
            if (courseId) q = q.eq('course_id', courseId);
            const { error } = await q;
            if (error) console.warn(`[RESET] Supabase client DELETE ${table} error:`, error);
            else console.log(`[RESET] Supabase client DELETE ${table} OK (fallback)`);
          } catch (subErr) {
            console.warn(`[RESET] Fallback Supabase client ${table} también falló:`, subErr);
          }
        }
      }

      // Borrar también el historial de chat (1 a 1 e hilos) donde el alumno sea emisor o receptor
      const chatFilters = courseId
        ? [
            `sender_id=eq.${encodeURIComponent(uid)}&course_id=eq.${encodeURIComponent(courseId)}`,
            `receiver_id=eq.${encodeURIComponent(uid)}&course_id=eq.${encodeURIComponent(courseId)}`,
            `sender_id=eq.${encodeURIComponent(uid)}&course_id=is.null`,
            `receiver_id=eq.${encodeURIComponent(uid)}&course_id=is.null`
          ]
        : [
            `sender_id=eq.${encodeURIComponent(uid)}`,
            `receiver_id=eq.${encodeURIComponent(uid)}`
          ];

      for (const queryFilter of chatFilters) {
        try {
          const chatUrl = `${SUPABASE_URL}/rest/v1/chat_messages?${queryFilter}`;
          const chatRes = await fetch(chatUrl, { method: 'DELETE', headers });
          if (!chatRes.ok && chatRes.status !== 404) {
            console.warn('[RESET] DELETE chat_messages no-OK:', await chatRes.text());
          }
        } catch (chatErr) {
          console.warn('[RESET] Error fetch DELETE chat_messages:', chatErr);
          try {
            if (!courseId) {
              await supabase.from('chat_messages').delete().eq('sender_id', uid);
              await supabase.from('chat_messages').delete().eq('receiver_id', uid);
            } else {
              await supabase.from('chat_messages').delete().eq('sender_id', uid).eq('course_id', courseId);
              await supabase.from('chat_messages').delete().eq('receiver_id', uid).eq('course_id', courseId);
              await supabase.from('chat_messages').delete().eq('sender_id', uid).is('course_id', null);
              await supabase.from('chat_messages').delete().eq('receiver_id', uid).is('course_id', null);
            }
          } catch (subChatErr) {
            console.warn('[RESET] Fallback Supabase client chat_messages falló:', subChatErr);
          }
        }
      }
    }

    // 3. Limpiar LocalStorage para todos los identificadores del usuario
    console.log('[RESET] Limpiando localStorage...');
    try {
      for (const uid of userIds) {
        const progressKey = `edutrack_progress_${uid}`;
        const feedbackKey = `edutrack_feedbacks_${uid}`;
        
        if (courseId) {
          const allUserProgress = JSON.parse(localStorage.getItem(progressKey)) || {};
          delete allUserProgress[courseId];
          localStorage.setItem(progressKey, JSON.stringify(allUserProgress));

          const localFeedbacks = JSON.parse(localStorage.getItem(feedbackKey)) || [];
          const filteredFeedbacks = localFeedbacks.filter(f => f.course_id !== courseId);
          localStorage.setItem(feedbackKey, JSON.stringify(filteredFeedbacks));
        } else {
          localStorage.removeItem(progressKey);
          localStorage.removeItem(feedbackKey);
        }

        for (let i = localStorage.length - 1; i >= 0; i--) {
          const key = localStorage.key(i);
          if (key && key.includes(uid)) {
            if (
              key.startsWith('edutrack_video_time_') ||
              key.startsWith('edutrack_iframe_timer_') ||
              key.startsWith('edutrack_active_course_') ||
              key.startsWith('edutrack_active_module_idx_') ||
              key.startsWith('edutrack_active_lesson_idx_') ||
              key.startsWith('edutrack_progress_') ||
              key.startsWith('edutrack_feedbacks_') ||
              key.startsWith('edutrack_seen_replies_') ||
              key.startsWith('edutrack_seen_hw_fb_')
            ) {
              localStorage.removeItem(key);
            }
          }
        }
      }
      // Limpiar caché local de chat para este alumno
      try {
        const chatLocal = localStorage.getItem('edutrack_chat_cache');
        if (chatLocal) {
          const chatList = JSON.parse(chatLocal);
          if (Array.isArray(chatList)) {
            const filteredChat = chatList.filter(m => {
              const involvesUser = userIds.includes(m.sender_id) || userIds.includes(m.receiver_id);
              if (!involvesUser) return true;
              if (!courseId) return false;
              return Boolean(m.course_id && m.course_id !== courseId);
            });
            localStorage.setItem('edutrack_chat_cache', JSON.stringify(filteredChat));
          }
        }
      } catch (chatCacheErr) {}
      // Limpiar caché local de tareas entregadas
      try {
        const hwLocal = localStorage.getItem('edutrack_homework_cache');
        if (hwLocal) {
          const hwList = JSON.parse(hwLocal);
          if (Array.isArray(hwList)) {
            const filteredHw = hwList.filter(item => {
              const sameUser = userIds.includes(item.user_id);
              if (!sameUser) return true;
              return courseId ? item.course_id !== courseId : false;
            });
            localStorage.setItem('edutrack_homework_cache', JSON.stringify(filteredHw));
          }
        }
      } catch (hwErr) {}
      // Limpiar también cualquier clave genérica de progreso
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && (
          key.startsWith('edutrack_progress_') ||
          key.startsWith('edutrack_feedbacks_') ||
          key === 'edutrack_homework_cache' ||
          key === 'edutrack_chat_cache' ||
          key.startsWith('edutrack_seen_replies_') ||
          key.startsWith('edutrack_seen_hw_fb_') ||
          key.startsWith('edutrack_video_time_') ||
          key.startsWith('edutrack_iframe_timer_')
        )) {
          localStorage.removeItem(key);
        }
      }
    } catch (err) {
      console.warn('[RESET] Error al limpiar localStorage de usuario:', err);
    }

    console.log('[RESET] ✅ Reinicio completado para userId:', userId);
    return { percent: 0, completedLessons: [], quizUnlocked: false };
  },

  async resetAllStudentsProgress() {
    const activeSchoolId = this.getActiveSchoolId();
    console.log('[RESET ALL] Iniciando reinicio de avance para escuela:', activeSchoolId);
    // 0. Liberar PDFs de tareas de alumnos SOLO de la escuela activa (conservando otras escuelas y materiales)
    try {
      await this.cleanupAllStudentsStorageFiles();
    } catch (stAllErr) {
      console.warn('[RESET ALL] Aviso al limpiar PDFs en Storage:', stAllErr);
    }
    // 1. Limpiar en el servidor filtrando por school_id de la escuela activa (compatible con RLS y Multi-Escuela)
    const tables = ['progress', 'quiz_results', 'certificates', 'lesson_feedbacks', 'homework_submissions'];
    let bearerToken = SUPABASE_KEY;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session && session.access_token) bearerToken = session.access_token;
    } catch {}
    const headers = {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${bearerToken}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=minimal'
    };
    const schoolFilterQs = this._schoolsSchemaReady
      ? `&school_id=eq.${encodeURIComponent(activeSchoolId)}`
      : '';

    for (const table of tables) {
      try {
        const url = `${SUPABASE_URL}/rest/v1/${table}?user_id=neq.00000000-0000-0000-0000-000000000000${schoolFilterQs}`;
        const response = await fetch(url, { method: 'DELETE', headers });
        console.log(`[RESET ALL] DELETE ${table} (${activeSchoolId}): status ${response.status}`);
      } catch (e) {
        console.warn(`[RESET ALL] Error al borrar ${table}:`, e);
        try {
          let q = supabase.from(table).delete().neq('user_id', '00000000-0000-0000-0000-000000000000');
          if (this._schoolsSchemaReady) q = q.eq('school_id', activeSchoolId);
          await q;
        } catch (subErr) {
          console.warn(`[RESET ALL] Fallback ${table} también falló:`, subErr);
        }
      }
    }

    // Borrar historial de chat SOLO de la escuela activa
    try {
      const chatUrl = `${SUPABASE_URL}/rest/v1/chat_messages?id=neq.__none__${schoolFilterQs}`;
      const chatRes = await fetch(chatUrl, { method: 'DELETE', headers });
      console.log(`[RESET ALL] DELETE chat_messages (${activeSchoolId}): status ${chatRes.status}`);
    } catch (chatErr) {
      console.warn('[RESET ALL] Error al borrar chat_messages:', chatErr);
      try {
        let cq = supabase.from('chat_messages').delete().neq('id', '__none__');
        if (this._schoolsSchemaReady) cq = cq.eq('school_id', activeSchoolId);
        await cq;
      } catch (subChatErr) {
        console.warn('[RESET ALL] Fallback chat_messages también falló:', subChatErr);
      }
    }

    // 2. Limpiar cachés locales de progreso y escuela activa
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && (
          key.startsWith('edutrack_progress_') ||
          key.startsWith('edutrack_feedbacks_') ||
          key === 'edutrack_homework_cache' ||
          key === `edutrack_homework_cache_${activeSchoolId}` ||
          key === 'edutrack_chat_cache' ||
          key === `edutrack_chat_cache_${activeSchoolId}` ||
          key.startsWith('edutrack_seen_replies_') ||
          key.startsWith('edutrack_seen_hw_fb_') ||
          key.startsWith('edutrack_video_time_') ||
          key.startsWith('edutrack_iframe_timer_') ||
          key.startsWith('edutrack_active_course_') ||
          key.startsWith('edutrack_active_module_idx_') ||
          key.startsWith('edutrack_active_lesson_idx_')
        )) {
          localStorage.removeItem(key);
        }
      }
    } catch (err) {
      console.warn('[RESET ALL] Error al limpiar localStorage general:', err);
    }

    console.log('[RESET ALL] ✅ Reinicio completado para escuela:', activeSchoolId);
    return true;
  },

  // --- RETROALIMENTACIÓN DE CLASES (FEEDBACK POST-VIDEO) ---

  async saveLessonFeedback(courseId, lessonId, userId, rating, summary, comments) {
    if (!userId) return null;
    
    // Almacenamiento de respaldos en caché local
    const feedbackKey = `edutrack_feedbacks_${userId}`;
    const localFeedbacks = JSON.parse(localStorage.getItem(feedbackKey)) || [];
    const newFeedback = {
      id: 'fb-' + Date.now(),
      course_id: courseId,
      lesson_id: lessonId,
      user_id: userId,
      rating: rating || 5,
      summary: summary || '',
      comments: comments || '',
      created_at: new Date().toISOString()
    };
    localFeedbacks.push(newFeedback);
    localStorage.setItem(feedbackKey, JSON.stringify(localFeedbacks));

    try {
      const { data, error } = await this._writeTenantRecord('lesson_feedbacks', 'insert', newFeedback);
      if (error) {
        console.warn('Guardado en caché local de feedback (tabla Supabase opcional):', error.message);
      }
      return data || newFeedback;
    } catch (e) {
      console.warn('Retenido en caché local de feedback:', e);
      return newFeedback;
    }
  },

  async getCourseLessonFeedbacks(courseId, userId) {
    if (!userId || !courseId) return [];
    
    // Buscar en caché local de respaldos
    const feedbackKey = `edutrack_feedbacks_${userId}`;
    const localFeedbacks = JSON.parse(localStorage.getItem(feedbackKey)) || [];
    const localForCourse = localFeedbacks.filter(f => f.course_id === courseId);

    try {
      const { data, error } = await supabase
        .from('lesson_feedbacks')
        .select('*')
        .eq('user_id', userId)
        .eq('course_id', courseId);
      if (error || !data || data.length === 0) {
        return localForCourse;
      }
      return data;
    } catch (e) {
      return localForCourse;
    }
  },

  async getAllLessonFeedbacks() {
    try {
      const { data, error } = await this._selectTenantRows('lesson_feedbacks', q =>
        q.order('created_at', { ascending: false })
      );
      if (!error && Array.isArray(data)) {
        return data;
      }
    } catch (e) {
      console.warn('Consulta a Supabase lesson_feedbacks falló:', e);
    }

    const combined = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('edutrack_feedbacks_')) {
          const items = JSON.parse(localStorage.getItem(key) || '[]');
          if (Array.isArray(items)) combined.push(...items);
        }
      }
      combined.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    } catch (e) {}
    return combined;
  },

  async replyToLessonFeedback(feedbackId, replyText) {
    const cleanReply = (replyText || '').trim();
    const updates = {
      instructor_reply: cleanReply,
      replied_at: new Date().toISOString()
    };

    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('edutrack_feedbacks_')) {
          const items = JSON.parse(localStorage.getItem(key) || '[]');
          if (Array.isArray(items)) {
            let changed = false;
            const updated = items.map(item => {
              if (item.id === feedbackId) {
                changed = true;
                return { ...item, ...updates };
              }
              return item;
            });
            if (changed) localStorage.setItem(key, JSON.stringify(updated));
          }
        }
      }
    } catch (e) {}

    const { error } = await supabase
      .from('lesson_feedbacks')
      .update(updates)
      .eq('id', feedbackId);
    if (error) throw error;
    return true;
  },

  // --- EXÁMENES (AISLADO POR USUARIO) ---

  async getQuizResults(userId) {
    if (!userId) return {};
    const { data, error } = await supabase
      .from('quiz_results')
      .select('*')
      .eq('user_id', userId);
    if (error) throw error;

    const result = {};
    (data || []).forEach(row => {
      result[row.course_id] = {
        score: row.score,
        passed: row.passed,
        date: row.date
      };
    });
    return result;
  },

  async saveQuizResult(courseId, score, passed, userId) {
    if (!userId) return null;
    
    const { data: existing, error: findError } = await supabase
      .from('quiz_results')
      .select('*')
      .eq('user_id', userId)
      .eq('course_id', courseId)
      .maybeSingle();
    if (findError) throw findError;

    const newResult = {
      user_id: userId,
      course_id: courseId,
      score,
      passed,
      date: new Date().toISOString()
    };

    if (existing) {
      const { error: updateError } = await supabase
        .from('quiz_results')
        .update(newResult)
        .eq('user_id', userId)
        .eq('course_id', courseId);
      if (updateError) throw updateError;
    } else {
      const { error: insertError } = await this._writeTenantRecord('quiz_results', 'insert', newResult);
      if (insertError) throw insertError;
    }

    return {
      score,
      passed,
      date: newResult.date
    };
  },

  // --- CERTIFICADOS ---

  async getCertificates() {
    const { data, error } = await this._selectTenantRows('certificates', q => q);
    if (error) throw error;
    
    return (data || []).map(c => ({
      id: c.id,
      userId: c.user_id,
      courseId: c.course_id,
      courseTitle: c.course_title,
      studentName: c.student_name,
      instructor: c.instructor,
      issueDate: c.issue_date,
      verificationCode: c.verification_code
    }));
  },

  async getUserCertificates(userId) {
    if (!userId) return [];
    const { data, error } = await supabase
      .from('certificates')
      .select('*')
      .eq('user_id', userId);
    if (error) throw error;

    return (data || []).map(c => ({
      id: c.id,
      userId: c.user_id,
      courseId: c.course_id,
      courseTitle: c.course_title,
      studentName: c.student_name,
      instructor: c.instructor,
      issueDate: c.issue_date,
      verificationCode: c.verification_code
    }));
  },

  async getAllProgressSummary() {
    try {
      const { data, error } = await this._selectTenantRows('progress', q => q);
      if (error) throw error;
      return (data || []).map(p => ({
        user_id: p.user_id,
        course_id: p.course_id,
        completed_lessons: p.completed_lessons
      }));
    } catch (e) {
      console.warn('Error cargando resumen de progreso:', e);
      return [];
    }
  },

  async getCertificateForCourse(courseId, userId) {
    if (!userId) return null;
    const { data, error } = await supabase
      .from('certificates')
      .select('*')
      .eq('user_id', userId)
      .eq('course_id', courseId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    
    return {
      id: data.id,
      userId: data.user_id,
      courseId: data.course_id,
      courseTitle: data.course_title,
      studentName: data.student_name,
      instructor: data.instructor,
      issueDate: data.issue_date,
      verificationCode: data.verification_code
    };
  },

  async issueCertificate(courseId, studentName, userId) {
    if (!userId) throw new Error('Usuario no identificado');
    
    const existing = await this.getCertificateForCourse(courseId, userId);
    if (existing) return existing;

    const course = await this.getCourseById(courseId);
    if (!course) throw new Error('Curso no encontrado');

    const newCertificate = {
      id: 'cert-' + Math.random().toString(36).substr(2, 9).toUpperCase(),
      user_id: userId,
      course_id: courseId,
      course_title: course.title,
      student_name: studentName,
      instructor: course.instructor,
      issue_date: new Date().toLocaleDateString('es-ES', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      }),
      verification_code: 'EDUT-' + Math.floor(100000 + Math.random() * 900000)
    };

    const { error: insertError } = await this._writeTenantRecord('certificates', 'insert', newCertificate);
    if (insertError) throw insertError;

    // Actualizar progreso a completado
    const { data: progressData, error: progressError } = await supabase
      .from('progress')
      .select('*')
      .eq('user_id', userId)
      .eq('course_id', courseId)
      .maybeSingle();
    
    if (!progressError) {
      if (progressData) {
        await supabase
          .from('progress')
          .update({ completed: true, updated_at: new Date().toISOString() })
          .eq('user_id', userId)
          .eq('course_id', courseId);
      } else {
        await this._writeTenantRecord('progress', 'insert', {
          user_id: userId,
          course_id: courseId,
          completed_lessons: [],
          completed: true,
          updated_at: new Date().toISOString()
        });
      }
    }

    return {
      id: newCertificate.id,
      userId: newCertificate.user_id,
      courseId: newCertificate.course_id,
      courseTitle: newCertificate.course_title,
      studentName: newCertificate.student_name,
      instructor: newCertificate.instructor,
      issueDate: newCertificate.issue_date,
      verificationCode: newCertificate.verification_code
    };
  },

  // --- REINICIO DE DATOS ---
  async resetUserProgressByEmail(email) {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail) return false;

    try {
      const { data: user } = await supabase
        .from('users')
        .select('id')
        .eq('email', cleanEmail)
        .maybeSingle();

      const userId = user ? user.id : cleanEmail;

      await supabase.from('progress').delete().eq('user_id', userId);
      await supabase.from('quiz_results').delete().eq('user_id', userId);
      await supabase.from('certificates').delete().eq('user_id', userId);
      await supabase.from('homework_submissions').delete().eq('user_id', userId);
      await supabase.from('chat_messages').delete().eq('sender_id', userId);
      await supabase.from('chat_messages').delete().eq('receiver_id', userId);
      
      // Limpiar caché local de progreso
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && (key.includes(cleanEmail) || key.includes(userId))) {
          localStorage.removeItem(key);
        }
      }
      return true;
    } catch (e) {
      console.error('Error al reiniciar progreso de usuario:', e);
      return false;
    }
  },

  async resetAllData() {
    await supabase.from('progress').delete().neq('user_id', '');
    await supabase.from('quiz_results').delete().neq('user_id', '');
    await supabase.from('certificates').delete().neq('id', '');
    await supabase.from('users').delete().neq('role', 'instructor');
    await supabase.from('courses').delete().neq('id', '');
    
    await initDB();
    return true;
  },

  // --- CLASES EN VIVO / CALENDARIO (ZOOM) ---

  async getLiveSessions() {
    const cacheKey = `edutrack_live_sessions_cache_${this.getActiveSchoolId()}`;
    try {
      const { data, error } = await this._selectTenantRows('live_sessions', q =>
        q.order('start_time', { ascending: true })
      );
      if (!error && Array.isArray(data)) {
        localStorage.setItem(cacheKey, JSON.stringify(data));
        return data;
      }
    } catch (e) {
      console.warn('Consulta a Supabase live_sessions falló o tabla pendiente, usando almacenamiento local:', e);
    }

    // Fallback con localStorage
    try {
      const local = localStorage.getItem(cacheKey);
      if (local !== null) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}

    return [];
  },

  async saveLiveSession(session) {
    const cacheKey = `edutrack_live_sessions_cache_${this.getActiveSchoolId()}`;
    const record = {
      id: session.id || ('live-' + Date.now()),
      title: session.title.trim(),
      course_id: session.courseId || session.course_id || '',
      course_title: session.courseTitle || session.course_title || '',
      instructor_name: session.instructorName || session.instructor_name || 'Instructor',
      start_time: session.startTime || session.start_time,
      duration_minutes: parseInt(session.durationMinutes || session.duration_minutes || 60, 10),
      zoom_url: (session.zoomUrl || session.zoom_url || '').trim(),
      meeting_id: (session.meetingId || session.meeting_id || '').trim(),
      passcode: (session.passcode || '').trim(),
      description: (session.description || '').trim(),
      created_at: session.createdAt || session.created_at || new Date().toISOString()
    };

    // 1. Guardar en caché local
    try {
      const local = localStorage.getItem(cacheKey);
      let list = local ? JSON.parse(local) : [];
      const idx = list.findIndex(s => s.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.push(record);
      // Ordenar por fecha de inicio
      list.sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
      localStorage.setItem(cacheKey, JSON.stringify(list));
    } catch (e) {
      console.warn('Error al persistir sesión en localStorage:', e);
    }

    // 2. Intentar guardar en Supabase
    try {
      const { error } = await this._writeTenantRecord('live_sessions', 'upsert', record);
      if (error) {
        console.warn('Aviso Supabase live_sessions:', error.message);
      }
    } catch (e) {
      console.warn('Excepción al conectar con Supabase live_sessions:', e);
    }

    return record;
  },

  async deleteLiveSession(id) {
    const cacheKey = `edutrack_live_sessions_cache_${this.getActiveSchoolId()}`;
    // 1. Local
    try {
      const local = localStorage.getItem(cacheKey);
      if (local) {
        const list = JSON.parse(local).filter(s => s.id !== id);
        localStorage.setItem(cacheKey, JSON.stringify(list));
      }
    } catch (e) {}

    // 2. Supabase
    try {
      await supabase.from('live_sessions').delete().eq('id', id);
    } catch (e) {}

    return true;
  },

  // ==================== TABLÓN DE ANUNCIOS Y NOTICIAS ====================
  async getAnnouncements() {
    const cacheKey = `edutrack_announcements_cache_${this.getActiveSchoolId()}`;
    try {
      const { data, error } = await this._selectTenantRows('announcements', q =>
        q.order('is_pinned', { ascending: false }).order('created_at', { ascending: false })
      );

      if (!error && data && Array.isArray(data)) {
        localStorage.setItem(cacheKey, JSON.stringify(data));
        return data;
      }
    } catch (e) {
      console.warn('Fallo al conectar con Supabase announcements, recurriendo a local:', e);
    }

    try {
      const local = localStorage.getItem(cacheKey);
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}

    return [];
  },

  async saveAnnouncement(announcement) {
    const cacheKey = `edutrack_announcements_cache_${this.getActiveSchoolId()}`;
    const record = {
      id: announcement.id || ('ann-' + Date.now()),
      title: (announcement.title || '').trim(),
      category: announcement.category || 'General',
      content: (announcement.content || '').trim(),
      action_url: (announcement.action_url || announcement.actionUrl || '').trim(),
      action_label: (announcement.action_label || announcement.actionLabel || '').trim(),
      is_pinned: Boolean(announcement.is_pinned ?? announcement.isPinned ?? false),
      instructor_name: announcement.instructor_name || announcement.instructorName || 'Instructor',
      course_id: announcement.course_id || announcement.courseId || null,
      course_title: (announcement.course_title || announcement.courseTitle || '').trim(),
      created_at: announcement.created_at || announcement.createdAt || new Date().toISOString()
    };

    // 1. Guardar en local
    try {
      const local = localStorage.getItem(cacheKey);
      let list = local ? JSON.parse(local) : [];
      const idx = list.findIndex(a => a.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.unshift(record);
      // Ordenar por fijados y luego por fecha
      list.sort((a, b) => (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0) || new Date(b.created_at) - new Date(a.created_at));
      localStorage.setItem(cacheKey, JSON.stringify(list));
    } catch (e) {
      console.warn('Error al guardar anuncio en localStorage:', e);
    }

    // 2. Guardar en Supabase
    try {
      const { error } = await this._writeTenantRecord('announcements', 'upsert', record);
      if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (msg.includes('course_id') || msg.includes('course_title')) {
          const fallbackRec = { ...record };
          delete fallbackRec.course_id;
          delete fallbackRec.course_title;
          await this._writeTenantRecord('announcements', 'upsert', fallbackRec);
        } else {
          console.warn('Aviso Supabase announcements:', error.message);
        }
      }
    } catch (e) {
      console.warn('Excepción al conectar con Supabase announcements:', e);
    }

    return record;
  },

  async deleteAnnouncement(id) {
    const cacheKey = `edutrack_announcements_cache_${this.getActiveSchoolId()}`;
    // 1. Local
    try {
      const local = localStorage.getItem(cacheKey);
      if (local) {
        const list = JSON.parse(local).filter(a => a.id !== id);
        localStorage.setItem(cacheKey, JSON.stringify(list));
      }
    } catch (e) {}

    // 2. Supabase
    try {
      await supabase.from('announcements').delete().eq('id', id);
    } catch (e) {}

    return true;
  },

  // ==================== CUOTAS DE ALMACENAMIENTO Y ENTREGAS ====================
  _defaultStorageQuotas() {
    return {
      studentQuotaMB: 100,
      maxPdfFileMB: 10,
      schoolQuotaMB: 10240,
      serverPlanMB: 1024,
      videoQuotaGB: 150,
      maxVideoFileMB: 1024,
      allowLocalVideoUpload: false,
      googleDriveBridgeUrl: ''
    };
  },

  _extractStoragePathFromPublicUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const marker = '/object/public/homework-submissions/';
    const idx = url.indexOf(marker);
    if (idx === -1) return '';
    return decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
  },

  _extractByteSizeFromUrl(url) {
    if (!url || typeof url !== 'string') return 0;
    const m = url.match(/__sz(\d+)\.[a-z0-9]+(?:\?|$)/i);
    return m ? (parseInt(m[1], 10) || 0) : 0;
  },

  _applyActiveSchoolQuotaOverrides(baseQuotas) {
    const s = this._activeSchool;
    if (!s || !s.id) return baseQuotas;
    if (s.id === 'default' && !this._schoolsSchemaReady) return baseQuotas;
    return {
      ...baseQuotas,
      studentQuotaMB: Number(s.studentQuotaMB) || baseQuotas.studentQuotaMB,
      maxPdfFileMB: Number(s.maxPdfFileMB) || baseQuotas.maxPdfFileMB,
      schoolQuotaMB: Number(s.pdfQuotaMB) || baseQuotas.schoolQuotaMB,
      videoQuotaGB: Number(s.videoQuotaGB) || baseQuotas.videoQuotaGB,
      maxVideoFileMB: Number(s.maxVideoFileMB) || baseQuotas.maxVideoFileMB,
      maxStudents: Number(s.maxStudents) || 50
    };
  },

  async getStorageQuotaSettings(forceRefresh = false) {
    const defaults = this._defaultStorageQuotas();
    if (!forceRefresh && this._cachedQuotaSettings && (Date.now() - (this._cachedQuotaTs || 0) < 30000)) {
      return this._applyActiveSchoolQuotaOverrides({ ...defaults, ...this._cachedQuotaSettings });
    }

    try {
      const { data: urlData } = supabase.storage
        .from('homework-submissions')
        .getPublicUrl('_system/storage_quotas.json');
      if (urlData && urlData.publicUrl) {
        const res = await fetch(`${urlData.publicUrl}?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const remote = await res.json();
          if (remote && typeof remote === 'object') {
            const merged = { ...defaults, ...remote };
            this._cachedQuotaSettings = merged;
            this._cachedQuotaTs = Date.now();
            try { localStorage.setItem('edutrack_storage_quotas', JSON.stringify(merged)); } catch {}
            return this._applyActiveSchoolQuotaOverrides(merged);
          }
        }
      }
    } catch (e) {}

    try {
      const localRaw = localStorage.getItem('edutrack_storage_quotas');
      if (localRaw) {
        const parsed = JSON.parse(localRaw);
        return this._applyActiveSchoolQuotaOverrides({ ...defaults, ...parsed });
      }
    } catch (e) {}

    return this._applyActiveSchoolQuotaOverrides(defaults);
  },

  async saveStorageQuotaSettings(settings) {
    const defaults = this._defaultStorageQuotas();
    const payload = {
      studentQuotaMB: Math.max(5, Number(settings.studentQuotaMB) || defaults.studentQuotaMB),
      maxPdfFileMB: Math.max(1, Number(settings.maxPdfFileMB) || defaults.maxPdfFileMB),
      schoolQuotaMB: Math.max(100, Number(settings.schoolQuotaMB) || defaults.schoolQuotaMB),
      serverPlanMB: Math.max(256, Number(settings.serverPlanMB) || defaults.serverPlanMB),
      videoQuotaGB: Math.max(1, Number(settings.videoQuotaGB) || defaults.videoQuotaGB),
      maxVideoFileMB: Math.max(50, Number(settings.maxVideoFileMB) || defaults.maxVideoFileMB),
      allowLocalVideoUpload: Boolean(settings.allowLocalVideoUpload),
      googleDriveBridgeUrl: String(settings.googleDriveBridgeUrl !== undefined ? settings.googleDriveBridgeUrl : ((this._cachedQuotaSettings && this._cachedQuotaSettings.googleDriveBridgeUrl) || '')).trim(),
      updatedAt: new Date().toISOString()
    };
    this._cachedDriveUsage = null;
    this._cachedDriveUsageTs = 0;

    try { localStorage.setItem('edutrack_storage_quotas', JSON.stringify(payload)); } catch {}
    this._cachedQuotaSettings = payload;
    this._cachedQuotaTs = Date.now();

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const { error } = await supabase.storage
      .from('homework-submissions')
      .upload('_system/storage_quotas.json', blob, {
        upsert: true,
        contentType: 'application/json',
        cacheControl: '0'
      });
    if (error) {
      console.warn('Aviso: cuotas guardadas localmente, pendiente sincronizar en bucket:', error.message);
    }

    // Sincronizar topes de la escuela activa dentro de public.schools si Multi-Escuela está activo
    if (this._schoolsSchemaReady && this._activeSchoolId) {
      try {
        await supabase
          .from('schools')
          .update({
            student_quota_mb: payload.studentQuotaMB,
            max_pdf_file_mb: payload.maxPdfFileMB,
            pdf_quota_mb: payload.schoolQuotaMB,
            video_quota_gb: payload.videoQuotaGB,
            max_video_file_mb: payload.maxVideoFileMB
          })
          .eq('id', this._activeSchoolId);
        if (this._activeSchool) {
          this._activeSchool.studentQuotaMB = payload.studentQuotaMB;
          this._activeSchool.maxPdfFileMB = payload.maxPdfFileMB;
          this._activeSchool.pdfQuotaMB = payload.schoolQuotaMB;
          this._activeSchool.videoQuotaGB = payload.videoQuotaGB;
          this._activeSchool.maxVideoFileMB = payload.maxVideoFileMB;
        }
      } catch (e) {}
    }

    return payload;
  },

  async _listBucketFilesUnderPrefix(prefix) {
    const results = [];
    try {
      const { data: level1, error: err1 } = await supabase.storage
        .from('homework-submissions')
        .list(prefix, { limit: 200 });
      if (err1 || !Array.isArray(level1)) return results;

      const subfolders = [];
      level1.forEach(entry => {
        if (!entry || !entry.name || entry.name === '.emptyFolderPlaceholder') return;
        const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.id && entry.metadata && typeof entry.metadata.size === 'number') {
          results.push({ path: fullPath, size: entry.metadata.size });
        } else {
          subfolders.push(fullPath);
        }
      });

      if (subfolders.length > 0) {
        const nestedLists = await Promise.all(
          subfolders.map(async subPath => {
            const { data: level2 } = await supabase.storage
              .from('homework-submissions')
              .list(subPath, { limit: 200 });
            return (level2 || [])
              .filter(f => f && f.name && f.name !== '.emptyFolderPlaceholder')
              .map(f => ({
                path: `${subPath}/${f.name}`,
                size: (f.metadata && typeof f.metadata.size === 'number')
                  ? f.metadata.size
                  : this._extractByteSizeFromUrl(f.name)
              }));
          })
        );
        nestedLists.forEach(arr => results.push(...arr));
      }
    } catch (e) {
      console.warn('Error inspeccionando archivos en Storage:', e);
    }
    return results;
  },

  async getStudentStorageUsage(userId) {
    const quotas = await this.getStorageQuotaSettings();
    const limitMB = quotas.studentQuotaMB;
    const limitBytes = limitMB * 1024 * 1024;
    if (!userId) {
      return { usedBytes: 0, limitBytes, usedMB: 0, limitMB, percent: 0, fileCount: 0, maxPdfFileMB: quotas.maxPdfFileMB };
    }

    const safeUser = String(userId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const files = await this._listBucketFilesUnderPrefix(safeUser);
    let usedBytes = files.reduce((acc, f) => acc + (f.size || 0), 0);
    let fileCount = files.length;

    if (fileCount === 0) {
      const subs = await this.getHomeworkSubmissions({ userId }).catch(() => []);
      const pdfSubs = (subs || []).filter(s => s && s.pdf_url);
      fileCount = pdfSubs.length;
      usedBytes = pdfSubs.reduce((acc, s) => acc + this._extractByteSizeFromUrl(s.pdf_url), 0);
    }

    const usedMB = +(usedBytes / (1024 * 1024)).toFixed(2);
    const percent = limitBytes > 0 ? Math.min(100, +((usedBytes / limitBytes) * 100).toFixed(1)) : 0;
    return { usedBytes, limitBytes, usedMB, limitMB, percent, fileCount, maxPdfFileMB: quotas.maxPdfFileMB };
  },

  async getSchoolAndServerStorageSummary(forceRefreshQuotas = false) {
    const quotas = await this.getStorageQuotaSettings(forceRefreshQuotas);
    let studentBytes = 0;
    let studentFileCount = 0;
    let schoolMaterialBytes = 0;
    let schoolMaterialCount = 0;
    let serverUsedBytes = 0;
    let serverFileCount = 0;
    const byUserFolder = {};

    try {
      const [rootRes, schoolUsers, schoolCourses] = await Promise.all([
        supabase.storage.from('homework-submissions').list('', { limit: 200 }),
        this.getUsers().catch(() => []),
        this.getCourses().catch(() => [])
      ]);

      const activeUserFolders = new Set(
        (schoolUsers || []).map(u => String(u.id || '').replace(/[^a-zA-Z0-9_-]/g, '_')).filter(Boolean)
      );
      const activeCourseFolders = new Set(
        (schoolCourses || []).map(c => String(c.id || '').replace(/[^a-zA-Z0-9_-]/g, '_')).filter(Boolean)
      );
      const filterBySchool = this._schoolsSchemaReady && this.getActiveSchoolId() !== 'default';

      const validRoots = ((rootRes && rootRes.data) || []).filter(
        e => e && e.name && e.name !== '_system' && e.name !== '.emptyFolderPlaceholder'
      );

      await Promise.all(
        validRoots.map(async root => {
          const files = await this._listBucketFilesUnderPrefix(root.name);
          const folderBytes = files.reduce((acc, f) => acc + (f.size || 0), 0);
          serverUsedBytes += folderBytes;
          serverFileCount += files.length;

          if (root.name === '_school_materials') {
            const matchedFiles = filterBySchool
              ? files.filter(f => {
                  const parts = String(f.path || '').split('/');
                  return parts.length >= 2 && activeCourseFolders.has(parts[1]);
                })
              : files;
            schoolMaterialBytes += matchedFiles.reduce((acc, f) => acc + (f.size || 0), 0);
            schoolMaterialCount += matchedFiles.length;
          } else {
            if (!filterBySchool || activeUserFolders.has(root.name)) {
              studentBytes += folderBytes;
              studentFileCount += files.length;
              byUserFolder[root.name] = folderBytes;
            }
          }
        })
      );
    } catch (e) {
      console.warn('Error calculando resumen global de Storage:', e);
    }

    const totalUsedBytes = studentBytes + schoolMaterialBytes;
    const schoolLimitBytes = quotas.schoolQuotaMB * 1024 * 1024;
    const serverLimitBytes = quotas.serverPlanMB * 1024 * 1024;

    return {
      quotas,
      studentBytes,
      studentMB: +(studentBytes / (1024 * 1024)).toFixed(2),
      studentFileCount,
      schoolMaterialBytes,
      schoolMaterialMB: +(schoolMaterialBytes / (1024 * 1024)).toFixed(2),
      schoolMaterialCount,
      totalUsedBytes,
      totalUsedMB: +(totalUsedBytes / (1024 * 1024)).toFixed(2),
      serverUsedBytes,
      serverUsedMB: +(serverUsedBytes / (1024 * 1024)).toFixed(2),
      serverFileCount,
      schoolLimitMB: quotas.schoolQuotaMB,
      schoolPercent: schoolLimitBytes > 0 ? Math.min(100, +((totalUsedBytes / schoolLimitBytes) * 100).toFixed(1)) : 0,
      serverLimitMB: quotas.serverPlanMB,
      serverPercent: serverLimitBytes > 0 ? Math.min(100, +((serverUsedBytes / serverLimitBytes) * 100).toFixed(1)) : 0,
      byUserFolder
    };
  },

  async cleanupStudentStorageFiles(userIds, courseId = null) {
    const pathsToDelete = new Set();
    const subs = await this.getHomeworkSubmissions().catch(() => []);
    (subs || []).forEach(s => {
      if (!s || !s.pdf_url) return;
      if (!userIds.includes(s.user_id)) return;
      if (courseId && s.course_id !== courseId) return;
      const p = this._extractStoragePathFromPublicUrl(s.pdf_url);
      if (p) pathsToDelete.add(p);
    });

    for (const uid of (userIds || [])) {
      const safeUser = String(uid).replace(/[^a-zA-Z0-9_-]/g, '_');
      const prefix = courseId
        ? `${safeUser}/${String(courseId).replace(/[^a-zA-Z0-9_-]/g, '_')}`
        : safeUser;
      const found = await this._listBucketFilesUnderPrefix(prefix);
      found.forEach(f => { if (f.path) pathsToDelete.add(f.path); });
    }

    const list = Array.from(pathsToDelete);
    if (list.length > 0) {
      await supabase.storage.from('homework-submissions').remove(list);
    }
    return list.length;
  },

  async cleanupAllStudentsStorageFiles() {
    const pathsToDelete = [];
    const schoolUsers = await this.getUsers().catch(() => []);
    const activeUserFolders = new Set(
      (schoolUsers || []).map(u => String(u.id || '').replace(/[^a-zA-Z0-9_-]/g, '_')).filter(Boolean)
    );
    const filterBySchool = this._schoolsSchemaReady && activeUserFolders.size > 0;
    const { data: rootEntries } = await supabase.storage
      .from('homework-submissions')
      .list('', { limit: 200 });
    for (const root of (rootEntries || [])) {
      if (!root || !root.name || root.name === '_system' || root.name === '_school_materials' || root.name === '.emptyFolderPlaceholder') {
        continue;
      }
      if (filterBySchool && !activeUserFolders.has(root.name)) {
        continue;
      }
      const files = await this._listBucketFilesUnderPrefix(root.name);
      files.forEach(f => { if (f.path) pathsToDelete.push(f.path); });
    }
    if (pathsToDelete.length > 0) {
      await supabase.storage.from('homework-submissions').remove(pathsToDelete);
    }
    return pathsToDelete.length;
  },

  async uploadLessonResourceFile(file, courseId, oldUrl = '') {
    if (!file) throw new Error('No se seleccionó ningún archivo.');
    const quotas = await this.getStorageQuotaSettings();
    const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi)$/i.test(file.name);
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

    if (isVideo && !quotas.allowLocalVideoUpload) {
      throw new Error('La subida directa de archivos de video está deshabilitada para cuidar el espacio escolar. Sube tu video a YouTube (No listado), Vimeo o Google Drive y pega su enlace (0 MB consumidos).');
    }
    if (!isPdf && !isVideo) {
      throw new Error('Selecciona un documento PDF (o usa un enlace externo para otros formatos).');
    }

    const summary = await this.getSchoolAndServerStorageSummary();
    const oldBytes = this._extractByteSizeFromUrl(oldUrl);
    const schoolLimitBytes = quotas.schoolQuotaMB * 1024 * 1024;
    if ((summary.totalUsedBytes - oldBytes + file.size) > schoolLimitBytes) {
      throw new Error(`Se alcanzó el tope de almacenamiento institucional (${(quotas.schoolQuotaMB / 1024).toFixed(1)} GB). Usa enlaces de Google Drive o YouTube.`);
    }

    const safeCourse = String(courseId || 'general').replace(/[^a-zA-Z0-9_-]/g, '_');
    const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '');
    const filePath = `_school_materials/${safeCourse}/recurso-${Date.now()}__sz${file.size}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('homework-submissions')
      .upload(filePath, file, { upsert: true, contentType: file.type || 'application/octet-stream' });

    if (uploadError) {
      throw new Error('No se pudo subir el recurso al almacenamiento en la nube: ' + uploadError.message);
    }

    const oldPath = this._extractStoragePathFromPublicUrl(oldUrl);
    if (oldPath && oldPath.startsWith('_school_materials/')) {
      supabase.storage.from('homework-submissions').remove([oldPath]).catch(() => {});
    }

    const { data: urlData } = supabase.storage
      .from('homework-submissions')
      .getPublicUrl(filePath);

    return {
      publicUrl: urlData?.publicUrl || '',
      fileName: file.name,
      byteSize: file.size
    };
  },

  async getDriveVideoUsage(forceRefresh = false) {
    const quotas = await this.getStorageQuotaSettings(forceRefresh);
    const bridgeUrl = (quotas.googleDriveBridgeUrl || '').trim();
    const schoolFolder = this.getActiveDriveFolderName();
    const cacheSignature = `${bridgeUrl}|${schoolFolder}`;
    const limitGB = Math.max(1, Number(quotas.videoQuotaGB) || 150);
    const maxFileMB = Math.max(50, Number(quotas.maxVideoFileMB) || 1024);

    if (!bridgeUrl) {
      return {
        connected: false,
        supported: false,
        needsScriptUpdate: false,
        schoolFolder,
        usedBytes: 0,
        usedMB: 0,
        usedGB: 0,
        limitGB,
        limitMB: limitGB * 1024,
        maxFileMB,
        percent: 0,
        fileCount: 0,
        videoCount: 0
      };
    }

    if (
      !forceRefresh &&
      this._cachedDriveUsage &&
      this._cachedDriveUsage.cacheSignature === cacheSignature &&
      (Date.now() - (this._cachedDriveUsageTs || 0) < 45000)
    ) {
      const usedBytes = this._cachedDriveUsage.usedBytes || 0;
      const limitBytes = limitGB * 1024 * 1024 * 1024;
      return {
        ...this._cachedDriveUsage,
        limitGB,
        limitMB: limitGB * 1024,
        maxFileMB,
        percent: limitBytes > 0 ? Math.min(100, +((usedBytes / limitBytes) * 100).toFixed(1)) : 0
      };
    }

    try {
      const res = await fetch(bridgeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          token: 'centraledu-drive-2026',
          action: 'getUsage',
          schoolFolder
        })
      });
      const data = await res.json();
      if (!data || !data.ok) {
        const errMsg = String((data && data.error) || '');
        const needsUpdate = errMsg.toLowerCase().includes('no reconocida') || errMsg.toLowerCase().includes('getusage');
        return {
          connected: true,
          supported: false,
          needsScriptUpdate: needsUpdate,
          schoolFolder,
          error: errMsg,
          usedBytes: 0,
          usedMB: 0,
          usedGB: 0,
          limitGB,
          limitMB: limitGB * 1024,
          maxFileMB,
          percent: 0,
          fileCount: 0,
          videoCount: 0
        };
      }

      const usedBytes = Number(data.usedBytes) || 0;
      const usedMB = +(usedBytes / (1024 * 1024)).toFixed(2);
      const usedGB = +(usedBytes / (1024 * 1024 * 1024)).toFixed(2);
      const limitBytes = limitGB * 1024 * 1024 * 1024;
      const result = {
        bridgeUrl,
        cacheSignature,
        schoolFolder,
        connected: true,
        supported: true,
        needsScriptUpdate: false,
        usedBytes,
        usedMB,
        usedGB,
        limitGB,
        limitMB: limitGB * 1024,
        maxFileMB,
        percent: limitBytes > 0 ? Math.min(100, +((usedBytes / limitBytes) * 100).toFixed(1)) : 0,
        fileCount: Number(data.fileCount) || 0,
        videoCount: Number(data.videoCount) || 0
      };
      this._cachedDriveUsage = result;
      this._cachedDriveUsageTs = Date.now();
      return result;
    } catch (e) {
      console.warn('No se pudo consultar uso de videos en Google Drive:', e);
      return {
        connected: true,
        supported: false,
        needsScriptUpdate: false,
        schoolFolder,
        error: e && e.message ? e.message : 'Error de conexión',
        usedBytes: 0,
        usedMB: 0,
        usedGB: 0,
        limitGB,
        limitMB: limitGB * 1024,
        maxFileMB,
        percent: 0,
        fileCount: 0,
        videoCount: 0
      };
    }
  },

  async uploadClassFileToGoogleDrive(file, { courseName = 'Curso', lessonTitle = '', onProgress = null } = {}) {
    if (!file) throw new Error('Selecciona primero un video o documento PDF.');
    const quotas = await this.getStorageQuotaSettings(true);
    const bridgeUrl = (quotas.googleDriveBridgeUrl || '').trim();
    if (!bridgeUrl) {
      throw new Error('Aún no se ha conectado el Puente de Google Drive Escolar. Configúralo en Panel Admin -> Control de Almacenamiento.');
    }

    const maxVideoFileMB = Math.max(50, Number(quotas.maxVideoFileMB) || 1024);
    const videoQuotaGB = Math.max(1, Number(quotas.videoQuotaGB) || 150);
    const maxFileBytes = maxVideoFileMB * 1024 * 1024;
    if (file.size > maxFileBytes) {
      const fileMB = (file.size / (1024 * 1024)).toFixed(1);
      throw new Error(`El archivo pesa ${fileMB} MB y supera el límite máximo permitido por clase (${maxVideoFileMB} MB). Comprímelo un poco antes de subirlo.`);
    }

    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '');
    const mimeType = file.type || (ext === 'pdf' ? 'application/pdf' : 'video/mp4');
    const baseLabel = (lessonTitle || file.name.replace(/\.[^.]+$/, '') || 'Clase')
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .trim()
      .slice(0, 70);
    const uniqueFileName = `${baseLabel} (${Date.now().toString().slice(-5)}).${ext}`;
    const origin = (typeof window !== 'undefined' && window.location) ? window.location.origin : '';

    const schoolFolder = this.getActiveDriveFolderName();
    // 1. Iniciar sesión Resumable Upload en Google Drive vía Apps Script (con validación real de cuota)
    const initRes = await fetch(bridgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        token: 'centraledu-drive-2026',
        action: 'initUpload',
        schoolFolder,
        courseName: courseName || 'General',
        fileName: uniqueFileName,
        mimeType,
        fileSize: file.size,
        maxVideoQuotaGB: videoQuotaGB,
        maxSingleVideoMB: maxVideoFileMB,
        origin
      })
    });

    let initData = null;
    try {
      initData = await initRes.json();
    } catch {
      throw new Error('La URL del Puente de Google Drive no devolvió una respuesta válida. Verifica que termine en /exec y tenga acceso para "Cualquier persona".');
    }

    if (!initData || !initData.ok || !initData.uploadUrl) {
      throw new Error((initData && initData.error) || 'No se pudo iniciar la subida en Google Drive.');
    }

    // 2. Subir el archivo completo directo a los servidores de Google con progreso en vivo
    let uploadedBytes = 0;
    const uploadResult = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', initData.uploadUrl, true);
      xhr.setRequestHeader('Content-Type', mimeType);

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) {
          uploadedBytes = evt.loaded;
          const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
          if (typeof onProgress === 'function') {
            onProgress({ loaded: evt.loaded, total: evt.total, percent: pct });
          }
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText || '{}');
            resolve({ fileId: parsed.id || '' });
          } catch {
            resolve({ fileId: '' });
          }
        } else {
          reject(new Error(`Error de Google Drive al recibir el archivo (código ${xhr.status}).`));
        }
      };

      xhr.onerror = () => {
        // Si el navegador envió casi el 100% pero bloqueó la lectura CORS final del PUT, intentamos finalizar por nombre en la carpeta
        if (file.size > 0 && uploadedBytes >= file.size * 0.98) {
          resolve({ fileId: '' });
        } else {
          reject(new Error('Se interrumpió la conexión durante la subida a Google Drive. Verifica tu internet e intenta de nuevo.'));
        }
      };

      xhr.send(file);
    });

    if (typeof onProgress === 'function') {
      onProgress({ loaded: file.size, total: file.size, percent: 100, finalizing: true });
    }

    // 3. Activar permiso automático de lectura para alumnos y obtener el enlace limpio
    const finalRes = await fetch(bridgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        token: 'centraledu-drive-2026',
        action: 'finalizeUpload',
        fileId: uploadResult.fileId || '',
        folderId: initData.folderId || '',
        fileName: initData.fileName || uniqueFileName
      })
    });

    const finalData = await finalRes.json();
    if (!finalData || !finalData.ok || !finalData.viewUrl) {
      throw new Error((finalData && finalData.error) || 'El archivo subió pero no se pudo activar su enlace compartido.');
    }

    // Invalidar caché de uso de video para reflejar el nuevo archivo inmediatamente
    this._cachedDriveUsage = null;
    this._cachedDriveUsageTs = 0;

    return {
      fileId: finalData.fileId,
      viewUrl: finalData.viewUrl,
      previewUrl: finalData.previewUrl
    };
  },

  // ==================== ENTREGAS DE TAREAS (PDF Y GOOGLE DRIVE) ====================
  async uploadHomeworkPdf(file, userId, courseId, lessonId, oldPdfUrl = '') {
    if (!file) throw new Error('No se seleccionó ningún archivo PDF.');
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) throw new Error('El archivo debe ser formato PDF (.pdf).');

    const quotas = await this.getStorageQuotaSettings();
    const maxFileBytes = quotas.maxPdfFileMB * 1024 * 1024;
    if (file.size > maxFileBytes) {
      throw new Error(`El archivo PDF no debe superar los ${quotas.maxPdfFileMB} MB. Si pesa más, súbelo a Google Drive y pega el enlace.`);
    }

    const [studentUsage, schoolSummary] = await Promise.all([
      this.getStudentStorageUsage(userId),
      this.getSchoolAndServerStorageSummary()
    ]);

    const oldBytes = this._extractByteSizeFromUrl(oldPdfUrl);
    if ((studentUsage.usedBytes - oldBytes + file.size) > studentUsage.limitBytes) {
      throw new Error(`Has alcanzado tu cuota individual de ${quotas.studentQuotaMB} MB en archivos PDF (llevas ${studentUsage.usedMB} MB usados). Puedes entregar tu tarea pegando un enlace de Google Drive sin límite.`);
    }

    const schoolLimitBytes = quotas.schoolQuotaMB * 1024 * 1024;
    if ((schoolSummary.totalUsedBytes - oldBytes + file.size) > schoolLimitBytes) {
      throw new Error('La institución ha alcanzado su límite de almacenamiento directo. Por favor entrega tu tarea mediante enlace de Google Drive.');
    }

    const safeUser = String(userId || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeCourse = String(courseId || 'course').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeLesson = String(lessonId || 'lesson').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = `${safeUser}/${safeCourse}/${safeLesson}-${Date.now()}__sz${file.size}.pdf`;

    const { error: uploadError } = await supabase.storage
      .from('homework-submissions')
      .upload(filePath, file, { upsert: true, contentType: 'application/pdf' });

    if (uploadError) {
      throw new Error('No se pudo subir el PDF al almacenamiento en la nube: ' + uploadError.message);
    }

    const oldPath = this._extractStoragePathFromPublicUrl(oldPdfUrl);
    if (oldPath && !oldPath.startsWith('_system/')) {
      supabase.storage.from('homework-submissions').remove([oldPath]).catch(() => {});
    }

    const { data: urlData } = supabase.storage
      .from('homework-submissions')
      .getPublicUrl(filePath);

    return {
      publicUrl: urlData?.publicUrl || '',
      fileName: file.name,
      byteSize: file.size
    };
  },

  async getHomeworkSubmissions(filters = {}) {
    const cacheKey = `edutrack_homework_cache_${this.getActiveSchoolId()}`;
    try {
      const { data, error } = await this._selectTenantRows('homework_submissions', q => {
        let query = q.order('submitted_at', { ascending: false });
        if (filters.userId) query = query.eq('user_id', String(filters.userId));
        if (filters.courseId) query = query.eq('course_id', String(filters.courseId));
        if (filters.lessonId) query = query.eq('lesson_id', String(filters.lessonId));
        return query;
      });
      if (!error && Array.isArray(data)) {
        if (!filters.userId && !filters.courseId && !filters.lessonId) {
          localStorage.setItem(cacheKey, JSON.stringify(data));
        }
        return data;
      }
    } catch (e) {
      console.warn('Consulta a Supabase homework_submissions falló:', e);
    }

    try {
      const local = localStorage.getItem(cacheKey);
      if (local) {
        let list = JSON.parse(local);
        if (filters.userId) list = list.filter(item => item.user_id === String(filters.userId));
        if (filters.courseId) list = list.filter(item => item.course_id === String(filters.courseId));
        if (filters.lessonId) list = list.filter(item => item.lesson_id === String(filters.lessonId));
        return list;
      }
    } catch (e) {}

    return [];
  },

  async saveHomeworkSubmission(submission) {
    const cacheKey = `edutrack_homework_cache_${this.getActiveSchoolId()}`;
    const record = {
      id: submission.id || `hw-${submission.user_id}-${submission.lesson_id}`,
      user_id: String(submission.user_id),
      student_name: (submission.student_name || 'Estudiante').trim(),
      student_email: (submission.student_email || '').trim(),
      course_id: String(submission.course_id),
      course_title: (submission.course_title || '').trim(),
      lesson_id: String(submission.lesson_id),
      lesson_title: (submission.lesson_title || '').trim(),
      pdf_url: (submission.pdf_url || '').trim(),
      pdf_name: (submission.pdf_name || '').trim(),
      drive_url: (submission.drive_url || '').trim(),
      notes: (submission.notes || '').trim(),
      status: submission.status || 'submitted',
      grade: submission.grade || '',
      instructor_feedback: submission.instructor_feedback || '',
      submitted_at: submission.submitted_at || new Date().toISOString()
    };

    try {
      const local = localStorage.getItem(cacheKey);
      let list = local ? JSON.parse(local) : [];
      const idx = list.findIndex(item => item.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.unshift(record);
      localStorage.setItem(cacheKey, JSON.stringify(list));
    } catch (e) {}

    const { error } = await this._writeTenantRecord('homework_submissions', 'upsert', record);
    if (error) {
      throw new Error('Error al guardar la entrega en el servidor: ' + error.message);
    }
    return record;
  },

  async gradeHomeworkSubmission(id, grade, feedback) {
    const updates = {
      grade: (grade || '').trim(),
      instructor_feedback: (feedback || '').trim(),
      status: 'graded',
      graded_at: new Date().toISOString()
    };

    try {
      const local = localStorage.getItem('edutrack_homework_cache');
      if (local) {
        const list = JSON.parse(local).map(item => item.id === id ? { ...item, ...updates } : item);
        localStorage.setItem('edutrack_homework_cache', JSON.stringify(list));
      }
    } catch (e) {}

    const { error } = await supabase
      .from('homework_submissions')
      .update(updates)
      .eq('id', id);
    if (error) throw error;
    return true;
  },

  async reviewHomeworkSubmission(id, feedback) {
    const updates = {
      instructor_feedback: (feedback || '').trim(),
      status: 'needs_revision'
    };

    try {
      const local = localStorage.getItem('edutrack_homework_cache');
      if (local) {
        const list = JSON.parse(local).map(item => item.id === id ? { ...item, ...updates } : item);
        localStorage.setItem('edutrack_homework_cache', JSON.stringify(list));
      }
    } catch (e) {}

    const { error } = await supabase
      .from('homework_submissions')
      .update(updates)
      .eq('id', id);
    if (error) throw error;
    return true;
  },

  // --- CHAT PRIVADO 1 A 1 Y HILOS DE DUDAS ---

  async getChatMessages({ userId, feedbackId } = {}) {
    const cacheKey = `edutrack_chat_cache_${this.getActiveSchoolId()}`;
    try {
      const { data, error } = await this._selectTenantRows('chat_messages', q => {
        let query = q.order('created_at', { ascending: true });
        if (feedbackId) {
          query = query.eq('feedback_id', feedbackId);
        } else if (userId) {
          query = query.or(`sender_id.eq.${userId},receiver_id.eq.${userId}`);
        }
        return query;
      });
      if (error) throw error;

      const list = data || [];
      if (!feedbackId && !userId) {
        try { localStorage.setItem(cacheKey, JSON.stringify(list)); } catch (e) {}
      }
      return list;
    } catch (err) {
      console.warn('Error cargando chat_messages desde Supabase:', err);
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || '[]');
        return cached.filter(m => {
          if (feedbackId) return m.feedback_id === feedbackId;
          if (userId) return m.sender_id === userId || m.receiver_id === userId;
          return true;
        });
      } catch (e) {
        return [];
      }
    }
  },

  async sendChatMessage({ senderId, senderName, senderRole, receiverId, message, courseId = null, feedbackId = null }) {
    const cacheKey = `edutrack_chat_cache_${this.getActiveSchoolId()}`;
    const record = {
      id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      sender_id: senderId,
      sender_name: senderName || 'Usuario',
      sender_role: senderRole || 'student',
      receiver_id: receiverId,
      course_id: courseId || null,
      feedback_id: feedbackId || null,
      message: (message || '').trim(),
      is_read: false,
      created_at: new Date().toISOString()
    };

    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || '[]');
      cached.push(record);
      localStorage.setItem(cacheKey, JSON.stringify(cached.slice(-300)));
    } catch (e) {}

    const { error } = await this._writeTenantRecord('chat_messages', 'insert', record);
    if (error) throw new Error('Error al enviar el mensaje: ' + error.message);
    return record;
  },

  async markChatMessagesRead(receiverId, senderId) {
    if (!receiverId || !senderId) return false;
    try {
      const cached = JSON.parse(localStorage.getItem('edutrack_chat_cache') || '[]');
      const updated = cached.map(m =>
        (m.receiver_id === receiverId && m.sender_id === senderId && !m.is_read)
          ? { ...m, is_read: true }
          : m
      );
      localStorage.setItem('edutrack_chat_cache', JSON.stringify(updated));
    } catch (e) {}

    const { error } = await supabase
      .from('chat_messages')
      .update({ is_read: true })
      .eq('receiver_id', receiverId)
      .eq('sender_id', senderId)
      .eq('is_read', false);
    if (error) console.warn('Error marcando mensajes como leídos:', error);
    return !error;
  },

  async markThreadMessagesRead(feedbackId, receiverId) {
    if (!feedbackId || !receiverId) return false;
    try {
      const cached = JSON.parse(localStorage.getItem('edutrack_chat_cache') || '[]');
      const updated = cached.map(m =>
        (m.feedback_id === feedbackId && m.receiver_id === receiverId && !m.is_read)
          ? { ...m, is_read: true }
          : m
      );
      localStorage.setItem('edutrack_chat_cache', JSON.stringify(updated));
    } catch (e) {}

    const { error } = await supabase
      .from('chat_messages')
      .update({ is_read: true })
      .eq('feedback_id', feedbackId)
      .eq('receiver_id', receiverId)
      .eq('is_read', false);
    if (error) console.warn('Error marcando comentarios de tarea como leídos:', error);
    return !error;
  },

  subscribeToChatMessages(onInsert) {
    try {
      const selfDb = this;
      return supabase
        .channel('edutrack_chat_realtime_' + Date.now())
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'chat_messages' },
          payload => {
            if (payload && payload.new && typeof onInsert === 'function') {
              const msgSchoolId = payload.new.school_id;
              if (msgSchoolId && selfDb._schoolsSchemaReady && msgSchoolId !== selfDb.getActiveSchoolId()) {
                return;
              }
              onInsert(payload.new);
            }
          }
        )
        .subscribe();
    } catch (e) {
      console.warn('No se pudo suscribir a Realtime chat_messages:', e);
      return null;
    }
  },

  unsubscribeChatMessages(channel) {
    if (!channel) return;
    try {
      supabase.removeChannel(channel);
    } catch (e) {}
  }
};
