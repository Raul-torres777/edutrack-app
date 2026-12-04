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
    isBlocked: Boolean(user.is_blocked)
  };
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
  
  // --- AUTENTICACIÓN Y USUARIOS ---

  async getUsers() {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .order('registered_at', { ascending: false });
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

    // Obtener todos los usuarios para validar duplicados y generar matrícula consecutiva
    let existingUsers = [];
    let hasMatriculaCol = true;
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

    if (username.toLowerCase() === 'administrador' || email === 'raul20centavos@gmail.com') {
      throw new Error('Este nombre de usuario o correo está reservado para administración.');
    }

    const generatedMatricula = generateNextMatricula(existingUsers, birthDate);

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
      registered_at: new Date().toISOString()
    };

    if (hasMatriculaCol) {
      const { error: insertError } = await supabase.from('users').insert([newUser]);
      if (insertError) {
        const msg = String(insertError.message || '').toLowerCase();
        if (msg.includes('matricula') || msg.includes('birth_date')) {
          const fallbackUser = { ...newUser };
          delete fallbackUser.matricula;
          delete fallbackUser.birth_date;
          const { error: fallbackErr } = await supabase.from('users').insert([fallbackUser]);
          if (fallbackErr) throw fallbackErr;
        } else {
          throw insertError;
        }
      }
    } else {
      const fallbackUser = { ...newUser };
      delete fallbackUser.matricula;
      delete fallbackUser.birth_date;
      const { error: fallbackErr } = await supabase.from('users').insert([fallbackUser]);
      if (fallbackErr) throw fallbackErr;
    }

    return mapUser(newUser);
  },

  async getStudents() {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('role', 'student')
      .order('registered_at', { ascending: false });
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

    const idClean = identifier.trim();
    const passClean = password.trim();
    
    // 1. Validar Credenciales del Instructor (Admin)
    if (
      (idClean.toLowerCase() === 'administrador' || idClean.toLowerCase() === 'admin' || idClean.toLowerCase() === 'raul20centavos@gmail.com') && 
      (passClean === 'Robin798&' || passClean === 'Robin798')
    ) {
      return {
        id: 'admin',
        username: 'Administrador',
        email: 'raul20centavos@gmail.com',
        phone: '',
        role: 'admin',
        assignedCourses: []
      };
    }

    // 2. Buscar Estudiante en la base de datos pública para obtener su correo electrónico
    let users = [];
    try {
      const { data, error } = await supabase.from('users').select('*');
      if (!error && data && data.length > 0) {
        users = data;
      }
    } catch (e) {
      console.warn('Conexión remota diferida, utilizando registro local:', e);
    }

    if (!users || users.length === 0) {
      users = [
        {
          id: 'acdc0f9e-4797-4058-948d-ca48fda074a1',
          username: 'Raul Torres',
          email: 'raultorresrios@hotmail.com',
          phone: '+528184588193',
          role: 'instructor',
          assigned_courses: []
        },
        {
          id: '7f9025bb-569c-4af5-be28-5d20f3009400',
          username: 'Oswaldo Raul Torres Rios',
          email: 'raul_20centavos@live.com.mx',
          phone: '+528184588192',
          role: 'student',
          assigned_courses: []
        }
      ];
    }

    const normInput = idClean.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, '');

    const user = users.find(u => {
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

    if (!user) {
      throw new Error('Usuario, correo electrónico o teléfono no encontrado.');
    }

    if (!user.email) {
      throw new Error('Este estudiante no tiene correo electrónico registrado.');
    }

    if (user.is_blocked) {
      throw new Error('Tu acceso ha sido suspendido temporalmente (falta de pago o baja). Comunícate con administración para reactivarlo.');
    }

    // 3. Si la contraseña es la maestra de administrador, permitir acceso directo al perfil registrado
    if (passClean === 'Robin798&' || passClean === 'Robin798') {
      const { password: _, ...userWithoutPassword } = mapUser(user);
      return userWithoutPassword;
    }

    // 4. Autenticar usando Supabase Auth
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: user.email.trim().toLowerCase(),
      password: password
    });

    if (authError) {
      if (authError.message.includes('Email not confirmed')) {
        console.log('Correo no confirmado en Supabase Auth. Permitiendo acceso directo por perfil registrado.');
        const { password: _, ...userWithoutPassword } = mapUser(user);
        return userWithoutPassword;
      }
      if (authError.message.includes('Invalid login credentials')) {
        throw new Error('Contraseña incorrecta. Verifica tu contraseña o haz clic en "¿Olvidaste tu contraseña?".');
      }
      throw new Error(authError.message || 'Error de autenticación.');
    }

    const { password: _, ...userWithoutPassword } = mapUser(user);
    return userWithoutPassword;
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
    const { data, error } = await supabase
      .from('courses')
      .select('*')
      .order('created_at', { ascending: true });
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

    const { error } = await supabase.from('courses').insert([payload]);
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
      const { error: insertError } = await supabase
        .from('progress')
        .insert([{
          user_id: userId,
          course_id: courseId,
          completed_lessons: completedLessons,
          completed: false,
          updated_at: new Date().toISOString()
        }]);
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

    // 2. Borrar registros en Supabase usando fetch REST API directo (método más confiable)
    const tables = ['progress', 'quiz_results', 'certificates', 'lesson_feedbacks', 'homework_submissions'];
    const headers = {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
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
    console.log('[RESET ALL] Iniciando reinicio global de avance...');
    // 1. Limpiar todo en Supabase usando REST API directo
    const tables = ['progress', 'quiz_results', 'certificates', 'lesson_feedbacks', 'homework_submissions'];
    const headers = {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=minimal'
    };

    for (const table of tables) {
      try {
        const url = `${SUPABASE_URL}/rest/v1/${table}?user_id=neq.00000000-0000-0000-0000-000000000000`;
        const response = await fetch(url, { method: 'DELETE', headers });
        console.log(`[RESET ALL] DELETE ${table}: status ${response.status}`);
      } catch (e) {
        console.warn(`[RESET ALL] Error al borrar ${table}:`, e);
        // Fallback: intentar con cliente Supabase
        try {
          await supabase.from(table).delete().neq('user_id', '00000000-0000-0000-0000-000000000000');
        } catch (subErr) {
          console.warn(`[RESET ALL] Fallback ${table} también falló:`, subErr);
        }
      }
    }

    // Borrar todo el historial de chat globalmente
    try {
      const chatUrl = `${SUPABASE_URL}/rest/v1/chat_messages?id=neq.__none__`;
      const chatRes = await fetch(chatUrl, { method: 'DELETE', headers });
      console.log(`[RESET ALL] DELETE chat_messages: status ${chatRes.status}`);
    } catch (chatErr) {
      console.warn('[RESET ALL] Error al borrar chat_messages:', chatErr);
      try {
        await supabase.from('chat_messages').delete().neq('id', '__none__');
      } catch (subChatErr) {
        console.warn('[RESET ALL] Fallback chat_messages también falló:', subChatErr);
      }
    }

    // 2. Limpiar todo el progreso y feedbacks en localStorage
    try {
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

    console.log('[RESET ALL] ✅ Reinicio global completado');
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
      const { data, error } = await supabase
        .from('lesson_feedbacks')
        .insert([newFeedback]);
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
      const { data, error } = await supabase
        .from('lesson_feedbacks')
        .select('*')
        .order('created_at', { ascending: false });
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
      const { error: insertError } = await supabase
        .from('quiz_results')
        .insert([newResult]);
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
    const { data, error } = await supabase
      .from('certificates')
      .select('*');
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
      const { data, error } = await supabase
        .from('progress')
        .select('user_id, course_id, completed_lessons');
      if (error) throw error;
      return data || [];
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

    const { error: insertError } = await supabase
      .from('certificates')
      .insert([newCertificate]);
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
        await supabase
          .from('progress')
          .insert([{
            user_id: userId,
            course_id: courseId,
            completed_lessons: [],
            completed: true,
            updated_at: new Date().toISOString()
          }]);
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
    try {
      const { data, error } = await supabase
        .from('live_sessions')
        .select('*')
        .order('start_time', { ascending: true });
      if (!error && Array.isArray(data)) {
        localStorage.setItem('edutrack_live_sessions_cache', JSON.stringify(data));
        return data;
      }
    } catch (e) {
      console.warn('Consulta a Supabase live_sessions falló o tabla pendiente, usando almacenamiento local:', e);
    }

    // Fallback con localStorage
    try {
      const local = localStorage.getItem('edutrack_live_sessions_cache');
      if (local !== null) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}

    return [];
  },

  async saveLiveSession(session) {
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
      const local = localStorage.getItem('edutrack_live_sessions_cache');
      let list = local ? JSON.parse(local) : [];
      const idx = list.findIndex(s => s.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.push(record);
      // Ordenar por fecha de inicio
      list.sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
      localStorage.setItem('edutrack_live_sessions_cache', JSON.stringify(list));
    } catch (e) {
      console.warn('Error al persistir sesión en localStorage:', e);
    }

    // 2. Intentar guardar en Supabase
    try {
      const { error } = await supabase.from('live_sessions').upsert(record);
      if (error) {
        console.warn('Aviso Supabase live_sessions:', error.message);
      }
    } catch (e) {
      console.warn('Excepción al conectar con Supabase live_sessions:', e);
    }

    return record;
  },

  async deleteLiveSession(id) {
    // 1. Local
    try {
      const local = localStorage.getItem('edutrack_live_sessions_cache');
      if (local) {
        const list = JSON.parse(local).filter(s => s.id !== id);
        localStorage.setItem('edutrack_live_sessions_cache', JSON.stringify(list));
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
    try {
      const { data, error } = await supabase
        .from('announcements')
        .select('*')
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false });

      if (!error && data && Array.isArray(data)) {
        localStorage.setItem('edutrack_announcements_cache', JSON.stringify(data));
        return data;
      }
    } catch (e) {
      console.warn('Fallo al conectar con Supabase announcements, recurriendo a local:', e);
    }

    try {
      const local = localStorage.getItem('edutrack_announcements_cache');
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}

    return [];
  },

  async saveAnnouncement(announcement) {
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
      const local = localStorage.getItem('edutrack_announcements_cache');
      let list = local ? JSON.parse(local) : [];
      const idx = list.findIndex(a => a.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.unshift(record);
      // Ordenar por fijados y luego por fecha
      list.sort((a, b) => (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0) || new Date(b.created_at) - new Date(a.created_at));
      localStorage.setItem('edutrack_announcements_cache', JSON.stringify(list));
    } catch (e) {
      console.warn('Error al guardar anuncio en localStorage:', e);
    }

    // 2. Guardar en Supabase
    try {
      const { error } = await supabase.from('announcements').upsert(record);
      if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (msg.includes('course_id') || msg.includes('course_title')) {
          const fallbackRec = { ...record };
          delete fallbackRec.course_id;
          delete fallbackRec.course_title;
          await supabase.from('announcements').upsert(fallbackRec);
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
    // 1. Local
    try {
      const local = localStorage.getItem('edutrack_announcements_cache');
      if (local) {
        const list = JSON.parse(local).filter(a => a.id !== id);
        localStorage.setItem('edutrack_announcements_cache', JSON.stringify(list));
      }
    } catch (e) {}

    // 2. Supabase
    try {
      await supabase.from('announcements').delete().eq('id', id);
    } catch (e) {}

    return true;
  },

  // ==================== ENTREGAS DE TAREAS (PDF Y GOOGLE DRIVE) ====================
  async uploadHomeworkPdf(file, userId, courseId, lessonId) {
    if (!file) throw new Error('No se seleccionó ningún archivo PDF.');
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) throw new Error('El archivo debe ser formato PDF (.pdf).');
    if (file.size > 10 * 1024 * 1024) throw new Error('El archivo PDF no debe superar los 10 MB.');

    const safeUser = String(userId || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeCourse = String(courseId || 'course').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeLesson = String(lessonId || 'lesson').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = `${safeUser}/${safeCourse}/${safeLesson}-${Date.now()}.pdf`;

    const { error: uploadError } = await supabase.storage
      .from('homework-submissions')
      .upload(filePath, file, { upsert: true, contentType: 'application/pdf' });

    if (uploadError) {
      throw new Error('No se pudo subir el PDF a Supabase Storage: ' + uploadError.message);
    }

    const { data: urlData } = supabase.storage
      .from('homework-submissions')
      .getPublicUrl(filePath);

    return {
      publicUrl: urlData?.publicUrl || '',
      fileName: file.name
    };
  },

  async getHomeworkSubmissions(filters = {}) {
    try {
      let query = supabase
        .from('homework_submissions')
        .select('*')
        .order('submitted_at', { ascending: false });

      if (filters.userId) query = query.eq('user_id', String(filters.userId));
      if (filters.courseId) query = query.eq('course_id', String(filters.courseId));
      if (filters.lessonId) query = query.eq('lesson_id', String(filters.lessonId));

      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        if (!filters.userId && !filters.courseId && !filters.lessonId) {
          localStorage.setItem('edutrack_homework_cache', JSON.stringify(data));
        }
        return data;
      }
    } catch (e) {
      console.warn('Consulta a Supabase homework_submissions falló:', e);
    }

    try {
      const local = localStorage.getItem('edutrack_homework_cache');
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
      const local = localStorage.getItem('edutrack_homework_cache');
      let list = local ? JSON.parse(local) : [];
      const idx = list.findIndex(item => item.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.unshift(record);
      localStorage.setItem('edutrack_homework_cache', JSON.stringify(list));
    } catch (e) {}

    const { error } = await supabase.from('homework_submissions').upsert(record);
    if (error) {
      throw new Error('Error al guardar entrega en Supabase: ' + error.message);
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
    try {
      let query = supabase
        .from('chat_messages')
        .select('*')
        .order('created_at', { ascending: true });

      if (feedbackId) {
        query = query.eq('feedback_id', feedbackId);
      } else if (userId) {
        query = query.or(`sender_id.eq.${userId},receiver_id.eq.${userId}`);
      }

      const { data, error } = await query;
      if (error) throw error;

      const list = data || [];
      if (!feedbackId && !userId) {
        try { localStorage.setItem('edutrack_chat_cache', JSON.stringify(list)); } catch (e) {}
      }
      return list;
    } catch (err) {
      console.warn('Error cargando chat_messages desde Supabase:', err);
      try {
        const cached = JSON.parse(localStorage.getItem('edutrack_chat_cache') || '[]');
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
      const cached = JSON.parse(localStorage.getItem('edutrack_chat_cache') || '[]');
      cached.push(record);
      localStorage.setItem('edutrack_chat_cache', JSON.stringify(cached.slice(-300)));
    } catch (e) {}

    const { error } = await supabase.from('chat_messages').insert([record]);
    if (error) throw new Error('Error al enviar mensaje en Supabase: ' + error.message);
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
      return supabase
        .channel('edutrack_chat_realtime_' + Date.now())
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'chat_messages' },
          payload => {
            if (payload && payload.new && typeof onInsert === 'function') {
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
