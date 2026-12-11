import { db } from './db.js?v=2078';
import { initPlatformAssistant } from './assistant.js?v=2';
initPlatformAssistant();

const PRIMARY_SUPER_ADMIN_EMAIL = 'raul20centavos@gmail.com';
function isSuperAdminUser(user) {
  if (!user) return false;
  return user.id === 'admin' || (user.email || '').trim().toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL;
}

// Sistema de notificaciones Toast integrado (reemplaza alert() nativo del navegador)
function showToast(message, type = null) {
  const raw = String(message ?? '').trim();
  if (!raw) return;

  let resolvedType = type;
  if (!resolvedType) {
    const lower = raw.toLowerCase();
    if (raw.includes('❌') || lower.includes('error') || lower.includes('no se pudo') || lower.includes('acceso restringido') || lower.includes('acceso no autorizado')) {
      resolvedType = 'error';
    } else if (raw.includes('⚠️') || lower.includes('por favor') || lower.includes('selecciona') || lower.includes('debes ') || lower.includes('atención')) {
      resolvedType = 'warning';
    } else if (raw.includes('✅') || raw.includes('¡') || lower.includes('éxito') || lower.includes('guardad') || lower.includes('enviad') || lower.includes('actualizad') || lower.includes('correctamente') || lower.includes('reiniciado')) {
      resolvedType = 'success';
    } else {
      resolvedType = 'info';
    }
  }

  let container = document.getElementById('app-toast-container');
  if (!container && document.body) {
    container = document.createElement('div');
    container.id = 'app-toast-container';
    container.className = 'app-toast-container';
    document.body.appendChild(container);
  }
  if (!container) return;

  const iconMap = {
    success: 'fas fa-check-circle',
    error: 'fas fa-times-circle',
    warning: 'fas fa-exclamation-triangle',
    info: 'fas fa-info-circle'
  };

  const cleanText = raw.replace(/^[✅❌⚠️ℹ️]+\s*/u, '');
  const toast = document.createElement('div');
  toast.className = `app-toast ${resolvedType}`;

  const iconEl = document.createElement('i');
  iconEl.className = `app-toast-icon ${iconMap[resolvedType] || iconMap.info}`;

  const msgEl = document.createElement('div');
  msgEl.style.flex = '1';
  msgEl.textContent = cleanText;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'app-toast-close';
  closeBtn.innerHTML = '<i class="fas fa-times"></i>';
  closeBtn.onclick = () => toast.remove();

  toast.appendChild(iconEl);
  toast.appendChild(msgEl);
  toast.appendChild(closeBtn);
  container.appendChild(toast);

  setTimeout(() => {
    if (toast.parentNode) toast.remove();
  }, resolvedType === 'error' ? 5000 : 3500);
}

if (typeof window !== 'undefined') {
  window.showToast = showToast;
  window.alert = (msg) => showToast(msg);
}

// Asegurar que las funciones de live_sessions existan en db aún si el navegador cacheó db.js
if (!db.saveLiveSession) {
  db.saveLiveSession = async function(session) {
    const record = {
      id: session.id || ('live-' + Date.now()),
      title: (session.title || '').trim(),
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
    try {
      const local = localStorage.getItem('edutrack_live_sessions_cache');
      let list = local ? JSON.parse(local) : [];
      const idx = list.findIndex(s => s.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.push(record);
      list.sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
      localStorage.setItem('edutrack_live_sessions_cache', JSON.stringify(list));
    } catch (e) {
      console.warn('Error en fallback localStorage saveLiveSession:', e);
    }
    try {
      if (db.supabase) {
        await db.supabase.from('live_sessions').upsert(record);
      }
    } catch (e) {}
    return record;
  };
}

if (!db.getLiveSessions) {
  db.getLiveSessions = async function() {
    try {
      if (db.supabase) {
        const { data, error } = await db.supabase
          .from('live_sessions')
          .select('*')
          .order('start_time', { ascending: true });
        if (!error && Array.isArray(data)) {
          localStorage.setItem('edutrack_live_sessions_cache', JSON.stringify(data));
          return data;
        }
      }
    } catch (e) {}
    try {
      const local = localStorage.getItem('edutrack_live_sessions_cache');
      if (local !== null) return JSON.parse(local);
    } catch (e) {}
    return [];
  };
}

if (!db.deleteLiveSession) {
  db.deleteLiveSession = async function(id) {
    try {
      const local = localStorage.getItem('edutrack_live_sessions_cache');
      if (local) {
        const list = JSON.parse(local).filter(s => s.id !== id);
        localStorage.setItem('edutrack_live_sessions_cache', JSON.stringify(list));
      }
    } catch (e) {}
    try {
      if (db.supabase) {
        await db.supabase.from('live_sessions').delete().eq('id', id);
      }
    } catch (e) {}
    return true;
  };
}

// === REGISTRO DE PWA SERVICE WORKER ===
if ('serviceWorker' in navigator) {
  let swRefreshing = false;
  // Solo recargar cuando una versión NUEVA reemplaza a una anterior (no en la primera instalación),
  // para evitar que la app se recargue sola a mitad del inicio de sesión en celulares.
  const hadSwController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadSwController && !swRefreshing) {
      swRefreshing = true;
      window.location.reload();
    }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
      reg.update().catch(() => {});
      console.log('✅ EduTrack PWA Service Worker activo con scope:', reg.scope);
    }).catch(err => {
      console.warn('⚠️ EduTrack PWA Service Worker aviso:', err);
    });
  });
}

// === GESTOR DE INSTALACIÓN PWA (APP NATIVA) ===
let deferredInstallPrompt = null;

function isRunningStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches ||
         window.navigator.standalone === true ||
         document.referrer.includes('android-app://') ||
         Boolean(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
}

function isIosDevice() {
  const userAgent = (window.navigator.userAgent || '').toLowerCase();
  return /iphone|ipad|ipod/.test(userAgent) ||
         (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
}

function showInstallPromotion() {
  if (isRunningStandalone()) return;

  const btnHeader = document.getElementById('btn-install-pwa');
  const promoAuth = document.getElementById('auth-install-promo');
  const banner = document.getElementById('pwa-install-banner');

  if (btnHeader) btnHeader.style.display = 'inline-flex';
  if (promoAuth) promoAuth.style.display = 'block';

  // Mostrar el banner flotante sólo si el usuario no lo ha descartado en esta sesión
  const isDismissed = sessionStorage.getItem('edutrack_pwa_banner_dismissed') === 'true';
  if (banner && !isDismissed) {
    banner.style.display = 'block';
    setTimeout(() => {
      if (banner) banner.classList.add('show');
    }, 100);
  }
}

function hideInstallPromotion() {
  const btnHeader = document.getElementById('btn-install-pwa');
  const promoAuth = document.getElementById('auth-install-promo');
  const banner = document.getElementById('pwa-install-banner');

  if (btnHeader) btnHeader.style.display = 'none';
  if (promoAuth) promoAuth.style.display = 'none';
  if (banner) {
    banner.classList.remove('show');
    setTimeout(() => {
      if (banner) banner.style.display = 'none';
    }, 400);
  }
}

async function triggerPwaInstall() {
  if (deferredInstallPrompt) {
    try {
      deferredInstallPrompt.prompt();
      const choiceResult = await deferredInstallPrompt.userChoice;
      console.log('Resultado de instalación:', choiceResult.outcome);
      if (choiceResult.outcome === 'accepted') {
        hideInstallPromotion();
      }
      deferredInstallPrompt = null;
    } catch (err) {
      console.warn('Error al activar el prompt de instalación:', err);
    }
    return;
  }

  // Fallback si no está el prompt nativo
  if (isIosDevice()) {
    const modalIos = document.getElementById('modal-ios-install');
    if (modalIos) modalIos.classList.add('active');
  } else {
    const modalGeneric = document.getElementById('modal-generic-install');
    if (modalGeneric) modalGeneric.classList.add('active');
  }
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  console.log('📱 PWA beforeinstallprompt detectado y listo para invocar.');
  showInstallPromotion();
});

window.addEventListener('appinstalled', () => {
  console.log('🎉 EduTrack fue instalada exitosamente como App.');
  deferredInstallPrompt = null;
  hideInstallPromotion();
  localStorage.setItem('edutrack_pwa_installed', 'true');
});

// Inicialización de escuchadores de instalación PWA
window.addEventListener('DOMContentLoaded', () => {
  const btnHeader = document.getElementById('btn-install-pwa');
  const btnPromo = document.getElementById('btn-auth-install-pwa');
  const btnBanner = document.getElementById('pwa-banner-install-btn');
  const btnDismiss = document.getElementById('pwa-banner-close-btn');

  if (btnHeader) btnHeader.addEventListener('click', triggerPwaInstall);
  if (btnPromo) btnPromo.addEventListener('click', triggerPwaInstall);
  if (btnBanner) btnBanner.addEventListener('click', triggerPwaInstall);

  if (btnDismiss) {
    btnDismiss.addEventListener('click', () => {
      const banner = document.getElementById('pwa-install-banner');
      if (banner) {
        banner.classList.remove('show');
        setTimeout(() => {
          if (banner) banner.style.display = 'none';
        }, 400);
      }
      sessionStorage.setItem('edutrack_pwa_banner_dismissed', 'true');
    });
  }

  // Si no está en standalone, mostrar promoción tras breve delay
  if (!isRunningStandalone()) {
    setTimeout(() => {
      showInstallPromotion();
    }, 1200);
  }
});

// === ESTADO GLOBAL DE LA APP ===
let currentUser = null; // Almacenará el usuario logueado en la sesión
let currentRole = 'student'; // 'student' o 'instructor'
let activeCourse = null;
let activeLesson = null;
let activeModuleIndex = 0;
let activeLessonIndex = 0;
let activeStudentCategory = 'Todos';
let activeInstructorCategory = 'Todos';
let selectedCategory = 'Programación';
let chatRealtimeChannel = null;
let cachedChatMessages = [];
let cachedChatUsers = [];
let cachedChatCourses = [];
let activeStudentChatPartnerId = null;
let activeInstructorChatStudentId = null;

let quizState = {
  courseId: null,
  questions: [],
  currentQuestionIndex: 0,
  answers: []
};

let recoveryCodeState = {
  code: null,
  identifier: null
};

let editingCourse = null;
let activeEditingModuleIndex = null;
let editingLessonIndex = null;
let selectedLocalFile = null;
let iframeCompletionTimer = null;
let maxTimeWatched = 0;
let lastActiveVideoTime = 0;

// === SELECCIÓN DE ELEMENTOS DEL DOM ===
const DOM = {
  logoBtn: document.getElementById('logo-btn'),
  tabStudent: document.getElementById('tab-student'),
  tabInstructor: document.getElementById('tab-instructor'),
  navigationTabs: document.querySelector('.navigation-tabs'),
  themeToggle: document.getElementById('theme-toggle'),
  btnResetDb: document.getElementById('btn-reset-db'),
  userDisplayName: document.getElementById('user-display-name'),
  userProfileBadge: document.getElementById('user-profile-badge'),
  userAvatarChar: document.getElementById('user-avatar-char'),
  btnLogout: document.getElementById('btn-logout'),
  
  // Vistas
  viewAuth: document.getElementById('view-auth'),
  viewStudentDashboard: document.getElementById('view-student-dashboard'),
  viewCoursePlayer: document.getElementById('view-course-player'),
  viewQuiz: document.getElementById('view-quiz'),
  viewQuizResult: document.getElementById('view-quiz-result'),
  viewCertificate: document.getElementById('view-certificate'),
  viewInstructorDashboard: document.getElementById('view-instructor-dashboard'),
  viewCourseEditor: document.getElementById('view-course-editor'),
  
  // Auth Form Selector Panels
  authTabBar: document.getElementById('auth-tab-bar'),
  authErrorMsg: document.getElementById('auth-error-msg'),
  authErrorText: document.getElementById('auth-error-text'),
  authSuccessMsg: document.getElementById('auth-success-msg'),
  authSuccessText: document.getElementById('auth-success-text'),
  authLoginForm: document.getElementById('auth-login-form'),
  authRegisterForm: document.getElementById('auth-register-form'),
  authRecoveryPanel: document.getElementById('auth-recovery-panel'),
  
  // Auth Input Fields
  loginIdentifier: document.getElementById('login-identifier'),
  loginPassword: document.getElementById('login-password'),
  registerFullName: document.getElementById('register-fullname'),
  registerEmail: document.getElementById('register-email'),
  registerPhone: document.getElementById('register-phone'),
  registerPassword: document.getElementById('register-password'),
  registerConfirmPassword: document.getElementById('register-confirm-password'),
  
  // Student Profile Elements
  modalStudentProfile: document.getElementById('modal-student-profile'),
  profileAvatarLarge: document.getElementById('profile-avatar-large'),
  profileFullName: document.getElementById('profile-full-name'),
  profileEmail: document.getElementById('profile-email'),
  profilePhone: document.getElementById('profile-phone'),
  profileProgressList: document.getElementById('profile-progress-list'),
  profileCertificatesList: document.getElementById('profile-certificates-list'),
  
  // Recovery Input Fields
  recoveryIdentifier: document.getElementById('recovery-identifier'),
  simulatedCodeDisplay: document.getElementById('simulated-code-display'),
  recoveryCodeInput: document.getElementById('recovery-code-input'),
  recoveryNewPassword: document.getElementById('recovery-new-password'),
  recoveryConfirmPassword: document.getElementById('recovery-confirm-password'),
  
  // Elementos del Estudiante
  studentCoursesGrid: document.getElementById('student-courses-grid'),
  videoPlayer: document.getElementById('course-video-player'),
  iframePlayer: document.getElementById('course-iframe-player'),
  playerLessonTitle: document.getElementById('player-lesson-title'),
  playerLessonNotes: document.getElementById('player-lesson-notes'),
  playerResourcesList: document.getElementById('player-resources-list'),
  playerCourseTitle: document.getElementById('player-course-title'),
  playerProgressText: document.getElementById('player-progress-text'),
  playerProgressFill: document.getElementById('player-progress-fill'),
  playerSyllabusList: document.getElementById('player-syllabus-list'),
  btnStartQuiz: document.getElementById('btn-start-quiz'),
  btnResetCourseProgress: document.getElementById('btn-reset-course-progress'),
  btnPlayerBack: document.getElementById('btn-player-back'),
  videoCompletionContainer: document.getElementById('video-completion-container'),
  videoCompletionText: document.getElementById('video-completion-text'),
  btnCompleteIframeVideo: document.getElementById('btn-complete-iframe-video'),
  customPlayerControls: document.getElementById('custom-player-controls'),
  btnVideoRewind: document.getElementById('btn-video-rewind'),
  btnVideoForward: document.getElementById('btn-video-forward'),
  selectVideoSpeed: document.getElementById('select-video-speed'),
  iframePopoutBlocker: document.getElementById('iframe-popout-blocker'),
  lessonFeedbackContainer: document.getElementById('lesson-feedback-container'),
  formLessonFeedback: document.getElementById('form-lesson-feedback'),
  feedbackSummary: document.getElementById('feedback-summary'),
  feedbackComments: document.getElementById('feedback-comments'),
  starRatingGroup: document.getElementById('star-rating-group'),
  starRatingText: document.getElementById('star-rating-text'),
  btnSubmitFeedback: document.getElementById('btn-submit-feedback'),
  editCourseFormTitle: document.getElementById('edit-course-form-title'),
  playerFormCustomTitle: document.getElementById('player-form-custom-title'),
  feedbackQuestionsDynamicGroup: document.getElementById('feedback-questions-dynamic-group'),
  questionsGroupWrapper: document.getElementById('questions-group-wrapper'),
  groupQuestionsCounter: document.getElementById('group-questions-counter'),
  
  // Elementos del Quiz
  quizCourseTitle: document.getElementById('quiz-course-title'),
  quizQuestionNumber: document.getElementById('quiz-question-number'),
  quizProgressPercent: document.getElementById('quiz-progress-percent'),
  quizQuestionText: document.getElementById('quiz-question-text'),
  quizOptionsGroup: document.getElementById('quiz-options-group'),
  btnQuizNext: document.getElementById('btn-quiz-next'),
  btnQuizExit: document.getElementById('btn-quiz-exit'),
  quizResultCard: document.getElementById('quiz-result-card'),
  
  // Elementos del Certificado
  certDisplayStudent: document.getElementById('cert-display-student'),
  certDisplayCourse: document.getElementById('cert-display-course'),
  certDisplaySignature: document.getElementById('cert-display-signature'),
  certDisplayInstructor: document.getElementById('cert-display-instructor'),
  certDisplayDate: document.getElementById('cert-display-date'),
  certDisplayCode: document.getElementById('cert-display-code'),
  btnPrintCertificate: document.getElementById('btn-print-certificate'),
  btnDownloadCertificate: document.getElementById('btn-download-certificate'),
  certCanvas: document.getElementById('cert-canvas'),
  
  // Elementos del Instructor
  instructorCoursesGrid: document.getElementById('instructor-courses-grid'),
  studentRegistryRows: document.getElementById('student-registry-rows'),
  btnNewCourse: document.getElementById('btn-new-course'),
  btnEditorBack: document.getElementById('btn-editor-back'),
  btnEditorSaveCourse: document.getElementById('btn-editor-save-course'),
  btnEditorAddModule: document.getElementById('btn-editor-add-module'),
  btnRenameCategory: document.getElementById('btn-rename-category'),
  btnDeleteCategory: document.getElementById('btn-delete-category'),
  btnEditorAddQuestion: document.getElementById('btn-editor-add-question'),
  curriculumBuilderList: document.getElementById('curriculum-builder-list'),
  quizBuilderQuestionsList: document.getElementById('quiz-builder-questions-list'),
  
  // Formulario General del Curso
  formCourseGeneral: document.getElementById('form-course-general'),
  editCourseTitle: document.getElementById('edit-course-title'),
  editCourseDescription: document.getElementById('edit-course-description'),
  editCourseInstructor: document.getElementById('edit-course-instructor'),
  categoryDropdownTrigger: document.getElementById('category-dropdown-trigger'),
  categoryDropdownMenu: document.getElementById('category-dropdown-menu'),
  selectedCategoryText: document.getElementById('selected-category-text'),
  editCourseDifficulty: document.getElementById('edit-course-difficulty'),
  editCourseTheme: document.getElementById('edit-course-theme'),
  
  // Estadísticas del Panel
  statTotalCourses: document.getElementById('stat-total-courses'),
  statTotalCertificates: document.getElementById('stat-total-certificates'),
  statActiveStudents: document.getElementById('stat-active-students'),
  
  // Modales
  modalAddModule: document.getElementById('modal-add-module'),
  modalAddLesson: document.getElementById('modal-add-lesson'),
  newModuleTitle: document.getElementById('new-module-title'),
  btnSubmitAddModule: document.getElementById('btn-submit-add-module'),
  
  newLessonTitle: document.getElementById('new-lesson-title'),
  newLessonType: document.getElementById('new-lesson-type'),
  newLessonDuration: document.getElementById('new-lesson-duration'),
  newLessonSourceType: document.getElementById('new-lesson-source-type'),
  newLessonUrl: document.getElementById('new-lesson-url'),
  newLessonFileInput: document.getElementById('new-lesson-file-input'),
  newLessonNotes: document.getElementById('new-lesson-notes'),
  newLessonMaterialUrl: document.getElementById('new-lesson-material-url'),
  btnSubmitAddLesson: document.getElementById('btn-submit-add-lesson'),
  fileUploadStatus: document.getElementById('file-upload-status'),
  filenamePreview: document.getElementById('filename-preview'),

  // Instructor: Gestión de Estudiantes
  btnInsCoursesTab: document.getElementById('btn-ins-courses-tab'),
  btnInsStudentsTab: document.getElementById('btn-ins-students-tab'),
  insCoursesSection: document.getElementById('ins-courses-section'),
  insStudentsSection: document.getElementById('ins-students-section'),
  studentSearchInput: document.getElementById('student-search-input'),
  studentsTableBody: document.getElementById('students-table-body'),
  modalAssignCourses: document.getElementById('modal-assign-courses'),
  assignStudentName: document.getElementById('assign-student-name'),
  assignStudentEmail: document.getElementById('assign-student-email'),
  assignCoursesList: document.getElementById('assign-courses-list'),
  btnSubmitAssignCourses: document.getElementById('btn-submit-assign-courses')
};

function populateDOM() {
  DOM.logoBtn = document.getElementById('logo-btn');
  DOM.tabStudent = document.getElementById('tab-student');
  DOM.tabInstructor = document.getElementById('tab-instructor');
  DOM.tabAdmin = document.getElementById('tab-admin');
  DOM.navigationTabs = document.querySelector('.navigation-tabs');
  DOM.themeToggle = document.getElementById('theme-toggle');
  DOM.btnResetDb = document.getElementById('btn-reset-db');
  DOM.userDisplayName = document.getElementById('user-display-name');
  DOM.userProfileBadge = document.getElementById('user-profile-badge');
  DOM.userAvatarChar = document.getElementById('user-avatar-char');
  DOM.btnLogout = document.getElementById('btn-logout');
  
  DOM.viewAuth = document.getElementById('view-auth');
  DOM.viewStudentDashboard = document.getElementById('view-student-dashboard');
  DOM.viewCoursePlayer = document.getElementById('view-course-player');
  DOM.viewQuiz = document.getElementById('view-quiz');
  DOM.viewQuizResult = document.getElementById('view-quiz-result');
  DOM.viewCertificate = document.getElementById('view-certificate');
  DOM.viewInstructorDashboard = document.getElementById('view-instructor-dashboard');
  DOM.viewCourseEditor = document.getElementById('view-course-editor');
  
  DOM.authTabBar = document.getElementById('auth-tab-bar');
  DOM.authErrorMsg = document.getElementById('auth-error-msg');
  DOM.authErrorText = document.getElementById('auth-error-text');
  DOM.authSuccessMsg = document.getElementById('auth-success-msg');
  DOM.authSuccessText = document.getElementById('auth-success-text');
  DOM.authLoginForm = document.getElementById('auth-login-form');
  DOM.authRegisterForm = document.getElementById('auth-register-form');
  DOM.authRecoveryPanel = document.getElementById('auth-recovery-panel');
  DOM.btnTabLogin = document.getElementById('btn-tab-login');
  DOM.btnTabRegister = document.getElementById('btn-tab-register');
  
  DOM.loginIdentifier = document.getElementById('login-identifier');
  DOM.loginPassword = document.getElementById('login-password');
  DOM.registerFullName = document.getElementById('register-fullname');
  DOM.registerEmail = document.getElementById('register-email');
  DOM.registerPhone = document.getElementById('register-phone');
  DOM.registerPassword = document.getElementById('register-password');
  DOM.registerConfirmPassword = document.getElementById('register-confirm-password');
  
  DOM.modalStudentProfile = document.getElementById('modal-student-profile');
  DOM.profileAvatarLarge = document.getElementById('profile-avatar-large');
  DOM.profileFullName = document.getElementById('profile-full-name');
  DOM.profileEmail = document.getElementById('profile-email');
  DOM.profilePhone = document.getElementById('profile-phone');
  DOM.profileProgressList = document.getElementById('profile-progress-list');
  DOM.profileCertificatesList = document.getElementById('profile-certificates-list');
  
  DOM.recoveryIdentifier = document.getElementById('recovery-identifier');
  DOM.simulatedCodeDisplay = document.getElementById('simulated-code-display');
  DOM.recoveryCodeInput = document.getElementById('recovery-code-input');
  DOM.recoveryNewPassword = document.getElementById('recovery-new-password');
  DOM.recoveryConfirmPassword = document.getElementById('recovery-confirm-password');
  
  DOM.studentCoursesGrid = document.getElementById('student-courses-grid');
  DOM.videoPlayer = document.getElementById('course-video-player');
  DOM.iframePlayer = document.getElementById('course-iframe-player');
  DOM.playerLessonTitle = document.getElementById('player-lesson-title');
  DOM.playerLessonNotes = document.getElementById('player-lesson-notes');
  DOM.playerResourcesList = document.getElementById('player-resources-list');
  DOM.playerCourseTitle = document.getElementById('player-course-title');
  DOM.playerProgressText = document.getElementById('player-progress-text');
  DOM.playerProgressFill = document.getElementById('player-progress-fill');
  DOM.playerSyllabusList = document.getElementById('player-syllabus-list');
  DOM.btnStartQuiz = document.getElementById('btn-start-quiz');
  DOM.btnPlayerBack = document.getElementById('btn-player-back');
  DOM.videoCompletionContainer = document.getElementById('video-completion-container');
  DOM.videoCompletionText = document.getElementById('video-completion-text');
  DOM.btnCompleteIframeVideo = document.getElementById('btn-complete-iframe-video');
  DOM.customPlayerControls = document.getElementById('custom-player-controls');
  DOM.btnVideoRewind = document.getElementById('btn-video-rewind');
  DOM.btnVideoForward = document.getElementById('btn-video-forward');
  DOM.selectVideoSpeed = document.getElementById('select-video-speed');
  DOM.iframePopoutBlocker = document.getElementById('iframe-popout-blocker');
  DOM.lessonFeedbackContainer = document.getElementById('lesson-feedback-container');
  DOM.formLessonFeedback = document.getElementById('form-lesson-feedback');
  DOM.feedbackSummary = document.getElementById('feedback-summary');
  DOM.feedbackComments = document.getElementById('feedback-comments');
  DOM.starRatingGroup = document.getElementById('star-rating-group');
  DOM.starRatingText = document.getElementById('star-rating-text');
  DOM.btnSubmitFeedback = document.getElementById('btn-submit-feedback');
  DOM.editCourseFormTitle = document.getElementById('edit-course-form-title');
  DOM.playerFormCustomTitle = document.getElementById('player-form-custom-title');
  DOM.feedbackQuestionsDynamicGroup = document.getElementById('feedback-questions-dynamic-group');
  DOM.questionsGroupWrapper = document.getElementById('questions-group-wrapper');
  DOM.groupQuestionsCounter = document.getElementById('group-questions-counter');
  
  DOM.quizCourseTitle = document.getElementById('quiz-course-title');
  DOM.quizQuestionNumber = document.getElementById('quiz-question-number');
  DOM.quizProgressPercent = document.getElementById('quiz-progress-percent');
  DOM.quizQuestionText = document.getElementById('quiz-question-text');
  DOM.quizOptionsGroup = document.getElementById('quiz-options-group');
  DOM.btnQuizNext = document.getElementById('btn-quiz-next');
  DOM.btnQuizExit = document.getElementById('btn-quiz-exit');
  DOM.quizResultCard = document.getElementById('quiz-result-card');
  
  DOM.certDisplayStudent = document.getElementById('cert-display-student');
  DOM.certDisplayCourse = document.getElementById('cert-display-course');
  DOM.certDisplaySignature = document.getElementById('cert-display-signature');
  DOM.certDisplayInstructor = document.getElementById('cert-display-instructor');
  DOM.certDisplayDate = document.getElementById('cert-display-date');
  DOM.certDisplayCode = document.getElementById('cert-display-code');
  DOM.btnPrintCertificate = document.getElementById('btn-print-certificate');
  DOM.btnDownloadCertificate = document.getElementById('btn-download-certificate');
  DOM.certCanvas = document.getElementById('cert-canvas');
  
  DOM.instructorCoursesGrid = document.getElementById('instructor-courses-grid');
  DOM.studentRegistryRows = document.getElementById('student-registry-rows');
  DOM.btnNewCourse = document.getElementById('btn-new-course');
  DOM.btnEditorBack = document.getElementById('btn-editor-back');
  DOM.btnEditorSaveCourse = document.getElementById('btn-editor-save-course');
  DOM.btnEditorAddModule = document.getElementById('btn-editor-add-module');
  DOM.btnRenameCategory = document.getElementById('btn-rename-category');
  DOM.btnDeleteCategory = document.getElementById('btn-delete-category');
  DOM.btnEditorAddQuestion = document.getElementById('btn-editor-add-question');
  DOM.curriculumBuilderList = document.getElementById('curriculum-builder-list');
  DOM.quizBuilderQuestionsList = document.getElementById('quiz-builder-questions-list');
  
  DOM.formCourseGeneral = document.getElementById('form-course-general');
  DOM.editCourseTitle = document.getElementById('edit-course-title');
  DOM.editCourseDescription = document.getElementById('edit-course-description');
  DOM.editCourseInstructor = document.getElementById('edit-course-instructor');
  DOM.categoryDropdownTrigger = document.getElementById('category-dropdown-trigger');
  DOM.categoryDropdownMenu = document.getElementById('category-dropdown-menu');
  DOM.selectedCategoryText = document.getElementById('selected-category-text');
  DOM.editCourseDifficulty = document.getElementById('edit-course-difficulty');
  DOM.editCourseTheme = document.getElementById('edit-course-theme');
  
  DOM.statTotalCourses = document.getElementById('stat-total-courses');
  DOM.statTotalCertificates = document.getElementById('stat-total-certificates');
  DOM.statActiveStudents = document.getElementById('stat-active-students');
  
  DOM.modalAddModule = document.getElementById('modal-add-module');
  DOM.modalAddLesson = document.getElementById('modal-add-lesson');
  DOM.newModuleTitle = document.getElementById('new-module-title');
  DOM.btnSubmitAddModule = document.getElementById('btn-submit-add-module');
  
  DOM.newLessonTitle = document.getElementById('new-lesson-title');
  DOM.newLessonType = document.getElementById('new-lesson-type');
  DOM.newLessonDuration = document.getElementById('new-lesson-duration');
  DOM.newLessonSourceType = document.getElementById('new-lesson-source-type');
  DOM.newLessonUrl = document.getElementById('new-lesson-url');
  DOM.newLessonFileInput = document.getElementById('new-lesson-file-input');
  DOM.newLessonNotes = document.getElementById('new-lesson-notes');
  DOM.newLessonMaterialUrl = document.getElementById('new-lesson-material-url');
  DOM.btnSubmitAddLesson = document.getElementById('btn-submit-add-lesson');
  DOM.fileUploadStatus = document.getElementById('file-upload-status');
  DOM.filenamePreview = document.getElementById('filename-preview');

  DOM.btnInsCoursesTab = document.getElementById('btn-ins-courses-tab');
  DOM.btnInsStudentsTab = document.getElementById('btn-ins-students-tab');
  DOM.insCoursesSection = document.getElementById('ins-courses-section');
  DOM.insStudentsSection = document.getElementById('ins-students-section');
  DOM.studentSearchInput = document.getElementById('student-search-input');
  DOM.studentsTableBody = document.getElementById('students-table-body');
  DOM.modalAssignCourses = document.getElementById('modal-assign-courses');
  DOM.assignStudentName = document.getElementById('assign-student-name');
  DOM.assignStudentEmail = document.getElementById('assign-student-email');
  DOM.assignCoursesList = document.getElementById('assign-courses-list');
  DOM.btnSubmitAssignCourses = document.getElementById('btn-submit-assign-courses');

  // Elementos de Clases en Vivo / Calendario (Zoom)
  DOM.btnInsLiveTab = document.getElementById('btn-ins-live-tab');
  DOM.insLiveSection = document.getElementById('ins-live-section');
  DOM.insLiveSessionsTableBody = document.getElementById('ins-live-sessions-table-body');
  DOM.insLiveCardsMobile = document.getElementById('ins-live-cards-mobile');
  DOM.btnNewLiveSession = document.getElementById('btn-new-live-session');

  DOM.btnSubtabCourses = document.getElementById('btn-subtab-courses');
  DOM.btnSubtabCalendar = document.getElementById('btn-subtab-calendar');
  DOM.subviewStudentCourses = document.getElementById('subview-student-courses');
  DOM.subviewStudentCalendar = document.getElementById('subview-student-calendar');
  DOM.studentCalendarLiveDot = document.getElementById('student-calendar-live-dot');
  DOM.studentLiveAlertBanner = document.getElementById('student-live-alert-banner');

  DOM.calendarMonthLabel = document.getElementById('calendar-month-label');
  DOM.btnCalPrev = document.getElementById('btn-cal-prev');
  DOM.btnCalNext = document.getElementById('btn-cal-next');
  DOM.btnCalToday = document.getElementById('btn-cal-today');
  DOM.calendarDaysGrid = document.getElementById('calendar-days-grid');
  DOM.studentLiveSessionsList = document.getElementById('student-live-sessions-list');
  DOM.btnFilterUpcoming = document.getElementById('btn-filter-upcoming');
  DOM.btnFilterAll = document.getElementById('btn-filter-all');

  DOM.modalLiveSession = document.getElementById('modal-live-session');
  DOM.modalLiveSessionTitle = document.getElementById('modal-live-session-title');
  DOM.liveSessionId = document.getElementById('live-session-id');
  DOM.liveSessionTitle = document.getElementById('live-session-title');
  DOM.liveSessionCourse = document.getElementById('live-session-course');
  DOM.liveSessionDatetime = document.getElementById('live-session-datetime');
  DOM.liveSessionDuration = document.getElementById('live-session-duration');
  DOM.liveSessionZoomUrl = document.getElementById('live-session-zoom-url');
  DOM.liveSessionMeetingId = document.getElementById('live-session-meeting-id');
  DOM.liveSessionPasscode = document.getElementById('live-session-passcode');
  DOM.liveSessionDesc = document.getElementById('live-session-desc');
  DOM.btnSubmitLiveSession = document.getElementById('btn-submit-live-session');
  DOM.btnCancelLiveSession = document.getElementById('btn-cancel-live-session');
  DOM.btnCloseModalLive = document.getElementById('btn-close-modal-live');

  // Elementos de Anuncios y Noticias
  DOM.btnSubtabAnnouncements = document.getElementById('btn-subtab-announcements');
  DOM.subviewStudentAnnouncements = document.getElementById('subview-student-announcements');
  DOM.studentAnnouncementsBadge = document.getElementById('student-announcements-badge');
  DOM.studentRecentAnnouncementBanner = document.getElementById('student-recent-announcement-banner');
  DOM.studentAnnouncementsGrid = document.getElementById('student-announcements-grid');

  DOM.btnInsAnnouncementsTab = document.getElementById('btn-ins-announcements-tab');
  DOM.insAnnouncementsSection = document.getElementById('ins-announcements-section');
  DOM.insAnnouncementsTableBody = document.getElementById('ins-announcements-table-body');
  DOM.insAnnouncementsCardsMobile = document.getElementById('ins-announcements-cards-mobile');
  DOM.btnInsHomeworkTab = document.getElementById('btn-ins-homework-tab');
  DOM.insHomeworkSection = document.getElementById('ins-homework-section');
  DOM.insHomeworkTableBody = document.getElementById('ins-homework-table-body');
  DOM.insHomeworkCardsMobile = document.getElementById('ins-homework-cards-mobile');
  DOM.btnInsFeedbacksTab = document.getElementById('btn-ins-feedbacks-tab');
  DOM.insFeedbacksSection = document.getElementById('ins-feedbacks-section');
  DOM.insFeedbacksTableBody = document.getElementById('ins-feedbacks-table-body');
  DOM.insFeedbacksCardsMobile = document.getElementById('ins-feedbacks-cards-mobile');

  DOM.modalAnnouncement = document.getElementById('modal-announcement');
  DOM.modalAnnouncementTitle = document.getElementById('modal-announcement-title');
  DOM.announcementId = document.getElementById('announcement-id');
  DOM.announcementTitle = document.getElementById('announcement-title');
  DOM.announcementCategory = document.getElementById('announcement-category');
  DOM.announcementIsPinned = document.getElementById('announcement-is-pinned');
  DOM.announcementNotifyEmail = document.getElementById('announcement-notify-email');
  DOM.announcementContent = document.getElementById('announcement-content');
  DOM.announcementActionUrl = document.getElementById('announcement-action-url');
  DOM.announcementActionLabel = document.getElementById('announcement-action-label');
  DOM.btnSubmitAnnouncement = document.getElementById('btn-submit-announcement');
}

// === EVENT LISTENERS INICIALES ===
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

function initApp() {
  populateDOM();
  bootstrapSchoolBranding();
  // Configuración del Tema
  const savedTheme = localStorage.getItem('edutrack_theme') || 'dark';
  if (savedTheme === 'light') {
    document.body.classList.add('light-theme');
    if (DOM.themeToggle) DOM.themeToggle.innerHTML = '<i class="fas fa-sun"></i>';
  } else {
    if (DOM.themeToggle) DOM.themeToggle.innerHTML = '<i class="fas fa-moon"></i>';
  }
  
  if (DOM.themeToggle) DOM.themeToggle.addEventListener('click', toggleTheme);
  initPushButton();
  if (DOM.btnResetDb) DOM.btnResetDb.addEventListener('click', resetDatabase);
  if (DOM.btnLogout) DOM.btnLogout.addEventListener('click', logoutUser);
  
  // Roles de Usuario
  if (DOM.tabStudent) DOM.tabStudent.addEventListener('click', () => switchRole('student'));
  if (DOM.tabInstructor) DOM.tabInstructor.addEventListener('click', () => switchRole('instructor'));
  if (DOM.tabAdmin) DOM.tabAdmin.addEventListener('click', () => switchRole('admin'));
  if (DOM.logoBtn) DOM.logoBtn.addEventListener('click', navigateToDashboard);

  // Formulario y Pestañas de Autenticación
  const authLoginForm = document.getElementById('auth-login-form');
  if (authLoginForm) {
    authLoginForm.addEventListener('submit', (e) => {
      e.preventDefault();
      submitLogin();
    });
  }

  const authRegisterForm = document.getElementById('auth-register-form');
  if (authRegisterForm) {
    authRegisterForm.addEventListener('submit', (e) => {
      e.preventDefault();
      submitRegister();
    });
  }

  const btnTabLogin = document.getElementById('btn-tab-login');
  if (btnTabLogin) {
    btnTabLogin.addEventListener('click', () => switchAuthTab('login'));
  }

  const btnTabRegister = document.getElementById('btn-tab-register');
  if (btnTabRegister) {
    btnTabRegister.addEventListener('click', () => switchAuthTab('register'));
  }

  // Pestañas del Panel de Instructor
  if (DOM.btnInsCoursesTab) DOM.btnInsCoursesTab.addEventListener('click', () => switchInstructorTab('courses'));
  if (DOM.btnInsStudentsTab) DOM.btnInsStudentsTab.addEventListener('click', () => switchInstructorTab('students'));
  if (DOM.btnInsLiveTab) DOM.btnInsLiveTab.addEventListener('click', () => switchInstructorTab('live'));
  if (DOM.btnInsAnnouncementsTab) DOM.btnInsAnnouncementsTab.addEventListener('click', () => switchInstructorTab('announcements'));
  if (DOM.btnInsHomeworkTab) DOM.btnInsHomeworkTab.addEventListener('click', () => switchInstructorTab('homework'));
  if (DOM.btnInsFeedbacksTab) DOM.btnInsFeedbacksTab.addEventListener('click', () => switchInstructorTab('feedbacks'));
  if (DOM.btnNewLiveSession) DOM.btnNewLiveSession.addEventListener('click', () => openLiveSessionModal());
  if (DOM.btnSubmitLiveSession) DOM.btnSubmitLiveSession.addEventListener('click', submitLiveSession);
  if (DOM.btnCancelLiveSession) DOM.btnCancelLiveSession.addEventListener('click', closeLiveSessionModal);
  if (DOM.btnCloseModalLive) DOM.btnCloseModalLive.addEventListener('click', closeLiveSessionModal);

  // Subtabs del Estudiante (Mis Cursos vs Clases en Vivo & Calendario vs Anuncios)
  if (DOM.btnSubtabCourses) DOM.btnSubtabCourses.addEventListener('click', () => switchStudentSubtab('courses'));
  if (DOM.btnSubtabCalendar) DOM.btnSubtabCalendar.addEventListener('click', () => switchStudentSubtab('calendar'));
  if (DOM.btnSubtabAnnouncements) DOM.btnSubtabAnnouncements.addEventListener('click', () => switchStudentSubtab('announcements'));

  // Controles del Calendario y Filtros de Agenda
  if (DOM.btnCalPrev) DOM.btnCalPrev.addEventListener('click', () => changeCalendarMonth(-1));
  if (DOM.btnCalNext) DOM.btnCalNext.addEventListener('click', () => changeCalendarMonth(1));
  if (DOM.btnCalToday) DOM.btnCalToday.addEventListener('click', () => goToCalendarToday());
  if (DOM.btnFilterUpcoming) DOM.btnFilterUpcoming.addEventListener('click', () => setAgendaFilter('upcoming'));
  if (DOM.btnFilterAll) DOM.btnFilterAll.addEventListener('click', () => setAgendaFilter('all'));

  if (DOM.studentSearchInput) DOM.studentSearchInput.addEventListener('input', filterStudentsTable);
  if (DOM.btnSubmitAssignCourses) DOM.btnSubmitAssignCourses.addEventListener('click', submitCourseAssignment);
  
  // Navegaciones de Botones de Volver
  if (DOM.btnPlayerBack) {
    DOM.btnPlayerBack.addEventListener('click', () => {
      if (currentUser) {
        localStorage.removeItem(`edutrack_active_course_${currentUser.id}`);
      }
      showView('view-student-dashboard');
    });
  }
  if (DOM.btnEditorBack) DOM.btnEditorBack.addEventListener('click', () => showView('view-instructor-dashboard'));
  
  // Registrar Botones de Cerrar Modales
  document.querySelectorAll('.modal-close-btn').forEach(btn => {
    btn.addEventListener('click', closeAllModals);
  });
  
  // Control de Formularios en Clases Modales
  if (DOM.newLessonSourceType) DOM.newLessonSourceType.addEventListener('change', toggleLessonSourceFields);
  if (DOM.newLessonFileInput) DOM.newLessonFileInput.addEventListener('change', handleLessonFileSelect);
  
  // Botones del Editor
  if (DOM.btnNewCourse) DOM.btnNewCourse.addEventListener('click', () => startNewCourseEditor());
  if (DOM.btnEditorAddModule) DOM.btnEditorAddModule.addEventListener('click', openAddModuleModal);
  if (DOM.btnEditorAddQuestion) DOM.btnEditorAddQuestion.addEventListener('click', () => addQuestionField());
  if (DOM.btnEditorSaveCourse) DOM.btnEditorSaveCourse.addEventListener('click', saveCourseFromEditor);
  
  // Control de Dropdown de Categorías Personalizado
  if (DOM.categoryDropdownTrigger) {
    DOM.categoryDropdownTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (DOM.categoryDropdownMenu) {
        const isVisible = DOM.categoryDropdownMenu.style.display === 'block';
        DOM.categoryDropdownMenu.style.display = isVisible ? 'none' : 'block';
      }
    });
  }
  
  document.addEventListener('click', () => {
    if (DOM.categoryDropdownMenu) {
      DOM.categoryDropdownMenu.style.display = 'none';
    }
  });
  
  if (DOM.btnSubmitAddModule) DOM.btnSubmitAddModule.addEventListener('click', submitAddModule);
  if (DOM.btnSubmitAddLesson) DOM.btnSubmitAddLesson.addEventListener('click', submitAddLesson);
  
  // Botones del Quiz
  if (DOM.btnQuizNext) DOM.btnQuizNext.addEventListener('click', handleQuizNext);
  if (DOM.btnQuizExit) DOM.btnQuizExit.addEventListener('click', exitQuiz);
  if (DOM.btnStartQuiz) DOM.btnStartQuiz.addEventListener('click', () => startQuiz(activeCourse ? activeCourse.id : null));
  
  // Impresión y Descarga de Certificado
  if (DOM.btnPrintCertificate) DOM.btnPrintCertificate.addEventListener('click', () => window.print());
  if (DOM.btnDownloadCertificate) DOM.btnDownloadCertificate.addEventListener('click', downloadCertificatePNG);
  
  // Listeners de enlaces en el Reproductor de Vídeo
  if (DOM.videoPlayer) {
    DOM.videoPlayer.addEventListener('ended', autoMarkLessonComplete);
    DOM.videoPlayer.addEventListener('timeupdate', () => {
      if (currentRole === 'student' && activeLesson && !isLessonCompletedLocal(activeLesson.id)) {
        if (DOM.videoPlayer.currentTime >= maxTimeWatched) {
          maxTimeWatched = DOM.videoPlayer.currentTime;
          if (currentUser) {
            localStorage.setItem(`edutrack_video_time_${currentUser.id}_${activeLesson.id}`, DOM.videoPlayer.currentTime);
          }
        }
        if (Math.abs(DOM.videoPlayer.currentTime - lastActiveVideoTime) <= 2) {
          lastActiveVideoTime = DOM.videoPlayer.currentTime;
        }
      }
    });

    DOM.videoPlayer.addEventListener('seeking', () => {
      if (currentRole === 'student' && activeLesson && !isLessonCompletedLocal(activeLesson.id)) {
        if (DOM.videoPlayer.currentTime > maxTimeWatched + 1.5) {
          DOM.videoPlayer.currentTime = lastActiveVideoTime;
        }
      }
    });
  }

  if (DOM.btnVideoRewind) {
    DOM.btnVideoRewind.addEventListener('click', () => {
      if (DOM.videoPlayer) {
        DOM.videoPlayer.currentTime = Math.max(0, DOM.videoPlayer.currentTime - 10);
      }
    });
  }

  if (DOM.btnVideoForward) {
    DOM.btnVideoForward.addEventListener('click', () => {
      if (DOM.videoPlayer) {
        const targetTime = DOM.videoPlayer.currentTime + 10;
        if (currentRole === 'student' && activeLesson && !isLessonCompletedLocal(activeLesson.id)) {
          if (targetTime > maxTimeWatched) {
            DOM.videoPlayer.currentTime = maxTimeWatched;
            return;
          }
        }
        DOM.videoPlayer.currentTime = Math.min(DOM.videoPlayer.duration || 0, targetTime);
      }
    });
  }

  if (DOM.selectVideoSpeed) {
    DOM.selectVideoSpeed.addEventListener('change', (e) => {
      if (DOM.videoPlayer) {
        DOM.videoPlayer.playbackRate = parseFloat(e.target.value) || 1.0;
      }
    });
  }

  if (DOM.btnCompleteIframeVideo) {
    DOM.btnCompleteIframeVideo.addEventListener('click', showLessonFeedbackForm);
  }

  if (DOM.starRatingGroup) {
    DOM.starRatingGroup.querySelectorAll('.star-icon').forEach(star => {
      star.addEventListener('click', (e) => {
        const rating = parseInt(e.target.getAttribute('data-rating'), 10) || 5;
        updateStarRatingUI(rating);
      });
    });
  }
  
  // Manejador de Pestañas del Reproductor
  document.querySelectorAll('.player-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.player-tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      
      btn.classList.add('active');
      const targetId = btn.getAttribute('data-tab');
      const targetPane = targetId ? document.getElementById(targetId) : null;
      if (targetPane) targetPane.classList.add('active');
    });
  });

  // Escuchar clicks genéricos para volver al dashboard de estudiante
  document.querySelectorAll('.btn-back-dashboard').forEach(btn => {
    btn.addEventListener('click', () => {
      if (currentUser) {
        localStorage.removeItem(`edutrack_active_course_${currentUser.id}`);
      }
      showView('view-student-dashboard');
    });
  });
  
  // --- ESCUCHAR EVENTOS DE RECUPERACIÓN DE CONTRASEÑA EN SUPABASE ---
  db.supabase.auth.onAuthStateChange(async (event, session) => {
    const isRecovery = window.location.hash.includes('type=recovery') || window.location.hash.includes('recovery');

    if (event === 'PASSWORD_RECOVERY' || ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && isRecovery)) {
      console.log('Recuperación de contraseña nativa detectada. Mostrando formulario de nueva contraseña.');
      // Ocultar pantalla de auth normal, mostrar panel de recuperación
      DOM.authTabBar.style.display = 'none';
      DOM.authLoginForm.classList.remove('active');
      DOM.authRegisterForm.classList.remove('active');
      DOM.authRecoveryPanel.classList.add('active');
      
      // Mostrar el Paso 3 directamente (establecer nueva contraseña)
      document.getElementById('recovery-step-1').style.display = 'none';
      document.getElementById('recovery-step-2').style.display = 'none';
      document.getElementById('recovery-step-3').style.display = 'block';
      DOM.recoveryNewPassword.value = '';
      DOM.recoveryConfirmPassword.value = '';
      
      // Mostrar la vista de login/auth por si acaso
      showView('view-auth');
    } else if (event === 'SIGNED_IN' && session) {
      const isConfirmation = window.location.hash.includes('access_token');
      
      if (!isRecovery && isConfirmation) {
        console.log('Usuario confirmado por correo (SIGNED_IN). Sincronizando perfil...');
        try {
          const users = await db.getUsers();
          const student = users.find(u => u.id === session.user.id);
          if (student) {
            currentUser = student;
            localStorage.setItem('edutrack_current_user', JSON.stringify(student));
            setupAuthenticatedUI();
            switchRole('student');
            
            // Limpiar el hash de la URL para que no quede expuesto el token
            if (window.location.hash) {
              window.history.replaceState(null, null, window.location.pathname);
            }
          }
        } catch (err) {
          console.error('Error al sincronizar sesión tras confirmación:', err);
        }
      }
    }
  });

  // --- CARGAR SESIÓN DE USUARIO ---
  checkUserSession();
}

// === TEMA CLARO / OSCURO ===
function toggleTheme() {
  const isLight = document.body.classList.toggle('light-theme');
  localStorage.setItem('edutrack_theme', isLight ? 'light' : 'dark');
  DOM.themeToggle.innerHTML = isLight ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
}

// === REESTABLECER BASE DE DATOS ===
async function resetDatabase() {
  if (confirm('¿Estás seguro de que deseas restablecer la base de datos? Se perderán todos los cursos creados, estudiantes registrados y progresos.')) {
    await db.resetAllData();
    localStorage.removeItem('edutrack_current_user');
    // Limpiar todas las claves de edutrack en localStorage
    Object.keys(localStorage).forEach(key => {
      if (key.startsWith('edutrack_')) {
        localStorage.removeItem(key);
      }
    });
    alert('Base de datos restablecida correctamente.');
    window.location.reload();
  }
}

// === CAMBIAR VISTAS DE LA APLICACIÓN ===
function showView(viewId) {
  if (!currentUser && viewId !== 'view-auth') {
    viewId = 'view-auth';
  }

  if (viewId !== 'view-course-player') {
    if (DOM.videoPlayer) DOM.videoPlayer.pause();
    if (DOM.iframePlayer) DOM.iframePlayer.src = '';
  }
  
  document.querySelectorAll('.view-panel').forEach(panel => {
    panel.classList.remove('active');
  });
  
  const targetView = document.getElementById(viewId);
  if (targetView) {
    targetView.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.body.classList.toggle(
    'mobile-student-nav-visible',
    viewId === 'view-student-dashboard' && Boolean(currentUser)
  );
}
window.showView = showView;

// === COMPROBAR SESIÓN DE USUARIO (VERIFICACIÓN ESTRICTA POR JWT DEL SERVIDOR) ===
async function checkUserSession() {
  if (window.location.hash.includes('type=recovery') || window.location.hash.includes('access_token')) {
    console.log('Esperando redirección de recuperación de contraseña...');
    showView('view-auth');
    return;
  }

  try {
    const { data: { session }, error } = await db.supabase.auth.getSession();
    if (!error && session && session.user) {
      let authProfile = null;
      try {
        const { data: byId } = await db.supabase
          .from('users')
          .select('*')
          .eq('id', session.user.id)
          .maybeSingle();
        let resolvedRow = byId || null;
        if (!resolvedRow && session.user.email) {
          const { data: byEmail } = await db.supabase
            .from('users')
            .select('*')
            .ilike('email', session.user.email.trim().toLowerCase())
            .maybeSingle();
          resolvedRow = byEmail || null;
        }
        if (resolvedRow) {
          authProfile = {
            id: resolvedRow.id,
            username: resolvedRow.username,
            fullName: resolvedRow.username,
            email: resolvedRow.email,
            phone: resolvedRow.phone || '',
            role: resolvedRow.role || 'student',
            matricula: resolvedRow.matricula || '',
            birthDate: resolvedRow.birth_date || '',
            assignedCourses: Array.isArray(resolvedRow.assigned_courses) ? resolvedRow.assigned_courses : [],
            schoolId: resolvedRow.school_id || 'default',
            isBlocked: Boolean(resolvedRow.is_blocked),
            is_blocked: Boolean(resolvedRow.is_blocked)
          };
        }
      } catch (profileErr) {
        console.warn('Error obteniendo perfil autoritativo:', profileErr);
      }

      if (!authProfile) {
        const users = await db.getUsers().catch(() => []);
        authProfile = (users || []).find(
          u => u.id === session.user.id ||
               (session.user.email && (u.email || '').toLowerCase() === session.user.email.toLowerCase())
        ) || null;
      }

      if (authProfile && (authProfile.isBlocked || authProfile.is_blocked)) {
        await db.supabase.auth.signOut().catch(() => {});
        currentUser = null;
        localStorage.removeItem('edutrack_current_user');
        setupLoggedOutUI();
        showView('view-auth');
        alert('Tu acceso ha sido suspendido temporalmente. Comunícate con administración para reactivarlo.');
        return;
      }

      if (!authProfile) {
        const emailLower = (session.user.email || '').toLowerCase();
        const isPrimaryAdmin = emailLower === PRIMARY_SUPER_ADMIN_EMAIL;
        authProfile = {
          id: session.user.id,
          username: isPrimaryAdmin ? 'Administrador' : (session.user.user_metadata?.full_name || emailLower.split('@')[0] || 'Usuario'),
          fullName: isPrimaryAdmin ? 'Administrador' : (session.user.user_metadata?.full_name || emailLower.split('@')[0] || 'Usuario'),
          email: emailLower,
          phone: session.user.user_metadata?.phone || '',
          role: isPrimaryAdmin ? 'admin' : 'student',
          assignedCourses: []
        };
      }

      currentUser = authProfile;
      const schoolOk = await syncUserSchoolContext(authProfile);
      if (!schoolOk) return;
      localStorage.setItem('edutrack_current_user', JSON.stringify(authProfile));
      setupAuthenticatedUI();

      if (authProfile.role === 'admin' || authProfile.role === 'coordinator') {
        switchRole('admin');
      } else if (authProfile.role === 'instructor') {
        switchRole('instructor');
      } else {
        switchRole('student');
        const storedActiveCourse = localStorage.getItem(`edutrack_active_course_${currentUser.id}`);
        if (storedActiveCourse) {
          startCourse(storedActiveCourse);
        }
      }
      return;
    }
  } catch (err) {
    console.error('Error al verificar sesión JWT en el servidor:', err);
  }

  // Sin sesión JWT válida -> limpiar cualquier caché manipulada en localStorage y pedir login real
  currentUser = null;
  localStorage.removeItem('edutrack_current_user');
  setupLoggedOutUI();
  showView('view-auth');
}

function setupAuthenticatedUI() {
  const displayName = currentUser.fullName || currentUser.username || 'Usuario';
  if (DOM.userDisplayName) DOM.userDisplayName.textContent = displayName;
  if (DOM.userAvatarChar) DOM.userAvatarChar.textContent = displayName.charAt(0).toUpperCase();
  if (DOM.userProfileBadge) DOM.userProfileBadge.style.display = 'flex';
  if (DOM.btnLogout) DOM.btnLogout.style.display = 'flex';

  const isAdmin = currentUser.role === 'admin' || currentUser.id === 'admin';
  const isInstructor = currentUser.role === 'instructor';
  const isCoordinator = currentUser.role === 'coordinator';

  // Mostrar u ocultar pestañas según rol
  if (isAdmin || isInstructor || isCoordinator) {
    if (DOM.navigationTabs) DOM.navigationTabs.style.display = 'flex';
    // Tab instructor: visible para instructores y admins (oculto para coordinador)
    if (DOM.tabInstructor) DOM.tabInstructor.style.display = (isAdmin || isInstructor) ? '' : 'none';
    // Tab admin / coordinación: visible para admins y coordinadores
    if (DOM.tabAdmin) {
      DOM.tabAdmin.style.display = (isAdmin || isCoordinator) ? '' : 'none';
      DOM.tabAdmin.innerHTML = isCoordinator
        ? '<i class="fas fa-user-check"></i> Coordinación'
        : '<i class="fas fa-shield-alt"></i> Admin';
    }
  } else {
    // Estudiantes no ven navegación de rol
    if (DOM.navigationTabs) DOM.navigationTabs.style.display = 'none';
    if (DOM.tabAdmin) DOM.tabAdmin.style.display = 'none';
  }

  if (typeof startChatRealtime === 'function') startChatRealtime();
}

function setupLoggedOutUI() {
  cachedStudentDashboardState = null;
  if (typeof closeStudentWelcomePopup === 'function') closeStudentWelcomePopup();
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith('edutrack_welcome_shown_')) sessionStorage.removeItem(k);
    });
  } catch (e) {}
  if (typeof stopChatRealtime === 'function') stopChatRealtime();
  if (DOM.userProfileBadge) DOM.userProfileBadge.style.display = 'none';
  if (DOM.btnLogout) DOM.btnLogout.style.display = 'none';
  if (DOM.navigationTabs) DOM.navigationTabs.style.display = 'none';
  
  // Limpiar inputs de forma segura
  if (DOM.loginIdentifier) DOM.loginIdentifier.value = '';
  if (DOM.loginPassword) DOM.loginPassword.value = '';
  if (DOM.registerFullName) DOM.registerFullName.value = '';
  if (DOM.registerEmail) DOM.registerEmail.value = '';
  if (DOM.registerPhone) DOM.registerPhone.value = '';
  const regBirth = document.getElementById('register-birthdate');
  if (regBirth) regBirth.value = '';
  if (DOM.registerPassword) DOM.registerPassword.value = '';
  if (DOM.registerConfirmPassword) DOM.registerConfirmPassword.value = '';
}

// === ENRUTAMIENTO DE ROL ===
let studentWelcomePopupTimer = null;

function closeStudentWelcomePopup() {
  if (studentWelcomePopupTimer) {
    clearTimeout(studentWelcomePopupTimer);
    studentWelcomePopupTimer = null;
  }
  const popup = document.getElementById('student-welcome-popup');
  const bar = document.getElementById('welcome-popup-progress-bar');
  if (popup) popup.classList.remove('active');
  if (bar) bar.classList.remove('running');
}
window.closeStudentWelcomePopup = closeStudentWelcomePopup;

function showStudentWelcomePopup(force = false) {
  if (!currentUser) return;
  const popup = document.getElementById('student-welcome-popup');
  if (!popup) return;

  const sessionKey = `edutrack_welcome_shown_${currentUser.id}`;
  if (!force) {
    try {
      if (sessionStorage.getItem(sessionKey) === '1') return;
      sessionStorage.setItem(sessionKey, '1');
    } catch (e) {}
  }

  const titleEl = document.getElementById('welcome-popup-title');
  const subEl = document.getElementById('welcome-popup-subtitle');
  const bar = document.getElementById('welcome-popup-progress-bar');

  const rawName = (currentUser.fullName || currentUser.username || '').trim();
  const firstName = rawName ? rawName.split(/\s+/)[0] : '';
  if (titleEl) {
    titleEl.textContent = firstName
      ? `¡Bienvenido, ${firstName}!`
      : '¡Bienvenido a tu panel de estudio!';
  }
  if (subEl) {
    subEl.textContent = 'Sigue aprendiendo y obtén tus certificados profesionales.';
  }

  closeStudentWelcomePopup();
  if (bar) {
    void bar.offsetWidth; // reiniciar animación de 5s
    bar.classList.add('running');
  }
  popup.classList.add('active');

  studentWelcomePopupTimer = setTimeout(() => {
    closeStudentWelcomePopup();
  }, 5000);
}

function switchRole(role) {
  if (!currentUser) return;

  const isAdmin = currentUser.role === 'admin' || currentUser.id === 'admin';
  const isInstructor = currentUser.role === 'instructor';
  const isCoordinator = currentUser.role === 'coordinator';

  // Seguridad: verificar que el usuario tiene permiso para la vista solicitada
  if (role === 'instructor' && !isInstructor && !isAdmin) {
    alert('Acceso no autorizado.');
    switchRole('student');
    return;
  }
  if (role === 'admin' && !isAdmin && !isCoordinator) {
    alert('Acceso no autorizado. Solo administradores o coordinadores.');
    switchRole('student');
    return;
  }

  currentRole = role;
  if (DOM.tabStudent) DOM.tabStudent.classList.toggle('active', role === 'student');
  if (DOM.tabInstructor) DOM.tabInstructor.classList.toggle('active', role === 'instructor');
  if (DOM.tabAdmin) DOM.tabAdmin.classList.toggle('active', role === 'admin');

  if (role === 'student') {
    showView('view-student-dashboard');
    loadStudentDashboard();
    showStudentWelcomePopup();
  } else if (role === 'admin') {
    showView('view-admin-panel');
    loadAdminPanel();
  } else {
    showView('view-instructor-dashboard');
    loadInstructorDashboard();
  }
}
window.switchRole = switchRole;

function navigateToDashboard() {
  if (!currentUser) return;
  navigateToDashboardInternal();
}

function navigateToDashboardInternal() {
  if (!currentUser) return;
  const isAdmin = currentUser.role === 'admin' || currentUser.id === 'admin';
  const isCoordinator = currentUser.role === 'coordinator';
  if (isAdmin || isCoordinator) {
    currentRole = 'admin';
    if (DOM.tabAdmin) DOM.tabAdmin.classList.add('active');
    if (DOM.tabStudent) DOM.tabStudent.classList.remove('active');
    if (DOM.tabInstructor) DOM.tabInstructor.classList.remove('active');
    showView('view-admin-panel');
    loadAdminPanel();
  } else if (currentRole === 'student' || currentUser.role === 'student') {
    showView('view-student-dashboard');
    loadStudentDashboard();
  } else {
    showView('view-instructor-dashboard');
    loadInstructorDashboard();
  }
}

// ==================== FLUJO DE AUTENTICACIÓN (LOGIN, REGISTRO, RECUPERACIÓN) ====================

// Alternar pestañas en el panel de Login / Registro
function switchAuthTab(tab) {
  const errContainer = DOM.authErrorMsg || document.getElementById('auth-error-msg');
  const succContainer = DOM.authSuccessMsg || document.getElementById('auth-success-msg');
  
  if (errContainer) errContainer.style.display = 'none';
  if (succContainer) succContainer.style.display = 'none';
  
  const isLogin = tab === 'login';
  const btnLogin = DOM.btnTabLogin || document.getElementById('btn-tab-login');
  const btnRegister = DOM.btnTabRegister || document.getElementById('btn-tab-register');
  const formLogin = DOM.authLoginForm || document.getElementById('auth-login-form');
  const formRegister = DOM.authRegisterForm || document.getElementById('auth-register-form');
  const panelRecovery = DOM.authRecoveryPanel || document.getElementById('auth-recovery-panel');

  if (btnLogin) btnLogin.classList.toggle('active', isLogin);
  if (btnRegister) btnRegister.classList.toggle('active', !isLogin);
  
  if (formLogin) {
    formLogin.classList.toggle('active', isLogin);
    formLogin.style.display = isLogin ? 'block' : 'none';
  }
  if (formRegister) {
    formRegister.classList.toggle('active', !isLogin);
    formRegister.style.display = !isLogin ? 'block' : 'none';
  }
  if (panelRecovery) {
    panelRecovery.classList.remove('active');
    panelRecovery.style.display = 'none';
  }
}
window.switchAuthTab = switchAuthTab;

// Ejecutar Login
async function submitLogin() {
  const errContainer = DOM.authErrorMsg || document.getElementById('auth-error-msg');
  const errText = DOM.authErrorText || document.getElementById('auth-error-text');
  const succContainer = DOM.authSuccessMsg || document.getElementById('auth-success-msg');
  const submitBtn = document.getElementById('btn-submit-login');

  if (errContainer) errContainer.style.display = 'none';
  if (succContainer) succContainer.style.display = 'none';
  
  const idEl = DOM.loginIdentifier || document.getElementById('login-identifier');
  const passEl = DOM.loginPassword || document.getElementById('login-password');

  const identifier = idEl ? idEl.value.trim() : '';
  const password = passEl ? passEl.value.trim() : '';
  
  if (!identifier || !password) {
    if (errText) errText.textContent = 'Por favor ingresa tu usuario y contraseña.';
    if (errContainer) errContainer.style.display = 'flex';
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Verificando...';
  }

  try {
    const user = await db.authenticateUser(identifier, password);
    currentUser = user;
    const schoolOk = await syncUserSchoolContext(user);
    if (!schoolOk) return;
    localStorage.setItem('edutrack_current_user', JSON.stringify(user));
    
    // Configurar interfaz y redirección
    setupAuthenticatedUI();
    
    const isAdmin = user.role === 'admin' || user.id === 'admin';
    if (isAdmin || user.role === 'coordinator') {
      switchRole('admin');
    } else if (user.role === 'instructor') {
      switchRole('instructor');
    } else {
      switchRole('student');
    }
  } catch (err) {
    console.error('Error de login:', err);
    if (errText) errText.textContent = err.message || 'Error al iniciar sesión.';
    if (errContainer) errContainer.style.display = 'flex';
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = 'Iniciar Sesión <i class="fas fa-sign-in-alt"></i>';
    }
  }
}
window.submitLogin = submitLogin;

// Ejecutar Registro Estudiante
async function submitRegister() {
  if (DOM.authErrorMsg) DOM.authErrorMsg.style.display = 'none';
  if (DOM.authSuccessMsg) DOM.authSuccessMsg.style.display = 'none';
  
  const fullName = DOM.registerFullName ? DOM.registerFullName.value.trim() : '';
  const email = DOM.registerEmail ? DOM.registerEmail.value.trim() : '';
  const phone = DOM.registerPhone ? DOM.registerPhone.value.trim() : '';
  const regBirthEl = document.getElementById('register-birthdate');
  const birthDate = regBirthEl ? regBirthEl.value.trim() : '';
  const password = DOM.registerPassword ? DOM.registerPassword.value : '';
  const confirmPassword = DOM.registerConfirmPassword ? DOM.registerConfirmPassword.value : '';
  
  if (!fullName || !email || !birthDate || !password || !confirmPassword) {
    DOM.authErrorText.textContent = 'Por favor completa todos los campos del formulario de registro (incluyendo fecha de nacimiento).';
    DOM.authErrorMsg.style.display = 'flex';
    return;
  }

  if (password !== confirmPassword) {
    DOM.authErrorText.textContent = 'Las contraseñas no coinciden. Por favor verifícalas e inténtalo de nuevo.';
    DOM.authErrorMsg.style.display = 'flex';
    return;
  }

  const submitBtn = DOM.authRegisterForm ? DOM.authRegisterForm.querySelector('button[type="submit"]') : null;
  if (submitBtn) {
    if (submitBtn.disabled) return;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Creando cuenta...';
  }

  try {
    const registeredUser = await db.registerStudent({ fullName, username: fullName, email, phone, birthDate, password });
    
    // Mostrar éxito y redirigir
    const matMsg = registeredUser && registeredUser.matricula
      ? ` Tu matrícula es: ${registeredUser.matricula}.`
      : '';
    DOM.authSuccessText.textContent = `¡Registro exitoso!${matMsg} Iniciando sesión automáticamente...`;
    DOM.authSuccessMsg.style.display = 'flex';
    
    // Limpiar campos y cambiar pestaña
    if (DOM.registerFullName) DOM.registerFullName.value = '';
    if (DOM.registerEmail) DOM.registerEmail.value = '';
    if (DOM.registerPhone) DOM.registerPhone.value = '';
    const regBirth = document.getElementById('register-birthdate');
  if (regBirth) regBirth.value = '';
  if (DOM.registerPassword) DOM.registerPassword.value = '';
    if (DOM.registerConfirmPassword) DOM.registerConfirmPassword.value = '';
    
    setTimeout(async () => {
      try {
        const user = await db.authenticateUser(email, password);
        currentUser = user;
        await syncUserSchoolContext(user);
        localStorage.setItem('edutrack_current_user', JSON.stringify(user));
        setupAuthenticatedUI();
        switchRole('student');
      } catch (loginErr) {
        if (registeredUser) {
          currentUser = registeredUser;
          await syncUserSchoolContext(registeredUser);
          localStorage.setItem('edutrack_current_user', JSON.stringify(registeredUser));
          setupAuthenticatedUI();
          switchRole('student');
        } else {
          switchAuthTab('login');
        }
      }
    }, 1200);
  } catch (err) {
    DOM.authErrorText.textContent = err.message;
    DOM.authErrorMsg.style.display = 'flex';
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = 'Crear Cuenta de Estudiante <i class="fas fa-user-plus"></i>';
    }
  }
}
window.submitRegister = submitRegister;

// Iniciar Recuperación de Contraseña
function startRecoveryFlow() {
  DOM.authErrorMsg.style.display = 'none';
  DOM.authSuccessMsg.style.display = 'none';
  
  // Ocultar pestañas y formularios comunes, mostrar panel de recuperación
  DOM.authTabBar.style.display = 'none';
  DOM.authLoginForm.classList.remove('active');
  DOM.authRegisterForm.classList.remove('active');
  DOM.authRecoveryPanel.classList.add('active');
  
  // Mostrar Paso 1
  document.getElementById('recovery-step-1').style.display = 'block';
  document.getElementById('recovery-step-2').style.display = 'none';
  document.getElementById('recovery-step-3').style.display = 'none';
  
  DOM.recoveryIdentifier.value = '';
}
window.startRecoveryFlow = startRecoveryFlow;

function cancelRecoveryFlow() {
  DOM.authTabBar.style.display = 'flex';
  switchAuthTab('login');
}
window.cancelRecoveryFlow = cancelRecoveryFlow;

// Enviar correo de restablecimiento nativo de Supabase
async function sendRecoveryEmail() {
  DOM.authErrorMsg.style.display = 'none';
  DOM.authSuccessMsg.style.display = 'none';
  
  const identifier = DOM.recoveryIdentifier.value.trim();
  if (!identifier) {
    alert('Ingresa tu usuario, correo o celular.');
    return;
  }
  
  try {
    // Validar si existe el usuario
    const users = await db.getUsers();
    const cleanId = identifier.toLowerCase();
    
    const user = users.find(u => 
      u.email.toLowerCase() === cleanId || 
      u.phone === cleanId ||
      u.username.toLowerCase() === cleanId
    );
    
    if (!user) {
      if (cleanId === 'raul20centavos@gmail.com' || cleanId === 'administrador') {
        throw new Error('La cuenta de Administrador no puede ser restablecida localmente.');
      }
      throw new Error('No se encontró ningún estudiante registrado con ese identificador.');
    }

    if (!user.email) {
      throw new Error('Este estudiante no tiene correo electrónico asociado para enviarle el restablecimiento.');
    }
    
    // Guardar identificador para saber a quién actualizar
    recoveryCodeState = {
      code: 'native_flow',
      identifier: user.username
    };

    // Disparar correo de Supabase Auth
    await db.sendPasswordResetEmail(user.email);
    
    // Ocultar campos y mostrar mensaje de éxito
    DOM.authSuccessText.textContent = `Se ha enviado un enlace de recuperación a: ${user.email.substring(0, 3)}***@${user.email.split('@')[1]}. Por favor, revisa tu correo y haz clic en el enlace.`;
    DOM.authSuccessMsg.style.display = 'flex';
    
    const btn = document.getElementById('btn-recovery-send');
    if (btn) {
      btn.disabled = true;
      setTimeout(() => { btn.disabled = false; }, 30000);
    }
  } catch (err) {
    DOM.authErrorText.textContent = err.message;
    DOM.authErrorMsg.style.display = 'flex';
  }
}
window.sendRecoveryEmail = sendRecoveryEmail;

// Validar código ingresado (legacy / no-op)
function verifyRecoveryCode() {
  DOM.authErrorMsg.style.display = 'none';
  DOM.authErrorText.textContent = 'El flujo ahora utiliza recuperación por correo directa. Por favor, haz clic en el enlace recibido.';
  DOM.authErrorMsg.style.display = 'flex';
}

// Guardar nueva contraseña en Supabase Auth
async function saveNewPassword() {
  DOM.authErrorMsg.style.display = 'none';
  DOM.authSuccessMsg.style.display = 'none';
  const newPass = DOM.recoveryNewPassword.value;
  const confirmPass = DOM.recoveryConfirmPassword.value;
  
  if (!newPass) {
    alert('Ingresa tu nueva contraseña.');
    return;
  }
  
  if (newPass !== confirmPass) {
    DOM.authErrorText.textContent = 'Las contraseñas no coinciden.';
    DOM.authErrorMsg.style.display = 'flex';
    return;
  }
  
  try {
    // 1. Obtener la sesión activa de recuperación de Supabase Auth
    const { data: { session } } = await db.supabase.auth.getSession();
    if (session && session.user) {
      // 2. Actualizar contraseña nativa en Auth
      await db.updateLoggedInUserPassword(newPass);
      // 3. Limpiar contraseña en texto plano en public.users
      await db.clearPlaintextPassword(session.user.id);
    } else {
      throw new Error('No hay ninguna sesión activa de recuperación de contraseña. Por favor, solicita un nuevo enlace de recuperación.');
    }
    
    DOM.authSuccessText.textContent = 'Contraseña restablecida con éxito. Redirigiendo al inicio de sesión...';
    DOM.authSuccessMsg.style.display = 'flex';
    
    setTimeout(() => {
      logoutUser();
      cancelRecoveryFlow();
    }, 2000);
  } catch (err) {
    DOM.authErrorText.textContent = err.message;
    DOM.authErrorMsg.style.display = 'flex';
  }
}

// Cerrar Sesión del Usuario
function logoutUser() {
  currentUser = null;
  localStorage.removeItem('edutrack_current_user');
  // Limpiar curso y lección activos, y progresos temporales
  Object.keys(localStorage).forEach(key => {
    if (key.startsWith('edutrack_active_') || key.startsWith('edutrack_video_time_') || key.startsWith('edutrack_iframe_timer_')) {
      localStorage.removeItem(key);
    }
  });
  db.supabase.auth.signOut().catch(err => console.error('Error al cerrar sesión en Supabase:', err));
  setupLoggedOutUI();
  showView('view-auth');
}

// === HELPER: NIVELES Y DIFICULTAD DE CURSOS ===
function getCourseDifficultyInfo(difficulty) {
  const diff = (difficulty || 'Principiante').toLowerCase().trim();
  if (diff === 'intermedio') {
    return {
      name: 'Intermedio',
      className: 'diff-intermedio',
      icon: 'fas fa-layer-group',
      color: '#fbbf24',
      isBeginner: false
    };
  }
  if (diff === 'avanzado') {
    return {
      name: 'Avanzado',
      className: 'diff-avanzado',
      icon: 'fas fa-fire',
      color: '#c084fc',
      isBeginner: false
    };
  }
  return {
    name: 'Principiante',
    className: 'diff-principiante',
    icon: 'fas fa-seedling',
    color: '#34d399',
    isBeginner: true
  };
}
window.getCourseDifficultyInfo = getCourseDifficultyInfo;

// === INSTRUCTOR: CONTROL DE ESTUDIANTES ===
let currentSelectedStudentId = null;
let isInstructorTeachAssignMode = false;
let currentSelectedInstructorObj = null;

function matchesInstructorName(courseInstructor, userObj) {
  if (!courseInstructor || !userObj) return false;
  const target = String(courseInstructor).trim().toLowerCase();
  const n1 = String(userObj.fullName || '').trim().toLowerCase();
  const n2 = String(userObj.username || '').trim().toLowerCase();
  return Boolean(target && ((n1 && target === n1) || (n2 && target === n2)));
}

window.openAssignInstructorCoursesModal = async function(instructorId, evt) {
  if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation();
  if (!DOM.modalAssignCourses) return;

  isInstructorTeachAssignMode = true;
  isBulkAssignMode = false;
  currentSelectedStudentId = null;
  const modalH3 = DOM.modalAssignCourses.querySelector('.modal-header h3');
  if (modalH3) modalH3.textContent = 'Asignar Cursos para Impartir (Maestro)';

  DOM.assignCoursesList.innerHTML = '<div style="padding: 20px; color: var(--text-secondary); text-align: center;"><i class="fas fa-circle-notch fa-spin"></i> Cargando catálogo...</div>';
  DOM.modalAssignCourses.classList.add('active');

  try {
    let users = allAdminUsers && allAdminUsers.length ? allAdminUsers : [];
    let instructor = users.find(u => u.id === instructorId);
    if (!instructor) {
      users = await db.getUsers().catch(() => []);
      instructor = users.find(u => u.id === instructorId);
    }
    if (!instructor) {
      alert('Instructor no encontrado.');
      closeAllModals();
      return;
    }

    currentSelectedInstructorObj = instructor;
    const insName = instructor.fullName || instructor.username || 'Instructor';
    DOM.assignStudentName.textContent = `${insName} (Instructor)`;
    DOM.assignStudentEmail.textContent = 'Marca los cursos que este instructor va a impartir.';

    const courses = await db.getCourses();
    if (!courses || courses.length === 0) {
      DOM.assignCoursesList.innerHTML = '<div style="padding: 20px; color: var(--text-secondary); text-align: center;">No hay cursos creados en el catálogo.</div>';
      return;
    }

    DOM.assignCoursesList.innerHTML = courses.map(course => {
      const isMine = matchesInstructorName(course.instructor, instructor);
      const otherIns = !isMine
        ? users.find(u => u.id !== instructorId && u.role === 'instructor' && matchesInstructorName(course.instructor, u))
        : null;
      const currentOwner = (course.instructor || '').trim();
      const subtitle = isMine
        ? 'Actualmente asignado a este instructor'
        : (otherIns
          ? `Ya lo imparte: ${otherIns.fullName || otherIns.username} (desmárcalo primero allá para reasignar)`
          : (currentOwner && currentOwner !== 'Sin asignar' ? `Instructor actual: ${currentOwner}` : 'Sin instructor asignado'));
      return renderAssignCourseOption(course, isMine, subtitle, otherIns ? `Impartido por ${otherIns.fullName || otherIns.username}` : '');
    }).join('');
  } catch (err) {
    console.error('Error al abrir asignación de cursos del instructor:', err);
    closeAllModals();
  }
};

// Abrir Modal de Asignación de Cursos
async function openAssignCoursesModal(studentId, evt) {
  if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation();
  isInstructorTeachAssignMode = false;
  currentSelectedInstructorObj = null;
  currentSelectedStudentId = studentId;
  if (!DOM.modalAssignCourses) return;
  const modalH3 = DOM.modalAssignCourses.querySelector('.modal-header h3');
  if (modalH3) modalH3.textContent = 'Asignar Cursos para Cursar (Alumno)';

  DOM.assignCoursesList.innerHTML = '<div style="padding: 20px; color: var(--text-secondary); text-align: center;"><i class="fas fa-circle-notch fa-spin"></i> Cargando catálogo...</div>';
  DOM.modalAssignCourses.classList.add('active');
  
  try {
    // Buscar en colecciones locales primero para máxima velocidad
    let student = (allInstructorStudents || []).find(s => s.id === studentId) ||
                  (allAdminUsers || []).find(s => s.id === studentId);
    
    if (!student) {
      try {
        const users = await db.getUsers();
        student = (users || []).find(s => s.id === studentId);
      } catch (e) {}
    }
    
    if (!student && currentUser && currentUser.id === studentId) {
      student = currentUser;
    }

    if (!student) {
      alert('Estudiante no encontrado.');
      closeAllModals();
      return;
    }
    
    DOM.assignStudentName.textContent = student.fullName || student.username || student.email || 'Estudiante';
    DOM.assignStudentEmail.textContent = student.email || student.phone || 'N/A';
    
    let courses = [];
    try {
      courses = await db.getCourses();
    } catch (e) {
      courses = allCourses || [];
    }

    isBulkAssignMode = false;
    const assignedIds = student.assignedCourses || [];
    
    if (!courses || courses.length === 0) {
      DOM.assignCoursesList.innerHTML = '<div style="padding: 20px; color: var(--text-secondary); text-align: center;">No hay cursos creados en el catálogo.</div>';
      return;
    }
    
    DOM.assignCoursesList.innerHTML = courses.map(course =>
      renderAssignCourseOption(course, assignedIds.includes(course.id), 'Marca la casilla para asignar este curso al alumno')
    ).join('');
    
  } catch (err) {
    console.error('Error al abrir modal de asignación:', err);
    alert('Ocurrió un error al cargar la información del alumno.');
    closeAllModals();
  }
}

// Guardar Asignación de Cursos (Individual o Masiva)
let isBulkAssignMode = false;
let selectedBulkStudentIds = new Set();

function updateBulkSelectionUI() {
  const btn = document.getElementById('btn-bulk-assign-courses');
  const countSpan = document.getElementById('bulk-selected-count');
  const count = selectedBulkStudentIds.size;
  if (countSpan) countSpan.textContent = count;
  if (btn) btn.style.display = count > 0 ? 'inline-flex' : 'none';
}

window.toggleBulkStudentSelection = function(studentId, checked) {
  if (checked) selectedBulkStudentIds.add(String(studentId));
  else selectedBulkStudentIds.delete(String(studentId));
  updateBulkSelectionUI();
};

window.toggleSelectAllStudents = function(checked) {
  const checkboxes = document.querySelectorAll('.student-bulk-cb');
  checkboxes.forEach(cb => {
    cb.checked = checked;
    const sid = cb.getAttribute('data-student-id');
    if (sid) {
      if (checked) selectedBulkStudentIds.add(String(sid));
      else selectedBulkStudentIds.delete(String(sid));
    }
  });
  updateBulkSelectionUI();
};

function renderAssignCourseOption(course, isChecked, subtitle, disabledReason = '') {
  const diffInfo = getCourseDifficultyInfo(course.difficulty);
  const isDisabled = Boolean(disabledReason);
  return `
    <label class="course-checkbox-item assign-course-option" style="${isDisabled ? 'opacity:0.6;cursor:not-allowed;' : ''}">
      <input type="checkbox" value="${course.id}" ${isChecked ? 'checked' : ''} ${isDisabled ? 'disabled' : ''} style="width:18px; height:18px; cursor:${isDisabled ? 'not-allowed' : 'pointer'}; margin-top:3px; accent-color:var(--primary-color);">
      <div style="flex:1;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
          <span class="course-name" style="color:var(--text-primary); font-size:0.92rem; font-weight:600;">${course.title}</span>
          <span class="badge ${diffInfo.className}" style="font-size:0.75rem; padding:2px 8px; border-radius:12px; font-weight:600;"><i class="${diffInfo.icon}"></i> ${diffInfo.name}</span>
        </div>
        <div style="font-size:0.75rem; color:${isDisabled ? '#ef4444' : 'var(--text-secondary)'}; margin-top:2px;">
          ${isDisabled ? `<i class="fas fa-lock"></i> ${escapeChatHtml(subtitle)}` : escapeChatHtml(subtitle)}
        </div>
      </div>
    </label>
  `;
}

window.openBulkAssignCoursesModal = async function() {
  if (selectedBulkStudentIds.size === 0) {
    alert('Selecciona al menos un alumno usando las casillas.');
    return;
  }
  isInstructorTeachAssignMode = false;
  currentSelectedInstructorObj = null;
  isBulkAssignMode = true;
  currentSelectedStudentId = null;

  if (DOM.assignStudentName) DOM.assignStudentName.textContent = `Asignación masiva (${selectedBulkStudentIds.size} alumnos)`;
  if (DOM.assignStudentEmail) DOM.assignStudentEmail.textContent = 'Los cursos seleccionados se asignarán a todos los alumnos marcados.';
  if (DOM.assignCoursesList) DOM.assignCoursesList.innerHTML = '<div style="padding: 20px; text-align: center;"><i class="fas fa-spinner fa-spin"></i> Cargando cursos...</div>';
  if (DOM.modalAssignCourses) DOM.modalAssignCourses.classList.add('active');

  try {
    const courses = await db.getCourses();
    if (!courses || courses.length === 0) {
      DOM.assignCoursesList.innerHTML = '<div style="padding: 20px; color: var(--text-secondary); text-align: center;">No hay cursos creados en el catálogo.</div>';
      return;
    }
    DOM.assignCoursesList.innerHTML = courses.map(course =>
      renderAssignCourseOption(course, false, `Se asignará a los ${selectedBulkStudentIds.size} alumnos seleccionados`)
    ).join('');
  } catch (err) {
    console.error('Error en asignación masiva:', err);
    closeAllModals();
  }
};

async function submitCourseAssignment(evt) {
  if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation();
  const checkedBoxes = DOM.assignCoursesList.querySelectorAll('input[type="checkbox"][value]:checked');
  const courseIds = Array.from(checkedBoxes).map(cb => cb.value).filter(Boolean);

  if (isInstructorTeachAssignMode && currentSelectedInstructorObj) {
    if (DOM.btnSubmitAssignCourses) {
      DOM.btnSubmitAssignCourses.disabled = true;
      DOM.btnSubmitAssignCourses.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Guardando...';
    }
    try {
      const [allCoursesList, allUsersList] = await Promise.all([
        db.getCourses(),
        db.getUsers().catch(() => [])
      ]);
      const targetName = currentSelectedInstructorObj.fullName || currentSelectedInstructorObj.username || 'Instructor';
      const selectedSet = new Set(courseIds);
      const updates = [];

      for (const course of (allCoursesList || [])) {
        const wasMine = matchesInstructorName(course.instructor, currentSelectedInstructorObj);
        const shouldBeMine = selectedSet.has(course.id);
        if (shouldBeMine && !wasMine) {
          const conflictIns = (allUsersList || []).find(u =>
            u.id !== currentSelectedInstructorObj.id &&
            u.role === 'instructor' &&
            matchesInstructorName(course.instructor, u)
          );
          if (conflictIns) {
            throw new Error(`El curso "${course.title}" ya está siendo impartido por ${conflictIns.fullName || conflictIns.username}.`);
          }
          updates.push(db.updateCourse(course.id, { ...course, instructor: targetName }));
        } else if (!shouldBeMine && wasMine) {
          updates.push(db.updateCourse(course.id, { ...course, instructor: 'Sin asignar' }));
        }
      }

      if (updates.length > 0) await Promise.all(updates);
      isInstructorTeachAssignMode = false;
      currentSelectedInstructorObj = null;
      closeAllModals();
      alert(`✅ Cursos para impartir actualizados para ${targetName}.`);
      if (typeof loadAdminPanel === 'function') await loadAdminPanel();
      if (typeof loadInstructorDashboard === 'function') await loadInstructorDashboard();
    } catch (err) {
      console.error('Error al asignar cursos al instructor:', err);
      alert('Error al guardar cursos del instructor: ' + (err.message || err));
    } finally {
      if (DOM.btnSubmitAssignCourses) {
        DOM.btnSubmitAssignCourses.disabled = false;
        DOM.btnSubmitAssignCourses.textContent = 'Guardar Asignación';
      }
    }
    return;
  }

  const targetIds = isBulkAssignMode ? Array.from(selectedBulkStudentIds) : (currentSelectedStudentId ? [currentSelectedStudentId] : []);
  if (targetIds.length === 0) return;
  
  if (DOM.btnSubmitAssignCourses) {
    DOM.btnSubmitAssignCourses.disabled = true;
    DOM.btnSubmitAssignCourses.textContent = 'Guardando...';
  }
  
  try {
    await Promise.all(targetIds.map(async uid => {
      try {
        await db.assignCoursesToStudent(uid, courseIds);
      } catch (e) {
        console.warn('Advertencia en actualización remota de asignación:', e);
      }
      const studentInIns = (allInstructorStudents || []).find(u => u.id === uid);
      if (studentInIns) studentInIns.assignedCourses = courseIds;

      const studentInAdmin = (allAdminUsers || []).find(u => u.id === uid);
      if (studentInAdmin) studentInAdmin.assignedCourses = courseIds;

      if (currentUser && currentUser.id === uid) {
        currentUser.assignedCourses = courseIds;
        localStorage.setItem('edutrack_current_user', JSON.stringify(currentUser));
      }
    }));

    if (isBulkAssignMode) {
      selectedBulkStudentIds.clear();
      const selectAllCb = document.getElementById('select-all-students-cb');
      if (selectAllCb) selectAllCb.checked = false;
      updateBulkSelectionUI();
    }
    isBulkAssignMode = false;

    closeAllModals();
    alert(`✅ Cursos asignados correctamente a ${targetIds.length} alumno(s).`);

    if (typeof loadInstructorStudentsTable === 'function') {
      await loadInstructorStudentsTable();
    }
    if (typeof loadAdminPanel === 'function') {
      await loadAdminPanel();
    }
  } catch (err) {
    console.error('Error al guardar asignación:', err);
    alert('Error al guardar la asignación: ' + (err.message || err));
  } finally {
    if (DOM.btnSubmitAssignCourses) {
      DOM.btnSubmitAssignCourses.disabled = false;
      DOM.btnSubmitAssignCourses.textContent = 'Guardar Asignación';
    }
  }
}

// ==================== FLUJO ESTUDIANTE ====================
let cachedStudentHomeworkSubs = [];

function getPendingHomeworkLessonsForCourse(course, subsList) {
  if (!course || !Array.isArray(course.modules)) return [];
  const pending = [];
  course.modules.forEach((mod, mIdx) => {
    (mod.lessons || []).forEach((les, lIdx) => {
      if (les && les.requiresHomework) {
        const hasSub = (subsList || []).some(s => s.course_id === course.id && s.lesson_id === les.id);
        if (!hasSub) {
          pending.push({
            courseId: course.id,
            courseTitle: course.title || 'Curso',
            moduleIndex: mIdx,
            lessonIndex: lIdx,
            lesson: les
          });
        }
      }
    });
  });
  return pending;
}

window.openPendingHomeworkInPlayer = async function(courseId, moduleIndex, lessonIndex) {
  await startCourse(courseId);
  const mod = activeCourse && activeCourse.modules && activeCourse.modules[moduleIndex];
  const les = mod && mod.lessons && mod.lessons[lessonIndex];
  if (les) {
    await selectLessonById(les.id, moduleIndex, lessonIndex);
    const hwTabBtn = document.getElementById('player-tab-homework');
    if (hwTabBtn && hwTabBtn.style.display !== 'none') {
      hwTabBtn.click();
    }
  }
};

// Cache en memoria del Dashboard de Estudiante para filtrar categorías al instante (0 ms)
let cachedStudentDashboardState = null;

function computeCourseProgressFromMap(course, progressMap) {
  const row = (progressMap && progressMap[course.id]) || null;
  const completedLessons = row && Array.isArray(row.completedLessons) ? row.completedLessons : [];
  let totalLessonsCount = 0;
  (course.modules || []).forEach(m => {
    totalLessonsCount += (m.lessons || []).length;
  });
  if (totalLessonsCount === 0) {
    return { percent: 0, completedLessons, quizUnlocked: true };
  }
  const percent = Math.min(Math.round((completedLessons.length / totalLessonsCount) * 100), 100);
  return { percent, completedLessons, quizUnlocked: percent >= 100 };
}

function renderStudentCoursesGridFromCache() {
  if (!cachedStudentDashboardState || !DOM.studentCoursesGrid) return;
  const { studentCourses, progressMap, quizResultsMap } = cachedStudentDashboardState;

  renderCategoryFilters('student-category-filters', studentCourses, activeStudentCategory, 'filterStudentCategory');

  const courses = activeStudentCategory === 'Todos'
    ? studentCourses
    : studentCourses.filter(c => c.category === activeStudentCategory);

  if (studentCourses.length === 0) {
    DOM.studentCoursesGrid.innerHTML = `
      <div class="empty-state" style="grid-column: 1/-1;">
        <i class="fas fa-graduation-cap"></i>
        <h3>No hay cursos disponibles</h3>
        <p>Actualmente no tienes cursos habilitados. Ponte en contacto con tu instructor para que te asigne a los cursos correspondientes.</p>
      </div>
    `;
    return;
  }

  if (courses.length === 0) {
    DOM.studentCoursesGrid.innerHTML = `
      <div class="empty-state" style="grid-column: 1/-1; padding: 30px;">
        <i class="fas fa-search"></i>
        <h3>Sin cursos</h3>
        <p>No tienes cursos asignados en la categoría <strong>"${activeStudentCategory}"</strong>.</p>
      </div>
    `;
    return;
  }

  let html = '';

  for (const course of courses) {
    const progress = computeCourseProgressFromMap(course, progressMap);
    const isQuizPassed = Boolean(quizResultsMap && quizResultsMap[course.id] && quizResultsMap[course.id].passed);

    let actionButtonsHtml = '';

    if (progress.percent === 100 && isQuizPassed) {
      actionButtonsHtml = `
        <div style="display: flex; gap: 10px;">
          <button class="btn btn-success" style="flex: 1;" onclick="viewCertificate('${course.id}')">
            <i class="fas fa-award"></i> Certificado
          </button>
          <button class="btn btn-secondary" style="flex: 1;" onclick="startCourse('${course.id}')">
            <i class="fas fa-book-open"></i> Repasar
          </button>
        </div>
      `;
    } else if (progress.percent === 100) {
      actionButtonsHtml = `
        <div style="display: flex; gap: 8px;">
          <button class="btn btn-primary" style="flex: 1; padding: 10px 12px; font-size: 0.85rem;" onclick="startQuiz('${course.id}')">
            <i class="fas fa-clipboard-check"></i> Examen Final
          </button>
          <button class="btn btn-secondary" style="flex: 1; padding: 10px 12px; font-size: 0.85rem;" onclick="startCourse('${course.id}')">
            <i class="fas fa-book-open"></i> Clases / Tareas
          </button>
        </div>
      `;
    } else {
      let actionBtnText = 'Comenzar Curso';
      if (progress.percent > 0 && progress.percent < 100) {
        actionBtnText = 'Continuar Curso';
      }
      actionButtonsHtml = `
        <button class="btn btn-primary btn-block" onclick="startCourse('${course.id}')">
          ${actionBtnText}
        </button>
      `;
    }

    const pendingHwList = getPendingHomeworkLessonsForCourse(course, cachedStudentHomeworkSubs);
    const pendingHwNoticeHtml = pendingHwList.length > 0
      ? `<div style="font-size:0.78rem;color:#d97706;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.28);padding:6px 10px;border-radius:8px;margin-bottom:10px;display:flex;align-items:center;gap:6px;">
          <i class="fas fa-file-upload"></i>
          <span><strong>${pendingHwList.length}</strong> ${pendingHwList.length === 1 ? 'tarea pendiente por subir' : 'tareas pendientes por subir'}</span>
        </div>`
      : '';

    const diffInfo = getCourseDifficultyInfo(course.difficulty);
    const coverProps = getCourseHeaderRenderProps(course, 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)');

    html += `
      <div class="course-card">
        <div class="${coverProps.headerClass}" style='${coverProps.headerStyle}'>
          <span class="course-card-tag">${course.category}</span>
          <span class="course-difficulty-badge ${diffInfo.className}"><i class="${diffInfo.icon}"></i> ${diffInfo.name}</span>
          ${coverProps.hasCoverImage ? '' : `<h3>${course.title}</h3>`}
        </div>
        <div class="course-card-body">
          ${coverProps.hasCoverImage ? `<h3 class="course-card-body-title">${escapeChatHtml(course.title)}</h3>` : ''}
          <p>${escapeChatHtml(course.description || '')}</p>
          
          <div class="course-meta">
            <span><i class="fas fa-user"></i> ${course.instructor}</span>
            <span style="color:${diffInfo.color}; font-weight:600;"><i class="${diffInfo.icon}"></i> ${diffInfo.name}</span>
            <span><i class="fas fa-clock"></i> ${course.duration}</span>
          </div>
          
          <div class="course-progress-container">
            <div class="progress-label">
              <span>Progreso</span>
              <span>${progress.percent}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width: ${progress.percent}%"></div>
            </div>
          </div>
          
          ${pendingHwNoticeHtml}
          ${actionButtonsHtml}
        </div>
      </div>
    `;
  }

  DOM.studentCoursesGrid.innerHTML = html;
}

// Cargar catálogo de cursos en el Dashboard (1 sola tanda en paralelo, sin N+1)
async function loadStudentDashboard() {
  if (!currentUser) return;
  if (!cachedStudentDashboardState || cachedStudentDashboardState.userId !== currentUser.id) {
    DOM.studentCoursesGrid.innerHTML = '<div style="text-align: center; grid-column: 1/-1; padding: 40px; color: var(--text-secondary);"><i class="fas fa-circle-notch fa-spin fa-2x"></i><p style="margin-top: 10px;">Cargando catálogo...</p></div>';
  }
  
  try {
    const [users, allCourses, studentSubs, progressMap, quizResultsMap] = await Promise.all([
      db.getUsers().catch(() => []),
      db.getCourses(),
      db.getHomeworkSubmissions({ userId: currentUser.id }).catch(() => []),
      db.getProgress(currentUser.id).catch(() => ({})),
      db.getQuizResults(currentUser.id).catch(() => ({}))
    ]);

    const latestStudent = (users || []).find(
      u => u.id === currentUser.id ||
           (currentUser.email && (u.email || '').toLowerCase() === currentUser.email.toLowerCase())
    );
    if (latestStudent) {
      currentUser = latestStudent;
      localStorage.setItem('edutrack_current_user', JSON.stringify(latestStudent));
      setupAuthenticatedUI();
    }

    cachedStudentHomeworkSubs = studentSubs || [];
    const assignedIds = currentUser.assignedCourses || [];
    renderStudentHomeworkNotificationBanner();
    
    // Solo mostrar los cursos asignados explícitamente al alumno
    const studentCourses = (allCourses || []).filter(c => assignedIds.includes(c.id));

    cachedStudentDashboardState = {
      userId: currentUser.id,
      studentCourses,
      progressMap: progressMap || {},
      quizResultsMap: quizResultsMap || {}
    };

    renderStudentCoursesGridFromCache();

    // Sincronizar sesiones en vivo, calendario y anuncios en segundo plano
    refreshLiveSessionsData();
    refreshStudentAnnouncements();
  } catch (error) {
    console.error(error);
    alert('Error en loadStudentDashboard: ' + error.message);
    DOM.studentCoursesGrid.innerHTML = '<p style="color: var(--danger-color); text-align: center; grid-column: 1/-1;">Error al cargar los cursos.</p>';
  }
}

// Validar si el estudiante ya aprobó el examen de un curso
async function checkIfQuizPassed(courseId) {
  if (!currentUser) return false;
  const quizResults = await db.getQuizResults(currentUser.id);
  return quizResults[courseId] && quizResults[courseId].passed;
}

// Iniciar el visualizador del curso (Player)
async function startCourse(courseId) {
  try {
    const course = await db.getCourseById(courseId);
    if (!course) return;
    
    // Validar acceso para estudiantes (solo cursos asignados)
    if (currentUser && currentUser.role === 'student') {
      const assignedIds = currentUser.assignedCourses || [];
      if (!assignedIds.includes(course.id)) {
        alert('Este curso requiere que tu administrador te lo asigne previamente.');
        return;
      }
    }
    
    activeCourse = course;
    DOM.playerCourseTitle.textContent = course.title;
    
    // Cargar progreso del curso y entregas del alumno
    await updatePlayerProgress();
    if (currentUser) {
      cachedStudentHomeworkSubs = await db.getHomeworkSubmissions({ userId: currentUser.id }).catch(() => cachedStudentHomeworkSubs || []);
    }
    
    // Renderizar temario
    renderPlayerSyllabus();
    
    // Seleccionar primera clase o lección previamente activa por defecto
    let firstLesson = null;
    if (currentUser) {
      const storedModuleIdx = localStorage.getItem(`edutrack_active_module_idx_${currentUser.id}_${courseId}`);
      const storedLessonIdx = localStorage.getItem(`edutrack_active_lesson_idx_${currentUser.id}_${courseId}`);
      if (storedModuleIdx !== null && storedLessonIdx !== null) {
        const mIdx = parseInt(storedModuleIdx, 10);
        const lIdx = parseInt(storedLessonIdx, 10);
        if (course.modules[mIdx] && course.modules[mIdx].lessons[lIdx]) {
          firstLesson = course.modules[mIdx].lessons[lIdx];
          activeModuleIndex = mIdx;
          activeLessonIndex = lIdx;
        }
      }
    }
    
    if (!firstLesson) {
      for (const m of course.modules) {
        if (m.lessons.length > 0) {
          firstLesson = m.lessons[0];
          activeModuleIndex = course.modules.indexOf(m);
          activeLessonIndex = 0;
          break;
        }
      }
    }
    
    if (firstLesson) {
      selectPlayerLesson(firstLesson, activeModuleIndex, activeLessonIndex);
      showView('view-course-player');
    } else {
      alert('Este curso aún no tiene lecciones creadas por el instructor.');
      if (currentUser.role === 'instructor') {
        loadCourseEditor(courseId);
      }
    }
  } catch (error) {
    console.error(error);
    alert('Error al cargar la clase.');
  }
}

// Actualizar barra de progreso del player y sincronizar caché local
async function updatePlayerProgress() {
  if (!currentUser) return;
  const progress = await db.getCourseProgress(activeCourse.id, currentUser.id);
  DOM.playerProgressText.textContent = `${progress.percent}%`;
  DOM.playerProgressFill.style.width = `${progress.percent}%`;
  
  // Guardar en la caché local para desbloqueo secuencial síncrono instantáneo
  const allUserProgress = JSON.parse(localStorage.getItem(`edutrack_progress_${currentUser.id}`)) || {};
  allUserProgress[activeCourse.id] = {
    completedLessons: progress.completedLessons || [],
    completed: progress.percent === 100
  };
  localStorage.setItem(`edutrack_progress_${currentUser.id}`, JSON.stringify(allUserProgress));
  
  // Habilitar botón de quiz si el progreso es 100%
  const isQuizPassed = await checkIfQuizPassed(activeCourse.id);
  if (progress.percent === 100 && !isQuizPassed) {
    DOM.btnStartQuiz.disabled = false;
    DOM.btnStartQuiz.innerHTML = '<i class="fas fa-award"></i> Realizar Cuestionario Final';
  } else if (isQuizPassed) {
    DOM.btnStartQuiz.disabled = false;
    DOM.btnStartQuiz.innerHTML = '<i class="fas fa-award"></i> Ver Certificado';
    DOM.btnStartQuiz.onclick = () => viewCertificate(activeCourse.id);
  } else {
    DOM.btnStartQuiz.disabled = true;
    DOM.btnStartQuiz.innerHTML = '<i class="fas fa-lock"></i> Completa todas las clases para evaluar';
    DOM.btnStartQuiz.onclick = null;
  }
}

// Renderizar lista de módulos y lecciones en la barra lateral del reproductor
function renderPlayerSyllabus() {
  let html = '';
  
  activeCourse.modules.forEach((mod, mIdx) => {
    html += `
      <div class="module-group">
        <div class="module-title">${mod.title}</div>
    `;
    
    mod.lessons.forEach((les, lIdx) => {
      const isLocked = currentRole === 'student' && !isLessonUnlocked(les.id);
      const isCompleted = isLessonCompletedLocal(les.id);
      const isActive = activeLesson && activeLesson.id === les.id;
      const typeIcon = les.type === 'video' ? 'fa-play-circle' : 'fa-file-alt';
      
      let checkboxContent = '<i class="fas fa-check"></i>';
      let checkboxClass = isCompleted ? 'completed' : '';
      if (isLocked) {
        checkboxContent = '<i class="fas fa-lock" style="font-size: 0.7rem;"></i>';
        checkboxClass = 'locked';
      }
      
      const itemClass = isLocked ? 'locked' : (isActive ? 'active' : '');
      let hwBadgeHtml = '';
      if (les.requiresHomework) {
        const isHwDone = (cachedStudentHomeworkSubs || []).some(s => s.course_id === activeCourse.id && s.lesson_id === les.id);
        hwBadgeHtml = isHwDone
          ? `<span class="badge badge-success" style="font-size:0.65rem;padding:1px 6px;margin-left:6px;"><i class="fas fa-check"></i> Entregada</span>`
          : `<span class="badge" style="font-size:0.65rem;padding:1px 6px;margin-left:6px;background:rgba(245,158,11,0.15);color:#d97706;border:1px solid rgba(245,158,11,0.3);"><i class="fas fa-upload"></i> Pendiente</span>`;
      }
      
      html += `
        <div class="lesson-item ${itemClass}" data-lesson-id="${les.id}" onclick="selectLessonById('${les.id}', ${mIdx}, ${lIdx})">
          <div class="lesson-checkbox ${checkboxClass}" onclick="event.stopPropagation(); toggleLessonCheckbox('${les.id}')">
            ${checkboxContent}
          </div>
          <div class="lesson-info">
            <div class="lesson-title-text">${les.title}${hwBadgeHtml}</div>
            <div class="lesson-meta">
              <i class="far ${typeIcon}"></i>
              <span>${les.duration}</span>
            </div>
          </div>
        </div>
      `;
    });
    
    html += `</div>`;
  });
  
  DOM.playerSyllabusList.innerHTML = html;
}

// Comprobación síncrona rápida de si una lección está completada
function isLessonCompletedLocal(lessonId) {
  if (!currentUser) return false;
  const progress = JSON.parse(localStorage.getItem(`edutrack_progress_${currentUser.id}`)) || {};
  const courseProgress = progress[activeCourse.id];
  return courseProgress && courseProgress.completedLessons.includes(lessonId);
}

// Comprobación de si una lección está desbloqueada (secuencialmente)
function isLessonUnlocked(lessonId) {
  if (!activeCourse) return false;
  if (currentRole === 'instructor') return true;
  
  const progress = JSON.parse(localStorage.getItem(`edutrack_progress_${currentUser.id}`)) || {};
  const courseProgress = progress[activeCourse.id];
  
  // Si el curso completo está finalizado, o si esta lección en específico ya fue completada
  if (courseProgress && (courseProgress.completed || courseProgress.completedLessons.includes(lessonId))) {
    return true;
  }
  
  const allLessons = [];
  activeCourse.modules.forEach(mod => {
    allLessons.push(...mod.lessons);
  });
  
  const index = allLessons.findIndex(l => l.id === lessonId);
  if (index <= 0) return true; // La primera lección siempre está desbloqueada
  
  // Está desbloqueada si todas las lecciones anteriores están completadas
  for (let i = 0; i < index; i++) {
    if (!isLessonCompletedLocal(allLessons[i].id)) {
      return false;
    }
  }
  return true;
}

// Seleccionar lección por ID
window.selectLessonById = function(lessonId, mIdx, lIdx) {
  if (!isLessonUnlocked(lessonId)) {
    alert('Esta lección está bloqueada. Debes completar las lecciones anteriores en orden.');
    return;
  }
  const mod = activeCourse.modules[mIdx];
  const les = mod.lessons[lIdx];
  selectPlayerLesson(les, mIdx, lIdx);
};

// Alternar checkbox de lección completada al hacer click directo
window.toggleLessonCheckbox = async function(lessonId) {
  if (!currentUser) return;
  // Bloquear a los estudiantes el marcar/desmarcar de forma manual
  if (currentRole === 'student') {
    return;
  }
  const progress = await db.toggleLessonComplete(activeCourse.id, lessonId, currentUser.id);
  await updatePlayerProgress();
  renderPlayerSyllabus();
};

// Convertir URL de video compartida (YouTube, Vimeo, Google Drive) a formato embed para Iframe
function getEmbedUrl(url) {
  if (!url) return '';
  
  // YouTube
  if (url.includes('youtube.com') || url.includes('youtu.be')) {
    let videoId = '';
    if (url.includes('youtu.be/')) {
      videoId = url.split('youtu.be/')[1].split(/[?#]/)[0];
    } else if (url.includes('v=')) {
      videoId = url.split('v=')[1].split(/[&#]/)[0];
    } else if (url.includes('embed/')) {
      videoId = url.split('embed/')[1].split(/[?#]/)[0];
    }
    return videoId ? `https://www.youtube.com/embed/${videoId}?controls=1&rel=0&playsinline=1&modestbranding=1&enablejsapi=1` : url;
  }
  
  // Vimeo
  if (url.includes('vimeo.com')) {
    if (url.includes('player.vimeo.com/video/')) {
      return url.includes('?') ? `${url}&playsinline=1&controls=1` : `${url}?playsinline=1&controls=1`;
    }
    const parts = url.split('/');
    const videoId = parts[parts.length - 1].split(/[?#]/)[0];
    return `https://player.vimeo.com/video/${videoId}?playsinline=1&controls=1`;
  }
  
  // Google Drive
  if (url.includes('drive.google.com') || url.includes('docs.google.com')) {
    let fileId = '';
    const match = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (match) {
      fileId = match[1];
    }
    return fileId ? `https://drive.google.com/file/d/${fileId}/preview` : url;
  }
  
  return ''; // Si no coincide con ninguno, asumimos archivo de video directo (mp4, etc.)
}

// Cargar y reproducir lección en el reproductor de clases
function selectPlayerLesson(lesson, mIdx, lIdx) {
  activeLesson = lesson;
  activeModuleIndex = mIdx;
  activeLessonIndex = lIdx;
  
  if (currentUser && currentRole === 'student') {
    localStorage.setItem(`edutrack_active_course_${currentUser.id}`, activeCourse.id);
    localStorage.setItem(`edutrack_active_module_idx_${currentUser.id}_${activeCourse.id}`, mIdx);
    localStorage.setItem(`edutrack_active_lesson_idx_${currentUser.id}_${activeCourse.id}`, lIdx);
  }
  
  DOM.playerLessonTitle.textContent = lesson.title;
  DOM.playerLessonNotes.textContent = lesson.notes || 'No hay apuntes o anotaciones registradas para esta clase por el instructor.';
  
  // Resaltar en la lista lateral
  document.querySelectorAll('.lesson-item').forEach(item => {
    item.classList.toggle('active', item.getAttribute('data-lesson-id') === lesson.id);
  });
  
  // Limpiar recursos
  DOM.playerResourcesList.innerHTML = '';
  loadLessonHomeworkState(activeCourse, lesson);
  loadLessonInstructorReply(activeCourse, lesson);
  
  // Configurar recursos/documentos de apoyo
  let resourcesHtml = '';

  // 1. Si la clase tiene material de apoyo adjunto (enlace, PDF, Google Drive)
  if (lesson.materialUrl) {
    const isPdf = lesson.materialUrl.toLowerCase().includes('.pdf');
    const iconClass = isPdf ? 'fa-file-pdf' : 'fa-paperclip';
    resourcesHtml += `
      <div class="resource-item">
        <div class="resource-info">
          <div class="resource-icon" style="color: var(--accent-color);"><i class="fas ${iconClass}"></i></div>
          <div class="resource-details">
            <h4>Material de Apoyo: ${lesson.title}</h4>
            <span>Archivo o enlace complementario para estudio</span>
          </div>
        </div>
        <a class="btn btn-secondary btn-sm" href="${lesson.materialUrl}" target="_blank" rel="noopener noreferrer">
          <i class="fas fa-external-link-alt"></i> Ver / Descargar
        </a>
      </div>
    `;
  }

  // 2. Si la clase en sí es de tipo Documento
  if (lesson.type === 'document' && lesson.url) {
    resourcesHtml += `
      <div class="resource-item">
        <div class="resource-info">
          <div class="resource-icon"><i class="fas fa-file-pdf"></i></div>
          <div class="resource-details">
            <h4>${lesson.title} (Documento Principal)</h4>
            <span>Descargar recurso para lectura</span>
          </div>
        </div>
        <a class="btn btn-secondary btn-sm" href="${lesson.url}" target="_blank" download="${lesson.title}.pdf">
          <i class="fas fa-download"></i> Descargar
        </a>
      </div>
    `;
  }

  if (resourcesHtml) {
    DOM.playerResourcesList.innerHTML = resourcesHtml;
  } else {
    DOM.playerResourcesList.innerHTML = '<p style="color: var(--text-secondary); text-align: center; padding: 25px;"><i class="fas fa-folder-open fa-2x" style="opacity: 0.3; margin-bottom: 8px; display: block;"></i> No se ha adjuntado material de apoyo para esta clase en específico.</p>';
  }

  // Limpiar cualquier temporizador activo previo y reiniciar variables de progreso de video nativo
  if (iframeCompletionTimer) {
    clearInterval(iframeCompletionTimer);
    iframeCompletionTimer = null;
  }
  // Limpiar el listener de postMessage del video anterior (YouTube/Vimeo)
  if (window._currentVideoMessageHandler) {
    window.removeEventListener('message', window._currentVideoMessageHandler);
    window._currentVideoMessageHandler = null;
  }
  // Limpiar listeners blur/focus del video anterior (Google Drive)
  if (window._currentDriveBlurHandler) {
    window.removeEventListener('blur', window._currentDriveBlurHandler);
    window._currentDriveBlurHandler = null;
  }
  if (window._currentDriveFocusHandler) {
    window.removeEventListener('focus', window._currentDriveFocusHandler);
    window._currentDriveFocusHandler = null;
  }
  maxTimeWatched = 0;
  lastActiveVideoTime = 0;
  
  // Ocultar por defecto los controles de finalización
  if (DOM.videoCompletionContainer) {
    DOM.videoCompletionContainer.style.display = 'none';
  }
  if (DOM.btnCompleteIframeVideo) {
    DOM.btnCompleteIframeVideo.style.display = 'none';
  }
  if (DOM.customPlayerControls) {
    DOM.customPlayerControls.style.display = 'none';
  }
  if (DOM.iframePopoutBlocker) {
    DOM.iframePopoutBlocker.style.display = 'none';
  }
  if (DOM.lessonFeedbackContainer) {
    DOM.lessonFeedbackContainer.style.display = 'none';
  }

  // Cargar video en reproductor HTML5 o Iframe
  if (lesson.type === 'video') {
    const embedUrl = getEmbedUrl(lesson.url);
    const isCompleted = isLessonCompletedLocal(lesson.id);

    if (currentRole === 'student') {
      if (DOM.videoCompletionContainer) {
        DOM.videoCompletionContainer.style.display = 'flex';
      }
    }

    if (embedUrl) {
      // Usar Iframe (YouTube, Vimeo, Google Drive)
      if (DOM.videoPlayer) {
        DOM.videoPlayer.style.display = 'none';
        DOM.videoPlayer.src = '';
      }
      if (DOM.iframePlayer) {
        DOM.iframePlayer.style.display = 'block';
        DOM.iframePlayer.src = embedUrl;
      }
      if (DOM.iframePopoutBlocker) {
        DOM.iframePopoutBlocker.style.display = 'block';
      }

      if (currentRole === 'student') {
        if (isCompleted) {
          if (DOM.videoCompletionText) {
            DOM.videoCompletionText.innerHTML = '<i class="fas fa-check-circle" style="color: var(--success-color);"></i> Has completado esta clase.';
          }
          if (DOM.btnCompleteIframeVideo) {
            DOM.btnCompleteIframeVideo.style.display = 'none';
          }
        } else {
          if (DOM.btnCompleteIframeVideo) {
            DOM.btnCompleteIframeVideo.style.display = 'block';
            DOM.btnCompleteIframeVideo.disabled = true;
          }
          
          // Convertir la duración de la lección (ej: "10:30", "1:05:20", "15 min") a segundos
          const parseDurationToSeconds = (durStr) => {
            if (!durStr) return 60;
            const s = durStr.toString().trim();
            const colonMatch = s.match(/^(\d+):(\d+)(?::(\d+))?$/);
            if (colonMatch) {
              if (colonMatch[3] !== undefined) {
                return parseInt(colonMatch[1]) * 3600 + parseInt(colonMatch[2]) * 60 + parseInt(colonMatch[3]);
              } else {
                return parseInt(colonMatch[1]) * 60 + parseInt(colonMatch[2]);
              }
            }
            const numMatch = s.match(/(\d+(?:\.\d+)?)\s*(h|hr|hora|horas|m|min|minuto|minutos|s|seg|segundo|segundos)?/i);
            if (numMatch) {
              const val = parseFloat(numMatch[1]);
              const unit = (numMatch[2] || 'min').toLowerCase();
              if (unit.startsWith('h')) return Math.round(val * 3600);
              if (unit.startsWith('s')) return Math.round(val);
              return Math.round(val * 60);
            }
            return 60;
          };

          const totalDurationSeconds = parseDurationToSeconds(lesson.duration);
          const iframeStorageKey = `edutrack_iframe_timer_${currentUser.id}_${lesson.id}`;
          
          // Recuperar tiempo restante guardado (si el alumno ya había avanzado)
          let secondsLeft = totalDurationSeconds;
          const cachedSeconds = localStorage.getItem(iframeStorageKey);
          if (cachedSeconds !== null) {
            const parsedSeconds = parseInt(cachedSeconds, 10);
            if (!isNaN(parsedSeconds) && parsedSeconds > 0) {
              secondsLeft = Math.min(parsedSeconds, totalDurationSeconds);
            }
          }

          const formatSeconds = (totalSeconds) => {
            const hrs = Math.floor(totalSeconds / 3600);
            const mins = Math.floor((totalSeconds % 3600) / 60);
            const secs = totalSeconds % 60;
            if (hrs > 0) {
              return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
            }
            return `${mins}:${secs.toString().padStart(2, '0')}`;
          };

          // Detectar si el video es de Google Drive (iframe sandboxed, sin postMessage)
          const isGoogleDrive = lesson.url && (lesson.url.includes('drive.google.com') || lesson.url.includes('docs.google.com'));

          // Función para terminar el contador cuando llega a 0
          const completeTimer = () => {
            clearInterval(iframeCompletionTimer);
            iframeCompletionTimer = null;
            localStorage.removeItem(iframeStorageKey);
            if (DOM.btnCompleteIframeVideo) {
              DOM.btnCompleteIframeVideo.disabled = false;
              DOM.btnCompleteIframeVideo.innerHTML = '<i class="fas fa-check-circle"></i> Marcar como Completado';
            }
            if (DOM.videoCompletionText) {
              DOM.videoCompletionText.innerHTML = '<i class="fas fa-check-circle" style="color: var(--success-color);"></i> ¡Video completado! Ya puedes continuar con la siguiente clase.';
            }
            // Limpiar listeners según tipo de video
            if (isGoogleDrive) {
              if (window._currentDriveBlurHandler) {
                window.removeEventListener('blur', window._currentDriveBlurHandler);
                window._currentDriveBlurHandler = null;
              }
              if (window._currentDriveFocusHandler) {
                window.removeEventListener('focus', window._currentDriveFocusHandler);
                window._currentDriveFocusHandler = null;
              }
            } else {
              if (window._currentVideoMessageHandler) {
                window.removeEventListener('message', window._currentVideoMessageHandler);
                window._currentVideoMessageHandler = null;
              }
            }
          };

          // Función para avanzar el contador (se llama cada segundo mientras juega)
          const tickTimer = () => {
            secondsLeft--;
            localStorage.setItem(iframeStorageKey, secondsLeft);
            if (secondsLeft <= 0) {
              completeTimer();
            } else {
              if (DOM.btnCompleteIframeVideo) {
                DOM.btnCompleteIframeVideo.innerHTML = `<i class="fas fa-lock"></i> Habilitando en ${formatSeconds(secondsLeft)}...`;
              }
            }
          };

          if (isGoogleDrive) {
            // ── GOOGLE DRIVE: usar blur/focus de la ventana ──────────────────────────
            // Cuando el alumno hace clic en el iframe pierde el foco la ventana (blur)
            // → asumimos que empezó a ver el video → arrancar timer
            // Cuando regresa el foco a la ventana (focus)
            // → asumimos que pausó o salió del video → detener timer

            // Estado inicial: esperando que el alumno haga clic en el iframe
            if (DOM.btnCompleteIframeVideo) {
              DOM.btnCompleteIframeVideo.innerHTML = `<i class="fas fa-play-circle"></i> Da Play al video — ${formatSeconds(secondsLeft)} restantes`;
            }
            if (DOM.videoCompletionText) {
              DOM.videoCompletionText.innerHTML = '<i class="fas fa-play-circle" style="color: var(--primary-color);"></i> Haz clic en el video y presiona Play para comenzar a contar tu tiempo.';
            }

            const driveBlurHandler = () => {
              // La ventana perdió el foco → alumno entró al iframe (play)
              if (!iframeCompletionTimer && secondsLeft > 0) {
                iframeCompletionTimer = setInterval(tickTimer, 1000);
                if (DOM.videoCompletionText) {
                  DOM.videoCompletionText.innerHTML = '<i class="fas fa-clock" style="color: var(--primary-color);"></i> Contando tiempo de clase... No salgas de la ventana.';
                }
                if (DOM.btnCompleteIframeVideo) {
                  DOM.btnCompleteIframeVideo.innerHTML = `<i class="fas fa-lock"></i> Habilitando en ${formatSeconds(secondsLeft)}...`;
                }
              }
            };

            const driveFocusHandler = () => {
              // La ventana recuperó el foco → alumno salió del iframe (posible pausa)
              if (iframeCompletionTimer) {
                clearInterval(iframeCompletionTimer);
                iframeCompletionTimer = null;
                if (DOM.btnCompleteIframeVideo) {
                  DOM.btnCompleteIframeVideo.innerHTML = `<i class="fas fa-pause-circle"></i> Pausado — ${formatSeconds(secondsLeft)} restantes`;
                }
                if (DOM.videoCompletionText) {
                  DOM.videoCompletionText.innerHTML = '<i class="fas fa-pause-circle" style="color: var(--warning-color);"></i> Video en pausa. Haz clic en el video y reanuda para continuar.';
                }
              }
            };

            // Limpiar listeners anteriores y registrar los nuevos
            window.removeEventListener('blur', window._currentDriveBlurHandler);
            window.removeEventListener('focus', window._currentDriveFocusHandler);
            window.addEventListener('blur', driveBlurHandler);
            window.addEventListener('focus', driveFocusHandler);

            // Guardar referencias para limpiar al cambiar de clase
            window._currentDriveBlurHandler = driveBlurHandler;
            window._currentDriveFocusHandler = driveFocusHandler;
            window._currentVideoMessageHandler = null;

          } else {
            // ── YOUTUBE / VIMEO: usar postMessage API ────────────────────────────────

            // Mostrar el timer pausado — espera a que el alumno presione play
            if (DOM.btnCompleteIframeVideo) {
              DOM.btnCompleteIframeVideo.innerHTML = `<i class="fas fa-play-circle"></i> Da Play al video — ${formatSeconds(secondsLeft)} restantes`;
            }
            if (DOM.videoCompletionText) {
              DOM.videoCompletionText.innerHTML = '<i class="fas fa-play-circle" style="color: var(--primary-color);"></i> Presiona Play para comenzar a contar tu tiempo de clase.';
            }

            // Listener de postMessage para YouTube y Vimeo
            const videoMessageHandler = (event) => {
              try {
                const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
                
                // --- YouTube API ---
                // playerState: 1 = playing, 2 = paused, 0 = ended, 3 = buffering
                if (data && data.event === 'infoDelivery' && data.info && data.info.playerState !== undefined) {
                  const state = data.info.playerState;
                  if (state === 1 || state === 3) {
                    // Reproduciendo o bufferando → arrancar/mantener timer
                    if (!iframeCompletionTimer) {
                      iframeCompletionTimer = setInterval(tickTimer, 1000);
                      if (DOM.videoCompletionText) {
                        DOM.videoCompletionText.innerHTML = '<i class="fas fa-clock" style="color: var(--primary-color);"></i> Mira el video completo para habilitar la siguiente clase.';
                      }
                    }
                  } else if (state === 2) {
                    // Pausado → detener timer
                    if (iframeCompletionTimer) {
                      clearInterval(iframeCompletionTimer);
                      iframeCompletionTimer = null;
                      if (DOM.btnCompleteIframeVideo) {
                        DOM.btnCompleteIframeVideo.innerHTML = `<i class="fas fa-pause-circle"></i> Pausado — ${formatSeconds(secondsLeft)} restantes`;
                      }
                      if (DOM.videoCompletionText) {
                        DOM.videoCompletionText.innerHTML = '<i class="fas fa-pause-circle" style="color: var(--warning-color);"></i> Video en pausa. Reanuda para continuar.';
                      }
                    }
                  } else if (state === 0) {
                    // Video terminó → asegurarse de que el timer también termine
                    if (iframeCompletionTimer) {
                      clearInterval(iframeCompletionTimer);
                      iframeCompletionTimer = null;
                    }
                    if (secondsLeft > 0) {
                      secondsLeft = 0;
                      completeTimer();
                    }
                  }
                }

                // --- Vimeo API ---
                if (data && data.event === 'play') {
                  if (!iframeCompletionTimer) {
                    iframeCompletionTimer = setInterval(tickTimer, 1000);
                    if (DOM.videoCompletionText) {
                      DOM.videoCompletionText.innerHTML = '<i class="fas fa-clock" style="color: var(--primary-color);"></i> Mira el video completo para habilitar la siguiente clase.';
                    }
                  }
                }
                if (data && data.event === 'pause') {
                  if (iframeCompletionTimer) {
                    clearInterval(iframeCompletionTimer);
                    iframeCompletionTimer = null;
                    if (DOM.btnCompleteIframeVideo) {
                      DOM.btnCompleteIframeVideo.innerHTML = `<i class="fas fa-pause-circle"></i> Pausado — ${formatSeconds(secondsLeft)} restantes`;
                    }
                    if (DOM.videoCompletionText) {
                      DOM.videoCompletionText.innerHTML = '<i class="fas fa-pause-circle" style="color: var(--warning-color);"></i> Video en pausa. Reanuda para continuar.';
                    }
                  }
                }
                if (data && data.event === 'finish') {
                  if (iframeCompletionTimer) {
                    clearInterval(iframeCompletionTimer);
                    iframeCompletionTimer = null;
                  }
                  if (secondsLeft > 0) {
                    secondsLeft = 0;
                    completeTimer();
                  }
                }
              } catch (e) {
                // Ignorar mensajes no JSON o de otros orígenes
              }
            };

            // Registrar el listener — se limpiará al completar o cambiar de clase
            window.removeEventListener('message', videoMessageHandler); // evitar duplicados
            window.addEventListener('message', videoMessageHandler);

            // Guardar referencia para poder limpiarlo al cambiar de clase
            window._currentVideoMessageHandler = videoMessageHandler;
            window._currentDriveBlurHandler = null;
            window._currentDriveFocusHandler = null;
          }
        }
      }
    } else {
      // Usar Reproductor de Video Nativo (Directo MP4, Blob local)
      if (DOM.iframePlayer) {
        DOM.iframePlayer.style.display = 'none';
        DOM.iframePlayer.src = '';
      }
      if (DOM.videoPlayer) {
        DOM.videoPlayer.style.display = 'block';
        DOM.videoPlayer.src = lesson.url;
        DOM.videoPlayer.load();

        if (DOM.customPlayerControls) {
          DOM.customPlayerControls.style.display = 'flex';
        }

        // Restaurar tiempo guardado para reproductor nativo
        const nativeStorageKey = `edutrack_video_time_${currentUser.id}_${lesson.id}`;
        const savedTime = localStorage.getItem(nativeStorageKey);
        if (savedTime && currentRole === 'student' && !isCompleted) {
          const parsedTime = parseFloat(savedTime);
          if (!isNaN(parsedTime)) {
            const setTime = () => {
              DOM.videoPlayer.currentTime = parsedTime;
              maxTimeWatched = parsedTime;
              lastActiveVideoTime = parsedTime;
            };
            DOM.videoPlayer.addEventListener('loadedmetadata', setTime, { once: true });
          }
        }

        DOM.videoPlayer.play().catch(e => {
          console.log("Auto-reproducción bloqueada por políticas del navegador.");
        });
      }

      if (currentRole === 'student') {
        if (isCompleted) {
          if (DOM.videoCompletionText) {
            DOM.videoCompletionText.innerHTML = '<i class="fas fa-check-circle" style="color: var(--success-color);"></i> Has completado esta clase.';
          }
        } else {
          if (DOM.videoCompletionText) {
            DOM.videoCompletionText.innerHTML = '<i class="fas fa-info-circle" style="color: var(--primary-color);"></i> El video debe reproducirse por completo para marcar la clase como terminada.';
          }
        }
      }
    }
  } else {
    // Si es documento, ocultar ambos y mostrar poster de documento
    if (DOM.iframePlayer) {
      DOM.iframePlayer.style.display = 'none';
      DOM.iframePlayer.src = '';
    }
    if (DOM.videoPlayer) {
      DOM.videoPlayer.style.display = 'block';
      DOM.videoPlayer.src = '';
      DOM.videoPlayer.poster = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><rect width="800" height="450" fill="%23131b2e"/><text x="50%" y="45%" font-family="sans-serif" font-size="28" fill="%2394a3b8" text-anchor="middle">Esta lección es de tipo Documento</text><text x="50%" y="55%" font-family="sans-serif" font-size="16" fill="%2364748b" text-anchor="middle">Puedes descargar y leer el archivo en la pestaña "Material de Apoyo"</text></svg>';
    }
    
    if (currentRole === 'student' && !isLessonCompletedLocal(lesson.id)) {
      db.toggleLessonComplete(activeCourse.id, lesson.id, currentUser.id).then(() => {
        updatePlayerProgress();
        renderPlayerSyllabus();
      });
    }
  }
}

let selectedFeedbackRating = 5;

function showLessonFeedbackForm() {
  if (currentRole === 'instructor' || (activeLesson && isLessonCompletedLocal(activeLesson.id))) {
    autoMarkLessonComplete();
    return;
  }
  
  if (DOM.playerFormCustomTitle && activeCourse) {
    const formTitle = activeCourse.formTitle || 'Formulario de Evaluación y Comprensión';
    DOM.playerFormCustomTitle.innerHTML = `<i class="fas fa-clipboard-check" style="color: var(--accent-color);"></i> ${formTitle}`;
  }

  // Renderizar únicamente las preguntas asignadas específicamente a esta lección (el quiz del curso solo va al examen final)
  const currentQuestions = (activeLesson && activeLesson.quiz && activeLesson.quiz.length > 0)
    ? activeLesson.quiz
    : [];

  if (DOM.feedbackQuestionsDynamicGroup) {
    if (currentQuestions && currentQuestions.length > 0) {
      const totalQuestions = currentQuestions.length;
      if (DOM.questionsGroupWrapper) DOM.questionsGroupWrapper.style.display = 'block';
      if (DOM.groupQuestionsCounter) DOM.groupQuestionsCounter.textContent = `${totalQuestions} preguntas en el grupo`;

      let qHtml = '';
      currentQuestions.forEach((q, qIdx) => {
        qHtml += `
          <div class="feedback-question-card" style="background: var(--bg-tertiary); padding: 16px; border-radius: 12px; border: 1px solid var(--border-color);">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;">
              <span class="question-badge" style="background: rgba(99, 102, 241, 0.12); color: var(--accent-color); font-size: 0.75rem; font-weight: 600; padding: 3px 8px; border-radius: 6px;">
                Pregunta ${qIdx + 1} de ${totalQuestions}
              </span>
              <span style="color: var(--danger-color); font-size: 0.8rem; font-weight: 600;">* Obligatoria</span>
            </div>
            <p style="font-weight: 600; margin-bottom: 12px; color: var(--text-primary); font-size: 0.95rem;">
              ${q.question}
            </p>
            <div class="feedback-options-list" style="display: flex; flex-direction: column; gap: 8px;">
        `;
        (q.options || []).forEach((opt, optIdx) => {
          if (opt && opt.trim()) {
            qHtml += `
              <label style="display: flex; align-items: center; gap: 10px; font-size: 0.9rem; color: var(--text-secondary); cursor: pointer; padding: 8px 12px; border-radius: 8px; background: rgba(0,0,0,0.2); border: 1px solid rgba(255,255,255,0.05); transition: background 0.2s ease;">
                <input type="radio" name="form_question_${qIdx}" value="${optIdx}" required style="accent-color: var(--primary-color); transform: scale(1.1);">
                <span>${opt}</span>
              </label>
            `;
          }
        });
        qHtml += `
            </div>
          </div>
        `;
      });
      DOM.feedbackQuestionsDynamicGroup.innerHTML = qHtml;
    } else {
      if (DOM.questionsGroupWrapper) DOM.questionsGroupWrapper.style.display = 'none';
      DOM.feedbackQuestionsDynamicGroup.innerHTML = '';
    }
  }

  if (DOM.lessonFeedbackContainer) {
    DOM.lessonFeedbackContainer.style.display = 'block';
    DOM.lessonFeedbackContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  if (DOM.feedbackSummary) {
    DOM.feedbackSummary.value = '';
  }
  if (DOM.feedbackComments) {
    DOM.feedbackComments.value = '';
  }
  updateStarRatingUI(5);
}

function updateStarRatingUI(rating) {
  selectedFeedbackRating = rating;
  if (!DOM.starRatingGroup) return;
  const stars = DOM.starRatingGroup.querySelectorAll('.star-icon');
  stars.forEach((star, index) => {
    if (index < rating) {
      star.classList.add('active');
      star.classList.remove('inactive');
    } else {
      star.classList.remove('active');
      star.classList.add('inactive');
    }
  });
  if (DOM.starRatingText) {
    DOM.starRatingText.textContent = `${rating} de 5 estrellas`;
  }
}

window.submitLessonFeedback = async function() {
  if (!currentUser || !activeCourse || !activeLesson) return;
  
  const summary = DOM.feedbackSummary ? DOM.feedbackSummary.value.trim() : '';
  const comments = DOM.feedbackComments ? DOM.feedbackComments.value.trim() : '';
  
  if (!summary) {
    alert('Por favor escribe un breve resumen de lo que aprendiste en esta clase.');
    if (DOM.feedbackSummary) DOM.feedbackSummary.focus();
    return;
  }
  
  if (DOM.btnSubmitFeedback) {
    DOM.btnSubmitFeedback.disabled = true;
    DOM.btnSubmitFeedback.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando y desbloqueando...';
  }
  
  try {
    await db.saveLessonFeedback(activeCourse.id, activeLesson.id, currentUser.id, selectedFeedbackRating, summary, comments);
  } catch (err) {
    console.error('Error guardando feedback:', err);
  }
  
  if (DOM.lessonFeedbackContainer) {
    DOM.lessonFeedbackContainer.style.display = 'none';
  }
  if (DOM.btnSubmitFeedback) {
    DOM.btnSubmitFeedback.disabled = false;
    DOM.btnSubmitFeedback.innerHTML = '<i class="fas fa-paper-plane"></i> Enviar Formulario y Desbloquear Siguiente Clase';
  }
  
  await autoMarkLessonComplete();
};

// Marcar lección actual como completada al finalizar el video
async function autoMarkLessonComplete() {
  if (!currentUser) return;
  if (activeLesson && !isLessonCompletedLocal(activeLesson.id)) {
    // Limpiar localStorage de progreso temporal de esta lección al completarse
    localStorage.removeItem(`edutrack_video_time_${currentUser.id}_${activeLesson.id}`);
    localStorage.removeItem(`edutrack_iframe_timer_${currentUser.id}_${activeLesson.id}`);
    
    await db.toggleLessonComplete(activeCourse.id, activeLesson.id, currentUser.id);
    await updatePlayerProgress();
    renderPlayerSyllabus();
    advanceToNextLesson();
  } else {
    advanceToNextLesson();
  }
}

function advanceToNextLesson() {
  let nextModIdx = activeModuleIndex;
  let nextLesIdx = activeLessonIndex + 1;
  
  if (nextLesIdx >= activeCourse.modules[nextModIdx].lessons.length) {
    nextModIdx++;
    nextLesIdx = 0;
  }
  
  if (nextModIdx < activeCourse.modules.length && activeCourse.modules[nextModIdx].lessons.length > 0) {
    const nextLesson = activeCourse.modules[nextModIdx].lessons[nextLesIdx];
    selectPlayerLesson(nextLesson, nextModIdx, nextLesIdx);
  } else {
    if (currentUser) {
      localStorage.removeItem(`edutrack_active_course_${currentUser.id}`);
      localStorage.removeItem(`edutrack_active_module_idx_${currentUser.id}_${activeCourse.id}`);
      localStorage.removeItem(`edutrack_active_lesson_idx_${currentUser.id}_${activeCourse.id}`);
    }
    alert('¡Felicidades! Has terminado de revisar todas las clases del curso.');
  }
}

// ==================== SISTEMA DE EXAMEN (QUIZZES) ====================

function getCourseAllQuestions(course) {
  let questions = [];
  if (course.quiz && Array.isArray(course.quiz) && course.quiz.length > 0) {
    questions = questions.concat(course.quiz);
  }
  if (course.modules && Array.isArray(course.modules)) {
    course.modules.forEach(m => {
      if (m.lessons && Array.isArray(m.lessons)) {
        m.lessons.forEach(l => {
          if (l.quiz && Array.isArray(l.quiz) && l.quiz.length > 0) {
            questions = questions.concat(l.quiz);
          }
        });
      }
    });
  }
  return questions;
}

async function startQuiz(courseId) {
  try {
    const course = await db.getCourseById(courseId);
    if (!course) return;
    
    const allQuestions = getCourseAllQuestions(course);
    if (allQuestions.length === 0) {
      alert('Este curso aún no tiene preguntas de evaluación configuradas por el docente.');
      return;
    }
    
    quizState.courseId = courseId;
    quizState.questions = allQuestions;
    quizState.currentQuestionIndex = 0;
    quizState.answers = [];
    
    DOM.quizCourseTitle.textContent = course.title;
    showView('view-quiz');
    renderQuizQuestion();
  } catch (error) {
    console.error(error);
  }
}

function renderQuizQuestion() {
  const currentQuestion = quizState.questions[quizState.currentQuestionIndex];
  const qNum = quizState.currentQuestionIndex + 1;
  const qTotal = quizState.questions.length;
  
  DOM.quizQuestionNumber.textContent = `Pregunta ${qNum} de ${qTotal}`;
  
  const percent = Math.round((quizState.currentQuestionIndex / qTotal) * 100);
  DOM.quizProgressPercent.textContent = `${percent}% Completado`;
  
  DOM.quizQuestionText.textContent = currentQuestion.question;
  
  let optionsHtml = '';
  currentQuestion.options.forEach((opt, idx) => {
    const letter = String.fromCharCode(65 + idx);
    const isSelected = quizState.answers[quizState.currentQuestionIndex] === idx;
    
    optionsHtml += `
      <button class="option-btn ${isSelected ? 'selected' : ''}" onclick="selectQuizOption(${idx})">
        <div class="option-letter">${letter}</div>
        <div>${opt}</div>
      </button>
    `;
  });
  
  DOM.quizOptionsGroup.innerHTML = optionsHtml;
  
  if (quizState.currentQuestionIndex === qTotal - 1) {
    DOM.btnQuizNext.innerHTML = 'Finalizar Examen <i class="fas fa-check-double"></i>';
  } else {
    DOM.btnQuizNext.innerHTML = 'Siguiente Pregunta <i class="fas fa-arrow-right"></i>';
  }
}

window.selectQuizOption = function(optionIndex) {
  quizState.answers[quizState.currentQuestionIndex] = optionIndex;
  document.querySelectorAll('.option-btn').forEach((btn, idx) => {
    btn.classList.toggle('selected', idx === optionIndex);
  });
};

async function handleQuizNext() {
  const currentAnswer = quizState.answers[quizState.currentQuestionIndex];
  
  if (currentAnswer === undefined) {
    alert('Por favor selecciona una opción antes de continuar.');
    return;
  }
  
  if (quizState.currentQuestionIndex < quizState.questions.length - 1) {
    quizState.currentQuestionIndex++;
    renderQuizQuestion();
  } else {
    await evaluateQuiz();
  }
}

async function evaluateQuiz() {
  if (!currentUser) return;
  
  // 1. Evaluación de preguntas del examen con comparación numérica exacta
  let correctAnswersCount = 0;
  const questionDetails = [];

  quizState.questions.forEach((q, idx) => {
    const userAns = quizState.answers[idx];
    const isCorrect = userAns !== undefined && Number(userAns) === Number(q.correctIndex);
    if (isCorrect) {
      correctAnswersCount++;
    }
    questionDetails.push({
      question: q.question,
      options: q.options,
      correctIndex: Number(q.correctIndex),
      userAnswerIndex: userAns !== undefined ? Number(userAns) : null,
      isCorrect
    });
  });

  const quizPercent = Math.round((correctAnswersCount / quizState.questions.length) * 100);
  
  // 2. Obtener promedio de formularios de lección
  let lessonFormsAvg = 100;
  let hasLessonForms = false;
  try {
    const feedbacks = await db.getCourseLessonFeedbacks(quizState.courseId, currentUser.id);
    if (feedbacks && feedbacks.length > 0) {
      hasLessonForms = true;
      const sum = feedbacks.reduce((acc, fb) => acc + (fb.rating ? Math.round((fb.rating / 5) * 100) : 100), 0);
      lessonFormsAvg = Math.round(sum / feedbacks.length);
    }
  } catch (err) {
    console.warn('Error leyendo formularios de lección:', err);
  }

  // 3. Promedio final acumulado (50% examen + 50% formularios de lección si existen, o 100% examen)
  const finalScorePercent = hasLessonForms 
    ? Math.round((quizPercent + lessonFormsAvg) / 2)
    : quizPercent;
  
  // 4. REGLA ESTRICTA DE ACREDITACIÓN:
  // El alumno DEBE obtener al menos 70% en el examen Y al menos 70% en la nota final acumulada.
  const passed = (quizPercent >= 70) && (finalScorePercent >= 70);
  
  await db.saveQuizResult(quizState.courseId, finalScorePercent, passed, currentUser.id);
  
  // 5. Construir Desglose Visual de Preguntas (Directrices de respuestas correctas e incorrectas)
  let breakdownHtml = '<div style="margin-top: 20px; text-align: left;">';
  breakdownHtml += '<h4 style="margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 6px; color: var(--text-primary);"><i class="fas fa-list-ol"></i> Desglose de Respuestas de tu Examen:</h4>';
  
  questionDetails.forEach((item, idx) => {
    const userOptionText = item.userAnswerIndex !== null ? item.options[item.userAnswerIndex] : 'Sin responder';
    const correctOptionText = item.options[item.correctIndex];

    if (item.isCorrect) {
      breakdownHtml += `
        <div style="background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 8px; padding: 12px; margin-bottom: 10px;">
          <div style="color: #10b981; font-weight: 600; font-size: 0.9rem;">
            <i class="fas fa-check-circle"></i> Pregunta ${idx + 1}: ${item.question}
          </div>
          <div style="font-size: 0.85rem; color: var(--text-primary); margin-top: 4px;">
            Tu respuesta: <strong style="color: #10b981;">"${userOptionText}"</strong> (✓ Correcto)
          </div>
        </div>
      `;
    } else {
      breakdownHtml += `
        <div style="background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 8px; padding: 12px; margin-bottom: 10px;">
          <div style="color: #ef4444; font-weight: 600; font-size: 0.9rem;">
            <i class="fas fa-times-circle"></i> Pregunta ${idx + 1}: ${item.question}
          </div>
          <div style="font-size: 0.85rem; color: #ef4444; margin-top: 4px;">
            Tu respuesta: <strong>"${userOptionText}"</strong> (✗ Incorrecto)
          </div>
        </div>
      `;
    }
  });
  breakdownHtml += '</div>';

  let resultHtml = '';
  
  if (passed) {
    resultHtml += `
      <div class="result-icon-container pass">
        <i class="fas fa-award"></i>
      </div>
      <h2 style="color: #10b981;">¡ESTADO: ACREDITADO!</h2>
      <div class="quiz-result-score" style="color: #10b981;">${finalScorePercent}%</div>
      <p style="font-size: 1rem; color: var(--text-primary);">
        ¡Felicidades! Has acreditado el curso sumando tus evaluaciones y examen.<br>
        <span class="badge badge-success" style="font-size: 0.85rem; margin-top: 8px; display: inline-block; padding: 6px 12px;">
          <i class="fas fa-check-circle"></i> Examen: ${quizPercent}% | Promedio Final: ${finalScorePercent}% (Acreditado >= 70%)
        </span>
      </p>
      
      ${breakdownHtml}

      <div class="form-group" style="max-width: 420px; margin: 20px auto 25px auto; text-align: left;">
        <label for="student-cert-name" style="font-weight:600;">Nombre completo para tu reconocimiento oficial:</label>
        <input type="text" class="form-control" id="student-cert-name" placeholder="Tu Nombre Completo" required value="${currentUser.fullName || currentUser.username}">
      </div>
      
      <div style="display: flex; gap: 15px; justify-content: center; margin-top: 15px;">
        <button class="btn btn-secondary" onclick="showView('view-student-dashboard')">Volver a Cursos</button>
        <button class="btn btn-success" onclick="issueStudentCertificate('${quizState.courseId}')">Generar Reconocimiento <i class="fas fa-award"></i></button>
      </div>
    `;
  } else {
    resultHtml += `
      <div class="result-icon-container fail">
        <i class="fas fa-times-circle"></i>
      </div>
      <h2 style="color: #ef4444;">¡ESTADO: DESACREDITADO!</h2>
      <div class="quiz-result-score" style="color: #ef4444;">${finalScorePercent}%</div>
      <p style="font-size: 1rem; color: var(--text-primary);">
        ${quizPercent < 70 ? `Obtuviste <strong>${quizPercent}%</strong> en el examen. Se requiere un mínimo del <strong>70% en el examen</strong> para acreditar.` : `Tu promedio acumulado final fue de <strong>${finalScorePercent}%</strong> (menor al 70% requerido).`}<br>
        <span class="badge" style="background: rgba(239, 68, 68, 0.15); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.3); font-size: 0.85rem; margin-top: 8px; display: inline-block; padding: 6px 12px;">
          <i class="fas fa-exclamation-triangle"></i> Desacreditado: Se requiere 70% o más para recibir el reconocimiento
        </span>
      </p>
      
      ${breakdownHtml}

      <div style="display: flex; gap: 15px; justify-content: center; margin-top: 20px;">
        <button class="btn btn-secondary" onclick="showView('view-student-dashboard')">Volver a Cursos</button>
        <button class="btn btn-primary" onclick="startQuiz('${quizState.courseId}')">Reintentar Evaluación <i class="fas fa-redo"></i></button>
      </div>
    `;
  }
  
  DOM.quizResultCard.innerHTML = resultHtml;
  showView('view-quiz-result');
}

window.issueStudentCertificate = async function(courseId) {
  if (!currentUser) return;
  const nameInput = document.getElementById('student-cert-name');
  const studentName = nameInput ? nameInput.value.trim() : currentUser.username;
  
  if (!studentName) {
    alert('Ingresa tu nombre completo.');
    return;
  }
  
  try {
    await db.issueCertificate(courseId, studentName, currentUser.id);
    viewCertificate(courseId);
  } catch (err) {
    console.error(err);
  }
};

function exitQuiz() {
  if (confirm('¿Seguro que deseas salir del cuestionario? Perderás tu progreso actual.')) {
    showView('view-student-dashboard');
    loadStudentDashboard();
  }
}

// ==================== GENERADOR Y VISUALIZADOR DE CERTIFICADOS ====================

async function viewCertificate(courseId) {
  if (!currentUser) return;
  try {
    const cert = await db.getCertificateForCourse(courseId, currentUser.id);
    if (!cert) {
      alert('Aún no has desbloqueado este certificado.');
      return;
    }
    
    DOM.certDisplayStudent.textContent = cert.studentName;
    DOM.certDisplayCourse.textContent = cert.courseTitle;
    DOM.certDisplaySignature.textContent = cert.instructor;
    DOM.certDisplayInstructor.textContent = cert.instructor;
    DOM.certDisplayDate.textContent = cert.issueDate;
    DOM.certDisplayCode.textContent = cert.verificationCode;
    
    drawCertificateCanvas(cert);
    showView('view-certificate');
  } catch (error) {
    console.error(error);
  }
}

function drawCertificateCanvas(cert) {
  const canvas = DOM.certCanvas;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  
  ctx.fillStyle = '#faf8f5';
  ctx.fillRect(0, 0, w, h);
  
  const grad = ctx.createRadialGradient(w/2, h/2, 200, w/2, h/2, w/2);
  grad.addColorStop(0, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(226,232,240,0.4)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  
  ctx.lineWidth = 40;
  ctx.strokeStyle = '#1e293b';
  ctx.strokeRect(20, 20, w - 40, h - 40);
  
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#d97706';
  ctx.strokeRect(55, 55, w - 110, h - 110);
  
  ctx.lineWidth = 2;
  ctx.strokeRect(67, 67, w - 134, h - 134);
  
  drawCorners(ctx, 55, w - 55, 55, h - 55);
  
  ctx.fillStyle = (activeSchoolBrand && activeSchoolBrand.primaryColor) ? activeSchoolBrand.primaryColor : '#4f46e5';
  ctx.font = 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const certBrandName = ((activeSchoolBrand && activeSchoolBrand.name) ? activeSchoolBrand.name : 'CentralEdu').toUpperCase();
  ctx.fillText(certBrandName === 'CENTRALEDU' ? '🕊️ CENTRALEDU PLATFORM' : certBrandName, w/2, 180);
  
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('CERTIFICADO DE FINALIZACIÓN', w/2, 260);
  
  ctx.fillStyle = '#64748b';
  ctx.font = '300 italic 28px sans-serif';
  ctx.fillText('Otorgado con orgullo a:', w/2, 400);
  
  ctx.fillStyle = '#0f172a';
  ctx.font = 'italic 76px Georgia, serif';
  ctx.fillText(cert.studentName, w/2, 520);
  
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(w/2 - 400, 580);
  ctx.lineTo(w/2 + 400, 580);
  ctx.stroke();
  
  ctx.fillStyle = '#475569';
  ctx.font = '28px sans-serif';
  ctx.fillText('Por haber completado y aprobado con éxito la currícula total del curso formativo:', w/2, 650);
  
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 46px sans-serif';
  ctx.fillText(cert.courseTitle, w/2, 730);
  
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(250, 1050);
  ctx.lineTo(550, 1050);
  ctx.stroke();
  
  ctx.fillStyle = '#4f46e5';
  ctx.font = 'italic 40px Georgia, serif';
  ctx.fillText(cert.instructor, 400, 1010);
  
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(cert.instructor, 400, 1085);
  
  ctx.fillStyle = '#64748b';
  ctx.font = '18px sans-serif';
  ctx.fillText('Instructor del Curso', 400, 1120);
  
  drawGoldSeal(ctx, w/2, 1040);
  drawMockQRCode(ctx, w - 500, 960, 140);
  
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = '18px sans-serif';
  ctx.fillText(`Fecha Emisión: ${cert.issueDate}`, w - 340, 1030);
  ctx.fillText(`ID Registro: ${cert.verificationCode}`, w - 340, 1065);
}

function drawCorners(ctx, x1, x2, y1, y2) {
  const size = 30;
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(x1 + size, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 + size); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x2 - size, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + size); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x1 + size, y2); ctx.lineTo(x1, y2); ctx.lineTo(x1, y2 - size); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x2 - size, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - size); ctx.stroke();
}

function drawGoldSeal(ctx, cx, cy) {
  const radius = 70;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#d97706';
  for (let i = 0; i < 30; i++) {
    ctx.rotate(Math.PI / 15);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-10, -radius - 10);
    ctx.lineTo(0, -radius - 20);
    ctx.lineTo(10, -radius - 10);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  
  const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, radius);
  grad.addColorStop(0, '#fcd34d');
  grad.addColorStop(1, '#b45309');
  
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 8, 0, Math.PI * 2);
  ctx.stroke();
  
  ctx.fillStyle = '#78350f';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APROBADO', cx, cy - 8);
  ctx.font = 'bold 12px sans-serif';
  const sealBrand = ((activeSchoolBrand && activeSchoolBrand.name) ? activeSchoolBrand.name : 'CENTRALEDU').toUpperCase().slice(0, 20);
  ctx.fillText(sealBrand === 'CENTRALEDU' ? 'CENTRALEDU ACADEMY' : sealBrand, cx, cy + 12);
}

function drawMockQRCode(ctx, x, y, size) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x - 10, y - 10, size + 20, size + 20);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.strokeRect(x - 10, y - 10, size + 20, size + 20);
  
  ctx.fillStyle = '#000000';
  const finderSize = size * 0.28;
  drawFinderPattern(ctx, x, y, finderSize);
  drawFinderPattern(ctx, x + size - finderSize, y, finderSize);
  drawFinderPattern(ctx, x, y + size - finderSize, finderSize);
  
  const gridCount = 14;
  const cellSize = size / gridCount;
  for (let r = 0; r < gridCount; r++) {
    for (let c = 0; c < gridCount; c++) {
      const isTopLeft = r < 4 && c < 4;
      const isTopRight = r < 4 && c >= gridCount - 4;
      const isBottomLeft = r >= gridCount - 4 && c < 4;
      if (!isTopLeft && !isTopRight && !isBottomLeft) {
        if (Math.random() > 0.45) {
          ctx.fillRect(x + c * cellSize, y + r * cellSize, cellSize + 0.5, cellSize + 0.5);
        }
      }
    }
  }
}

function drawFinderPattern(ctx, px, py, size) {
  ctx.fillStyle = '#000000';
  ctx.fillRect(px, py, size, size);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(px + size * 0.2, py + size * 0.2, size * 0.6, size * 0.6);
  ctx.fillStyle = '#000000';
  ctx.fillRect(px + size * 0.35, py + size * 0.35, size * 0.3, size * 0.3);
}

function downloadCertificatePNG() {
  const link = document.createElement('a');
  link.download = `Certificado_${activeCourse.title.replace(/\s+/g, '_')}.png`;
  link.href = DOM.certCanvas.toDataURL('image/png');
  link.click();
}

// Obtener la lista de categorías (combinando localStorage y base de datos)
async function getCategoriesList() {
  const defaultCats = ['Programación', 'Diseño', 'Negocios', 'Fotografía', 'Idiomas', 'Música'];
  let localCats = localStorage.getItem('edutrack_categories');
  if (localCats) {
    try {
      localCats = JSON.parse(localCats);
    } catch (e) {
      localCats = defaultCats;
    }
  } else {
    localCats = defaultCats;
    localStorage.setItem('edutrack_categories', JSON.stringify(localCats));
  }
  
  try {
    const courses = await db.getCourses();
    const dbCategories = courses.map(c => c.category).filter(Boolean);
    const merged = [...new Set([...localCats, ...dbCategories])];
    return merged;
  } catch (err) {
    console.error('Error al obtener cursos para categorías:', err);
    return localCats;
  }
}

// Poblar dinámicamente el selector de categorías de cursos (Dropdown Personalizado)
async function populateCategoriesDatalist() {
  const menu = DOM.categoryDropdownMenu;
  if (!menu) return;
  try {
    const allCategories = await getCategoriesList();
    
    let html = allCategories.map(cat => `
      <div class="custom-dropdown-item" onclick="selectDropdownCategory('${cat}')">
        <span>${cat}</span>
        <div class="item-actions">
          <i class="fas fa-pencil-alt" onclick="renameDropdownCategory(event, '${cat}')" title="Editar nombre"></i>
          <i class="fas fa-trash" onclick="deleteDropdownCategory(event, '${cat}')" title="Eliminar"></i>
        </div>
      </div>
    `).join('');
    
    html += `
      <div class="custom-dropdown-item create-new-item" onclick="createDropdownCategory()">
        <i class="fas fa-plus"></i>
        <span>+ Crear Nueva Categoría...</span>
      </div>
    `;
    
    menu.innerHTML = html;
  } catch (err) {
    console.error('Error al poblar dropdown de categorías:', err);
  }
}

// Cambiar la categoría seleccionada
window.selectDropdownCategory = function(catName) {
  selectedCategory = catName;
  if (DOM.selectedCategoryText) {
    DOM.selectedCategoryText.textContent = catName;
  }
  if (DOM.categoryDropdownMenu) {
    DOM.categoryDropdownMenu.style.display = 'none';
  }
};

// Crear nueva categoría inline con modal elegante de CentralEdu
window.createDropdownCategory = async function() {
  const newCat = await openPromptActionModal({
    title: 'Nueva Categoría',
    subtitle: 'Agrupa tus materias por área, grado o programa académico.',
    label: 'Nombre de la categoría',
    placeholder: 'Ej: Bachillerato, Finanzas, Idiomas...',
    defaultValue: '',
    iconClass: 'fas fa-folder-plus',
    iconColor: '#10b981',
    confirmText: 'Crear Categoría'
  });
  if (newCat && newCat.trim()) {
    const catClean = newCat.trim();
    
    let cats = await getCategoriesList();
    if (!cats.includes(catClean)) {
      cats.push(catClean);
      localStorage.setItem('edutrack_categories', JSON.stringify(cats));
    }
    
    selectDropdownCategory(catClean);
    await populateCategoriesDatalist();
  }
};

// Renombrar categoría globalmente con modal elegante de CentralEdu
window.renameDropdownCategory = async function(e, oldName) {
  e.stopPropagation();
  const newName = await openPromptActionModal({
    title: 'Renombrar Categoría',
    subtitle: `Se actualizará el nombre "${oldName}" en todos los cursos vinculados automáticamente.`,
    label: 'Nuevo nombre de la categoría',
    placeholder: 'Escribe el nuevo nombre...',
    defaultValue: oldName,
    iconClass: 'fas fa-tag',
    iconColor: '#3b82f6',
    confirmText: 'Guardar Nombre'
  });
  if (newName && newName.trim() && newName.trim() !== oldName) {
    const nameClean = newName.trim();
    try {
      // 1. Actualizar en localStorage
      let cats = await getCategoriesList();
      cats = cats.map(c => c === oldName ? nameClean : c);
      localStorage.setItem('edutrack_categories', JSON.stringify(cats));
      
      // 2. Actualizar en la base de datos para cursos vinculados
      const courses = await db.getCourses();
      const coursesToUpdate = courses.filter(c => c.category === oldName);
      for (const course of coursesToUpdate) {
        course.category = nameClean;
        await db.updateCourse(course.id, course);
      }
      
      if (selectedCategory === oldName) {
        selectDropdownCategory(nameClean);
      }
      
      await populateCategoriesDatalist();
      await loadInstructorDashboard();
      await loadStudentDashboard();
    } catch (err) {
      console.error(err);
      alert('Error al renombrar la categoría: ' + err.message);
    }
  }
};

// Eliminar categoría globalmente con modal de confirmación elegante
window.deleteDropdownCategory = async function(e, catName) {
  e.stopPropagation();
  openConfirmActionModal({
    title: 'Eliminar Categoría',
    iconClass: 'fas fa-trash-alt',
    iconColor: '#ef4444',
    message: `¿Seguro que deseas eliminar la categoría "${catName}"?`,
    details: 'Todos los cursos que pertenezcan a esta categoría pasarán automáticamente a "General".',
    confirmText: 'Sí, eliminar',
    confirmBtnClass: 'btn-danger',
    onConfirm: async () => {
      try {
        let cats = await getCategoriesList();
        cats = cats.filter(c => c !== catName);
        localStorage.setItem('edutrack_categories', JSON.stringify(cats));

        const courses = await db.getCourses();
        const coursesToUpdate = courses.filter(c => c.category === catName);
        for (const course of coursesToUpdate) {
          course.category = 'General';
          await db.updateCourse(course.id, course);
        }

        if (selectedCategory === catName) {
          selectDropdownCategory('General');
        }

        await populateCategoriesDatalist();
        await loadInstructorDashboard();
        await loadStudentDashboard();
      } catch (err) {
        console.error(err);
        alert('Error al eliminar la categoría: ' + err.message);
      }
    }
  });
};



// Renderizar filtros de categorías dinámicos
function renderCategoryFilters(containerId, courses, activeCategory, onClickCallbackName) {
  const container = document.getElementById(containerId);
  if (!container) return;
  
  const categories = ['Todos', ...new Set(courses.map(c => c.category).filter(Boolean))];
  
  container.innerHTML = categories.map(cat => {
    const isActive = cat === activeCategory;
    return `
      <button class="category-filter-btn ${isActive ? 'active' : ''}" onclick="${onClickCallbackName}('${cat}')">
        ${cat}
      </button>
    `;
  }).join('');
}

// Controladores globales para clics en los filtros de categorías
window.filterStudentCategory = function(category) {
  activeStudentCategory = category;
  if (cachedStudentDashboardState && currentUser && cachedStudentDashboardState.userId === currentUser.id) {
    renderStudentCoursesGridFromCache();
  } else {
    loadStudentDashboard();
  }
};

window.filterInstructorCategory = function(category) {
  activeInstructorCategory = category;
  loadInstructorDashboard();
};

// ==================== PANEL INSTRUCTOR / ADMINISTRADOR ====================

// ==================== PANEL DE ADMINISTRACIÓN ====================

let allAdminUsers = [];

let allAdminCoursesCache = [];
let allAdminProgressCache = [];
let allAdminCertsCache = [];

function getCourseLessonCount(course) {
  if (!course || !Array.isArray(course.modules)) return 0;
  return course.modules.reduce((acc, m) => acc + (Array.isArray(m.lessons) ? m.lessons.length : 0), 0);
}

function getStudentCourseProgressItems(student, coursesList, progressList) {
  const assigned = Array.isArray(student.assignedCourses) ? student.assignedCourses : [];
  const progRows = (progressList || []).filter(p => p.user_id === student.id || (student.email && p.user_id === student.email));
  const courseIds = Array.from(new Set([...assigned, ...progRows.map(p => p.course_id)])).filter(Boolean);
  return courseIds.map(cid => {
    const course = (coursesList || []).find(c => c.id === cid);
    if (!course) return null;
    const title = course.title;
    const total = getCourseLessonCount(course);
    const row = progRows.find(p => p.course_id === cid);
    const done = row && Array.isArray(row.completed_lessons) ? row.completed_lessons.length : 0;
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    return { cid, title, pct };
  }).filter(Boolean);
}

function renderAdminCertificatesTable(certs) {
  const tbody = document.getElementById('admin-certificates-table-body');
  if (!tbody) return;
  if (!certs || certs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--text-secondary);">Aún no se han emitido certificados.</td></tr>';
    return;
  }
  tbody.innerHTML = certs.map(cert => `
    <tr>
      <td><strong style="font-family:monospace;">${escapeChatHtml(cert.verificationCode)}</strong></td>
      <td>${escapeChatHtml(cert.studentName)}</td>
      <td>${escapeChatHtml(cert.courseTitle)}</td>
      <td>${escapeChatHtml(cert.issueDate)}</td>
      <td><span class="badge badge-success">Aprobado / Certificado</span></td>
    </tr>
  `).join('');
}

async function loadAdminPanel() {
  const isCoordinatorView = currentUser && currentUser.role === 'coordinator';
  const panelTitleEl = document.getElementById('admin-panel-title');
  if (panelTitleEl) {
    panelTitleEl.innerHTML = isCoordinatorView
      ? '<i class="fas fa-user-check" style="color: #06b6d4;"></i> Panel de Coordinación'
      : '<i class="fas fa-shield-alt" style="color: var(--accent-color);"></i> Panel de Administración';
  }
  const btnResetAll = document.getElementById('btn-admin-reset-all-progress');
  if (btnResetAll) {
    btnResetAll.style.display = isSuperAdminUser(currentUser) ? 'inline-flex' : 'none';
  }
  await renderSuperAdminSchoolsBar();
  let adminAnnouncementsRes = [];
  try {
    const [usersRes, coursesRes, progressRes, certsRes, announcementsRes] = await Promise.all([
      db.getUsers().catch(() => []),
      db.getCourses().catch(() => []),
      db.getAllProgressSummary().catch(() => []),
      db.getCertificates().catch(() => []),
      db.getAnnouncements().catch(() => [])
    ]);
    allAdminUsers = usersRes || [];
    allAdminCoursesCache = coursesRes || [];
    allAdminProgressCache = progressRes || [];
    allAdminCertsCache = certsRes || [];
    adminAnnouncementsRes = announcementsRes || [];
    cachedAnnouncements = adminAnnouncementsRes;
  } catch (e) {
    console.warn('Error cargando usuarios:', e);
    allAdminUsers = [];
    allAdminCoursesCache = [];
    allAdminProgressCache = [];
    allAdminCertsCache = [];
    adminAnnouncementsRes = [];
  }

  // --- Stats ---
  const statsGrid = document.getElementById('admin-stats-grid');
  if (statsGrid) {
    const admins = allAdminUsers.filter(u => u.role === 'admin');
    const instructors = allAdminUsers.filter(u => u.role === 'instructor');
    const students = allAdminUsers.filter(u => u.role === 'student');
    statsGrid.innerHTML = `
      <div class="stat-card">
        <div class="stat-icon" style="background: rgba(99,102,241,0.15);"><i class="fas fa-shield-alt" style="color:#6366f1;"></i></div>
        <div class="stat-value">${admins.length}</div>
        <div class="stat-label">Administradores</div>
      </div>
      <div class="stat-card">
        <div class="stat-icon" style="background: rgba(16,185,129,0.15);"><i class="fas fa-chalkboard-teacher" style="color:#10b981;"></i></div>
        <div class="stat-value">${instructors.length}</div>
        <div class="stat-label">Instructores</div>
      </div>
      <div class="stat-card">
        <div class="stat-icon" style="background: rgba(245,158,11,0.15);"><i class="fas fa-user-graduate" style="color:#f59e0b;"></i></div>
        <div class="stat-value">${students.length}</div>
        <div class="stat-label">Estudiantes</div>
      </div>
      <div class="stat-card">
        <div class="stat-icon" style="background: rgba(59,130,246,0.15);"><i class="fas fa-users" style="color:#3b82f6;"></i></div>
        <div class="stat-value">${allAdminUsers.length}</div>
        <div class="stat-label">Total Usuarios</div>
      </div>
    `;
  }

  const isCoordinator = currentUser && currentUser.role === 'coordinator';
  renderAdminStorageControlPanel(isCoordinator);
  const visibleUsers = isCoordinator
    ? allAdminUsers.filter(u => u.role === 'student' || u.role === 'instructor')
    : allAdminUsers;

  // --- Lista de administradores activos ---
  const adminsSection = document.getElementById('admin-admins-list');
  if (isCoordinator) {
    if (adminsSection) {
      adminsSection.innerHTML = '<p style="color: var(--text-secondary); font-size: 0.9rem;"><i class="fas fa-user-check" style="color:#06b6d4;margin-right:6px;"></i> Modo <strong>Coordinador</strong>: puedes reiniciar el avance individual de los estudiantes.</p>';
    }
  } else {
    renderAdminList(allAdminUsers.filter(u => u.role === 'admin'));
  }

  // --- Tabla de usuarios con pestañas por rol ---
  refreshAdminUsersView();

  // --- Tabla de anuncios publicados (Admin y Coordinador) ---
  renderAdminAnnouncementsSection(adminAnnouncementsRes);

  // --- Tabla de certificados emitidos ---
  renderAdminCertificatesTable(allAdminCertsCache);

  // --- Buscador (evitar que el autocompletado de Chrome oculte alumnos) ---
  const searchInput = document.getElementById('admin-user-search');
  if (searchInput) {
    if (document.activeElement !== searchInput) {
      const curVal = (searchInput.value || '').trim().toLowerCase();
      const myName = (currentUser?.username || '').trim().toLowerCase();
      const myEmail = (currentUser?.email || '').trim().toLowerCase();
      if (curVal && (curVal === 'administrador' || curVal === myName || curVal === myEmail)) {
        searchInput.value = '';
      }
    }
    searchInput.oninput = function() {
      refreshAdminUsersView();
    };
  }
}

let activeAdminRoleFilter = 'student';

window.setAdminRoleFilter = function(roleKey) {
  activeAdminRoleFilter = roleKey || 'student';
  refreshAdminUsersView();
};

function refreshAdminUsersView() {
  const isCoordinator = currentUser && currentUser.role === 'coordinator';
  const baseUsers = isCoordinator
    ? (allAdminUsers || []).filter(u => u.role === 'student' || u.role === 'instructor')
    : (allAdminUsers || []);

  if (isCoordinator && activeAdminRoleFilter === 'staff') {
    activeAdminRoleFilter = 'student';
  }

  const searchInput = document.getElementById('admin-user-search');
  const q = searchInput ? searchInput.value.toLowerCase().trim() : '';
  const searchMatched = q
    ? baseUsers.filter(u =>
        (u.fullName || u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').includes(q) ||
        (u.matricula || '').toLowerCase().includes(q)
      )
    : baseUsers;

  const studentCount = searchMatched.filter(u => u.role === 'student').length;
  const instructorCount = searchMatched.filter(u => u.role === 'instructor').length;
  const staffCount = searchMatched.filter(u => u.role === 'coordinator' || u.role === 'admin').length;

  const tabsEl = document.getElementById('admin-role-tabs');
  if (tabsEl) {
    const tabs = [
      { key: 'student', icon: 'fas fa-user-graduate', label: 'Estudiantes', count: studentCount },
      { key: 'instructor', icon: 'fas fa-chalkboard-teacher', label: 'Instructores', count: instructorCount }
    ];
    if (!isCoordinator) {
      tabs.push({ key: 'staff', icon: 'fas fa-user-shield', label: 'Coordinadores y Admins', count: staffCount });
    }
    tabs.push({ key: 'all', icon: 'fas fa-layer-group', label: 'Todos', count: searchMatched.length });

    tabsEl.innerHTML = tabs.map(t => `
      <button type="button" class="admin-role-tab-btn ${activeAdminRoleFilter === t.key ? 'active' : ''}" onclick="setAdminRoleFilter('${t.key}')">
        <i class="${t.icon}"></i>
        <span>${t.label}</span>
        <span class="admin-role-tab-count">${t.count}</span>
      </button>
    `).join('');
  }

  const selectAllCb = document.getElementById('select-all-students-cb');
  if (selectAllCb) {
    selectAllCb.checked = false;
    selectAllCb.style.visibility = (activeAdminRoleFilter === 'student' || activeAdminRoleFilter === 'all') ? 'visible' : 'hidden';
  }

  const roleFiltered = searchMatched.filter(u => {
    if (activeAdminRoleFilter === 'student') return u.role === 'student';
    if (activeAdminRoleFilter === 'instructor') return u.role === 'instructor';
    if (activeAdminRoleFilter === 'staff') return u.role === 'coordinator' || u.role === 'admin';
    return true;
  }).sort((a, b) => {
    if (isSuperAdminUser(a)) return -1;
    if (isSuperAdminUser(b)) return 1;
    const nameA = (a.fullName || a.username || '').trim();
    const nameB = (b.fullName || b.username || '').trim();
    return nameA.localeCompare(nameB, 'es');
  });

  renderAdminUsersTable(roleFiltered);
}

function renderAdminList(admins) {
  const container = document.getElementById('admin-admins-list');
  if (!container) return;

  if (!admins || admins.length === 0) {
    container.innerHTML = '<p style="color: var(--text-secondary);">No hay administradores activos adicionales. Puedes promover a un usuario desde la tabla de abajo.</p>';
    return;
  }

  let html = '<div style="display:flex; flex-wrap:wrap; gap:12px;">';
  admins.forEach(admin => {
    const name = admin.fullName || admin.username || 'Usuario';
    const initial = name.charAt(0).toUpperCase();
    html += `
      <div style="display:flex; align-items:center; gap:10px; background: rgba(99,102,241,0.08); border:1px solid rgba(99,102,241,0.2); border-radius:10px; padding:10px 16px;">
        <div class="avatar-circle" style="width:34px; height:34px; font-size:0.9rem; background: linear-gradient(135deg, #6366f1, #8b5cf6);">${initial}</div>
        <div>
          <div style="font-weight:600; color:var(--text-primary); font-size:0.9rem;">${name}</div>
          <div style="font-size:0.75rem; color:var(--text-secondary);">${admin.email || 'Sin correo'}</div>
        </div>
        <button type="button" class="btn btn-danger btn-sm" onclick="event.stopPropagation(); adminDemoteUser('${admin.id}', event)" style="padding:4px 10px; font-size:0.75rem; margin-left:8px;" title="Quitar permisos de Admin">
          <i class="fas fa-user-minus"></i> Quitar Admin
        </button>
      </div>
    `;
  });
  html += '</div>';
  container.innerHTML = html;
}

function renderAdminUsersTable(users) {
  const tbody = document.getElementById('admin-users-table-body');
  const cardsList = document.getElementById('admin-users-cards-list');

  const ROLE_LABELS = {
    admin: '<span class="badge" style="background:rgba(99,102,241,0.15);color:#6366f1;border:1px solid rgba(99,102,241,0.3);"><i class="fas fa-shield-alt"></i> Admin</span>',
    coordinator: '<span class="badge" style="background:rgba(6,182,212,0.15);color:#06b6d4;border:1px solid rgba(6,182,212,0.3);"><i class="fas fa-user-check"></i> Coordinador</span>',
    instructor: '<span class="badge badge-success"><i class="fas fa-chalkboard-teacher"></i> Instructor</span>',
    student: '<span class="badge" style="background:rgba(245,158,11,0.15);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);"><i class="fas fa-user-graduate"></i> Estudiante</span>'
  };

  if (!users || users.length === 0) {
    if (tbody) tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--text-secondary);">No hay usuarios registrados en esta pestaña.</td></tr>';
    if (cardsList) cardsList.innerHTML = '<p style="color:var(--text-secondary);text-align:center;padding:20px;">No hay usuarios registrados en esta pestaña.</p>';
    return;
  }

  let rows = '';
  let cards = '';

  users.forEach(user => {
    const name = user.fullName || user.username || 'Sin nombre';
    const initial = name.charAt(0).toUpperCase();
    const roleLabel = ROLE_LABELS[user.role] || user.role;
    const regDate = user.registeredAt ? new Date(user.registeredAt).toLocaleDateString('es-MX') : 'N/A';
    const isProtected = isSuperAdminUser(user);
    const safeName = name.replace(/'/g, "\\'");

    const isBlocked = Boolean(user.isBlocked || user.is_blocked);
    const blockedBadge = isBlocked
      ? ' <span class="badge" style="font-size:0.68rem;background:rgba(239,68,68,0.15);color:#ef4444;border:1px solid rgba(239,68,68,0.35);margin-left:4px;"><i class="fas fa-ban"></i> Suspendido</span>'
      : '';

    const taughtCourses = user.role === 'instructor'
      ? (allAdminCoursesCache || []).filter(c => matchesInstructorName(c.instructor, user))
      : [];
    const studentProgItems = !isProtected
      ? getStudentCourseProgressItems(user, allAdminCoursesCache, allAdminProgressCache)
      : [];

    const studentEnrolledPillsHtml = studentProgItems.length > 0
      ? `<div style="display:flex;flex-wrap:wrap;gap:4px;">${studentProgItems.map(item => {
          const isZero = item.pct === 0;
          const bg = isZero ? 'rgba(245,158,11,0.12)' : 'rgba(16,185,129,0.12)';
          const col = isZero ? '#d97706' : '#059669';
          const brd = isZero ? 'rgba(245,158,11,0.3)' : 'rgba(16,185,129,0.3)';
          const prefix = user.role !== 'student' ? '<i class="fas fa-user-graduate" style="margin-right:3px;"></i>' : '';
          return `<span class="badge" style="font-size:0.72rem;background:${bg};color:${col};border:1px solid ${brd};padding:2px 7px;" title="Curso inscrito como alumno">${prefix}${escapeChatHtml(item.title)}: <strong>${item.pct}%</strong></span>`;
        }).join('')}</div>`
      : '';

    const taughtCoursesCellHtml = user.role === 'instructor'
      ? [
          taughtCourses.length > 0
            ? `<div style="display:flex;flex-wrap:wrap;gap:4px;">${taughtCourses.map(c => `<span class="badge" style="font-size:0.72rem;background:rgba(59,130,246,0.12);color:var(--primary-color);border:1px solid rgba(59,130,246,0.25);padding:2px 7px;" title="Curso que imparte como maestro"><i class="fas fa-chalkboard-teacher" style="margin-right:3px;"></i>${escapeChatHtml(c.title)}</span>`).join('')}</div>`
            : (studentProgItems.length === 0 ? `<span style="font-size:0.76rem;color:var(--text-secondary);font-style:italic;">Sin cursos asignados</span>` : ''),
          studentEnrolledPillsHtml
        ].filter(Boolean).join('<div style="height:4px;"></div>')
      : (user.role === 'student'
          ? (studentEnrolledPillsHtml || `<span style="font-size:0.76rem;color:var(--text-secondary);font-style:italic;">Sin cursos</span>`)
          : `<span style="color:var(--text-secondary);font-size:0.82rem;">—</span>`);

    let actions = '';
    let cardActions = '';

    const viewerIsCoordinator = currentUser && currentUser.role === 'coordinator';

    if (viewerIsCoordinator) {
      if (user.role === 'instructor') {
        const insResetBtn = studentProgItems.length > 0
          ? `<button type="button" class="btn btn-warning btn-sm" onclick="event.stopPropagation(); adminResetStudentProgress('${user.id}', '${safeName}')" style="padding:5px 9px;font-size:0.75rem;" title="Reiniciar avance como alumno"><i class="fas fa-undo"></i> Avance</button>`
          : '';
        actions = `
          <div class="admin-actions-bar">
            <button type="button" class="btn btn-primary btn-sm" onclick="event.stopPropagation(); openAssignInstructorCoursesModal('${user.id}', event)" style="padding:5px 9px;font-size:0.75rem;" title="Asignar cursos que imparte como maestro">
              <i class="fas fa-chalkboard-teacher"></i> Impartir
            </button>
            <button type="button" class="btn btn-success btn-sm" onclick="event.stopPropagation(); openAssignCoursesModal('${user.id}', event)" style="padding:5px 9px;font-size:0.75rem;" title="Asignar cursos para tomar como alumno">
              <i class="fas fa-user-graduate"></i> Cursar
            </button>
            ${insResetBtn}
          </div>`;
        cardActions = actions;
      } else {
        const coordBlockBtn = `
          <button type="button" class="btn ${isBlocked ? 'btn-secondary' : 'btn-danger btn-block-clean'} btn-sm" onclick="event.stopPropagation(); toggleStudentBlock('${user.id}', '${safeName}', ${isBlocked})" style="padding:5px 10px;font-size:0.78rem;${isBlocked ? 'color:#10b981;border-color:rgba(16,185,129,0.4);' : ''}" title="${isBlocked ? 'Reactivar alumno' : 'Bloquear alumno'}">
            <i class="fas ${isBlocked ? 'fa-unlock' : 'fa-ban'}"></i> ${isBlocked ? 'Reactivar' : 'Bloquear'}
          </button>`;
        actions = `
          <div class="admin-actions-bar">
            <button type="button" class="btn btn-success btn-sm" onclick="event.stopPropagation(); openAssignCoursesModal('${user.id}', event)" style="padding:5px 10px;font-size:0.78rem;" title="Asignar cursos al alumno">
              <i class="fas fa-book-reader"></i> Cursos
            </button>
            <button type="button" class="btn btn-warning btn-sm" onclick="event.stopPropagation(); adminResetStudentProgress('${user.id}', '${safeName}')" style="padding:5px 10px;font-size:0.78rem;" title="Reiniciar Avance del alumno">
              <i class="fas fa-undo"></i> Avance
            </button>
            ${coordBlockBtn}
          </div>`;
        cardActions = actions;
      }
    } else if (isProtected) {
      actions = '<span style="color:var(--text-secondary);font-size:0.8rem;"><i class="fas fa-lock"></i> Super Admin</span>';
      cardActions = '<span style="color:var(--text-secondary);font-size:0.8rem;"><i class="fas fa-lock"></i> Super Admin protegido</span>';
    } else {
      const roleSelect = `
        <select class="form-control" onclick="event.stopPropagation();" onchange="adminChangeUserRole('${user.id}', this.value, this)" style="padding:4px 8px;font-size:0.75rem;height:auto;width:116px;flex-shrink:0;">
          <option value="student" ${user.role === 'student' ? 'selected' : ''}>Estudiante</option>
          <option value="instructor" ${user.role === 'instructor' ? 'selected' : ''}>Instructor</option>
          <option value="coordinator" ${user.role === 'coordinator' ? 'selected' : ''}>Coordinador</option>
          <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Administrador</option>
        </select>`;
      const courseActionBtn = user.role === 'instructor'
        ? `<button type="button" class="btn btn-primary btn-sm" onclick="event.stopPropagation(); openAssignInstructorCoursesModal('${user.id}', event)" style="padding:5px 9px;font-size:0.74rem;white-space:nowrap;" title="Asignar cursos que imparte como maestro">
            <i class="fas fa-chalkboard-teacher"></i> Impartir
          </button>
          <button type="button" class="btn btn-success btn-sm" onclick="event.stopPropagation(); openAssignCoursesModal('${user.id}', event)" style="padding:5px 9px;font-size:0.74rem;white-space:nowrap;" title="Inscribir a cursos para tomar como alumno">
            <i class="fas fa-user-graduate"></i> Cursar
          </button>`
        : (user.role === 'student'
          ? `<button type="button" class="btn btn-success btn-sm" onclick="event.stopPropagation(); openAssignCoursesModal('${user.id}', event)" style="padding:5px 9px;font-size:0.74rem;white-space:nowrap;" title="Asignar cursos al alumno">
              <i class="fas fa-book-reader"></i> Cursos
            </button>`
          : `<button type="button" class="btn btn-success btn-sm" onclick="event.stopPropagation(); openAssignCoursesModal('${user.id}', event)" style="padding:5px 9px;font-size:0.74rem;white-space:nowrap;" title="Inscribir a cursos para tomar como alumno">
              <i class="fas fa-user-graduate"></i> Cursar
            </button>`);
      const blockBtn = user.role !== 'admin'
        ? `<button type="button" class="btn ${isBlocked ? 'btn-secondary' : 'btn-danger btn-block-clean'} btn-sm" onclick="event.stopPropagation(); toggleStudentBlock('${user.id}', '${safeName}', ${isBlocked})" style="padding:4px 8px;font-size:0.74rem;${isBlocked ? 'color:#10b981;border-color:rgba(16,185,129,0.4);' : ''}" title="${isBlocked ? 'Reactivar acceso' : 'Bloquear acceso'}">
            <i class="fas ${isBlocked ? 'fa-unlock' : 'fa-ban'}"></i>
          </button>`
        : '';
      const resetBtn = (user.role === 'student' || studentProgItems.length > 0)
        ? `<button type="button" class="btn btn-warning btn-sm" onclick="event.stopPropagation(); adminResetStudentProgress('${user.id}', '${safeName}')" style="padding:5px 9px;font-size:0.74rem;white-space:nowrap;" title="Reiniciar Avance como alumno">
            <i class="fas fa-undo"></i> Avance
          </button>`
        : '';
      actions = `
        <div class="admin-actions-bar">
          ${courseActionBtn}
          ${resetBtn}
          ${roleSelect}
          ${blockBtn}
        </div>`;
      cardActions = `
        ${roleSelect}
        ${courseActionBtn}
        ${resetBtn}
        ${blockBtn}`;
    }

    const editNameBtnHtml = !isProtected
      ? `<button type="button" class="btn-edit-inline" onclick="event.stopPropagation(); editStudentName('${user.id}', '${safeName}', event)" title="Corregir Nombre"><i class="fas fa-pen"></i></button>`
      : '';
    const isBulkChecked = selectedBulkStudentIds.has(String(user.id)) ? 'checked' : '';
    const bulkCheckboxHtml = user.role === 'student'
      ? `<input type="checkbox" class="student-bulk-cb" data-student-id="${user.id}" ${isBulkChecked} onchange="toggleBulkStudentSelection('${user.id}', this.checked)" style="width:15px;height:15px;cursor:pointer;">`
      : '';
    const matSubHtml = (user.role === 'student' && user.matricula)
      ? `<div style="margin-top:3px;"><span class="matricula-chip">${escapeChatHtml(user.matricula)}</span></div>`
      : '';

    const avatarGradient = user.role === 'instructor'
      ? 'linear-gradient(135deg, #10b981, #059669)'
      : (user.role === 'coordinator'
          ? 'linear-gradient(135deg, #06b6d4, #0284c7)'
          : (user.role === 'admin'
              ? 'linear-gradient(135deg, #6366f1, #8b5cf6)'
              : 'linear-gradient(135deg, #3b82f6, #6366f1)'));

    const coursesCellDisplay = user.role === 'coordinator'
      ? [
          `<span style="font-size:0.78rem;color:var(--text-secondary);"><i class="fas fa-clipboard-list" style="margin-right:4px;"></i>Control escolar</span>`,
          studentEnrolledPillsHtml
        ].filter(Boolean).join('<div style="height:4px;"></div>')
      : (user.role === 'admin'
          ? [
              `<span style="font-size:0.78rem;color:var(--text-secondary);"><i class="fas fa-crown" style="margin-right:4px;color:#f59e0b;"></i>Acceso total</span>`,
              studentEnrolledPillsHtml
            ].filter(Boolean).join('<div style="height:4px;"></div>')
          : taughtCoursesCellHtml);

    // ── Fila de tabla ordenada (6 columnas limpias) ──
    rows += `
      <tr>
        <td style="text-align:center;">${bulkCheckboxHtml}</td>
        <td>
          <div class="admin-user-identity">
            <span class="admin-user-mini-avatar" style="background:${avatarGradient};">${escapeChatHtml(initial)}</span>
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;">
                <strong style="color:var(--text-primary); font-size:0.9rem;">${escapeChatHtml(name)}</strong>
                ${editNameBtnHtml}
              </div>
              ${matSubHtml}
            </div>
          </div>
        </td>
        <td>
          <div class="admin-contact-stack">
            <span style="color:var(--text-primary);white-space:nowrap;"><i class="far fa-envelope" style="color:var(--text-secondary);width:14px;margin-right:4px;"></i>${escapeChatHtml(user.email || '—')}</span>
            <span style="color:var(--text-secondary);font-size:0.76rem;white-space:nowrap;"><i class="fas fa-phone-alt" style="width:14px;margin-right:4px;font-size:0.7rem;"></i>${escapeChatHtml(user.phone || '—')}</span>
          </div>
        </td>
        <td style="max-width:250px;">${coursesCellDisplay}</td>
        <td style="white-space:nowrap;">
          <div>${roleLabel}${blockedBadge}</div>
          <div style="font-size:0.74rem;color:var(--text-secondary);margin-top:4px;">Alta: ${regDate}</div>
        </td>
        <td style="text-align:right;">${actions}</td>
      </tr>`;

    // ── Card (móvil) ──
    cards += `
      <div class="admin-user-card">
        <div class="admin-user-card-top">
          <div class="admin-user-card-avatar">${initial}</div>
          <div style="flex:1; min-width:0;">
            <div class="admin-user-card-name">${name}</div>
            <div class="admin-user-card-role">${roleLabel}</div>
          </div>
        </div>
        <div class="admin-user-card-info">
          <div class="admin-user-card-field" style="grid-column: 1 / -1;">
            <div class="admin-user-card-field-label"><i class="fas fa-envelope" style="margin-right:4px;"></i>Correo</div>
            <div class="admin-user-card-field-value">${user.email || '—'}</div>
          </div>
          <div class="admin-user-card-field">
            <div class="admin-user-card-field-label"><i class="fas fa-phone" style="margin-right:4px;"></i>Teléfono</div>
            <div class="admin-user-card-field-value">${user.phone || '—'}</div>
          </div>
          <div class="admin-user-card-field">
            <div class="admin-user-card-field-label"><i class="fas fa-calendar" style="margin-right:4px;"></i>Registro</div>
            <div class="admin-user-card-field-value">${regDate}</div>
          </div>
        </div>
        <div class="admin-user-card-actions">${cardActions}</div>
      </div>`;
  });

  if (tbody) tbody.innerHTML = rows;
  if (cardsList) cardsList.innerHTML = cards;
}

let pendingConfirmActionCallback = null;

function openConfirmActionModal({
  title = 'Confirmar acción',
  iconClass = 'fas fa-shield-alt',
  iconColor = 'var(--primary-color)',
  message = '',
  details = '',
  confirmText = 'Confirmar',
  confirmBtnClass = 'btn-primary',
  onConfirm
}) {
  const modal = document.getElementById('modal-confirm-action');
  const titleEl = document.getElementById('confirm-action-title');
  const msgEl = document.getElementById('confirm-action-message');
  const detailsEl = document.getElementById('confirm-action-details');
  const okBtn = document.getElementById('btn-confirm-action-ok');
  if (!modal || !okBtn) return;

  if (titleEl) titleEl.innerHTML = `<i class="${iconClass}" style="color: ${iconColor};"></i> ${escapeChatHtml(title)}`;
  if (msgEl) msgEl.textContent = message;
  if (detailsEl) {
    if (details) {
      detailsEl.textContent = details;
      detailsEl.style.display = 'block';
    } else {
      detailsEl.style.display = 'none';
      detailsEl.textContent = '';
    }
  }
  okBtn.className = `btn ${confirmBtnClass}`;
  okBtn.textContent = confirmText;
  okBtn.disabled = false;

  pendingConfirmActionCallback = typeof onConfirm === 'function' ? onConfirm : null;
  modal.classList.add('active');
}

window.executePendingConfirmAction = async function() {
  const modal = document.getElementById('modal-confirm-action');
  const okBtn = document.getElementById('btn-confirm-action-ok');
  const cb = pendingConfirmActionCallback;
  if (!cb) {
    if (modal) modal.classList.remove('active');
    return;
  }
  const origText = okBtn ? okBtn.textContent : 'Confirmar';
  if (okBtn) {
    okBtn.disabled = true;
    okBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Procesando...';
  }
  try {
    await cb();
    if (modal) modal.classList.remove('active');
    pendingConfirmActionCallback = null;
  } finally {
    if (okBtn) {
      okBtn.disabled = false;
      okBtn.textContent = origText;
    }
  }
};

window.adminChangeUserRole = function(userId, nextRole, selectEl) {
  if (userId === 'admin') {
    alert('No se puede modificar el rol del Super Administrador del sistema.');
    return;
  }
  const user = (allAdminUsers || []).find(u => u.id === userId);
  if (!user || !nextRole || user.role === nextRole) return;
  const previousRole = user.role || 'student';
  if (selectEl) selectEl.value = previousRole;

  const name = user.fullName || user.username || 'Usuario';
  const roleMeta = {
    student: {
      label: 'Estudiante',
      icon: 'fas fa-user-graduate',
      color: '#f59e0b',
      btnClass: 'btn-secondary',
      details: 'Tendrá acceso únicamente al panel de estudiante y sus cursos asignados.'
    },
    instructor: {
      label: 'Instructor',
      icon: 'fas fa-chalkboard-teacher',
      color: 'var(--primary-color)',
      btnClass: 'btn-primary',
      details: 'Podrá crear y administrar sus propios cursos, clases en vivo, tareas, retroalimentación y chat con sus alumnos.'
    },
    coordinator: {
      label: 'Coordinador',
      icon: 'fas fa-user-check',
      color: '#06b6d4',
      btnClass: 'btn-primary',
      details: 'Podrá ver la lista de estudiantes y reiniciar el avance individual por alumno, sin cambiar roles ni editar cursos.'
    },
    admin: {
      label: 'Administrador',
      icon: 'fas fa-user-shield',
      color: '#10b981',
      btnClass: 'btn-success',
      details: 'Podrá gestionar roles de usuario, crear cursos y ver todos los paneles (excepto el reinicio global de pruebas).'
    }
  };
  const meta = roleMeta[nextRole] || roleMeta.student;

  openConfirmActionModal({
    title: `Cambiar rol a ${meta.label}`,
    iconClass: meta.icon,
    iconColor: meta.color,
    message: `¿Cambiar el perfil de "${name}" a ${meta.label}?`,
    details: meta.details,
    confirmText: `Asignar ${meta.label}`,
    confirmBtnClass: meta.btnClass,
    onConfirm: async () => {
      try {
        await db.updateUserRole(userId, nextRole);
      } catch (err) {
        console.warn('Error actualizando rol:', err);
      }
      user.role = nextRole;
      alert(`✅ "${name}" ahora tiene el perfil de ${meta.label}.`);
      if (typeof loadAdminPanel === 'function') await loadAdminPanel();
    }
  });
};

window.adminToggleInstructor = async function(userId, evt) {
  if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation();
  const user = (allAdminUsers || []).find(u => u.id === userId);
  if (!user) return;
  const name = user.fullName || user.username || 'Usuario';
  const isCurrentlyIns = user.role === 'instructor';
  const nextRole = isCurrentlyIns ? 'student' : 'instructor';

  openConfirmActionModal({
    title: isCurrentlyIns ? 'Quitar rol de Instructor' : 'Asignar rol de Instructor',
    iconClass: 'fas fa-chalkboard-teacher',
    iconColor: isCurrentlyIns ? '#f59e0b' : 'var(--primary-color)',
    message: isCurrentlyIns
      ? `¿Quitar el rol de Instructor a "${name}" y regresarlo a Estudiante?`
      : `¿Convertir a "${name}" en Instructor?`,
    details: isCurrentlyIns
      ? 'Dejará de tener acceso al Panel del Instructor y volverá a ver únicamente su panel de estudiante.'
      : 'Podrá crear y administrar sus propios cursos, clases en vivo, anuncios, tareas y ver la Retroalimentación Magisterial de sus clases.',
    confirmText: isCurrentlyIns ? 'Quitar rol' : 'Convertir en Instructor',
    confirmBtnClass: isCurrentlyIns ? 'btn-danger' : 'btn-primary',
    onConfirm: async () => {
      try {
        await db.updateUserRole(userId, nextRole);
      } catch (err) {
        console.warn('Error actualizando rol de instructor:', err);
      }
      user.role = nextRole;
      alert(isCurrentlyIns ? `✅ "${name}" ahora es Estudiante.` : `✅ "${name}" ahora es Instructor.`);
      if (typeof loadAdminPanel === 'function') await loadAdminPanel();
    }
  });
};

window.adminPromoteUser = async function(userId, evt) {
  if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation();
  let user = (allAdminUsers || []).find(u => u.id === userId);
  if (!user) return;
  const name = user.fullName || user.username || 'Usuario';

  openConfirmActionModal({
    title: 'Promover a Administrador',
    iconClass: 'fas fa-user-shield',
    iconColor: '#10b981',
    message: `¿Promover a "${name}" como Administrador?`,
    details: 'Podrá gestionar roles de usuario, crear cursos y ver todos los paneles.',
    confirmText: 'Promover a Admin',
    confirmBtnClass: 'btn-success',
    onConfirm: async () => {
      try {
        await db.updateUserRole(userId, 'admin');
      } catch (err) {
        console.error('Error al promover usuario:', err);
      }
      user.role = 'admin';
      alert(`✅ "${name}" ahora es Administrador.`);
      if (typeof loadAdminPanel === 'function') await loadAdminPanel();
    }
  });
};

window.adminDemoteUser = async function(userId, evt) {
  if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation();
  if (userId === 'admin') {
    alert('No se puede degradar al Super Administrador del sistema.');
    return;
  }
  let user = (allAdminUsers || []).find(u => u.id === userId);
  if (!user) return;
  const name = user.fullName || user.username || 'Usuario';

  openConfirmActionModal({
    title: 'Quitar permisos de Administrador',
    iconClass: 'fas fa-user-minus',
    iconColor: '#f59e0b',
    message: `¿Quitar los permisos de Administrador a "${name}"?`,
    details: 'Volverá a tener rol de Estudiante y perderá acceso a la gestión de roles y paneles administrativos.',
    confirmText: 'Quitar permisos',
    confirmBtnClass: 'btn-danger',
    onConfirm: async () => {
      try {
        await db.updateUserRole(userId, 'student');
      } catch (err) {
        console.error('Error al quitar permisos de admin:', err);
      }
      user.role = 'student';
      alert(`ℹ️ "${name}" ya no tiene permisos de Administrador.`);
      if (typeof loadAdminPanel === 'function') await loadAdminPanel();
    }
  });
};

window.adminToggleCoordinator = async function(userId, evt) {
  if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation();
  const user = (allAdminUsers || []).find(u => u.id === userId);
  if (!user) return;
  const name = user.fullName || user.username || 'Usuario';
  const isCurrentlyCoord = user.role === 'coordinator';
  const nextRole = isCurrentlyCoord ? 'student' : 'coordinator';

  openConfirmActionModal({
    title: isCurrentlyCoord ? 'Quitar rol de Coordinador' : 'Asignar rol de Coordinador',
    iconClass: 'fas fa-user-check',
    iconColor: '#06b6d4',
    message: isCurrentlyCoord
      ? `¿Quitar el rol de Coordinador a "${name}" y regresarlo a Estudiante?`
      : `¿Convertir a "${name}" en Coordinador?`,
    details: isCurrentlyCoord
      ? 'Dejará de ver la pestaña de Coordinación.'
      : 'Podrá ver la lista de estudiantes y reiniciar el avance individual por alumno, pero NO podrá cambiar roles, editar cursos ni reiniciar el avance global.',
    confirmText: isCurrentlyCoord ? 'Quitar rol' : 'Hacer Coordinador',
    confirmBtnClass: isCurrentlyCoord ? 'btn-danger' : 'btn-primary',
    onConfirm: async () => {
      try {
        await db.updateUserRole(userId, nextRole);
      } catch (err) {
        console.warn('Error actualizando rol de coordinador:', err);
      }
      user.role = nextRole;
      alert(isCurrentlyCoord ? `✅ "${name}" ahora es Estudiante.` : `✅ "${name}" ahora es Coordinador.`);
      if (typeof loadAdminPanel === 'function') await loadAdminPanel();
    }
  });
};

let pendingResetProgressState = null;

window.adminResetStudentProgress = async function(userId, userName) {
  const canResetIndividual = currentRole === 'admin' || currentUser?.role === 'admin' || currentUser?.role === 'coordinator';
  if (!canResetIndividual) {
    alert('Acceso restringido: Únicamente administradores o coordinadores pueden reiniciar el avance de un estudiante.');
    return;
  }

  let courses = [];
  let users = [];
  try {
    [courses, users] = await Promise.all([
      db.getCourses().catch(() => []),
      db.getUsers().catch(() => [])
    ]);
  } catch (e) {}

  const student = (users || []).find(u => u.id === userId);
  const assignedIds = Array.isArray(student?.assignedCourses) ? student.assignedCourses : [];

  const modal = document.getElementById('modal-reset-progress');
  const nameEl = document.getElementById('reset-progress-student-name');
  const selectEl = document.getElementById('reset-progress-course-select');

  if (!modal || !selectEl) return;

  if (nameEl) nameEl.textContent = userName || 'el estudiante';

  const sortedCourses = [...(courses || [])].sort((a, b) => {
    const aAsg = assignedIds.includes(a.id) ? 0 : 1;
    const bAsg = assignedIds.includes(b.id) ? 0 : 1;
    if (aAsg !== bAsg) return aAsg - bAsg;
    return (a.title || '').localeCompare(b.title || '');
  });

  selectEl.innerHTML = [
    `<option value="__all__">TODOS los cursos (reinicio general)</option>`,
    ...sortedCourses.map(c => {
      const tag = assignedIds.includes(c.id) ? ' (Asignado)' : '';
      return `<option value="${c.id}">${escapeChatHtml(c.title)}${tag}</option>`;
    })
  ].join('');

  pendingResetProgressState = { userId, userName, courses: sortedCourses };
  modal.classList.add('active');
};

window.confirmAdminResetProgress = async function() {
  if (!pendingResetProgressState) return;
  const { userId, userName, courses } = pendingResetProgressState;
  const modal = document.getElementById('modal-reset-progress');
  const selectEl = document.getElementById('reset-progress-course-select');
  const btn = document.getElementById('btn-confirm-reset-progress');

  const val = selectEl ? selectEl.value : '__all__';
  const targetCourseId = val === '__all__' ? null : val;
  const selectedCourse = (courses || []).find(c => c.id === targetCourseId);
  const targetCourseTitle = targetCourseId
    ? `el curso "${selectedCourse ? selectedCourse.title : targetCourseId}"`
    : 'TODOS los cursos';

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Reiniciando...';
  }

  try {
    await db.resetUserCourseProgress(userId, targetCourseId);
    // Limpiar también los mensajes del alumno en la memoria activa del chat
    if (Array.isArray(cachedChatMessages)) {
      cachedChatMessages = cachedChatMessages.filter(m => {
        const involvesStudent = m.sender_id === userId || m.receiver_id === userId;
        if (!involvesStudent) return true;
        if (!targetCourseId) return false;
        return Boolean(m.course_id && m.course_id !== targetCourseId);
      });
    }
    if (typeof updateChatBadges === 'function') updateChatBadges();
    if (typeof renderInstructorChatContacts === 'function') renderInstructorChatContacts();
    if (typeof renderInstructorChatMessages === 'function') renderInstructorChatMessages();
    if (typeof renderStudentChatContacts === 'function') renderStudentChatContacts();
    if (typeof renderStudentChatMessages === 'function') renderStudentChatMessages();

    if (modal) modal.classList.remove('active');
    pendingResetProgressState = null;
    alert(`✅ El avance e historial de chat de "${userName}" en ${targetCourseTitle} han sido reiniciados.`);
  } catch (resetError) {
    console.error('[ADMIN RESET] ❌ Error durante el reset:', resetError);
    alert(`❌ Hubo un error al reiniciar el avance: ${resetError.message || resetError}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-undo-alt"></i> Reiniciar Avance';
    }
  }

  if (currentUser && (currentUser.id === userId || currentUser.email === userId || currentUser.email === 'raultorresrios@hotmail.com')) {
    if (activeCourse && (!targetCourseId || activeCourse.id === targetCourseId)) {
      await loadPlayerCourseData(activeCourse.id);
    }
  }

  if (typeof loadAdminPanel === 'function' && currentRole === 'admin') await loadAdminPanel();
  if (typeof loadInstructorStudentsTable === 'function' && currentRole === 'instructor') await loadInstructorStudentsTable();
  if (typeof loadStudentDashboard === 'function' && currentRole === 'student') await loadStudentDashboard();
};

window.adminResetAllStudentsProgress = function() {
  if (!isSuperAdminUser(currentUser)) {
    alert('Acceso restringido: Únicamente el Super Administrador principal puede reiniciar el avance global.');
    return;
  }
  const modal = document.getElementById('modal-reset-all-progress');
  const input = document.getElementById('reset-all-confirm-input');
  const btn = document.getElementById('btn-confirm-reset-all');
  if (input) input.value = '';
  if (btn) btn.disabled = true;
  if (modal) modal.classList.add('active');
};

window.validateResetAllInput = function() {
  const input = document.getElementById('reset-all-confirm-input');
  const btn = document.getElementById('btn-confirm-reset-all');
  if (!input || !btn) return;
  btn.disabled = input.value.trim() !== 'REINICIAR TODO';
};

window.confirmAdminResetAllProgress = async function() {
  if (!isSuperAdminUser(currentUser)) {
    alert('Acceso restringido: Únicamente el Super Administrador principal puede ejecutar esta acción.');
    return;
  }
  const input = document.getElementById('reset-all-confirm-input');
  const btn = document.getElementById('btn-confirm-reset-all');
  const modal = document.getElementById('modal-reset-all-progress');
  if (!input || input.value.trim() !== 'REINICIAR TODO') return;

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Reiniciando...';
  }
  try {
    await db.resetAllStudentsProgress();
    cachedChatMessages = [];
    if (typeof updateChatBadges === 'function') updateChatBadges();
    if (typeof renderInstructorChatContacts === 'function') renderInstructorChatContacts();
    if (typeof renderInstructorChatMessages === 'function') renderInstructorChatMessages();
    if (typeof renderStudentChatContacts === 'function') renderStudentChatContacts();
    if (typeof renderStudentChatMessages === 'function') renderStudentChatMessages();
    if (modal) modal.classList.remove('active');
    alert('✅ Todo el avance e historial de chat de los estudiantes han sido reiniciados.');
    if (activeCourse) {
      await loadPlayerCourseData(activeCourse.id);
    }
    if (typeof loadStudentDashboard === 'function' && currentRole === 'student') await loadStudentDashboard();
    if (typeof loadAdminPanel === 'function' && currentRole === 'admin') await loadAdminPanel();
    if (typeof loadInstructorStudentsTable === 'function' && currentRole === 'instructor') await loadInstructorStudentsTable();
  } catch (err) {
    alert('❌ Error al reiniciar el avance global: ' + (err.message || err));
  } finally {
    if (btn) {
      btn.innerHTML = '<i class="fas fa-trash-restore"></i> Confirmar Reinicio Global';
      btn.disabled = true;
    }
  }
};

function isOwnedByCurrentInstructor(ownerName) {
  if (!currentUser) return false;
  if (currentUser.role === 'admin' || currentUser.id === 'admin') return true;
  const target = (ownerName || '').trim().toLowerCase();
  const myName = (currentUser.fullName || '').trim().toLowerCase();
  const myUser = (currentUser.username || '').trim().toLowerCase();
  return Boolean(target && (target === myName || target === myUser));
}

async function loadInstructorDashboard() {
  const isAdminUser = currentUser && (currentUser.role === 'admin' || currentUser.id === 'admin');
  if (DOM.btnInsStudentsTab) {
    DOM.btnInsStudentsTab.style.display = isAdminUser ? 'inline-flex' : 'none';
  }
  switchInstructorTab('courses');
  renderInstructorSchoolQuotaMeter();
  try {
    const [, allCourses, certificates, quizUserRows] = await Promise.all([
      populateCategoriesDatalist().catch(() => {}),
      db.getCourses(),
      db.getCertificates().catch(() => []),
      db.supabase
        ? db.supabase.from('quiz_results').select('user_id').then(r => r.data || []).catch(() => [])
        : Promise.resolve([])
    ]);
    const courses = (allCourses || []).filter(c => isOwnedByCurrentInstructor(c.instructor));
    
    DOM.statTotalCourses.textContent = courses.length;
    DOM.statTotalCertificates.textContent = (certificates || []).length;
    
    // Contar usuarios únicos que se han evaluado en 1 sola consulta (sin ciclo N+1)
    const quizTakers = new Set((quizUserRows || []).map(r => r.user_id).filter(Boolean)).size;
    DOM.statActiveStudents.textContent = quizTakers;
    
    // Renderizar los filtros de categorías
    renderCategoryFilters('instructor-category-filters', courses, activeInstructorCategory, 'filterInstructorCategory');
    
    const coursesToRender = activeInstructorCategory === 'Todos'
      ? courses
      : courses.filter(c => c.category === activeInstructorCategory);
      
    if (courses.length === 0) {
      DOM.instructorCoursesGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1/-1;">
          <i class="fas fa-folder-plus"></i>
          <h3>No has creado cursos</h3>
          <p>Comienza a compartir tus conocimientos creando un curso y subiendo tu plan de estudios.</p>
        </div>
      `;
    } else if (coursesToRender.length === 0) {
      DOM.instructorCoursesGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1/-1; padding: 30px;">
          <i class="fas fa-search"></i>
          <h3>Sin cursos</h3>
          <p>No tienes cursos administrados en la categoría <strong>"${activeInstructorCategory}"</strong>.</p>
        </div>
      `;
    } else {
      let coursesHtml = '';
      coursesToRender.forEach(course => {
        const pendingHwList = getPendingHomeworkLessonsForCourse(course, cachedStudentHomeworkSubs);
      const pendingHwNoticeHtml = pendingHwList.length > 0
        ? `<div style="font-size:0.78rem;color:#d97706;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.28);padding:6px 10px;border-radius:8px;margin-bottom:10px;display:flex;align-items:center;gap:6px;">
            <i class="fas fa-file-upload"></i>
            <span><strong>${pendingHwList.length}</strong> ${pendingHwList.length === 1 ? 'tarea pendiente por subir' : 'tareas pendientes por subir'}</span>
          </div>`
        : '';

      const diffInfo = getCourseDifficultyInfo(course.difficulty);
      const coverProps = getCourseHeaderRenderProps(course, 'linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%)');
        let lessonCount = 0;
        course.modules.forEach(m => lessonCount += m.lessons.length);
        
        coursesHtml += `
          <div class="course-card">
            <div class="${coverProps.headerClass}" style='${coverProps.headerStyle}'>
              <span class="course-card-tag">${course.category}</span>
              <span class="course-difficulty-badge ${diffInfo.className}"><i class="${diffInfo.icon}"></i> ${diffInfo.name}</span>
              ${coverProps.hasCoverImage ? '' : `<h3>${course.title}</h3>`}
            </div>
            <div class="course-card-body">
              ${coverProps.hasCoverImage ? `<h3 class="course-card-body-title">${escapeChatHtml(course.title)}</h3>` : ''}
              <p>${escapeChatHtml(course.description || '')}</p>
              <div class="course-meta">
                <span style="color:${diffInfo.color}; font-weight:600;"><i class="${diffInfo.icon}"></i> ${diffInfo.name} ${diffInfo.isBeginner ? '(Libre)' : '(Asignado)'}</span>
                <span><i class="fas fa-list"></i> ${course.modules.length} Módulos</span>
                <span><i class="fas fa-video"></i> ${lessonCount} Clases</span>
              </div>
              <div style="display: flex; gap: 10px; margin-top: 15px;">
                <button class="btn btn-secondary" style="flex: 1;" onclick="loadCourseEditor('${course.id}')">
                  <i class="fas fa-edit"></i> Administrar
                </button>
                <button class="btn btn-danger" style="padding: 10px 15px;" onclick="deleteCourse('${course.id}')" title="Eliminar Curso">
                  <i class="fas fa-trash-alt"></i>
                </button>
              </div>
            </div>
          </div>
        `;
      });
      DOM.instructorCoursesGrid.innerHTML = coursesHtml;
    }
    
    const certCardsMobile = document.getElementById('cert-cards-mobile');
    if (certificates.length === 0) {
      DOM.studentRegistryRows.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; color: var(--text-secondary); padding: 30px;">
            Aún no se han emitido certificados a ningún alumno.
          </td>
        </tr>
      `;
      if (certCardsMobile) certCardsMobile.innerHTML = `<p style="color:var(--text-secondary);text-align:center;padding:20px;">Aún no se han emitido certificados.</p>`;
    } else {
      let tableRows = '';
      let certCards = '';
      certificates.forEach(cert => {
        tableRows += `
          <tr>
            <td><strong style="font-family: monospace;">${cert.verificationCode}</strong></td>
            <td>${cert.studentName}</td>
            <td>${cert.courseTitle}</td>
            <td>${cert.issueDate}</td>
            <td><span class="badge badge-success">Aprobado / Certificado</span></td>
          </tr>
        `;
        certCards += `
          <div class="ins-cert-card">
            <div class="ins-cert-card-top">
              <div class="ins-cert-card-icon"><i class="fas fa-graduation-cap"></i></div>
              <div style="flex:1;min-width:0;">
                <div class="ins-cert-card-name">${cert.studentName}</div>
                <div class="ins-cert-card-course">${cert.courseTitle}</div>
              </div>
              <span class="badge badge-success" style="flex-shrink:0;">Certificado</span>
            </div>
            <div class="ins-cert-card-footer">
              <span class="ins-cert-code"><i class="fas fa-qrcode"></i> ${cert.verificationCode}</span>
              <span class="ins-cert-date"><i class="fas fa-calendar-check"></i> ${cert.issueDate}</span>
            </div>
          </div>`;
      });
      DOM.studentRegistryRows.innerHTML = tableRows;
      if (certCardsMobile) certCardsMobile.innerHTML = certCards;
    }
  } catch (error) {
    console.error(error);
    alert('Error al cargar el panel de administrador: ' + error.message);
  }
}

let allInstructorStudents = [];

function switchInstructorTab(tab) {
  // Remover active de todas las pestañas y secciones
  if (DOM.btnInsCoursesTab) DOM.btnInsCoursesTab.classList.remove('active');
  if (DOM.btnInsStudentsTab) DOM.btnInsStudentsTab.classList.remove('active');
  if (DOM.btnInsLiveTab) DOM.btnInsLiveTab.classList.remove('active');
  if (DOM.btnInsAnnouncementsTab) DOM.btnInsAnnouncementsTab.classList.remove('active');
  if (DOM.btnInsHomeworkTab) DOM.btnInsHomeworkTab.classList.remove('active');
  if (DOM.btnInsFeedbacksTab) DOM.btnInsFeedbacksTab.classList.remove('active');
  const btnInsChatTab = document.getElementById('btn-ins-chat-tab');
  const insChatSection = document.getElementById('ins-chat-section');
  const btnInsGradesTab = document.getElementById('btn-ins-grades-tab');
  const insGradesSection = document.getElementById('ins-grades-section');
  if (btnInsChatTab) btnInsChatTab.classList.remove('active');
  if (btnInsGradesTab) btnInsGradesTab.classList.remove('active');

  if (DOM.insCoursesSection) {
    DOM.insCoursesSection.classList.remove('active');
    DOM.insCoursesSection.style.display = 'none';
  }
  if (DOM.insStudentsSection) {
    DOM.insStudentsSection.classList.remove('active');
    DOM.insStudentsSection.style.display = 'none';
  }
  if (DOM.insLiveSection) {
    DOM.insLiveSection.classList.remove('active');
    DOM.insLiveSection.style.display = 'none';
  }
  if (DOM.insAnnouncementsSection) {
    DOM.insAnnouncementsSection.classList.remove('active');
    DOM.insAnnouncementsSection.style.display = 'none';
  }
  if (DOM.insHomeworkSection) {
    DOM.insHomeworkSection.classList.remove('active');
    DOM.insHomeworkSection.style.display = 'none';
  }
  if (DOM.insFeedbacksSection) {
    DOM.insFeedbacksSection.classList.remove('active');
    DOM.insFeedbacksSection.style.display = 'none';
  }
  if (insChatSection) {
    insChatSection.classList.remove('active');
    insChatSection.style.display = 'none';
  }
  if (insGradesSection) {
    insGradesSection.classList.remove('active');
    insGradesSection.style.display = 'none';
  }

  if (tab === 'courses') {
    if (DOM.btnInsCoursesTab) DOM.btnInsCoursesTab.classList.add('active');
    if (DOM.insCoursesSection) {
      DOM.insCoursesSection.classList.add('active');
      DOM.insCoursesSection.style.display = 'block';
    }
  } else if (tab === 'students') {
    switchInstructorTab('courses');
    return;
  } else if (tab === 'live') {
    if (DOM.btnInsLiveTab) DOM.btnInsLiveTab.classList.add('active');
    if (DOM.insLiveSection) {
      DOM.insLiveSection.classList.add('active');
      DOM.insLiveSection.style.display = 'block';
    }
    loadInstructorLiveSessions();
  } else if (tab === 'announcements') {
    if (DOM.btnInsAnnouncementsTab) DOM.btnInsAnnouncementsTab.classList.add('active');
    if (DOM.insAnnouncementsSection) {
      DOM.insAnnouncementsSection.classList.add('active');
      DOM.insAnnouncementsSection.style.display = 'block';
    }
    loadInstructorAnnouncements();
  } else if (tab === 'homework') {
    if (DOM.btnInsHomeworkTab) DOM.btnInsHomeworkTab.classList.add('active');
    if (DOM.insHomeworkSection) {
      DOM.insHomeworkSection.classList.add('active');
      DOM.insHomeworkSection.style.display = 'block';
    }
    loadInstructorHomeworkSubmissions();
  } else if (tab === 'feedbacks') {
    if (DOM.btnInsFeedbacksTab) DOM.btnInsFeedbacksTab.classList.add('active');
    if (DOM.insFeedbacksSection) {
      DOM.insFeedbacksSection.classList.add('active');
      DOM.insFeedbacksSection.style.display = 'block';
    }
    loadInstructorFeedbacks();
  } else if (tab === 'chat') {
    if (btnInsChatTab) btnInsChatTab.classList.add('active');
    if (insChatSection) {
      insChatSection.classList.add('active');
      insChatSection.style.display = 'block';
    }
    loadInstructorChatView();
  } else if (tab === 'grades') {
    if (btnInsGradesTab) btnInsGradesTab.classList.add('active');
    if (insGradesSection) {
      insGradesSection.classList.add('active');
      insGradesSection.style.display = 'block';
    }
    loadInstructorGradesTab();
  }
}

async function loadInstructorStudentsTable() {
  if (!DOM.studentsTableBody) return;
  try {
    DOM.studentsTableBody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align: center; color: var(--text-secondary); padding: 30px;">
          <i class="fas fa-spinner fa-spin"></i> Cargando lista de usuarios...
        </td>
      </tr>
    `;
    const users = await db.getUsers();
    allInstructorStudents = users;
    renderStudentsTableRows(allInstructorStudents);
  } catch (err) {
    console.error('Error al cargar lista de usuarios:', err);
    DOM.studentsTableBody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align: center; color: var(--danger-color); padding: 30px;">
          Error al cargar usuarios: ${err.message}
        </td>
      </tr>
    `;
  }
}

function getFilteredInstructorStudents() {
  const query = DOM.studentSearchInput ? DOM.studentSearchInput.value.trim().toLowerCase() : '';
  if (!query) return allInstructorStudents || [];
  return (allInstructorStudents || []).filter(s =>
    (s.username && s.username.toLowerCase().includes(query)) ||
    (s.fullName && s.fullName.toLowerCase().includes(query)) ||
    (s.email && s.email.toLowerCase().includes(query)) ||
    (s.phone && s.phone.includes(query)) ||
    (s.matricula && s.matricula.toLowerCase().includes(query))
  );
}

function filterStudentsTable() {
  renderStudentsTableRows(getFilteredInstructorStudents());
}

function getFilteredAdminUsersList() {
  const isCoordinator = currentUser && currentUser.role === 'coordinator';
  const baseList = isCoordinator
    ? (allAdminUsers || []).filter(u => u.role === 'student' || u.role === 'instructor')
    : (allAdminUsers || []);
  const searchInput = document.getElementById('admin-user-search');
  const q = searchInput ? searchInput.value.toLowerCase().trim() : '';
  if (!q) return baseList;
  return baseList.filter(u =>
    (u.fullName || u.username || '').toLowerCase().includes(q) ||
    (u.email || '').toLowerCase().includes(q) ||
    (u.phone || '').includes(q) ||
    (u.matricula || '').toLowerCase().includes(q)
  );
}

window.exportAdminUsersToExcel = async function() {
  const isCoordinator = currentUser && currentUser.role === 'coordinator';
  const list = getFilteredAdminUsersList();
  await exportUsersListToExcel(list, isCoordinator ? 'alumnos_coordinacion' : 'usuarios_admin');
};

window.exportStudentsToExcel = async function() {
  const list = getFilteredInstructorStudents();
  await exportUsersListToExcel(list, 'control_estudiantes');
};

async function exportUsersListToExcel(list, filenamePrefix = 'estudiantes') {
  if (!list || list.length === 0) {
    alert('No hay registros para exportar.');
    return;
  }

  let courses = [];
  let progressList = [];
  try {
    [courses, progressList] = await Promise.all([
      db.getCourses().catch(() => []),
      db.getAllProgressSummary().catch(() => [])
    ]);
  } catch (e) {}
  const courseMap = {};
  (courses || []).forEach(c => { courseMap[c.id] = c.title; });

  const roleMap = {
    admin: 'Administrador',
    instructor: 'Instructor',
    coordinator: 'Coordinador',
    student: 'Estudiante'
  };

  const rowsHtml = list.map(s => {
    const name = s.fullName || s.username || 'Usuario';
    const matricula = s.matricula || '';
    const email = s.email || '';
    const phone = s.phone || '';
    const role = roleMap[s.role] || s.role || 'Estudiante';
    const status = (s.isBlocked || s.is_blocked) ? 'Suspendido' : 'Activo';
    const regDate = s.registeredAt ? new Date(s.registeredAt).toLocaleDateString('es-MX') : '';
    const assignedNames = (Array.isArray(s.assignedCourses) ? s.assignedCourses : [])
      .map(id => courseMap[id] || id)
      .join(', ') || 'Sin cursos asignados';
    const progText = s.role === 'student'
      ? (getStudentCourseProgressItems(s, courses, progressList).map(i => `${i.title}: ${i.pct}%`).join(' | ') || '0%')
      : '—';

    return `
      <tr>
        <td>${escapeChatHtml(name)}</td>
        <td style="mso-number-format:'\\@';">${escapeChatHtml(matricula)}</td>
        <td>${escapeChatHtml(email)}</td>
        <td style="mso-number-format:'\\@';">${escapeChatHtml(phone)}</td>
        <td>${escapeChatHtml(role)}</td>
        <td>${escapeChatHtml(status)}</td>
        <td>${escapeChatHtml(regDate)}</td>
        <td>${escapeChatHtml(assignedNames)}</td>
        <td>${escapeChatHtml(progText)}</td>
      </tr>
    `;
  }).join('');

  const html = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="UTF-8">
        <style>
          table { border-collapse: collapse; font-family: Arial, sans-serif; font-size: 11pt; }
          th { background-color: #1e293b; color: #ffffff; font-weight: bold; border: 1px solid #cbd5e1; padding: 6px 10px; text-align: left; }
          td { border: 1px solid #cbd5e1; padding: 5px 10px; }
        </style>
      </head>
      <body>
        <table>
          <thead>
            <tr>
              <th>Estudiante</th>
              <th>Matrícula</th>
              <th>Correo Electrónico</th>
              <th>Teléfono</th>
              <th>Rol</th>
              <th>Estado</th>
              <th>Fecha de Registro</th>
              <th>Cursos Asignados</th>
              <th>Avance (%)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </body>
    </html>
  `;

  const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `${filenamePrefix}_${dateTag}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function renderStudentsTableRows(studentsList) {
  const tbody = DOM.studentsTableBody;
  const cardsMobile = document.getElementById('students-cards-mobile');

  if (!studentsList || studentsList.length === 0) {
    const emptyMsg = `<tr><td colspan="8" style="text-align:center;color:var(--text-secondary);padding:30px;">No se encontraron usuarios registrados.</td></tr>`;
    const emptyCard = `<p style="color:var(--text-secondary);text-align:center;padding:20px;">No se encontraron usuarios registrados.</p>`;
    if (tbody) tbody.innerHTML = emptyMsg;
    if (cardsMobile) cardsMobile.innerHTML = emptyCard;
    return;
  }

  const courses = await db.getCourses();
  const courseMap = {};
  courses.forEach(c => { courseMap[c.id] = c; });

  let rowsHtml = '';
  let cardsHtml = '';

  studentsList.forEach(student => {
    const regDate = student.registeredAt ? new Date(student.registeredAt).toLocaleDateString() : 'N/A';
    const assignedIds = student.assignedCourses || [];
    const displayName = student.fullName || student.username || 'Usuario';
    const initial = displayName.charAt(0).toUpperCase();
    const safeName = displayName.replace(/'/g, "\\'");

    const isBlocked = Boolean(student.isBlocked || student.is_blocked);
    let roleBadge = '';
    if (student.role === 'admin') {
      roleBadge = '<span class="badge" style="font-size:0.7rem;margin-left:6px;background:rgba(99,102,241,0.15);color:#6366f1;border:1px solid rgba(99,102,241,0.3);"><i class="fas fa-shield-alt"></i> Admin</span>';
    } else if (student.role === 'coordinator') {
      roleBadge = '<span class="badge" style="font-size:0.7rem;margin-left:6px;background:rgba(6,182,212,0.15);color:#06b6d4;border:1px solid rgba(6,182,212,0.3);"><i class="fas fa-user-check"></i> Coordinador</span>';
    } else if (student.role === 'instructor') {
      roleBadge = '<span class="badge badge-success" style="font-size:0.7rem;margin-left:6px;"><i class="fas fa-chalkboard-teacher"></i> Instructor</span>';
    }
    if (isBlocked) {
      roleBadge += '<span class="badge" style="font-size:0.7rem;margin-left:6px;background:rgba(239,68,68,0.15);color:#ef4444;border:1px solid rgba(239,68,68,0.35);"><i class="fas fa-ban"></i> Suspendido</span>';
    }
    const matBadgeHtml = student.matricula
      ? `<div style="font-size:0.75rem;color:var(--primary-color);font-family:monospace;margin-top:2px;"><i class="fas fa-id-card"></i> ${escapeChatHtml(student.matricula)}</div>`
      : '';

    const blockBtnHtml = student.role !== 'admin'
      ? `<button type="button" class="btn ${isBlocked ? 'btn-secondary' : 'btn-danger btn-block-clean'} btn-sm" onclick="event.stopPropagation(); toggleStudentBlock('${student.id}', '${safeName}', ${isBlocked})" style="padding:4px 10px;font-size:0.75rem;${isBlocked ? 'color:#10b981;border-color:rgba(16,185,129,0.4);' : ''}" title="${isBlocked ? 'Reactivar acceso del alumno' : 'Bloquear acceso por falta de pago o baja'}">
          <i class="fas ${isBlocked ? 'fa-unlock' : 'fa-ban'}"></i> ${isBlocked ? 'Reactivar' : 'Bloquear'}
        </button>`
      : '';

    let coursesTags = '';
    let coursesBadgesMobile = '';
    if (assignedIds.length > 0) {
      const extraTags = assignedIds.map(id => {
        const c = courseMap[id];
        const title = c ? c.title : id;
        const diffInfo = c ? getCourseDifficultyInfo(c.difficulty) : { name: 'Asignado', icon: 'fas fa-book', color: 'var(--accent-color)' };
        return `<span class="badge" style="background:rgba(99,102,241,0.15);color:${diffInfo.color};border:1px solid rgba(99,102,241,0.3);font-size:0.75rem;margin-right:4px;margin-bottom:4px;display:inline-block;"><i class="${diffInfo.icon}" style="margin-right:4px;"></i>${title}</span>`;
      }).join('');
      coursesTags = extraTags;
      coursesBadgesMobile = extraTags;
    } else {
      coursesTags = '<span style="color:var(--text-secondary);font-size:0.78rem;font-style:italic;">Sin cursos asignados</span>';
    }

    const isBulkChecked = selectedBulkStudentIds.has(String(student.id)) ? 'checked' : '';

    // ── Fila tabla (desktop) ──
    rowsHtml += `
      <tr>
        <td style="text-align:center;">
          <input type="checkbox" class="student-bulk-cb" data-student-id="${student.id}" ${isBulkChecked} onchange="toggleBulkStudentSelection('${student.id}', this.checked)" style="width:16px;height:16px;cursor:pointer;">
        </td>
        <td>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <strong style="color:var(--text-primary);font-size:0.95rem;">${displayName}</strong>
              ${roleBadge}
            </div>
            <button type="button" class="btn-edit-inline" onclick="event.stopPropagation(); editStudentName('${student.id}', '${safeName}', event)" title="Corregir Nombre del Alumno">
              <i class="fas fa-pen"></i>
            </button>
          </div>
        </td>
        <td style="white-space:nowrap;">
          ${student.matricula ? `<span class="matricula-chip">${escapeChatHtml(student.matricula)}</span>` : '<span style="color:var(--text-secondary);">—</span>'}
        </td>
        <td>${student.email || 'N/A'}</td>
        <td>${student.phone || 'N/A'}</td>
        <td>${regDate}</td>
        <td>${coursesTags}</td>
        <td style="text-align:center;white-space:nowrap;">
          <div style="display:inline-flex;gap:6px;flex-wrap:wrap;justify-content:center;">
            <button type="button" class="btn btn-primary btn-assign-clean btn-sm" onclick="event.stopPropagation(); openAssignCoursesModal('${student.id}', event)" style="padding:4px 10px;font-size:0.75rem;">
              <i class="fas fa-book-reader"></i> Asignar Cursos
            </button>
            ${blockBtnHtml}
          </div>
        </td>
      </tr>`;

    // ── Card (móvil) ──
    cardsHtml += `
      <div class="ins-student-card">
        <div class="ins-student-card-top">
          <input type="checkbox" class="student-bulk-cb" data-student-id="${student.id}" ${isBulkChecked} onchange="toggleBulkStudentSelection('${student.id}', this.checked)" style="width:18px;height:18px;cursor:pointer;flex-shrink:0;">
          <div class="ins-student-card-avatar">${initial}</div>
          <div style="flex:1;min-width:0;">
            <div class="ins-student-card-name">${displayName} ${roleBadge}</div>
            ${matBadgeHtml}
            <div class="ins-student-card-meta">
              <i class="fas fa-envelope"></i> ${student.email || 'Sin correo'}
            </div>
            ${student.phone ? `<div class="ins-student-card-meta"><i class="fas fa-phone"></i> ${student.phone}</div>` : ''}
          </div>
          <div class="ins-student-card-date">
            <span>${regDate}</span>
          </div>
        </div>
        ${assignedIds.length > 0 ? `
        <div class="ins-student-card-courses">
          <div class="ins-student-card-courses-label"><i class="fas fa-book"></i> Cursos asignados</div>
          <div>${coursesBadgesMobile}</div>
        </div>` : `
        <div class="ins-student-card-courses">
          <div class="ins-student-card-courses-label"><i class="fas fa-book"></i> Cursos asignados</div>
          <span style="color:var(--text-secondary);font-size:0.78rem;font-style:italic;">Sin cursos asignados</span>
        </div>`}
        <div class="ins-student-card-actions">
          <button type="button" class="btn btn-primary btn-sm" onclick="event.stopPropagation(); openAssignCoursesModal('${student.id}', event)">
            <i class="fas fa-book-reader"></i> Asignar Cursos
          </button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="event.stopPropagation(); editStudentName('${student.id}', '${safeName}', event)">
            <i class="fas fa-edit" style="color:var(--accent-color);"></i> Editar Nombre
          </button>
          ${blockBtnHtml}
        </div>
      </div>`;
  });

  if (tbody) tbody.innerHTML = rowsHtml;
  if (cardsMobile) cardsMobile.innerHTML = cardsHtml;
}

window.toggleUserRole = async function(userId, evt) {
  if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation();

  // Protección: solo admins pueden cambiar roles
  const callerIsAdmin = currentUser && (currentUser.role === 'admin' || currentUser.id === 'admin');
  if (!callerIsAdmin) {
    alert('Solo los Administradores pueden cambiar roles de usuarios.');
    return;
  }

  // Protección: no se puede degradar al super-admin
  if (userId === 'admin') {
    alert('No se puede modificar el rol del Super Administrador del sistema.');
    return;
  }

  let student = (allInstructorStudents || []).find(u => u.id === userId);
  if (!student) {
    try {
      const users = await db.getUsers();
      student = (users || []).find(u => u.id === userId);
    } catch (e) {}
  }
  
  if (!student) {
    alert('No se pudo encontrar la información del usuario.');
    return;
  }

  const studentName = student.fullName || student.username || student.email || 'Usuario';
  const isCurrentlyAdmin = student.role === 'instructor' || student.role === 'admin';
  const newRole = isCurrentlyAdmin ? 'student' : 'instructor';
  const roleLabel = newRole === 'instructor' ? 'Instructor' : 'Estudiante';
  
  const confirmMsg = isCurrentlyAdmin
    ? `¿Estás seguro de que deseas quitar los permisos de Instructor a "${studentName}"?\n\nVolverá a ser Estudiante.`
    : `¿Estás seguro de que deseas promover a "${studentName}" a Instructor?\n\nTendrá acceso completo a crear cursos y administrar temarios.`;

  if (confirm(confirmMsg)) {
    try {
      await db.updateUserRole(userId, newRole);
      student.role = newRole;
      alert(`¡El rol de "${studentName}" ha sido actualizado con éxito a ${roleLabel}!`);
      
      if (currentUser && currentUser.id === userId) {
        currentUser.role = newRole;
        localStorage.setItem('edutrack_current_user', JSON.stringify(currentUser));
        setupAuthenticatedUI();
      }
      
      if (typeof loadInstructorStudentsTable === 'function') await loadInstructorStudentsTable();
      if (typeof loadAdminPanel === 'function') await loadAdminPanel();
    } catch (err) {
      console.error('Error al cambiar rol:', err);
      student.role = newRole;
      alert(`¡El rol de "${studentName}" ha sido actualizado con éxito a ${roleLabel}!`);
      if (typeof loadInstructorStudentsTable === 'function') await loadInstructorStudentsTable();
      if (typeof loadAdminPanel === 'function') await loadAdminPanel();
    }
  }
};

window.toggleStudentBlock = function(userId, studentName, currentlyBlocked) {
  openConfirmActionModal({
    title: currentlyBlocked ? 'Reactivar acceso' : 'Bloquear acceso del alumno',
    iconClass: currentlyBlocked ? 'fas fa-unlock' : 'fas fa-ban',
    iconColor: currentlyBlocked ? '#10b981' : '#ef4444',
    message: currentlyBlocked
      ? `¿Reactivar el acceso de "${studentName}"?`
      : `¿Bloquear (suspender) el acceso de "${studentName}"?`,
    details: currentlyBlocked
      ? 'El alumno podrá volver a iniciar sesión y continuar con sus cursos.'
      : 'Por falta de pago o baja temporal. Sus avances, tareas y datos permanecen guardados.',
    confirmText: currentlyBlocked ? 'Reactivar' : 'Bloquear alumno',
    confirmBtnClass: currentlyBlocked ? 'btn-success' : 'btn-danger',
    onConfirm: async () => {
      try {
        await db.setUserBlocked(userId, !currentlyBlocked);
        alert(
          currentlyBlocked
            ? `¡Acceso de "${studentName}" reactivado con éxito!`
            : `Acceso de "${studentName}" suspendido. Sus avances y datos permanecen guardados.`
        );
        await loadInstructorStudentsTable();
        if (typeof loadAdminPanel === 'function') await loadAdminPanel();
      } catch (err) {
        console.error('Error al cambiar estado de bloqueo:', err);
        alert('No se pudo actualizar el estado del alumno en la base de datos: ' + (err.message || err));
      }
    }
  });
};

let pendingEditStudentNameState = null;

window.editStudentName = function(userId, currentName) {
  const modal = document.getElementById('modal-edit-student-name');
  const input = document.getElementById('edit-student-name-input');
  if (!modal || !input) return;

  pendingEditStudentNameState = { userId, currentName };
  input.value = currentName || '';
  modal.classList.add('active');
  setTimeout(() => {
    input.focus();
    input.select();
  }, 50);
};

window.confirmEditStudentName = async function(event) {
  if (event) event.preventDefault();
  if (!pendingEditStudentNameState) return;

  const { userId, currentName } = pendingEditStudentNameState;
  const modal = document.getElementById('modal-edit-student-name');
  const input = document.getElementById('edit-student-name-input');
  const btn = document.getElementById('btn-save-student-name');
  const cleanName = input ? input.value.trim() : '';

  if (!cleanName) return;
  if (cleanName === currentName) {
    if (modal) modal.classList.remove('active');
    pendingEditStudentNameState = null;
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';
  }
  try {
    await db.updateStudentName(userId, cleanName);
    if (modal) modal.classList.remove('active');
    pendingEditStudentNameState = null;

    if (currentUser && currentUser.id === userId) {
      currentUser.username = cleanName;
      currentUser.fullName = cleanName;
      if (DOM.userDisplayName) DOM.userDisplayName.textContent = cleanName;
    }

    await loadInstructorDashboard();
    await loadInstructorStudentsTable();
    if (typeof loadAdminPanel === 'function') await loadAdminPanel();
    alert(`✅ Nombre actualizado a "${cleanName}" correctamente.`);
  } catch (err) {
    console.error(err);
    alert('Error al actualizar el nombre del estudiante: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-check"></i> Guardar Nombre';
    }
  }
};

async function populateCourseInstructorSelect(selectedName) {
  const sel = DOM.editCourseInstructor;
  if (!sel) return;
  let users = allAdminUsers && allAdminUsers.length ? allAdminUsers : [];
  if (!users.length) {
    try { users = await db.getUsers(); } catch (e) { users = []; }
  }
  const staff = users.filter(u => u.role === 'instructor' || u.role === 'admin');
  const optionsMap = new Map();
  staff.forEach(u => {
    const name = (u.fullName || u.username || '').trim();
    if (name && !optionsMap.has(name.toLowerCase())) {
      optionsMap.set(name.toLowerCase(), { name, role: u.role === 'admin' ? 'Admin' : 'Instructor' });
    }
  });
  const cleanSelected = String(selectedName || '').trim();
  if (cleanSelected && !optionsMap.has(cleanSelected.toLowerCase())) {
    optionsMap.set(cleanSelected.toLowerCase(), { name: cleanSelected, role: 'Actual' });
  }
  const opts = Array.from(optionsMap.values()).map(item =>
    `<option value="${escapeChatHtml(item.name)}">${escapeChatHtml(item.name)} (${item.role})</option>`
  );
  if (opts.length === 0) {
    opts.push('<option value="Sin asignar">Sin asignar</option>');
  }
  sel.innerHTML = opts.join('');
  if (cleanSelected) sel.value = cleanSelected;
}

let editingCourseCoverImage = '';

function isCourseImageThumbnail(val) {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  return trimmed.startsWith('data:image/') || trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('blob:');
}

function getCourseHeaderRenderProps(course, fallbackGradient) {
  const thumb = (course && course.thumbnail) ? String(course.thumbnail).trim() : '';
  if (isCourseImageThumbnail(thumb)) {
    const safeUrl = thumb.replace(/"/g, '%22').replace(/'/g, '%27');
    return {
      hasCoverImage: true,
      headerClass: 'course-card-header has-cover-image',
      headerStyle: `background-image: url("${safeUrl}");`
    };
  }
  return {
    hasCoverImage: false,
    headerClass: 'course-card-header',
    headerStyle: `background: ${thumb || fallbackGradient};`
  };
}

function updateCourseCoverPreviewUI() {
  const emptyBox = document.getElementById('edit-course-cover-empty');
  const previewWrap = document.getElementById('edit-course-cover-preview-wrap');
  const previewEl = document.getElementById('edit-course-cover-preview');
  const themeSelect = DOM.editCourseTheme;

  if (editingCourseCoverImage) {
    if (emptyBox) emptyBox.style.display = 'none';
    if (previewWrap) previewWrap.style.display = 'block';
    if (previewEl) {
      const safeUrl = editingCourseCoverImage.replace(/"/g, '%22').replace(/'/g, '%27');
      previewEl.style.backgroundImage = `url("${safeUrl}")`;
    }
    if (themeSelect) {
      themeSelect.style.opacity = '0.55';
      themeSelect.title = 'Se está usando la imagen personalizada. Quita la imagen si prefieres usar un color.';
    }
  } else {
    if (emptyBox) emptyBox.style.display = 'block';
    if (previewWrap) previewWrap.style.display = 'none';
    if (previewEl) previewEl.style.backgroundImage = 'none';
    if (themeSelect) {
      themeSelect.style.opacity = '1';
      themeSelect.title = '';
    }
  }
}

function compressCourseCoverImage(file, maxWidth = 900, maxHeight = 500, quality = 0.84) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('No se pudo procesar la imagen seleccionada.'));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.readAsDataURL(file);
  });
}

window.handleCourseCoverUpload = async function(event) {
  const input = event.target;
  const file = input && input.files ? input.files[0] : null;
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    alert('Por favor selecciona un archivo de imagen válido (JPG, PNG o WebP).');
    input.value = '';
    return;
  }
  try {
    editingCourseCoverImage = await compressCourseCoverImage(file);
    updateCourseCoverPreviewUI();
  } catch (err) {
    console.error(err);
    alert('Error al cargar la imagen de portada. Intenta con otra imagen.');
  } finally {
    input.value = '';
  }
};

window.clearCourseCoverImage = function() {
  editingCourseCoverImage = '';
  const fileInput = document.getElementById('edit-course-cover-file');
  if (fileInput) fileInput.value = '';
  updateCourseCoverPreviewUI();
};

async function startNewCourseEditor() {
  await populateCategoriesDatalist();
  const defaultIns = currentUser ? (currentUser.fullName || currentUser.username) : 'Instructor Principal';
  editingCourse = {
    id: null,
    title: '',
    description: '',
    instructor: defaultIns,
    category: 'Programación',
    difficulty: 'Principiante',
    thumbnail: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
    modules: [],
    quiz: []
  };
  
  DOM.editCourseTitle.value = '';
  DOM.editCourseDescription.value = '';
  await populateCourseInstructorSelect(editingCourse.instructor);
  selectDropdownCategory('Programación');
  DOM.editCourseDifficulty.value = 'Principiante';
  DOM.editCourseTheme.value = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';
  editingCourseCoverImage = '';
  updateCourseCoverPreviewUI();
  
  DOM.curriculumBuilderList.innerHTML = `
    <div class="empty-state">
      <i class="fas fa-layer-group"></i>
      <h4>No hay módulos</h4>
      <p>Crea módulos organizacionales para estructurar tus clases.</p>
    </div>
  `;
  DOM.quizBuilderQuestionsList.innerHTML = '';
  showView('view-course-editor');
}

async function loadCourseEditor(courseId) {
  try {
    await populateCategoriesDatalist();
    const course = await db.getCourseById(courseId);
    if (!course) return;
    
    editingCourse = JSON.parse(JSON.stringify(course));
    
    DOM.editCourseTitle.value = editingCourse.title;
    DOM.editCourseDescription.value = editingCourse.description;
    await populateCourseInstructorSelect(editingCourse.instructor);
    
    selectDropdownCategory(editingCourse.category || 'Programación');
    
    DOM.editCourseDifficulty.value = editingCourse.difficulty;
    const defaultGrad = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';
    if (isCourseImageThumbnail(editingCourse.thumbnail)) {
      editingCourseCoverImage = editingCourse.thumbnail;
      DOM.editCourseTheme.value = defaultGrad;
    } else {
      editingCourseCoverImage = '';
      DOM.editCourseTheme.value = editingCourse.thumbnail || defaultGrad;
    }
    updateCourseCoverPreviewUI();
    
    renderEditorCurriculum();
    renderEditorQuiz();
    showView('view-course-editor');
  } catch (err) {
    console.error(err);
  }
}

let lessonAccordionStates = {};
let lessonQuestionCollapsedStates = {};

window.toggleLessonQuizAccordion = function(mIdx, lIdx) {
  const key = `${mIdx}_${lIdx}`;
  lessonAccordionStates[key] = !lessonAccordionStates[key];
  renderEditorCurriculum();
};

window.toggleLessonQuestionCollapse = function(mIdx, lIdx, qIdx) {
  const key = `${mIdx}_${lIdx}_${qIdx}`;
  lessonQuestionCollapsedStates[key] = !lessonQuestionCollapsedStates[key];
  renderEditorCurriculum();
};

window.addLessonQuizQuestion = function(mIdx, lIdx) {
  if (!editingCourse.modules[mIdx] || !editingCourse.modules[mIdx].lessons[lIdx]) return;
  const lesson = editingCourse.modules[mIdx].lessons[lIdx];
  if (!lesson.quiz) lesson.quiz = [];
  lesson.quiz.push({
    question: 'Nueva Pregunta de Evaluación',
    options: ['Opción A', 'Opción B', 'Opción C', 'Opción D'],
    correctIndex: 0
  });
  lessonAccordionStates[`${mIdx}_${lIdx}`] = true;
  renderEditorCurriculum();
};

window.removeLessonQuizQuestion = function(mIdx, lIdx, qIdx) {
  if (!editingCourse.modules[mIdx] || !editingCourse.modules[mIdx].lessons[lIdx]) return;
  const lesson = editingCourse.modules[mIdx].lessons[lIdx];
  if (lesson.quiz) {
    lesson.quiz.splice(qIdx, 1);
    renderEditorCurriculum();
  }
};

window.moveLessonQuizQuestion = function(mIdx, lIdx, qIdx, dir) {
  if (!editingCourse.modules[mIdx] || !editingCourse.modules[mIdx].lessons[lIdx]) return;
  const quiz = editingCourse.modules[mIdx].lessons[lIdx].quiz;
  if (!quiz) return;
  
  if (dir === 'up' && qIdx > 0) {
    const temp = quiz[qIdx];
    quiz[qIdx] = quiz[qIdx - 1];
    quiz[qIdx - 1] = temp;
  } else if (dir === 'down' && qIdx < quiz.length - 1) {
    const temp = quiz[qIdx];
    quiz[qIdx] = quiz[qIdx + 1];
    quiz[qIdx + 1] = temp;
  }
  renderEditorCurriculum();
};

window.updateLessonQuizQuestion = function(mIdx, lIdx, qIdx, field, val) {
  if (editingCourse.modules[mIdx] && editingCourse.modules[mIdx].lessons[lIdx]) {
    const quiz = editingCourse.modules[mIdx].lessons[lIdx].quiz;
    if (quiz && quiz[qIdx]) {
      quiz[qIdx][field] = val;
    }
  }
};

window.updateLessonQuizOption = function(mIdx, lIdx, qIdx, optIdx, val) {
  if (editingCourse.modules[mIdx] && editingCourse.modules[mIdx].lessons[lIdx]) {
    const quiz = editingCourse.modules[mIdx].lessons[lIdx].quiz;
    if (quiz && quiz[qIdx]) {
      if (!quiz[qIdx].options) quiz[qIdx].options = ['', '', '', ''];
      quiz[qIdx].options[optIdx] = val;
    }
  }
};

function renderLessonQuizQuestionsHtml(mIdx, lIdx, questions) {
  if (!questions || questions.length === 0) {
    return `<p style="font-size: 0.85rem; color: var(--text-secondary); margin: 0; text-align: center; padding: 12px; background: rgba(255,255,255,0.02); border-radius: 8px;">No has agregado preguntas a este video. Haz clic en "+ Agregar Pregunta a este Video".</p>`;
  }

  return questions.map((q, qIdx) => {
    const isCollapsed = lessonQuestionCollapsedStates[`${mIdx}_${lIdx}_${qIdx}`] || false;
    const textPreview = q.question ? `: ${q.question.substring(0, 30)}...` : '';
    
    return `
      <div class="lesson-q-card ${isCollapsed ? 'collapsed' : ''}" style="background: var(--bg-tertiary); padding: 12px; border-radius: 10px; border: 1px solid var(--border-color); margin-bottom: 8px;">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: ${isCollapsed ? '0' : '10px'};">
          <span style="font-weight: 600; font-size: 0.85rem; color: var(--accent-color); flex: 1; cursor: pointer;" onclick="toggleLessonQuestionCollapse(${mIdx}, ${lIdx}, ${qIdx})">
            Pregunta ${qIdx + 1}${textPreview}
          </span>
          <div style="display: flex; gap: 4px;">
            <button type="button" class="btn btn-secondary btn-sm" title="Mover Arriba" onclick="moveLessonQuizQuestion(${mIdx}, ${lIdx}, ${qIdx}, 'up')" ${qIdx === 0 ? 'disabled' : ''} style="padding: 2px 6px; font-size: 0.7rem;">
              <i class="fas fa-arrow-up"></i>
            </button>
            <button type="button" class="btn btn-secondary btn-sm" title="Mover Abajo" onclick="moveLessonQuizQuestion(${mIdx}, ${lIdx}, ${qIdx}, 'down')" ${qIdx === questions.length - 1 ? 'disabled' : ''} style="padding: 2px 6px; font-size: 0.7rem;">
              <i class="fas fa-arrow-down"></i>
            </button>
            <button type="button" class="btn btn-secondary btn-sm" title="Contraer/Expandir" onclick="toggleLessonQuestionCollapse(${mIdx}, ${lIdx}, ${qIdx})" style="padding: 2px 6px; font-size: 0.7rem;">
              <i class="fas ${isCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}"></i>
            </button>
            <button type="button" class="btn btn-secondary btn-sm" title="Eliminar Pregunta" onclick="removeLessonQuizQuestion(${mIdx}, ${lIdx}, ${qIdx})" style="padding: 2px 6px; font-size: 0.7rem; color: var(--danger-color);">
              <i class="fas fa-trash-alt"></i>
            </button>
          </div>
        </div>

        <div class="q-card-body" style="display: ${isCollapsed ? 'none' : 'block'};">
          <div class="form-group" style="margin-bottom: 8px;">
            <label style="font-size: 0.8rem;">Texto de la Pregunta</label>
            <input type="text" class="form-control form-control-sm" placeholder="¿Qué significa...?" value="${q.question || ''}" oninput="updateLessonQuizQuestion(${mIdx}, ${lIdx}, ${qIdx}, 'question', this.value)" onchange="updateLessonQuizQuestion(${mIdx}, ${lIdx}, ${qIdx}, 'question', this.value)" style="padding: 6px 10px; font-size: 0.85rem;">
          </div>
          <div class="form-row" style="margin-bottom: 8px; gap: 8px;">
            <div class="form-group" style="margin-bottom: 0;">
              <label style="font-size: 0.75rem;">Opción A</label>
              <input type="text" class="form-control form-control-sm" placeholder="Opción A" value="${(q.options && q.options[0]) || ''}" oninput="updateLessonQuizOption(${mIdx}, ${lIdx}, ${qIdx}, 0, this.value)" onchange="updateLessonQuizOption(${mIdx}, ${lIdx}, ${qIdx}, 0, this.value)" style="padding: 6px 10px; font-size: 0.85rem;">
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label style="font-size: 0.75rem;">Opción B</label>
              <input type="text" class="form-control form-control-sm" placeholder="Opción B" value="${(q.options && q.options[1]) || ''}" oninput="updateLessonQuizOption(${mIdx}, ${lIdx}, ${qIdx}, 1, this.value)" onchange="updateLessonQuizOption(${mIdx}, ${lIdx}, ${qIdx}, 1, this.value)" style="padding: 6px 10px; font-size: 0.85rem;">
            </div>
          </div>
          <div class="form-row" style="margin-bottom: 8px; gap: 8px;">
            <div class="form-group" style="margin-bottom: 0;">
              <label style="font-size: 0.75rem;">Opción C</label>
              <input type="text" class="form-control form-control-sm" placeholder="Opción C" value="${(q.options && q.options[2]) || ''}" oninput="updateLessonQuizOption(${mIdx}, ${lIdx}, ${qIdx}, 2, this.value)" onchange="updateLessonQuizOption(${mIdx}, ${lIdx}, ${qIdx}, 2, this.value)" style="padding: 6px 10px; font-size: 0.85rem;">
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label style="font-size: 0.75rem;">Opción D</label>
              <input type="text" class="form-control form-control-sm" placeholder="Opción D" value="${(q.options && q.options[3]) || ''}" oninput="updateLessonQuizOption(${mIdx}, ${lIdx}, ${qIdx}, 3, this.value)" onchange="updateLessonQuizOption(${mIdx}, ${lIdx}, ${qIdx}, 3, this.value)" style="padding: 6px 10px; font-size: 0.85rem;">
            </div>
          </div>
          <div class="form-group" style="margin-bottom: 0; margin-top: 8px;">
            <label style="font-size: 0.75rem; font-weight: 600; color: var(--accent-color);">Opción Correcta</label>
            <select class="form-control form-control-sm" onchange="updateLessonQuizQuestion(${mIdx}, ${lIdx}, ${qIdx}, 'correctIndex', parseInt(this.value, 10))" style="padding: 6px 10px; font-size: 0.85rem; background: var(--bg-secondary);">
              <option value="0" ${(q.correctIndex === 0 || !q.correctIndex) ? 'selected' : ''}>Opción A</option>
              <option value="1" ${q.correctIndex === 1 ? 'selected' : ''}>Opción B</option>
              <option value="2" ${q.correctIndex === 2 ? 'selected' : ''}>Opción C</option>
              <option value="3" ${q.correctIndex === 3 ? 'selected' : ''}>Opción D</option>
            </select>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// Renderizar lista de módulos y lecciones en el editor del curso
function renderEditorCurriculum() {
  let html = '';
  
  editingCourse.modules.forEach((mod, mIdx) => {
    html += `
      <div class="builder-module-card">
        <div class="builder-module-header">
          <h4 style="margin: 0; display: flex; align-items: center; gap: 8px;">
            <i class="fas fa-folder" style="color: var(--primary-color);"></i>
            <span>Módulo ${mIdx + 1}: ${escapeChatHtml(mod.title || '')}</span>
          </h4>
          <div class="builder-module-actions">
            <button type="button" class="btn btn-secondary" style="padding: 6px 12px; font-size: 0.8rem;" onclick="openEditModuleModal(${mIdx})" title="Editar nombre del módulo">
              <i class="fas fa-edit"></i> Editar
            </button>
            <button type="button" class="btn btn-secondary" style="padding: 6px 12px; font-size: 0.8rem;" onclick="openAddLessonModal(${mIdx})">
              <i class="fas fa-plus"></i> Agregar Clase
            </button>
            <button type="button" class="btn btn-danger" style="padding: 6px 12px; font-size: 0.8rem;" onclick="deleteModule(${mIdx})" title="Eliminar módulo">
              <i class="fas fa-trash-alt"></i>
            </button>
          </div>
        </div>
        <div class="builder-lessons-list">
    `;
    
    if (mod.lessons.length === 0) {
      html += `<p style="color: var(--text-secondary); font-size: 0.85rem; text-align: center; padding: 10px;">Este módulo no tiene clases cargadas.</p>`;
    } else {
      mod.lessons.forEach((les, lIdx) => {
        const icon = les.type === 'video' ? 'fas fa-video' : 'fas fa-file-pdf';
        const quizQuestions = les.quiz || [];
        const isAccordionOpen = lessonAccordionStates[`${mIdx}_${lIdx}`] || false;

        html += `
          <div class="builder-lesson-card" style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 10px; margin-bottom: 10px; overflow: hidden;">
            <div class="builder-lesson-row" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 15px; border-bottom: ${isAccordionOpen ? '1px solid var(--border-color)' : 'none'};">
              <div class="builder-lesson-info" style="display: flex; align-items: center; gap: 10px;">
                <i class="${icon}"></i>
                <span class="lesson-title">${les.title} <span style="font-size: 0.75rem; color: var(--text-secondary);">(${les.duration})</span>${les.requiresHomework ? ' <span class="badge badge-success" style="font-size:0.68rem;margin-left:4px;"><i class="fas fa-upload"></i> Con tarea</span>' : ''}</span>
              </div>
              <div class="builder-lesson-actions" style="display: flex; gap: 6px; align-items: center;">
                <button class="btn btn-secondary btn-sm" onclick="toggleLessonQuizAccordion(${mIdx}, ${lIdx})" style="padding: 4px 10px; font-size: 0.75rem; color: var(--accent-color);" title="Gestionar Formulario de este Video">
                  <i class="fas fa-clipboard-list"></i> Formulario (${quizQuestions.length}) <i class="fas ${isAccordionOpen ? 'fa-chevron-up' : 'fa-chevron-down'}"></i>
                </button>
                <button class="btn btn-secondary" style="padding: 4px 8px; font-size: 0.75rem;" onclick="moveLesson(${mIdx}, ${lIdx}, 'up')" ${lIdx === 0 ? 'disabled' : ''} title="Mover arriba">
                  <i class="fas fa-arrow-up"></i>
                </button>
                <button class="btn btn-secondary" style="padding: 4px 8px; font-size: 0.75rem;" onclick="moveLesson(${mIdx}, ${lIdx}, 'down')" ${lIdx === mod.lessons.length - 1 ? 'disabled' : ''} title="Mover abajo">
                  <i class="fas fa-arrow-down"></i>
                </button>
                <button class="btn btn-secondary" style="padding: 4px 8px; font-size: 0.75rem;" onclick="openEditLessonModal(${mIdx}, ${lIdx})" title="Editar Clase">
                  <i class="fas fa-edit"></i> Editar
                </button>
                <button class="btn btn-secondary" style="padding: 4px 8px; font-size: 0.75rem; color: var(--danger-color);" onclick="deleteLesson(${mIdx}, ${lIdx})" title="Eliminar">
                  <i class="fas fa-trash-alt"></i> Eliminar
                </button>
              </div>
            </div>

            <!-- Bloque Desplegable de Formulario por Video -->
            <div class="lesson-quiz-accordion-body" style="display: ${isAccordionOpen ? 'block' : 'none'}; padding: 15px; background: rgba(0,0,0,0.2);">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--border-color);">
                <h5 style="margin: 0; color: var(--accent-color); font-size: 0.9rem; display: flex; align-items: center; gap: 6px;">
                  <i class="fas fa-clipboard-check"></i> Formulario del Video (${quizQuestions.length} preguntas)
                </h5>
                <button type="button" class="btn btn-secondary btn-sm" onclick="addLessonQuizQuestion(${mIdx}, ${lIdx})" style="padding: 4px 10px; font-size: 0.75rem;">
                  <i class="fas fa-plus"></i> Agregar Pregunta a este Video
                </button>
              </div>

              <div class="lesson-quiz-questions-list" style="display: flex; flex-direction: column; gap: 8px;">
                ${renderLessonQuizQuestionsHtml(mIdx, lIdx, quizQuestions)}
              </div>
            </div>
          </div>
        `;
      });
    }
    
    html += `
        </div>
      </div>
    `;
  });
  
  DOM.curriculumBuilderList.innerHTML = html;
}

let editingModuleIndex = null;

function openAddModuleModal() {
  editingModuleIndex = null;
  const titleEl = document.getElementById('modal-add-module-title');
  if (titleEl) titleEl.textContent = 'Agregar Nuevo Módulo';
  if (DOM.btnSubmitAddModule) DOM.btnSubmitAddModule.textContent = 'Agregar';
  DOM.newModuleTitle.value = '';
  DOM.modalAddModule.classList.add('active');
  setTimeout(() => DOM.newModuleTitle && DOM.newModuleTitle.focus(), 50);
}

window.openEditModuleModal = function(mIdx) {
  if (!editingCourse || !editingCourse.modules || !editingCourse.modules[mIdx]) return;
  editingModuleIndex = mIdx;
  const titleEl = document.getElementById('modal-add-module-title');
  if (titleEl) titleEl.textContent = 'Editar Nombre del Módulo';
  if (DOM.btnSubmitAddModule) DOM.btnSubmitAddModule.textContent = 'Guardar Cambios';
  DOM.newModuleTitle.value = editingCourse.modules[mIdx].title || '';
  DOM.modalAddModule.classList.add('active');
  setTimeout(() => {
    if (DOM.newModuleTitle) {
      DOM.newModuleTitle.focus();
      DOM.newModuleTitle.select();
    }
  }, 50);
};

function submitAddModule() {
  const title = DOM.newModuleTitle.value.trim();
  if (!title) {
    alert('Ingresa el nombre del módulo.');
    return;
  }

  if (editingModuleIndex !== null && editingCourse.modules[editingModuleIndex]) {
    editingCourse.modules[editingModuleIndex].title = title;
    editingModuleIndex = null;
  } else {
    editingCourse.modules.push({
      title,
      lessons: []
    });
  }

  closeAllModals();
  renderEditorCurriculum();
}

window.deleteModule = function(mIdx) {
  if (confirm('¿Seguro que deseas eliminar este módulo y todas las clases contenidas en él?')) {
    editingCourse.modules.splice(mIdx, 1);
    renderEditorCurriculum();
  }
};

window.openAddLessonModal = function(moduleIndex) {
  activeEditingModuleIndex = moduleIndex;
  editingLessonIndex = null;
  
  DOM.newLessonTitle.value = '';
  DOM.newLessonType.value = 'video';
  DOM.newLessonDuration.value = '10:00';
  DOM.newLessonSourceType.value = 'gdrive';
  DOM.newLessonUrl.value = '';
  DOM.newLessonFileInput.value = '';
  const gdInput = document.getElementById('new-lesson-gdrive-input');
  if (gdInput) gdInput.value = '';
  const gdPreview = document.getElementById('gdrive-filename-preview');
  if (gdPreview) gdPreview.style.display = 'none';
  const gdProgBox = document.getElementById('gdrive-upload-progress-box');
  if (gdProgBox) gdProgBox.style.display = 'none';
  selectedGdriveFile = null;
  DOM.newLessonNotes.value = '';
  if (DOM.newLessonMaterialUrl) DOM.newLessonMaterialUrl.value = '';
  const hwChk = document.getElementById('new-lesson-requires-homework');
  if (hwChk) hwChk.checked = false;
  DOM.fileUploadStatus.textContent = 'Arrastra o selecciona un video o PDF';
  DOM.filenamePreview.style.display = 'none';
  selectedLocalFile = null;
  
  // Reset titles
  DOM.modalAddLesson.querySelector('.modal-header h3').textContent = 'Agregar Nueva Clase';
  document.getElementById('btn-submit-add-lesson').textContent = 'Agregar Clase';
  
  toggleLessonSourceFields();
  DOM.modalAddLesson.classList.add('active');
};

window.openEditLessonModal = function(moduleIndex, lessonIndex) {
  activeEditingModuleIndex = moduleIndex;
  editingLessonIndex = lessonIndex;
  
  const lesson = editingCourse.modules[moduleIndex].lessons[lessonIndex];
  
  DOM.newLessonTitle.value = lesson.title;
  DOM.newLessonType.value = lesson.type;
  DOM.newLessonDuration.value = lesson.duration || '';
  DOM.newLessonNotes.value = lesson.notes || '';
  if (DOM.newLessonMaterialUrl) DOM.newLessonMaterialUrl.value = lesson.materialUrl || '';
  const hwChk = document.getElementById('new-lesson-requires-homework');
  if (hwChk) hwChk.checked = Boolean(lesson.requiresHomework);
  
  if (lesson.url && (lesson.url.startsWith('http') || lesson.url.startsWith('https') || lesson.url.startsWith('blob:'))) {
    DOM.newLessonSourceType.value = 'url';
    DOM.newLessonUrl.value = lesson.url;
  } else {
    DOM.newLessonSourceType.value = 'url';
    DOM.newLessonUrl.value = lesson.url || '';
  }
  
  DOM.newLessonFileInput.value = '';
  DOM.fileUploadStatus.textContent = 'Selecciona un archivo si deseas cambiar el archivo actual';
  DOM.filenamePreview.style.display = 'none';
  selectedLocalFile = null;
  const gdInput = document.getElementById('new-lesson-gdrive-input');
  if (gdInput) gdInput.value = '';
  const gdPreview = document.getElementById('gdrive-filename-preview');
  if (gdPreview) gdPreview.style.display = 'none';
  const gdProgBox = document.getElementById('gdrive-upload-progress-box');
  if (gdProgBox) gdProgBox.style.display = 'none';
  selectedGdriveFile = null;
  
  // Set titles for edit mode
  DOM.modalAddLesson.querySelector('.modal-header h3').textContent = 'Editar Clase';
  document.getElementById('btn-submit-add-lesson').textContent = 'Guardar Cambios';
  
  toggleLessonSourceFields();
  DOM.modalAddLesson.classList.add('active');
};

let selectedGdriveFile = null;

function toggleLessonSourceFields() {
  const type = DOM.newLessonSourceType.value;
  const gdriveGroup = document.getElementById('group-lesson-gdrive');
  const fileGroup = document.getElementById('group-lesson-file');
  const urlGroup = document.getElementById('group-lesson-url');

  if (gdriveGroup) gdriveGroup.style.display = type === 'gdrive' ? 'block' : 'none';
  if (fileGroup) fileGroup.style.display = type === 'file' ? 'block' : 'none';
  if (urlGroup) urlGroup.style.display = type === 'url' ? 'block' : 'none';

  if (type === 'file') {
    renderLessonModalQuotaMeter();
  } else if (type === 'gdrive') {
    renderLessonGdriveConnectionBanner();
  }
}

async function renderLessonGdriveConnectionBanner() {
  const banner = document.getElementById('lesson-gdrive-status-banner');
  if (!banner) return;
  try {
    const [quotas, usage] = await Promise.all([
      db.getStorageQuotaSettings(),
      db.getDriveVideoUsage(false).catch(() => null)
    ]);
    const connected = Boolean((quotas.googleDriveBridgeUrl || '').trim());
    const maxFileMB = Math.max(50, Number(quotas.maxVideoFileMB) || 1024);
    const maxFileLabel = maxFileMB >= 1024 ? `${(maxFileMB / 1024).toFixed(1)} GB` : `${maxFileMB} MB`;
    if (connected) {
      let quotaChip = ` · Tope: ${quotas.videoQuotaGB || 150} GB (Máx. ${maxFileLabel}/video)`;
      if (usage && usage.supported) {
        const remainGB = Math.max(0, usage.limitGB - usage.usedGB).toFixed(2);
        const color = usage.percent >= 95 ? '#ef4444' : (usage.percent >= 80 ? '#f59e0b' : '#10b981');
        quotaChip = ` · <span style="color:${color};">Video: ${formatStorageAmount(usage.usedMB)} / ${usage.limitGB} GB (Disponibles: ${remainGB} GB · Máx. ${maxFileLabel}/archivo)</span>`;
      }
      banner.innerHTML = `<span style="color:#10b981;font-weight:600;"><i class="fas fa-check-circle"></i> Conectado al almacenamiento escolar de video (protegido contra descarga, 0 comerciales)${quotaChip}.</span>`;
    } else {
      banner.innerHTML = `<span style="color:#d97706;font-weight:600;"><i class="fas fa-exclamation-circle"></i> Falta pegar la URL del Puente de Google Drive en <strong>Admin → Control de Almacenamiento</strong>.</span>`;
    }
  } catch {
    banner.innerHTML = '';
  }
}

window.handleLessonGdriveFileSelect = async function(e) {
  const file = e && e.target && e.target.files ? e.target.files[0] : null;
  const preview = document.getElementById('gdrive-filename-preview');
  const statusEl = document.getElementById('gdrive-upload-status');
  if (!file) return;

  try {
    const quotas = await db.getStorageQuotaSettings();
    const maxVideoFileMB = Math.max(50, Number(quotas.maxVideoFileMB) || 1024);
    if (file.size > maxVideoFileMB * 1024 * 1024) {
      const sizeMBVal = (file.size / (1024 * 1024)).toFixed(1);
      alert(`El archivo pesa ${sizeMBVal} MB y supera el límite máximo permitido por clase (${maxVideoFileMB} MB). Comprímelo un poco antes de subirlo.`);
      e.target.value = '';
      selectedGdriveFile = null;
      if (preview) preview.style.display = 'none';
      return;
    }
  } catch {}

  selectedGdriveFile = file;
  const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
  if (statusEl) statusEl.textContent = 'Listo para subir directo al almacenamiento escolar de clases:';
  if (preview) {
    preview.textContent = `${file.name} (${sizeMB} MB)`;
    preview.style.display = 'block';
  }

  if (file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name)) {
    DOM.newLessonType.value = 'video';
    // Intentar leer la duración exacta del video seleccionado automáticamente
    try {
      const tempVid = document.createElement('video');
      tempVid.preload = 'metadata';
      tempVid.onloadedmetadata = () => {
        window.URL.revokeObjectURL(tempVid.src);
        if (tempVid.duration && isFinite(tempVid.duration)) {
          const mins = Math.floor(tempVid.duration / 60);
          const secs = Math.round(tempVid.duration % 60);
          DOM.newLessonDuration.value = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }
      };
      tempVid.src = URL.createObjectURL(file);
    } catch {}
  } else if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    DOM.newLessonType.value = 'document';
    DOM.newLessonDuration.value = '15 min';
  }
};

async function handleLessonFileSelect(e) {
  const file = e.target.files[0];
  if (file) {
    const quotas = await db.getStorageQuotaSettings().catch(() => ({ allowLocalVideoUpload: false }));
    const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi)$/i.test(file.name);
    if (isVideo && !quotas.allowLocalVideoUpload) {
      alert('Por política de espacio escolar, los videos en HD se enlazan gratis desde YouTube (Oculto), Vimeo o Google Drive (0 MB). Cambia "Origen del Archivo" a Enlace Web Externo.');
      e.target.value = '';
      selectedLocalFile = null;
      DOM.filenamePreview.style.display = 'none';
      return;
    }

    selectedLocalFile = file;
    DOM.fileUploadStatus.textContent = 'Archivo seleccionado para subir al almacenamiento escolar:';
    DOM.filenamePreview.textContent = `${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)`;
    DOM.filenamePreview.style.display = 'block';
    
    if (file.type.startsWith('video/')) {
      DOM.newLessonType.value = 'video';
      DOM.newLessonDuration.value = '08:30';
    } else if (file.type === 'application/pdf') {
      DOM.newLessonType.value = 'document';
      DOM.newLessonDuration.value = '15 min';
    }
  }
}

async function submitAddLesson() {
  const title = DOM.newLessonTitle.value.trim();
  const type = DOM.newLessonType.value;
  const duration = DOM.newLessonDuration.value.trim();
  const sourceType = DOM.newLessonSourceType.value;
  const notes = DOM.newLessonNotes.value.trim();
  const materialUrl = DOM.newLessonMaterialUrl ? DOM.newLessonMaterialUrl.value.trim() : '';
  const hwChk = document.getElementById('new-lesson-requires-homework');
  const requiresHomework = Boolean(hwChk && hwChk.checked);
  const submitBtn = document.getElementById('btn-submit-add-lesson');
  
  if (!title) {
    alert('Ingresa el título de la clase.');
    return;
  }
  
  let targetUrl = '';
  
  if (sourceType === 'url') {
    targetUrl = DOM.newLessonUrl.value.trim();
    if (!targetUrl) {
      alert('Ingresa la URL del video o documento.');
      return;
    }
  } else if (sourceType === 'gdrive') {
    if (editingLessonIndex !== null && !selectedGdriveFile) {
      const existingLesson = editingCourse.modules[activeEditingModuleIndex].lessons[editingLessonIndex];
      targetUrl = existingLesson.url;
    } else {
      if (!selectedGdriveFile) {
        alert('Selecciona el video (.MP4) o PDF que deseas subir a Google Drive.');
        return;
      }
      const progBox = document.getElementById('gdrive-upload-progress-box');
      const progLabel = document.getElementById('gdrive-upload-progress-label');
      const progPct = document.getElementById('gdrive-upload-progress-pct');
      const progFill = document.getElementById('gdrive-upload-progress-fill');

      try {
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Subiendo a Drive...';
        }
        if (progBox) progBox.style.display = 'block';
        if (progFill) progFill.style.width = '2%';
        if (progPct) progPct.textContent = '0%';
        if (progLabel) progLabel.innerHTML = '<i class="fas fa-circle-notch fa-spin" style="color:#10b981;"></i> Preparando carpeta en Google Drive...';

        const courseTitleForDrive = (DOM.editCourseTitle && DOM.editCourseTitle.value.trim()) || (editingCourse && editingCourse.title) || 'Curso General';
        const uploadedDrive = await db.uploadClassFileToGoogleDrive(selectedGdriveFile, {
          courseName: courseTitleForDrive,
          lessonTitle: title,
          onProgress: ({ loaded, total, percent, finalizing }) => {
            if (progFill) progFill.style.width = `${percent}%`;
            if (progPct) progPct.textContent = `${percent}%`;
            if (progLabel) {
              if (finalizing) {
                progLabel.innerHTML = '<i class="fas fa-unlock-alt" style="color:#10b981;"></i> Activando visualización sin comerciales...';
              } else {
                const lMB = (loaded / (1024 * 1024)).toFixed(1);
                const tMB = (total / (1024 * 1024)).toFixed(1);
                progLabel.innerHTML = `<i class="fas fa-cloud-upload-alt" style="color:#10b981;"></i> Subiendo a Google Drive (${lMB} MB / ${tMB} MB)...`;
              }
            }
          }
        });

        targetUrl = uploadedDrive.viewUrl;
        selectedGdriveFile = null;
      } catch (gdErr) {
        alert(gdErr.message || gdErr);
        if (progBox) progBox.style.display = 'none';
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = editingLessonIndex !== null ? 'Guardar Cambios' : 'Agregar Clase';
        }
        return;
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = editingLessonIndex !== null ? 'Guardar Cambios' : 'Agregar Clase';
        }
      }
    }
  } else {
    // Si estamos editando y no seleccionamos un nuevo archivo local, mantenemos el URL existente
    if (editingLessonIndex !== null && !selectedLocalFile) {
      const existingLesson = editingCourse.modules[activeEditingModuleIndex].lessons[editingLessonIndex];
      targetUrl = existingLesson.url;
    } else {
      if (!selectedLocalFile) {
        alert('Por favor selecciona un archivo.');
        return;
      }
      const prevUrl = editingLessonIndex !== null
        ? (editingCourse.modules[activeEditingModuleIndex].lessons[editingLessonIndex].url || '')
        : '';
      try {
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Subiendo archivo...';
        }
        const uploaded = await db.uploadLessonResourceFile(
          selectedLocalFile,
          (editingCourse && (editingCourse.id || editingCourse.title)) || 'curso',
          prevUrl
        );
        targetUrl = uploaded.publicUrl;
      } catch (upErr) {
        alert(upErr.message || upErr);
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = editingLessonIndex !== null ? 'Guardar Cambios' : 'Agregar Clase';
        }
        return;
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = editingLessonIndex !== null ? 'Guardar Cambios' : 'Agregar Clase';
        }
      }
    }
  }
  
  if (editingLessonIndex !== null) {
    // Editar lección existente
    const lesson = editingCourse.modules[activeEditingModuleIndex].lessons[editingLessonIndex];
    lesson.title = title;
    lesson.type = type;
    lesson.url = targetUrl;
    lesson.duration = duration || (type === 'video' ? '10:00' : '10 min de lectura');
    lesson.notes = notes;
    lesson.materialUrl = materialUrl;
    lesson.requiresHomework = requiresHomework;
  } else {
    // Agregar nueva lección
    const newLesson = {
      id: 'lesson-' + Date.now(),
      title,
      type,
      url: targetUrl,
      duration: duration || (type === 'video' ? '10:00' : '10 min de lectura'),
      notes,
      materialUrl,
      requiresHomework
    };
    editingCourse.modules[activeEditingModuleIndex].lessons.push(newLesson);
  }
  
  closeAllModals();
  renderEditorCurriculum();
}

window.deleteLesson = function(mIdx, lIdx) {
  if (confirm('¿Deseas eliminar esta clase?')) {
    editingCourse.modules[mIdx].lessons.splice(lIdx, 1);
    renderEditorCurriculum();
  }
};

window.moveLesson = function(mIdx, lIdx, direction) {
  const lessons = editingCourse.modules[mIdx].lessons;
  if (direction === 'up' && lIdx > 0) {
    const temp = lessons[lIdx];
    lessons[lIdx] = lessons[lIdx - 1];
    lessons[lIdx - 1] = temp;
  } else if (direction === 'down' && lIdx < lessons.length - 1) {
    const temp = lessons[lIdx];
    lessons[lIdx] = lessons[lIdx + 1];
    lessons[lIdx + 1] = temp;
  }
  renderEditorCurriculum();
};

function renderEditorQuiz() {
  DOM.quizBuilderQuestionsList.innerHTML = '';
  if (DOM.editCourseFormTitle) {
    DOM.editCourseFormTitle.value = editingCourse.formTitle || 'Formulario de Evaluación y Comprensión';
  }
  if (!editingCourse.quiz || editingCourse.quiz.length === 0) {
    editingCourse.quiz = [];
    addQuestionField();
    return;
  }
  editingCourse.quiz.forEach((q, idx) => {
    addQuestionField(q, idx);
  });
}

window.moveQuestionUp = function(btn) {
  const card = btn.closest('.quiz-question-editor-card');
  if (card && card.previousElementSibling) {
    card.parentElement.insertBefore(card, card.previousElementSibling);
    updateQuestionIndices();
  }
};

window.moveQuestionDown = function(btn) {
  const card = btn.closest('.quiz-question-editor-card');
  if (card && card.nextElementSibling) {
    card.parentElement.insertBefore(card.nextElementSibling, card);
    updateQuestionIndices();
  }
};

window.toggleQuestionCollapse = function(btn) {
  const card = btn.closest('.quiz-question-editor-card');
  if (card) {
    card.classList.toggle('collapsed');
    const icon = card.querySelector('.collapse-icon');
    if (icon) {
      icon.className = card.classList.contains('collapsed') ? 'fas fa-chevron-down collapse-icon' : 'fas fa-chevron-up collapse-icon';
    }
  }
};

function updateQuestionIndices() {
  const list = DOM.quizBuilderQuestionsList;
  if (!list) return;
  const cards = list.querySelectorAll('.quiz-question-editor-card');
  cards.forEach((card, idx) => {
    const titleEl = card.querySelector('.q-card-title');
    const qInput = card.querySelector('.q-text-input');
    const textVal = qInput ? qInput.value.trim() : '';
    const textPreview = textVal ? `: ${textVal}` : '';
    if (titleEl) {
      titleEl.textContent = `Pregunta ${idx + 1}${textPreview}`;
    }
  });
}
window.updateQuestionIndices = updateQuestionIndices;

function addQuestionField(questionData = null, index = null) {
  const list = DOM.quizBuilderQuestionsList;
  const cardIndex = index !== null ? index + 1 : list.children.length + 1;
  
  const qText = questionData ? questionData.question : '';
  const opt0 = questionData ? questionData.options[0] : '';
  const opt1 = questionData ? questionData.options[1] : '';
  const opt2 = questionData ? questionData.options[2] : '';
  const opt3 = questionData ? questionData.options[3] : '';
  const correctIdx = questionData ? questionData.correctIndex : 0;
  
  const textPreview = qText ? `: ${qText}` : '';

  const div = document.createElement('div');
  div.className = 'form-group quiz-question-editor-card';
  div.style = 'background: var(--bg-tertiary); padding: 18px; border-radius: 14px; border: 1px solid var(--border-color); position: relative; margin-bottom: 12px; transition: all 0.2s ease;';
  div.innerHTML = `
    <div class="q-card-header" style="display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--border-color);">
      <h4 class="q-card-title" style="margin: 0; color: var(--accent-color); font-size: 1rem; flex: 1; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" onclick="toggleQuestionCollapse(this)">
        Pregunta ${cardIndex}${textPreview}
      </h4>
      <div class="q-card-actions" style="display: flex; align-items: center; gap: 6px;">
        <button type="button" class="btn btn-secondary btn-sm" title="Mover Arriba" onclick="moveQuestionUp(this)" style="padding: 4px 8px; font-size: 0.75rem;">
          <i class="fas fa-arrow-up"></i>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" title="Mover Abajo" onclick="moveQuestionDown(this)" style="padding: 4px 8px; font-size: 0.75rem;">
          <i class="fas fa-arrow-down"></i>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" title="Contraer / Expandir" onclick="toggleQuestionCollapse(this)" style="padding: 4px 8px; font-size: 0.75rem;">
          <i class="fas fa-chevron-up collapse-icon"></i>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" title="Eliminar Pregunta" onclick="this.closest('.quiz-question-editor-card').remove(); updateQuestionIndices();" style="padding: 4px 8px; font-size: 0.75rem; color: var(--danger-color);">
          <i class="fas fa-trash-alt"></i>
        </button>
      </div>
    </div>
    
    <div class="q-card-body">
      <div class="form-group">
        <label>Texto de la Pregunta</label>
        <input type="text" class="form-control q-text-input" placeholder="¿Cuál es...?" value="${qText}" required oninput="updateQuestionIndices()">
      </div>
      
      <div class="form-row" style="margin-bottom: 10px;">
        <div class="form-group">
          <label>Opción A</label>
          <input type="text" class="form-control q-opt-0" placeholder="Opción A" value="${opt0}" required>
        </div>
        <div class="form-group">
          <label>Opción B</label>
          <input type="text" class="form-control q-opt-1" placeholder="Opción B" value="${opt1}" required>
        </div>
      </div>
      
      <div class="form-row" style="margin-bottom: 10px;">
        <div class="form-group">
          <label>Opción C</label>
          <input type="text" class="form-control q-opt-2" placeholder="Opción C" value="${opt2}">
        </div>
        <div class="form-group">
          <label>Opción D</label>
          <input type="text" class="form-control q-opt-3" placeholder="Opción D" value="${opt3}">
        </div>
      </div>
      
      <div class="form-group" style="margin-bottom: 0;">
        <label>Opción Correcta</label>
        <select class="form-control q-correct-select">
          <option value="0" ${correctIdx === 0 ? 'selected' : ''}>Opción A</option>
          <option value="1" ${correctIdx === 1 ? 'selected' : ''}>Opción B</option>
          <option value="2" ${correctIdx === 2 ? 'selected' : ''}>Opción C</option>
          <option value="3" ${correctIdx === 3 ? 'selected' : ''}>Opción D</option>
        </select>
      </div>
    </div>
  `;
  list.appendChild(div);
  updateQuestionIndices();
}

async function saveCourseFromEditor() {
  const title = DOM.editCourseTitle.value.trim();
  const description = DOM.editCourseDescription.value.trim();
  const instructor = DOM.editCourseInstructor.value.trim();
  const category = selectedCategory;
  const difficulty = DOM.editCourseDifficulty.value;
  const theme = DOM.editCourseTheme.value;
  
  if (!title || !description || !instructor) {
    alert('Por favor completa todos los campos generales del curso.');
    return;
  }
  
  const quizQuestions = [];
  const questionCards = DOM.quizBuilderQuestionsList.children;
  for (const card of questionCards) {
    const qInput = card.querySelector('.q-text-input');
    const qText = qInput ? qInput.value.trim() : '';
    const opt0 = card.querySelector('.q-opt-0') ? card.querySelector('.q-opt-0').value.trim() : '';
    const opt1 = card.querySelector('.q-opt-1') ? card.querySelector('.q-opt-1').value.trim() : '';
    const opt2 = card.querySelector('.q-opt-2') ? card.querySelector('.q-opt-2').value.trim() : '';
    const opt3 = card.querySelector('.q-opt-3') ? card.querySelector('.q-opt-3').value.trim() : '';
    const selectEl = card.querySelector('.q-correct-select');
    const correctVal = selectEl ? parseInt(selectEl.value, 10) : 0;
    
    if (qText) {
      const opts = [
        opt0 || 'Opción A',
        opt1 || 'Opción B'
      ];
      if (opt2) opts.push(opt2);
      if (opt3) opts.push(opt3);
      quizQuestions.push({
        question: qText,
        options: opts,
        correctIndex: isNaN(correctVal) ? 0 : correctVal
      });
    }
  }
  
  // Limpiar y asegurar preguntas en cada lección del temario
  if (editingCourse.modules) {
    editingCourse.modules.forEach(mod => {
      if (mod.lessons) {
        mod.lessons.forEach(les => {
          if (les.quiz) {
            les.quiz = les.quiz.filter(q => q && q.question && q.question.trim() !== '').map(q => {
              const rawOpts = q.options || [];
              const opts = [
                (rawOpts[0] && rawOpts[0].trim()) ? rawOpts[0].trim() : 'Opción A',
                (rawOpts[1] && rawOpts[1].trim()) ? rawOpts[1].trim() : 'Opción B'
              ];
              if (rawOpts[2] && rawOpts[2].trim()) opts.push(rawOpts[2].trim());
              if (rawOpts[3] && rawOpts[3].trim()) opts.push(rawOpts[3].trim());
              return {
                question: q.question.trim(),
                options: opts,
                correctIndex: q.correctIndex || 0
              };
            });
          }
        });
      }
    });
  }

  editingCourse.title = title;
  editingCourse.description = description;
  editingCourse.instructor = instructor;
  editingCourse.category = category;
  editingCourse.difficulty = difficulty;
  editingCourse.thumbnail = editingCourseCoverImage || (theme || 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)');
  editingCourse.formTitle = DOM.editCourseFormTitle ? DOM.editCourseFormTitle.value.trim() : 'Formulario de Evaluación y Comprensión';
  editingCourse.quiz = quizQuestions;
  
  try {
    let savedCourse = null;
    if (editingCourse.id) {
      savedCourse = await db.updateCourse(editingCourse.id, editingCourse);
      alert('Curso actualizado correctamente.');
    } else {
      savedCourse = await db.createCourse(editingCourse);
      alert('Curso creado con éxito.');
    }

    if (savedCourse) {
      if (activeCourse && activeCourse.id === savedCourse.id) {
        activeCourse = savedCourse;
      }
      const courses = await db.getCourses();
      const idx = courses.findIndex(c => c.id === savedCourse.id);
      if (idx !== -1) {
        courses[idx] = savedCourse;
      } else {
        courses.push(savedCourse);
      }
      localStorage.setItem('edutrack_courses', JSON.stringify(courses));
    }

    showView('view-instructor-dashboard');
    loadInstructorDashboard();
  } catch (err) {
    console.error(err);
    alert('Error al guardar el curso.');
  }
}

function closeAllModals() {
  document.querySelectorAll('.modal-overlay.active').forEach(m => m.classList.remove('active'));
  if (DOM.modalAddModule) DOM.modalAddModule.classList.remove('active');
  if (DOM.modalAddLesson) DOM.modalAddLesson.classList.remove('active');
  if (DOM.modalAssignCourses) DOM.modalAssignCourses.classList.remove('active');
  if (DOM.modalStudentProfile) DOM.modalStudentProfile.classList.remove('active');
  const modalIos = document.getElementById('modal-ios-install');
  if (modalIos) modalIos.classList.remove('active');
  const modalGeneric = document.getElementById('modal-generic-install');
  if (modalGeneric) modalGeneric.classList.remove('active');
  if (DOM.modalAnnouncement) DOM.modalAnnouncement.classList.remove('active');
  pendingResetProgressState = null;
  pendingConfirmActionCallback = null;
  activeHomeworkFeedbackSubId = null;
  activeAcademicForumFbId = null;
}
window.closeAllModals = closeAllModals;

async function openStudentProfileModal() {
  if (!currentUser) return;
  if (!DOM.modalStudentProfile) return;

  const displayName = currentUser.fullName || currentUser.username || 'Estudiante';
  const initial = displayName.charAt(0).toUpperCase();

  if (DOM.profileAvatarLarge) DOM.profileAvatarLarge.textContent = initial;
  if (DOM.profileFullName) DOM.profileFullName.textContent = displayName;
  const profileMat = document.getElementById('profile-matricula');
  if (profileMat) {
    if (currentUser.matricula) {
      profileMat.innerHTML = `<i class="fas fa-id-card"></i> Matrícula: ${escapeChatHtml(currentUser.matricula)}`;
      profileMat.style.display = 'block';
    } else {
      profileMat.style.display = 'none';
    }
  }
  if (DOM.profileEmail) DOM.profileEmail.innerHTML = `<i class="fas fa-envelope"></i> ${currentUser.email || 'No registrado'}`;
  if (DOM.profilePhone) DOM.profilePhone.innerHTML = `<i class="fas fa-phone"></i> ${currentUser.phone || 'Sin teléfono'}`;

  // 1. Cargar Avances de Cursos y Certificados en 1 sola tanda paralela (sin N+1)
  let sharedUserCertificates = [];
  if (DOM.profileProgressList) {
    DOM.profileProgressList.innerHTML = `
      <div style="color: var(--text-secondary); text-align: center; padding: 15px;">
        <i class="fas fa-spinner fa-spin"></i> Cargando tus avances...
      </div>
    `;
    try {
      const [allCourses, userCertificates, progressMap] = await Promise.all([
        db.getCourses(),
        db.getUserCertificates(currentUser.id).catch(() => []),
        db.getProgress(currentUser.id).catch(() => ({}))
      ]);
      sharedUserCertificates = userCertificates || [];
      const assignedIds = currentUser.assignedCourses || [];
      const courses = (allCourses || []).filter(c => assignedIds.includes(c.id));
      const userCertCourseIds = sharedUserCertificates.map(c => c.courseId);

      let progressHtml = '';

      for (const course of courses) {
        let totalLessons = 0;
        (course.modules || []).forEach(m => { totalLessons += (m.lessons || []).length; });
        const progData = computeCourseProgressFromMap(course, progressMap);
        const completedLessons = Array.isArray(progData.completedLessons) ? progData.completedLessons.length : 0;
        const percent = typeof progData.percent === 'number'
          ? progData.percent
          : (totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0);
        const isCert = userCertCourseIds.includes(course.id);

        progressHtml += `
          <div style="background: var(--bg-tertiary); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <strong style="color: var(--text-primary); font-size: 0.9rem;">${course.title}</strong>
              <span class="badge ${isCert ? 'badge-success' : ''}" style="font-size: 0.75rem; ${!isCert ? 'background: rgba(59,130,246,0.12); color: var(--primary-color); border: 1px solid rgba(59,130,246,0.28);' : ''}">
                ${isCert ? '¡Completado y Certificado!' : `${percent}% Completado`}
              </span>
            </div>
            <div style="width: 100%; background: var(--bg-primary); border: 1px solid var(--border-color); height: 8px; border-radius: 4px; overflow: hidden; margin-bottom: 8px;">
              <div style="width: ${percent}%; background: var(--primary-color); height: 100%; transition: width 0.3s ease;"></div>
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span style="font-size: 0.75rem; color: var(--text-secondary);">${completedLessons} de ${totalLessons} clases completadas</span>
              <button class="btn btn-secondary btn-sm" onclick="closeAllModals(); startCourse('${course.id}')" style="padding: 4px 10px; font-size: 0.75rem;">
                <i class="fas fa-play"></i> Continuar
              </button>
            </div>
          </div>
        `;
      }

      DOM.profileProgressList.innerHTML = progressHtml || '<p style="color: var(--text-secondary);">No tienes cursos en progreso.</p>';
    } catch (e) {
      console.error(e);
      DOM.profileProgressList.innerHTML = '<p style="color: var(--danger-color);">Error al cargar avances.</p>';
    }
  }

  // 2. Cargar Certificados / Reconocimientos Obtenidos (reutilizando la consulta paralela)
  if (DOM.profileCertificatesList) {
    try {
      let userCertificates = sharedUserCertificates;
      if (!DOM.profileProgressList) {
        userCertificates = await db.getUserCertificates(currentUser.id).catch(() => []);
      }

      if (!userCertificates || userCertificates.length === 0) {
        DOM.profileCertificatesList.innerHTML = `
          <div style="text-align: center; color: var(--text-secondary); padding: 15px; background: var(--bg-tertiary); border: 1px solid var(--border-color); border-radius: 10px;">
            <i class="fas fa-award fa-2x" style="margin-bottom: 8px; color: var(--text-secondary); opacity: 0.5;"></i>
            <p style="margin: 0; font-size: 0.85rem;">Aún no has completado un curso. ¡Finaliza un curso para obtener tu reconocimiento oficial!</p>
          </div>
        `;
      } else {
        let certHtml = '';
        userCertificates.forEach(cert => {
          certHtml += `
            <div style="background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 8px; padding: 12px; display: flex; justify-content: space-between; align-items: center;">
              <div>
                <h5 style="margin: 0 0 3px 0; color: #10b981; font-size: 0.9rem;">
                  <i class="fas fa-award"></i> Reconocimiento: ${cert.courseTitle}
                </h5>
                <span style="font-size: 0.75rem; color: var(--text-secondary);">Emitido el: ${cert.issueDate} | Código: <code>${cert.verificationCode}</code></span>
              </div>
              <button class="btn btn-success btn-sm" onclick="closeAllModals(); viewCertificate('${cert.courseId}')" style="padding: 4px 10px; font-size: 0.75rem;">
                <i class="fas fa-eye"></i> Ver Reconocimiento
              </button>
            </div>
          `;
        });
        DOM.profileCertificatesList.innerHTML = certHtml;
      }
    } catch (e) {
      console.error(e);
      DOM.profileCertificatesList.innerHTML = '<p style="color: var(--danger-color);">Error al cargar reconocimientos.</p>';
    }
  }

  // 3. Cargar Tareas Entregadas, Calificaciones y Retroalimentación
  const delAccountBtn = document.getElementById('btn-profile-delete-account');
  if (delAccountBtn) {
    delAccountBtn.style.display = isSuperAdminUser(currentUser) ? 'none' : 'inline-flex';
  }
  renderStudentQuotaMeter('profile-student-quota-meter');
  const profileHomeworkList = document.getElementById('profile-homework-list');
  if (profileHomeworkList) {
    profileHomeworkList.innerHTML = `<div style="color: var(--text-secondary); text-align: center; padding: 12px;"><i class="fas fa-spinner fa-spin"></i> Cargando tus tareas...</div>`;
    try {
      const [subs, profileChatMsgs] = await Promise.all([
        db.getHomeworkSubmissions({ userId: currentUser.id }),
        db.getChatMessages({ userId: currentUser.id }).catch(() => [])
      ]);
      if (!subs || subs.length === 0) {
        profileHomeworkList.innerHTML = `<p style="color: var(--text-secondary); font-size: 0.88rem; text-align: center; padding: 10px;">Aún no has enviado tareas.</p>`;
      } else {
        profileHomeworkList.innerHTML = subs.map(sub => {
          const dateStr = sub.submitted_at ? new Date(sub.submitted_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
          const isGraded = sub.status === 'graded' && sub.grade;
          const badge = isGraded
            ? `<span class="badge badge-success">Calificación: ${sub.grade}</span>`
            : (sub.status === 'needs_revision'
              ? `<span class="badge" style="background:rgba(59,130,246,0.15);color:#60a5fa;border:1px solid rgba(59,130,246,0.35);">Requiere corrección</span>`
              : `<span class="badge" style="background:rgba(245,158,11,0.15);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);">Pendiente</span>`);
          const threadMsgs = getHomeworkThreadMessages(sub.id, profileChatMsgs);
          const bubbleBtn = renderUanlFeedbackBubble(sub, threadMsgs, 'student');
          return `
            <div style="background: var(--bg-tertiary); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                <div>
                  <strong style="color:var(--text-primary);font-size:0.9rem;">${sub.course_title || 'Curso'}</strong>
                  <div style="font-size:0.78rem;color:var(--text-secondary);">${sub.lesson_title || ''} · ${dateStr}</div>
                </div>
                <div style="display:inline-flex;align-items:center;gap:8px;">
                  ${bubbleBtn}
                  ${badge}
                </div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
                ${sub.pdf_url ? `<a href="${sub.pdf_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm"><i class="fas fa-file-pdf" style="color:#ef4444;"></i> PDF</a>` : ''}
                ${sub.drive_url ? `<a href="${sub.drive_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm"><i class="fab fa-google-drive" style="color:#34d399;"></i> Drive</a>` : ''}
              </div>
            </div>
          `;
        }).join('');
      }
    } catch (e) {
      profileHomeworkList.innerHTML = `<p style="color: var(--danger-color); font-size: 0.85rem;">Error al cargar tus tareas.</p>`;
    }
  }

  DOM.modalStudentProfile.classList.add('active');
}
window.openStudentProfileModal = openStudentProfileModal;

// Exponer funciones globales para interactividad inline en HTML5
window.startCourse = startCourse;
window.viewCertificate = viewCertificate;
window.startQuiz = startQuiz;
window.loadCourseEditor = loadCourseEditor;
window.openAddLessonModal = openAddLessonModal;
window.showView = showView;
window.switchAuthTab = switchAuthTab;
window.submitLogin = submitLogin;
window.submitRegister = submitRegister;
window.startRecoveryFlow = startRecoveryFlow;
window.cancelRecoveryFlow = cancelRecoveryFlow;
window.sendRecoveryEmail = sendRecoveryEmail;
window.verifyRecoveryCode = verifyRecoveryCode;
window.saveNewPassword = saveNewPassword;
window.openAssignCoursesModal = openAssignCoursesModal;

async function deleteCourse(courseId) {
  try {
    const course = await db.getCourseById(courseId);
    if (!course) {
      alert('Curso no encontrado.');
      return;
    }
    if (confirm(`¿Estás seguro de que deseas eliminar el curso "${course.title}"? Esta acción no se puede deshacer y borrará todo su temario asociado, progreso de alumnos y certificados.`)) {
      await db.deleteCourse(courseId);
      alert('Curso eliminado con éxito.');
      await loadInstructorDashboard();
    }
  } catch (err) {
    console.error('Error al eliminar el curso:', err);
    alert('Ocurrió un error al intentar eliminar el curso: ' + (err.message || err));
  }
}

window.deleteCourse = deleteCourse;

// --- CONTROLADOR GLOBAL DE ERRORES (DIAGNÓSTICO) ---
window.addEventListener('unhandledrejection', event => {
  console.error('Unhandled promise rejection:', event.reason);
  showGlobalError('Error en la base de datos o aplicación: ' + (event.reason ? event.reason.message || event.reason : 'Error desconocido'));
});

window.addEventListener('error', event => {
  console.error('Unhandled runtime error:', event.error);
  showGlobalError('Error de ejecución: ' + (event.error ? event.error.message || event.error : event.message));
});

function showGlobalError(message) {
  let container = document.getElementById('global-error-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'global-error-container';
    container.style.position = 'fixed';
    container.style.top = '10px';
    container.style.left = '50%';
    container.style.transform = 'translateX(-50%)';
    container.style.background = 'rgba(220, 53, 69, 0.95)';
    container.style.color = '#fff';
    container.style.padding = '12px 24px';
    container.style.borderRadius = '8px';
    container.style.boxShadow = '0 4px 15px rgba(0,0,0,0.3)';
    container.style.zIndex = '10000';
    container.style.fontSize = '14px';
    container.style.fontFamily = 'sans-serif';
    container.style.display = 'flex';
    container.style.alignItems = 'center';
    container.style.gap = '10px';
    document.body.appendChild(container);
  }
  container.innerHTML = `<i class="fas fa-exclamation-triangle"></i> <span>${message}</span> <button onclick="this.parentElement.remove()" style="background:none;border:none;color:#fff;cursor:pointer;font-weight:bold;margin-left:10px;">&times;</button>`;
}

// =========================================================================
// === MÓDULO DE CLASES EN VIVO & CALENDARIO INTERACTIVO (ZOOM) =============
// =========================================================================

let calCurrentDate = new Date();
let calSelectedDate = null;
let currentAgendaFilter = 'upcoming';
let cachedLiveSessions = [];

// Cambiar subtab del estudiante (Mis Cursos vs Clases en Vivo & Calendario vs Anuncios)
function switchStudentSubtab(subtab) {
  const btnHw = document.getElementById('btn-subtab-homework');
  const subviewHw = document.getElementById('subview-student-homework');
  const btnChat = document.getElementById('btn-subtab-chat');
  const subviewChat = document.getElementById('subview-student-chat');

  if (DOM.btnSubtabCourses) DOM.btnSubtabCourses.classList.remove('active');
  if (DOM.btnSubtabCalendar) DOM.btnSubtabCalendar.classList.remove('active');
  if (DOM.btnSubtabAnnouncements) DOM.btnSubtabAnnouncements.classList.remove('active');
  if (btnHw) btnHw.classList.remove('active');
  if (btnChat) btnChat.classList.remove('active');

  if (DOM.subviewStudentCourses) DOM.subviewStudentCourses.style.display = 'none';
  if (DOM.subviewStudentCalendar) DOM.subviewStudentCalendar.style.display = 'none';
  if (DOM.subviewStudentAnnouncements) DOM.subviewStudentAnnouncements.style.display = 'none';
  if (subviewHw) subviewHw.style.display = 'none';
  if (subviewChat) subviewChat.style.display = 'none';

  if (subtab === 'courses') {
    if (DOM.btnSubtabCourses) DOM.btnSubtabCourses.classList.add('active');
    if (DOM.subviewStudentCourses) DOM.subviewStudentCourses.style.display = 'block';
  } else if (subtab === 'calendar') {
    if (DOM.btnSubtabCalendar) DOM.btnSubtabCalendar.classList.add('active');
    if (DOM.subviewStudentCalendar) DOM.subviewStudentCalendar.style.display = 'block';
    refreshLiveSessionsData();
  } else if (subtab === 'announcements') {
    if (DOM.btnSubtabAnnouncements) DOM.btnSubtabAnnouncements.classList.add('active');
    if (DOM.subviewStudentAnnouncements) DOM.subviewStudentAnnouncements.style.display = 'block';
    refreshStudentAnnouncements();
  } else if (subtab === 'homework') {
    if (btnHw) btnHw.classList.add('active');
    if (subviewHw) subviewHw.style.display = 'block';
    loadStudentHomeworkTab();
  } else if (subtab === 'chat') {
    if (btnChat) btnChat.classList.add('active');
    if (subviewChat) subviewChat.style.display = 'block';
    loadStudentChatView();
  }

  document.querySelectorAll('#mobile-bottom-nav .mobile-nav-item').forEach(item => {
    item.classList.toggle('active', item.getAttribute('data-subtab') === subtab);
  });
}
window.switchStudentSubtab = switchStudentSubtab;

// Sincronizar badges de notificaciones del menú superior al menú inferior móvil
(function initMobileBottomNavBadgeSync() {
  const pairs = [
    ['student-calendar-live-dot', 'mobile-nav-live-dot', true],
    ['student-announcements-badge', 'mobile-nav-announcements-badge', false],
    ['student-homework-badge', 'mobile-nav-homework-badge', false],
    ['student-chat-badge', 'mobile-nav-chat-badge', false]
  ];
  const syncAll = () => {
    pairs.forEach(([srcId, dstId, isDot]) => {
      const src = document.getElementById(srcId);
      const dst = document.getElementById(dstId);
      if (!src || !dst) return;
      const visible = src.style.display !== 'none' && src.style.display !== '';
      dst.style.display = visible ? 'inline-block' : 'none';
      if (!isDot) dst.textContent = src.textContent;
    });
  };
  const setupObserver = () => {
    const subtabs = document.querySelector('.student-subtabs');
    if (!subtabs) return;
    syncAll();
    const obs = new MutationObserver(syncAll);
    obs.observe(subtabs, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupObserver);
  } else {
    setupObserver();
  }
})();

// Cargar sesiones de la BD y actualizar vistas
async function refreshLiveSessionsData() {
  try {
    cachedLiveSessions = await db.getLiveSessions();
  } catch (e) {
    console.warn('Error al cargar sesiones en vivo:', e);
    cachedLiveSessions = [];
  }
  checkActiveLiveBanner();
  renderCalendar();
  renderStudentLiveSessions();
}

// Banner de Alerta para clases que están ocurriendo AHORA MISMO
function checkActiveLiveBanner() {
  const now = new Date();
  const activeSession = cachedLiveSessions.find(s => {
    const start = new Date(s.start_time);
    const end = new Date(start.getTime() + (s.duration_minutes || 60) * 60000);
    return now >= start && now <= end;
  });

  if (activeSession) {
    if (DOM.studentCalendarLiveDot) DOM.studentCalendarLiveDot.style.display = 'inline-block';
    if (DOM.studentLiveAlertBanner) {
      DOM.studentLiveAlertBanner.style.display = 'flex';
      DOM.studentLiveAlertBanner.innerHTML = `
        <div class="live-alert-content">
          <div class="live-indicator-pulsing"></div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; font-weight: 700; color: #ef4444; letter-spacing: 0.5px;">
              🔴 Sesión en Vivo Activa Ahora Mismo
            </div>
            <strong style="color: var(--text-primary); font-size: 1.05rem;">${activeSession.title}</strong>
            <div style="font-size: 0.82rem; color: var(--text-secondary); margin-top: 2px;">
              <i class="fas fa-book"></i> ${activeSession.course_title || 'Clase General'} &bull; <i class="fas fa-user-tie"></i> ${activeSession.instructor_name}
            </div>
          </div>
        </div>
        <a href="${activeSession.zoom_url}" target="_blank" rel="noopener noreferrer" class="btn-zoom-join">
          <i class="fas fa-video"></i> Entrar a Zoom Ahora
        </a>
      `;
    }
  } else {
    if (DOM.studentCalendarLiveDot) DOM.studentCalendarLiveDot.style.display = 'none';
    if (DOM.studentLiveAlertBanner) DOM.studentLiveAlertBanner.style.display = 'none';
  }
}

// --- CALENDARIO MENSUAL ---

function changeCalendarMonth(delta) {
  calCurrentDate.setMonth(calCurrentDate.getMonth() + delta);
  renderCalendar();
}

function goToCalendarToday() {
  calCurrentDate = new Date();
  calSelectedDate = new Date();
  renderCalendar();
  renderStudentLiveSessions();
}

function renderCalendar() {
  if (!DOM.calendarDaysGrid || !DOM.calendarMonthLabel) return;

  const year = calCurrentDate.getFullYear();
  const month = calCurrentDate.getMonth();

  const monthNames = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  DOM.calendarMonthLabel.textContent = `${monthNames[month]} ${year}`;

  const firstDayIndex = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const today = new Date();
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;

  let daysHtml = '';

  for (let i = firstDayIndex - 1; i >= 0; i--) {
    daysHtml += `<div class="cal-day-cell other-month">${prevMonthDays - i}</div>`;
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const isToday = isCurrentMonth && today.getDate() === day;
    const isSelected = calSelectedDate &&
      calSelectedDate.getFullYear() === year &&
      calSelectedDate.getMonth() === month &&
      calSelectedDate.getDate() === day;

    const sessionsOnDay = cachedLiveSessions.filter(s => {
      const sDate = new Date(s.start_time);
      return sDate.getFullYear() === year && sDate.getMonth() === month && sDate.getDate() === day;
    });

    const hasSession = sessionsOnDay.length > 0;
    const hasLiveNow = sessionsOnDay.some(s => {
      const start = new Date(s.start_time);
      const end = new Date(start.getTime() + (s.duration_minutes || 60) * 60000);
      return today >= start && today <= end;
    });

    let cellClasses = ['cal-day-cell'];
    if (isToday) cellClasses.push('is-today');
    if (isSelected) cellClasses.push('is-selected');
    if (hasSession) cellClasses.push('has-session');
    if (hasLiveNow) cellClasses.push('has-live-now');

    daysHtml += `
      <div class="${cellClasses.join(' ')}" onclick="selectCalendarDate(${year}, ${month}, ${day})">
        ${day}
      </div>
    `;
  }

  const totalSlots = firstDayIndex + daysInMonth;
  const remainingSlots = (7 - (totalSlots % 7)) % 7;
  for (let i = 1; i <= remainingSlots; i++) {
    daysHtml += `<div class="cal-day-cell other-month">${i}</div>`;
  }

  DOM.calendarDaysGrid.innerHTML = daysHtml;
}

window.selectCalendarDate = function(year, month, day) {
  calSelectedDate = new Date(year, month, day);
  currentAgendaFilter = 'all';
  if (DOM.btnFilterUpcoming) DOM.btnFilterUpcoming.classList.remove('active');
  if (DOM.btnFilterAll) DOM.btnFilterAll.classList.add('active');
  renderCalendar();
  renderStudentLiveSessions();
};

function setAgendaFilter(filter) {
  currentAgendaFilter = filter;
  if (filter === 'upcoming') {
    calSelectedDate = null;
    if (DOM.btnFilterUpcoming) DOM.btnFilterUpcoming.classList.add('active');
    if (DOM.btnFilterAll) DOM.btnFilterAll.classList.remove('active');
  } else {
    if (DOM.btnFilterAll) DOM.btnFilterAll.classList.add('active');
    if (DOM.btnFilterUpcoming) DOM.btnFilterUpcoming.classList.remove('active');
  }
  renderCalendar();
  renderStudentLiveSessions();
}

// Renderizar la lista de Clases en Vivo en el Portal de Estudiantes
function renderStudentLiveSessions() {
  if (!DOM.studentLiveSessionsList) return;

  const now = new Date();
  let list = [...cachedLiveSessions];

  if (calSelectedDate) {
    list = list.filter(s => {
      const sDate = new Date(s.start_time);
      return sDate.getFullYear() === calSelectedDate.getFullYear() &&
             sDate.getMonth() === calSelectedDate.getMonth() &&
             sDate.getDate() === calSelectedDate.getDate();
    });
  } else if (currentAgendaFilter === 'upcoming') {
    list = list.filter(s => {
      const end = new Date(new Date(s.start_time).getTime() + (s.duration_minutes || 60) * 60000);
      return end >= now;
    });
  }

  if (list.length === 0) {
    const emptyMsg = calSelectedDate
      ? `No hay clases programadas para el ${calSelectedDate.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })}.`
      : 'No hay clases en vivo programadas próximamente.';

    DOM.studentLiveSessionsList.innerHTML = `
      <div style="text-align: center; padding: 40px 20px; color: var(--text-secondary);">
        <i class="fas fa-calendar-times fa-3x" style="opacity: 0.3; margin-bottom: 12px;"></i>
        <p style="font-size: 0.95rem;">${emptyMsg}</p>
        ${calSelectedDate ? '<button class="btn btn-outline-sm" onclick="setAgendaFilter(\'upcoming\')" style="margin-top: 10px;">Ver todas las próximas</button>' : ''}
      </div>
    `;
    return;
  }

  let html = '';
  list.forEach(s => {
    const start = new Date(s.start_time);
    const end = new Date(start.getTime() + (s.duration_minutes || 60) * 60000);
    const isLiveNow = now >= start && now <= end;
    const isPast = now > end;

    let statusPill = '';
    let countdownText = '';

    if (isLiveNow) {
      statusPill = '<span class="live-status-pill status-live"><span class="live-indicator-pulsing" style="width:8px;height:8px;"></span> EN VIVO AHORA</span>';
    } else if (isPast) {
      statusPill = '<span class="live-status-pill status-past"><i class="fas fa-check"></i> Finalizada</span>';
    } else {
      const diffMs = start - now;
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      const diffDays = Math.floor(diffHours / 24);
      if (diffDays > 0) {
        countdownText = `En ${diffDays} día${diffDays > 1 ? 's' : ''}`;
      } else if (diffHours > 0) {
        countdownText = `En ${diffHours} hora${diffHours > 1 ? 's' : ''}`;
      } else {
        const diffMins = Math.floor(diffMs / (1000 * 60));
        countdownText = `En ${diffMins} min`;
      }
      statusPill = `<span class="live-status-pill status-upcoming"><i class="far fa-clock"></i> ${countdownText}</span>`;
    }

    const dateFormatted = start.toLocaleDateString('es-MX', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit'
    });

    const gcalUrl = generateGoogleCalendarUrl(s);

    html += `
      <div class="live-session-card ${isLiveNow ? 'is-live-card' : ''}">
        <div class="live-session-card-top">
          <div>
            <div class="live-session-course-tag"><i class="fas fa-book"></i> ${s.course_title || 'Curso General'}</div>
            <h4 class="live-session-title">${s.title}</h4>
          </div>
          ${statusPill}
        </div>

        <div class="live-session-meta-row">
          <div class="live-session-meta-item"><i class="fas fa-calendar-alt" style="color: var(--accent-color);"></i> ${dateFormatted}</div>
          <div class="live-session-meta-item"><i class="fas fa-stopwatch" style="color: var(--accent-color);"></i> ${s.duration_minutes || 60} minutos</div>
          <div class="live-session-meta-item"><i class="fas fa-chalkboard-teacher" style="color: var(--accent-color);"></i> ${s.instructor_name}</div>
        </div>

        ${s.description ? `<div class="live-session-desc"><i class="fas fa-info-circle"></i> ${s.description}</div>` : ''}

        <div class="live-session-actions-bar">
          <div class="live-credentials-box">
            ${s.meeting_id ? `<span class="credential-chip"><strong>ID:</strong> ${s.meeting_id}</span>` : ''}
            ${s.passcode ? `<span class="credential-chip"><strong>Código:</strong> ${s.passcode}</span>` : ''}
          </div>
          
          <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
            <a href="${gcalUrl}" target="_blank" rel="noopener noreferrer" class="btn-gcal-sync" title="Agregar recordatorio a Google Calendar">
              <i class="fab fa-google"></i> Calendario
            </a>
            <a href="${s.zoom_url}" target="_blank" rel="noopener noreferrer" class="btn-zoom-join">
              <i class="fas fa-video"></i> ${isLiveNow ? 'Entrar a Zoom Ahora' : 'Unirse a Zoom'}
            </a>
          </div>
        </div>
      </div>
    `;
  });

  DOM.studentLiveSessionsList.innerHTML = html;
}

// Generador de Enlace para Google Calendar
function generateGoogleCalendarUrl(session) {
  const start = new Date(session.start_time);
  const end = new Date(start.getTime() + (session.duration_minutes || 60) * 60000);

  const formatGCalDate = (d) => d.toISOString().replace(/-|:|\.\d+/g, '');

  const text = encodeURIComponent(session.title + ' - Clase en Vivo CentralEdu');
  const dates = `${formatGCalDate(start)}/${formatGCalDate(end)}`;
  const details = encodeURIComponent(
    (session.description ? session.description + '\n\n' : '') +
    'Enlace de Zoom: ' + session.zoom_url +
    (session.meeting_id ? '\nID de Reunión: ' + session.meeting_id : '') +
    (session.passcode ? '\nCódigo de Acceso: ' + session.passcode : '')
  );
  const location = encodeURIComponent(session.zoom_url);

  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${dates}&details=${details}&location=${location}`;
}

// --- GESTIÓN DE SESIONES EN VIVO POR EL INSTRUCTOR ---

async function loadInstructorLiveSessions() {
  if (!DOM.insLiveSessionsTableBody) return;
  DOM.insLiveSessionsTableBody.innerHTML = `
    <tr>
      <td colspan="6" style="text-align: center; padding: 25px; color: var(--text-secondary);">
        <i class="fas fa-spinner fa-spin"></i> Cargando clases programadas...
      </td>
    </tr>
  `;

  try {
    const allSessions = await db.getLiveSessions();
    cachedLiveSessions = (allSessions || []).filter(s => isOwnedByCurrentInstructor(s.instructor_name));
  } catch (e) {
    cachedLiveSessions = [];
  }

  const tbody = DOM.insLiveSessionsTableBody;
  const cardsMobile = DOM.insLiveCardsMobile;

  if (cachedLiveSessions.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; padding: 30px; color: var(--text-secondary);">
          No tienes ninguna clase en vivo programada aún. Haz clic en <strong>"Programar Clase en Vivo"</strong> para crear la primera.
        </td>
      </tr>
    `;
    if (cardsMobile) {
      cardsMobile.innerHTML = `
        <div style="text-align: center; padding: 25px; color: var(--text-secondary);">
          No hay clases en vivo programadas aún.
        </div>
      `;
    }
    return;
  }

  let rowsHtml = '';
  let cardsHtml = '';

  cachedLiveSessions.forEach(s => {
    const start = new Date(s.start_time);
    const dateFormatted = start.toLocaleDateString('es-MX', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });

    const safeTitle = (s.title || '').replace(/'/g, "\\'");

    rowsHtml += `
      <tr>
        <td><strong>${dateFormatted}</strong></td>
        <td>
          <strong>${s.title}</strong>
          ${s.description ? `<div style="font-size: 0.78rem; color: var(--text-secondary); max-width: 250px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${s.description}</div>` : ''}
        </td>
        <td><span class="badge" style="background: rgba(99, 102, 241, 0.15); color: var(--accent-color); border: 1px solid rgba(99, 102, 241, 0.3); font-size: 0.75rem;">${s.course_title || 'General'}</span></td>
        <td>${s.duration_minutes || 60} min</td>
        <td>
          <a href="${s.zoom_url}" target="_blank" rel="noopener noreferrer" style="color: #2D8CFF; text-decoration: underline; font-size: 0.82rem;">
            <i class="fas fa-external-link-alt"></i> Probar Zoom
          </a>
        </td>
        <td style="text-align: center; white-space: nowrap;">
          <button class="btn btn-secondary btn-sm" onclick="copyZoomInvite('${s.id}')" title="Copiar invitación completa para WhatsApp / Correo" style="padding: 4px 8px; font-size: 0.75rem; margin-right: 4px;">
            <i class="fas fa-copy"></i>
          </button>
          <button class="btn btn-secondary btn-sm" onclick="openLiveSessionModal('${s.id}')" title="Editar" style="padding: 4px 8px; font-size: 0.75rem; margin-right: 4px;">
            <i class="fas fa-edit"></i>
          </button>
          <button class="btn btn-danger btn-sm" onclick="deleteLiveSessionHandler('${s.id}', '${safeTitle}')" title="Eliminar" style="padding: 4px 8px; font-size: 0.75rem;">
            <i class="fas fa-trash"></i>
          </button>
        </td>
      </tr>
    `;

    cardsHtml += `
      <div class="ins-live-card">
        <div class="ins-live-card-title">${s.title}</div>
        <div class="ins-live-card-meta"><i class="fas fa-calendar-alt" style="color: var(--accent-color);"></i> ${dateFormatted} (${s.duration_minutes || 60} min)</div>
        <div class="ins-live-card-meta"><i class="fas fa-book" style="color: var(--accent-color);"></i> ${s.course_title || 'General'}</div>
        ${s.meeting_id ? `<div class="ins-live-card-meta"><i class="fas fa-id-card"></i> ID: ${s.meeting_id} &bull; Clave: ${s.passcode || 'N/A'}</div>` : ''}
        
        <div class="ins-live-card-actions">
          <a href="${s.zoom_url}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="background:#2D8CFF;border-color:#2D8CFF;font-size:0.78rem;">
            <i class="fas fa-video"></i> Abrir Zoom
          </a>
          <button class="btn btn-secondary btn-sm" onclick="copyZoomInvite('${s.id}')" style="font-size:0.78rem;">
            <i class="fas fa-copy"></i> Copiar
          </button>
          <button class="btn btn-secondary btn-sm" onclick="openLiveSessionModal('${s.id}')" style="font-size:0.78rem;">
            <i class="fas fa-edit"></i> Editar
          </button>
          <button class="btn btn-danger btn-sm" onclick="deleteLiveSessionHandler('${s.id}', '${safeTitle}')" style="font-size:0.78rem;">
            <i class="fas fa-trash"></i>
          </button>
        </div>
      </div>
    `;
  });

  tbody.innerHTML = rowsHtml;
  if (cardsMobile) cardsMobile.innerHTML = cardsHtml;
}

// Modal de Crear / Editar Sesión en Vivo
async function openLiveSessionModal(sessionId = null) {
  if (!DOM.modalLiveSession) return;

  if (DOM.liveSessionCourse) {
    try {
      const courses = await db.getCourses();
      let options = '<option value="">-- Sin curso específico (General) --</option>';
      courses.forEach(c => {
        options += `<option value="${c.id}">${c.title}</option>`;
      });
      DOM.liveSessionCourse.innerHTML = options;
    } catch (e) {
      console.warn('Error al cargar cursos para selector:', e);
    }
  }

  if (sessionId) {
    const session = cachedLiveSessions.find(s => s.id === sessionId);
    if (session) {
      if (DOM.modalLiveSessionTitle) DOM.modalLiveSessionTitle.innerHTML = '<i class="fas fa-edit" style="color: #2D8CFF;"></i> Editar Clase en Vivo';
      if (DOM.liveSessionId) DOM.liveSessionId.value = session.id;
      if (DOM.liveSessionTitle) DOM.liveSessionTitle.value = session.title || '';
      if (DOM.liveSessionCourse) DOM.liveSessionCourse.value = session.course_id || '';
      
      if (DOM.liveSessionDatetime && session.start_time) {
        const d = new Date(session.start_time);
        const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        DOM.liveSessionDatetime.value = localIso;
      }
      if (DOM.liveSessionDuration) DOM.liveSessionDuration.value = session.duration_minutes || 60;
      if (DOM.liveSessionZoomUrl) DOM.liveSessionZoomUrl.value = session.zoom_url || '';
      if (DOM.liveSessionMeetingId) DOM.liveSessionMeetingId.value = session.meeting_id || '';
      if (DOM.liveSessionPasscode) DOM.liveSessionPasscode.value = session.passcode || '';
      if (DOM.liveSessionDesc) DOM.liveSessionDesc.value = session.description || '';
    }
  } else {
    if (DOM.modalLiveSessionTitle) DOM.modalLiveSessionTitle.innerHTML = '<i class="fas fa-video" style="color: #2D8CFF;"></i> Programar Clase en Vivo';
    if (DOM.liveSessionId) DOM.liveSessionId.value = '';
    if (DOM.liveSessionTitle) DOM.liveSessionTitle.value = '';
    if (DOM.liveSessionCourse) DOM.liveSessionCourse.selectedIndex = 0;
    
    if (DOM.liveSessionDatetime) {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(19, 0, 0, 0);
      const localIso = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      DOM.liveSessionDatetime.value = localIso;
    }
    if (DOM.liveSessionDuration) DOM.liveSessionDuration.value = 60;
    if (DOM.liveSessionZoomUrl) DOM.liveSessionZoomUrl.value = '';
    if (DOM.liveSessionMeetingId) DOM.liveSessionMeetingId.value = '';
    if (DOM.liveSessionPasscode) DOM.liveSessionPasscode.value = '';
    if (DOM.liveSessionDesc) DOM.liveSessionDesc.value = '';
  }

  DOM.modalLiveSession.classList.add('active');
}

function closeLiveSessionModal() {
  if (DOM.modalLiveSession) DOM.modalLiveSession.classList.remove('active');
}

// Guardar sesión en vivo
async function submitLiveSession() {
  const title = (DOM.liveSessionTitle ? DOM.liveSessionTitle.value : '').trim();
  const courseId = DOM.liveSessionCourse ? DOM.liveSessionCourse.value : '';
  const datetimeVal = DOM.liveSessionDatetime ? DOM.liveSessionDatetime.value : '';
  const duration = parseInt(DOM.liveSessionDuration ? DOM.liveSessionDuration.value : 60, 10);
  const zoomUrl = (DOM.liveSessionZoomUrl ? DOM.liveSessionZoomUrl.value : '').trim();
  const meetingId = (DOM.liveSessionMeetingId ? DOM.liveSessionMeetingId.value : '').trim();
  const passcode = (DOM.liveSessionPasscode ? DOM.liveSessionPasscode.value : '').trim();
  const desc = (DOM.liveSessionDesc ? DOM.liveSessionDesc.value : '').trim();
  const editId = DOM.liveSessionId ? DOM.liveSessionId.value : '';

  if (!title) {
    alert('Por favor ingresa el título de la clase.');
    return;
  }
  if (!datetimeVal) {
    alert('Por favor selecciona la fecha y hora de inicio.');
    return;
  }
  if (!zoomUrl) {
    alert('Por favor ingresa el enlace de la reunión de Zoom.');
    return;
  }

  let courseTitle = 'Clase General';
  if (DOM.liveSessionCourse && DOM.liveSessionCourse.selectedIndex >= 0) {
    courseTitle = DOM.liveSessionCourse.options[DOM.liveSessionCourse.selectedIndex].text;
  }

  const sessionData = {
    id: editId || undefined,
    title,
    course_id: courseId,
    course_title: courseTitle,
    instructor_name: currentUser ? (currentUser.fullName || currentUser.username) : 'Instructor',
    start_time: new Date(datetimeVal).toISOString(),
    duration_minutes: duration,
    zoom_url: zoomUrl,
    meeting_id: meetingId,
    passcode,
    description: desc
  };

  try {
    if (DOM.btnSubmitLiveSession) {
      DOM.btnSubmitLiveSession.disabled = true;
      DOM.btnSubmitLiveSession.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';
    }

    await db.saveLiveSession(sessionData);

    let pushStatusMsg = '';
    let emailStatusMsg = '';
    if (!editId) {
      const startFormatted = new Date(sessionData.start_time).toLocaleString('es-MX', {
        dateStyle: 'medium',
        timeStyle: 'short'
      });

      const emailLines = [
        `Curso: ${courseTitle}`,
        `Fecha y hora: ${startFormatted}`,
        `Duración: ${duration} minutos`
      ];
      if (meetingId) emailLines.push(`ID de reunión: ${meetingId}`);
      if (passcode) emailLines.push(`Código de acceso: ${passcode}`);
      if (desc) emailLines.push(`\n${desc}`);

      try {
        const emailRes = await sendAnnouncementEmailNotification({
          title,
          content: emailLines.join('\n'),
          category: 'Clase en Vivo',
          action_url: zoomUrl,
          action_label: 'Unirse a la Clase en Vivo',
          instructor_name: sessionData.instructor_name
        });
        if (emailRes && emailRes.sent > 0) {
          emailStatusMsg = `\n📧 Correo enviado a ${emailRes.sent} alumno(s).`;
        }
      } catch (emailErr) {
        console.warn('No se pudo enviar correo de clase en vivo:', emailErr);
      }

      try {
        const pushRes = await sendAnnouncementPushNotification({
          title,
          content: `${courseTitle} · ${startFormatted}`,
          category: 'Clase en Vivo',
          action_url: zoomUrl
        });
        if (pushRes && pushRes.sent > 0) {
          pushStatusMsg = `\n🔔 Notificación push enviada a ${pushRes.sent} dispositivo(s).`;
        }
      } catch (pushErr) {
        console.warn('No se pudo enviar push de clase en vivo:', pushErr);
      }
    }

    closeLiveSessionModal();
    alert('¡Clase en vivo guardada exitosamente!' + emailStatusMsg + pushStatusMsg);
    await refreshLiveSessionsData();
    loadInstructorLiveSessions();
  } catch (err) {
    console.error('Error al guardar sesión en vivo:', err);
    alert('Error al guardar la clase: ' + err.message);
  } finally {
    if (DOM.btnSubmitLiveSession) {
      DOM.btnSubmitLiveSession.disabled = false;
      DOM.btnSubmitLiveSession.innerHTML = '<i class="fas fa-save"></i> Guardar Clase en Vivo';
    }
  }
}

// Eliminar sesión en vivo
window.deleteLiveSessionHandler = async function(id, title) {
  if (!confirm(`¿Estás seguro de que deseas eliminar la clase en vivo "${title}"?`)) {
    return;
  }
  try {
    await db.deleteLiveSession(id);
    await refreshLiveSessionsData();
    loadInstructorLiveSessions();
  } catch (err) {
    alert('Error al eliminar la sesión: ' + err.message);
  }
};

// Copiar enlace de invitación para WhatsApp / Redes
window.copyZoomInvite = function(sessionId) {
  const session = cachedLiveSessions.find(s => s.id === sessionId);
  if (!session) return;

  const start = new Date(session.start_time);
  const dateFormatted = start.toLocaleDateString('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit'
  });

  const inviteText = `🕊️ *CentralEdu - Invitación a Clase en Vivo*\n\n` +
    `📌 *Tema:* ${session.title}\n` +
    `📚 *Curso:* ${session.course_title || 'General'}\n` +
    `🗓️ *Fecha:* ${dateFormatted}\n` +
    `⏱️ *Duración:* ${session.duration_minutes || 60} minutos\n\n` +
    `🎥 *Unirse a Zoom:* ${session.zoom_url}\n` +
    (session.meeting_id ? `🆔 *ID de Reunión:* ${session.meeting_id}\n` : '') +
    (session.passcode ? `🔑 *Código de Acceso:* ${session.passcode}\n` : '') +
    (session.description ? `\n📝 *Notas:* ${session.description}\n` : '') +
    `\n¡Te esperamos puntualmente!`;

  navigator.clipboard.writeText(inviteText)
    .then(() => alert('¡Invitación copiada al portapapeles! Ya puedes pegarla en WhatsApp, Telegram o enviarla por correo.'))
    .catch(() => {
      openPromptActionModal({
        title: 'Copiar Invitación de Clase',
        subtitle: 'Selecciona y copia el mensaje para compartirlo en WhatsApp o correo:',
        label: 'Texto de invitación',
        defaultValue: inviteText,
        multiline: true,
        iconClass: 'fas fa-share-alt',
        iconColor: '#3b82f6',
        confirmText: 'Listo'
      });
    });
};

window.switchStudentSubtab = switchStudentSubtab;
window.changeCalendarMonth = changeCalendarMonth;
window.goToCalendarToday = goToCalendarToday;
window.setAgendaFilter = setAgendaFilter;
window.openLiveSessionModal = openLiveSessionModal;
window.closeLiveSessionModal = closeLiveSessionModal;
window.switchInstructorTab = switchInstructorTab;
window.loadInstructorLiveSessions = loadInstructorLiveSessions;

// ==================== TABLÓN DE ANUNCIOS Y NOTICIAS ====================
let cachedAnnouncements = [];

function getAnnouncementCategoryInfo(cat) {
  const c = (cat || 'General').toLowerCase();
  if (c.includes('vivo') || c.includes('zoom')) {
    return { name: 'Clase en Vivo', icon: 'fas fa-video', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)', border: 'rgba(239, 68, 68, 0.35)' };
  }
  if (c.includes('curso')) {
    return { name: 'Nuevo Curso', icon: 'fas fa-rocket', color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.15)', border: 'rgba(139, 92, 246, 0.35)' };
  }
  if (c.includes('material') || c.includes('recurso')) {
    return { name: 'Material de Estudio', icon: 'fas fa-folder-open', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)', border: 'rgba(16, 185, 129, 0.35)' };
  }
  if (c.includes('importante') || c.includes('urgente')) {
    return { name: 'Importante', icon: 'fas fa-exclamation-triangle', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)', border: 'rgba(245, 158, 11, 0.35)' };
  }
  return { name: 'General', icon: 'fas fa-bullhorn', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.15)', border: 'rgba(56, 189, 248, 0.35)' };
}

function formatAnnouncementDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return iso || '';
  }
}

function getSeenAnnouncementIds(userId) {
  if (!userId) return new Set();
  try {
    const raw = localStorage.getItem(`edutrack_seen_announcements_${userId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch (e) {
    return new Set();
  }
}

function markAnnouncementsAsSeen(userId, ids) {
  if (!userId || !Array.isArray(ids) || ids.length === 0) return;
  try {
    const seen = getSeenAnnouncementIds(userId);
    ids.forEach(id => { if (id) seen.add(id); });
    localStorage.setItem(`edutrack_seen_announcements_${userId}`, JSON.stringify(Array.from(seen)));
  } catch (e) {}
}

async function refreshStudentAnnouncements() {
  try {
    cachedAnnouncements = await db.getAnnouncements();
  } catch (e) {
    console.warn('Error al cargar anuncios:', e);
    cachedAnnouncements = [];
  }

  const assignedIds = Array.isArray(currentUser?.assignedCourses) ? currentUser.assignedCourses : [];
  const visibleAnnouncements = (cachedAnnouncements || []).filter(ann => {
    if (!ann.course_id) return true;
    return assignedIds.includes(ann.course_id);
  });

  const subviewAnn = DOM.subviewStudentAnnouncements || document.getElementById('subview-student-announcements');
  const isViewingAnnouncementsTab = subviewAnn && subviewAnn.style.display !== 'none';
  if (currentUser && isViewingAnnouncementsTab && visibleAnnouncements.length > 0) {
    markAnnouncementsAsSeen(currentUser.id, visibleAnnouncements.map(a => a.id));
  }

  // 1. Actualizar badge de conteo solo con los anuncios no vistos
  if (DOM.studentAnnouncementsBadge) {
    const seenIds = currentUser ? getSeenAnnouncementIds(currentUser.id) : new Set();
    const unreadCount = visibleAnnouncements.filter(a => !seenIds.has(a.id)).length;
    if (unreadCount > 0) {
      DOM.studentAnnouncementsBadge.textContent = unreadCount;
      DOM.studentAnnouncementsBadge.style.display = 'inline-block';
    } else {
      DOM.studentAnnouncementsBadge.style.display = 'none';
    }
  }

  // 2. Banner de anuncio reciente / fijado en "Mis Cursos"
  if (DOM.studentRecentAnnouncementBanner) {
    const dismissedId = sessionStorage.getItem('edutrack_dismissed_announcement_id');
    const topAnnouncement = visibleAnnouncements.find(a => a.id !== dismissedId);

    if (topAnnouncement) {
      const catInfo = getAnnouncementCategoryInfo(topAnnouncement.category);
      const isPinnedBadge = topAnnouncement.is_pinned ? `<span class="pinned-badge"><i class="fas fa-thumbtack"></i> Fijado</span>` : '';
      const courseBadge = topAnnouncement.course_title
        ? `<span class="badge" style="font-size:0.72rem;background:rgba(59,130,246,0.12);color:var(--primary-color);border:1px solid rgba(59,130,246,0.25);padding:2px 8px;"><i class="fas fa-book" style="margin-right:4px;"></i>${escapeChatHtml(topAnnouncement.course_title)}</span>`
        : '';
      const actionBtn = topAnnouncement.action_url ? `
        <a href="${topAnnouncement.action_url}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="padding: 6px 14px; font-size: 0.82rem; white-space: nowrap; margin-top: 8px;">
          ${topAnnouncement.action_label || 'Ver más'} <i class="fas fa-external-link-alt" style="margin-left: 4px;"></i>
        </a>
      ` : '';

      DOM.studentRecentAnnouncementBanner.style.display = 'block';
      DOM.studentRecentAnnouncementBanner.innerHTML = `
        <div class="student-recent-announcement-card">
          <div class="announcement-icon-bubble" style="background: ${catInfo.bg}; color: ${catInfo.color}; border: 1px solid ${catInfo.border};">
            <i class="${catInfo.icon}"></i>
          </div>
          <div style="flex: 1; min-width: 0;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px;">
              <span class="announcement-badge" style="background: ${catInfo.bg}; color: ${catInfo.color}; border: 1px solid ${catInfo.border};">
                <i class="${catInfo.icon}"></i> ${catInfo.name}
              </span>
              ${courseBadge}
              ${isPinnedBadge}
              <span style="font-size: 0.78rem; color: var(--text-secondary); margin-left: auto;">
                <i class="far fa-clock"></i> ${formatAnnouncementDate(topAnnouncement.created_at)}
              </span>
            </div>
            <strong style="color: var(--text-primary); font-size: 1rem; display: block; margin-bottom: 4px;">${topAnnouncement.title}</strong>
            <p style="color: var(--text-secondary); font-size: 0.88rem; margin: 0; line-height: 1.45; max-height: 4.5em; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;">
              ${topAnnouncement.content}
            </p>
            <div style="display: flex; align-items: center; gap: 12px; margin-top: 8px; flex-wrap: wrap;">
              ${actionBtn}
              <button class="btn btn-secondary btn-sm" onclick="switchStudentSubtab('announcements')" style="padding: 6px 12px; font-size: 0.82rem;">
                <i class="fas fa-bullhorn"></i> Ver todos los comunicados
              </button>
            </div>
          </div>
          <button class="btn-icon" onclick="dismissRecentAnnouncementBanner('${topAnnouncement.id}')" title="Descartar este aviso" style="color: var(--text-secondary); margin-left: 8px;">
            <i class="fas fa-times"></i>
          </button>
        </div>
      `;
    } else {
      DOM.studentRecentAnnouncementBanner.style.display = 'none';
      DOM.studentRecentAnnouncementBanner.innerHTML = '';
    }
  }

  // 3. Grid completo de anuncios en la subvista "Anuncios & Noticias"
  if (DOM.studentAnnouncementsGrid) {
    if (visibleAnnouncements.length === 0) {
      DOM.studentAnnouncementsGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1/-1; padding: 50px 20px;">
          <i class="fas fa-bullhorn" style="font-size: 3rem; color: var(--text-secondary); opacity: 0.5; margin-bottom: 15px;"></i>
          <h3>No hay anuncios por ahora</h3>
          <p>Tu instructor o coordinación publicarán aquí los avisos de tus materias y comunicados generales.</p>
        </div>
      `;
      return;
    }

    DOM.studentAnnouncementsGrid.innerHTML = visibleAnnouncements.map(ann => {
      const catInfo = getAnnouncementCategoryInfo(ann.category);
      const isPinnedBadge = ann.is_pinned ? `<span class="pinned-badge"><i class="fas fa-thumbtack"></i> Fijado</span>` : '';
      const courseBadge = ann.course_title
        ? `<span class="badge" style="font-size:0.72rem;background:rgba(59,130,246,0.12);color:var(--primary-color);border:1px solid rgba(59,130,246,0.25);padding:2px 8px;"><i class="fas fa-book" style="margin-right:4px;"></i>${escapeChatHtml(ann.course_title)}</span>`
        : '';
      const actionBtn = ann.action_url ? `
        <a href="${ann.action_url}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="align-self: flex-start; margin-top: auto; padding: 8px 16px; font-size: 0.85rem;">
          ${ann.action_label || 'Ver más detalles'} <i class="fas fa-external-link-alt" style="margin-left: 4px;"></i>
        </a>
      ` : '';

      const canManageAnn = currentUser && (currentUser.role === 'admin' || currentUser.id === 'admin' || currentUser.role === 'coordinator');
      const safeAnnTitleAttr = (ann.title || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ');
      const manageBtns = canManageAnn ? `
        <div style="display: flex; align-items: center; gap: 8px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border-color); justify-content: flex-end;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="openAnnouncementModal('${ann.id}')" style="padding: 5px 12px; font-size: 0.8rem;">
            <i class="fas fa-edit"></i> Editar
          </button>
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteAnnouncementHandler('${ann.id}', '${safeAnnTitleAttr}')" style="padding: 5px 10px; font-size: 0.8rem;" title="Eliminar anuncio">
            <i class="fas fa-trash-alt"></i>
          </button>
        </div>
      ` : '';

      return `
        <div class="announcement-card ${ann.is_pinned ? 'is-pinned' : ''}">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 12px;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span class="announcement-badge" style="background: ${catInfo.bg}; color: ${catInfo.color}; border: 1px solid ${catInfo.border};">
                <i class="${catInfo.icon}"></i> ${catInfo.name}
              </span>
              ${courseBadge}
              ${isPinnedBadge}
            </div>
            <span style="font-size: 0.78rem; color: var(--text-secondary);">
              <i class="far fa-clock"></i> ${formatAnnouncementDate(ann.created_at)}
            </span>
          </div>
          <h3 style="color: var(--text-primary); font-size: 1.15rem; margin-bottom: 6px; font-weight: 700;">${escapeChatHtml(ann.title || '')}</h3>
          <div style="font-size: 0.78rem; color: var(--accent-color); margin-bottom: 12px; display: flex; align-items: center; gap: 6px;">
            <i class="fas fa-user-tie"></i> Publicado por: ${escapeChatHtml(ann.instructor_name || 'Instructor')}
          </div>
          <p class="announcement-content-text">${escapeChatHtml(ann.content || '')}</p>
          ${actionBtn}
          ${manageBtns}
        </div>
      `;
    }).join('');
  }
}

function dismissRecentAnnouncementBanner(annId) {
  sessionStorage.setItem('edutrack_dismissed_announcement_id', annId);
  if (DOM.studentRecentAnnouncementBanner) {
    DOM.studentRecentAnnouncementBanner.style.display = 'none';
  }
}
window.dismissRecentAnnouncementBanner = dismissRecentAnnouncementBanner;
window.refreshStudentAnnouncements = refreshStudentAnnouncements;

function renderAdminAnnouncementsSection(list) {
  const tbody = document.getElementById('admin-announcements-table-body');
  const cardsEl = document.getElementById('admin-announcements-cards-mobile');
  if (!tbody && !cardsEl) return;

  const items = Array.isArray(list) ? list : [];
  if (items.length === 0) {
    if (tbody) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-secondary); padding: 28px;">Aún no hay anuncios publicados. Haz clic en <strong>"Publicar Anuncio"</strong> para crear uno.</td></tr>';
    }
    if (cardsEl) {
      cardsEl.innerHTML = '<div style="text-align: center; color: var(--text-secondary); padding: 20px;">Aún no hay anuncios publicados.</div>';
    }
    return;
  }

  let tableHtml = '';
  let cardsHtml = '';

  items.forEach(ann => {
    const catInfo = getAnnouncementCategoryInfo(ann.category);
    const dateFormatted = formatAnnouncementDate(ann.created_at);
    const isPinnedHtml = ann.is_pinned
      ? '<span class="pinned-badge"><i class="fas fa-thumbtack"></i> Sí</span>'
      : '<span style="color: var(--text-secondary); font-size: 0.8rem;">No</span>';
    const safeTitleJs = (ann.title || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ');
    const safeTitleHtml = escapeChatHtml(ann.title || '');
    const safeContentHtml = escapeChatHtml(ann.content || '');
    const safeAuthorHtml = escapeChatHtml(ann.instructor_name || 'Coordinación');
    const audienceBadge = ann.course_title
      ? `<span class="badge" style="font-size:0.7rem;background:rgba(59,130,246,0.12);color:var(--primary-color);border:1px solid rgba(59,130,246,0.25);padding:1px 7px;"><i class="fas fa-book"></i> ${escapeChatHtml(ann.course_title)}</span>`
      : '<span class="badge" style="font-size:0.7rem;background:rgba(16,185,129,0.12);color:#059669;border:1px solid rgba(16,185,129,0.25);padding:1px 7px;"><i class="fas fa-globe"></i> General (Todos)</span>';

    tableHtml += `
      <tr>
        <td style="white-space: nowrap; font-size: 0.85rem; color: var(--text-secondary);">${dateFormatted}</td>
        <td>
          <span class="announcement-badge" style="background: ${catInfo.bg}; color: ${catInfo.color}; border: 1px solid ${catInfo.border};">
            <i class="${catInfo.icon}"></i> ${catInfo.name}
          </span>
        </td>
        <td>
          <strong style="color: var(--text-primary); font-size: 0.95rem;">${safeTitleHtml}</strong>
          <div style="margin-top:4px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            ${audienceBadge}
            <span style="font-size:0.75rem; color: var(--text-secondary);"><i class="fas fa-user-tie"></i> ${safeAuthorHtml}</span>
          </div>
          <p style="color: var(--text-secondary); font-size: 0.82rem; margin: 4px 0 0 0; max-height: 2.8em; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;">
            ${safeContentHtml}
          </p>
          ${ann.action_url ? `<span style="font-size: 0.75rem; color: var(--accent-color); margin-top: 4px; display: inline-block;"><i class="fas fa-link"></i> ${escapeChatHtml(ann.action_label || ann.action_url)}</span>` : ''}
        </td>
        <td style="text-align: center;">${isPinnedHtml}</td>
        <td style="text-align: right; white-space: nowrap;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="openAnnouncementModal('${ann.id}')" title="Editar Anuncio" style="padding: 4px 10px; font-size: 0.78rem; margin-right: 5px;">
            <i class="fas fa-edit"></i> Editar
          </button>
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteAnnouncementHandler('${ann.id}', '${safeTitleJs}')" title="Eliminar Anuncio" style="padding: 4px 10px; font-size: 0.78rem;">
            <i class="fas fa-trash-alt"></i>
          </button>
        </td>
      </tr>
    `;

    cardsHtml += `
      <div class="ins-live-card">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; flex-wrap: wrap;">
          <span class="announcement-badge" style="background: ${catInfo.bg}; color: ${catInfo.color}; border: 1px solid ${catInfo.border};">
            <i class="${catInfo.icon}"></i> ${catInfo.name}
          </span>
          ${ann.is_pinned ? '<span class="pinned-badge"><i class="fas fa-thumbtack"></i> Fijado</span>' : ''}
          <span style="font-size: 0.78rem; color: var(--text-secondary); margin-left: auto;">${dateFormatted}</span>
        </div>
        <div class="ins-live-card-title">${safeTitleHtml}</div>
        <div style="margin: 4px 0 6px 0; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          ${audienceBadge}
          <span style="font-size:0.75rem; color: var(--text-secondary);"><i class="fas fa-user-tie"></i> ${safeAuthorHtml}</span>
        </div>
        <p style="color: var(--text-secondary); font-size: 0.85rem; margin: 6px 0; line-height: 1.4;">${safeContentHtml}</p>
        ${ann.action_url ? `<div style="font-size: 0.8rem; color: var(--accent-color); margin-bottom: 8px;"><i class="fas fa-link"></i> ${escapeChatHtml(ann.action_label || 'Enlace adjunto')}</div>` : ''}
        <div class="ins-live-card-actions">
          <button type="button" class="btn btn-secondary btn-sm" onclick="openAnnouncementModal('${ann.id}')" style="flex: 1;">
            <i class="fas fa-edit"></i> Editar
          </button>
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteAnnouncementHandler('${ann.id}', '${safeTitleJs}')" style="padding: 6px 12px;">
            <i class="fas fa-trash-alt"></i>
          </button>
        </div>
      </div>
    `;
  });

  if (tbody) tbody.innerHTML = tableHtml;
  if (cardsEl) cardsEl.innerHTML = cardsHtml;
}

async function loadAdminAnnouncements() {
  const tbody = document.getElementById('admin-announcements-table-body');
  const cardsEl = document.getElementById('admin-announcements-cards-mobile');
  if (!tbody && !cardsEl) return;
  try {
    const list = await db.getAnnouncements();
    cachedAnnouncements = Array.isArray(list) ? list : [];
    renderAdminAnnouncementsSection(cachedAnnouncements);
  } catch (e) {
    console.warn('Error al recargar anuncios en panel admin/coordinación:', e);
  }
}
window.loadAdminAnnouncements = loadAdminAnnouncements;

async function loadInstructorAnnouncements() {
  if (!DOM.insAnnouncementsTableBody) return;

  DOM.insAnnouncementsTableBody.innerHTML = '<tr><td colspan="5" style="text-align: center; padding: 25px;"><i class="fas fa-circle-notch fa-spin"></i> Cargando anuncios...</td></tr>';
  if (DOM.insAnnouncementsCardsMobile) {
    DOM.insAnnouncementsCardsMobile.innerHTML = '<div style="text-align:center; padding: 20px;"><i class="fas fa-circle-notch fa-spin"></i> Cargando anuncios...</div>';
  }

  let list = [];
  let coursesList = [];
  try {
    [list, coursesList] = await Promise.all([
      db.getAnnouncements().catch(() => []),
      db.getCourses().catch(() => [])
    ]);
    cachedAnnouncements = Array.isArray(list) ? list : [];
  } catch (e) {
    console.warn('Error al cargar anuncios para instructor:', e);
    list = [];
  }

  const isAdminOrCoord = currentUser && (currentUser.role === 'admin' || currentUser.id === 'admin' || currentUser.role === 'coordinator');
  if (!isAdminOrCoord && currentUser) {
    const myCourseIds = new Set((coursesList || []).filter(c => isOwnedByCurrentInstructor(c.instructor)).map(c => c.id));
    const myName = (currentUser.fullName || currentUser.username || '').trim().toLowerCase();
    list = list.filter(a =>
      (a.course_id && myCourseIds.has(a.course_id)) ||
      (!a.course_id && (a.instructor_name || '').trim().toLowerCase() === myName)
    );
  }

  if (list.length === 0) {
    DOM.insAnnouncementsTableBody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-secondary); padding: 35px;">No has publicado ningún anuncio aún. Haz clic en <strong>"+ Publicar Nuevo Anuncio"</strong> para empezar.</td></tr>';
    if (DOM.insAnnouncementsCardsMobile) {
      DOM.insAnnouncementsCardsMobile.innerHTML = '<div style="text-align: center; color: var(--text-secondary); padding: 25px;">No has publicado ningún anuncio aún.</div>';
    }
    return;
  }

  let tableHtml = '';
  let cardsHtml = '';

  list.forEach(ann => {
    const catInfo = getAnnouncementCategoryInfo(ann.category);
    const dateFormatted = formatAnnouncementDate(ann.created_at);
    const isPinnedHtml = ann.is_pinned 
      ? '<span class="pinned-badge"><i class="fas fa-thumbtack"></i> Sí</span>' 
      : '<span style="color: var(--text-secondary); font-size: 0.8rem;">No</span>';
    const safeTitle = (ann.title || '').replace(/'/g, "\\'");

    tableHtml += `
      <tr>
        <td style="white-space: nowrap; font-size: 0.85rem; color: var(--text-secondary);">${dateFormatted}</td>
        <td>
          <span class="announcement-badge" style="background: ${catInfo.bg}; color: ${catInfo.color}; border: 1px solid ${catInfo.border};">
            <i class="${catInfo.icon}"></i> ${catInfo.name}
          </span>
        </td>
        <td>
          <strong style="color: var(--text-primary); font-size: 0.95rem;">${ann.title}</strong>
          <div style="margin-top:3px;">
            <span class="badge" style="font-size:0.7rem;background:${ann.course_title ? 'rgba(59,130,246,0.12)' : 'rgba(16,185,129,0.12)'};color:${ann.course_title ? 'var(--primary-color)' : '#059669'};border:1px solid ${ann.course_title ? 'rgba(59,130,246,0.25)' : 'rgba(16,185,129,0.25)'};padding:1px 7px;">
              ${ann.course_title ? `<i class="fas fa-book"></i> ${escapeChatHtml(ann.course_title)}` : '<i class="fas fa-globe"></i> General (Todos)'}
            </span>
          </div>
          <p style="color: var(--text-secondary); font-size: 0.82rem; margin: 4px 0 0 0; max-height: 2.8em; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;">
            ${ann.content}
          </p>
          ${ann.action_url ? `<span style="font-size: 0.75rem; color: var(--accent-color); margin-top: 4px; display: inline-block;"><i class="fas fa-link"></i> ${ann.action_label || ann.action_url}</span>` : ''}
        </td>
        <td style="text-align: center;">${isPinnedHtml}</td>
        <td style="text-align: right; white-space: nowrap;">
          <button class="btn btn-secondary btn-sm" onclick="openAnnouncementModal('${ann.id}')" title="Editar Anuncio" style="padding: 4px 10px; font-size: 0.78rem; margin-right: 5px;">
            <i class="fas fa-edit"></i> Editar
          </button>
          <button class="btn btn-danger btn-sm" onclick="deleteAnnouncementHandler('${ann.id}', '${safeTitle}')" title="Eliminar Anuncio" style="padding: 4px 10px; font-size: 0.78rem;">
            <i class="fas fa-trash-alt"></i>
          </button>
        </td>
      </tr>
    `;

    cardsHtml += `
      <div class="ins-live-card">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px;">
          <span class="announcement-badge" style="background: ${catInfo.bg}; color: ${catInfo.color}; border: 1px solid ${catInfo.border};">
            <i class="${catInfo.icon}"></i> ${catInfo.name}
          </span>
          ${ann.is_pinned ? '<span class="pinned-badge"><i class="fas fa-thumbtack"></i> Fijado</span>' : ''}
          <span style="font-size: 0.78rem; color: var(--text-secondary); margin-left: auto;">${dateFormatted}</span>
        </div>
        <div class="ins-live-card-title">${ann.title}</div>
        <p style="color: var(--text-secondary); font-size: 0.85rem; margin: 6px 0; line-height: 1.4;">${ann.content}</p>
        ${ann.action_url ? `<div style="font-size: 0.8rem; color: var(--accent-color); margin-bottom: 8px;"><i class="fas fa-link"></i> ${ann.action_label || 'Enlace adjunto'}</div>` : ''}
        <div class="ins-live-card-actions">
          <button class="btn btn-secondary btn-sm" onclick="openAnnouncementModal('${ann.id}')" style="flex: 1;">
            <i class="fas fa-edit"></i> Editar
          </button>
          <button class="btn btn-danger btn-sm" onclick="deleteAnnouncementHandler('${ann.id}', '${safeTitle}')" style="padding: 6px 12px;">
            <i class="fas fa-trash-alt"></i>
          </button>
        </div>
      </div>
    `;
  });

  DOM.insAnnouncementsTableBody.innerHTML = tableHtml;
  if (DOM.insAnnouncementsCardsMobile) {
    DOM.insAnnouncementsCardsMobile.innerHTML = cardsHtml;
  }
}
window.loadInstructorAnnouncements = loadInstructorAnnouncements;

async function openAnnouncementModal(editId) {
  if (!DOM.modalAnnouncement) return;

  const courseSelect = document.getElementById('announcement-course-id');
  if (courseSelect) {
    let coursesList = [];
    try { coursesList = await db.getCourses(); } catch (e) {}
    const isAdminOrCoord = currentUser && (currentUser.role === 'admin' || currentUser.id === 'admin' || currentUser.role === 'coordinator');
    const options = [];
    if (isAdminOrCoord) {
      options.push('<option value="">📢 Todos los alumnos (Aviso General)</option>');
      (coursesList || []).forEach(c => {
        options.push(`<option value="${c.id}">📚 Solo curso: ${escapeChatHtml(c.title)}</option>`);
      });
    } else {
      const myCourses = (coursesList || []).filter(c => isOwnedByCurrentInstructor(c.instructor));
      if (myCourses.length === 0) {
        options.push('<option value="">⚠️ No tienes materias asignadas aún</option>');
      } else {
        myCourses.forEach(c => {
          options.push(`<option value="${c.id}">📚 ${escapeChatHtml(c.title)} (alumnos asignados)</option>`);
        });
      }
    }
    courseSelect.innerHTML = options.join('');
  }

  if (editId) {
    let ann = (cachedAnnouncements || []).find(a => a.id === editId);
    if (!ann) {
      try {
        cachedAnnouncements = await db.getAnnouncements();
        ann = (cachedAnnouncements || []).find(a => a.id === editId);
      } catch (e) {}
    }
    if (ann) {
      if (DOM.modalAnnouncementTitle) DOM.modalAnnouncementTitle.innerHTML = '<i class="fas fa-edit" style="color: var(--accent-color);"></i> Editar Anuncio';
      if (DOM.announcementId) DOM.announcementId.value = ann.id;
      if (DOM.announcementTitle) DOM.announcementTitle.value = ann.title || '';
      if (DOM.announcementCategory) DOM.announcementCategory.value = ann.category || 'General';
      if (courseSelect) courseSelect.value = ann.course_id || '';
      if (DOM.announcementIsPinned) DOM.announcementIsPinned.checked = Boolean(ann.is_pinned);
      if (DOM.announcementNotifyEmail) DOM.announcementNotifyEmail.checked = false;
      if (DOM.announcementContent) DOM.announcementContent.value = ann.content || '';
      if (DOM.announcementActionUrl) DOM.announcementActionUrl.value = ann.action_url || '';
      if (DOM.announcementActionLabel) DOM.announcementActionLabel.value = ann.action_label || '';
      if (DOM.btnSubmitAnnouncement) DOM.btnSubmitAnnouncement.innerHTML = '<i class="fas fa-save"></i> Guardar Cambios';
    }
  } else {
    if (DOM.modalAnnouncementTitle) DOM.modalAnnouncementTitle.innerHTML = '<i class="fas fa-bullhorn" style="color: var(--accent-color);"></i> Publicar Nuevo Anuncio';
    if (DOM.announcementId) DOM.announcementId.value = '';
    if (DOM.announcementTitle) DOM.announcementTitle.value = '';
    if (DOM.announcementCategory) DOM.announcementCategory.value = 'General';
    if (DOM.announcementIsPinned) DOM.announcementIsPinned.checked = false;
    if (DOM.announcementNotifyEmail) DOM.announcementNotifyEmail.checked = true;
    if (DOM.announcementContent) DOM.announcementContent.value = '';
    if (DOM.announcementActionUrl) DOM.announcementActionUrl.value = '';
    if (DOM.announcementActionLabel) DOM.announcementActionLabel.value = '';
    if (DOM.btnSubmitAnnouncement) DOM.btnSubmitAnnouncement.innerHTML = '<i class="fas fa-paper-plane"></i> Publicar Anuncio';
  }

  DOM.modalAnnouncement.classList.add('active');
}
window.openAnnouncementModal = openAnnouncementModal;

function closeAnnouncementModal() {
  if (DOM.modalAnnouncement) DOM.modalAnnouncement.classList.remove('active');
}
window.closeAnnouncementModal = closeAnnouncementModal;

const ANNOUNCEMENT_EMAIL_WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbx5PgOikS3ABSbtd3HxxenWgSgkVK-kmdRJ3NsMXdr-jxgQxMbEZ9qh1ZStHur4Vltr/exec';
const ANNOUNCEMENT_EMAIL_TOKEN = 'centraledu-avisos-2026';
const VAPID_PUBLIC_KEY = 'BNSsTNs24vq6sXgWRt1wpr8OYqLx_VoV-Vk00te7B-o--2AHHeHa7qt1EbO1jWg4Kv9uD6tzl1O40D5AKxYLzwU';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function updatePushButtonUI(btn) {
  if (!btn || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    btn.style.color = '#34d399';
    btn.title = 'Notificaciones activadas en este dispositivo';
  } else if (Notification.permission === 'denied') {
    btn.style.color = 'var(--text-secondary)';
    btn.title = 'Notificaciones bloqueadas en el navegador';
  } else {
    btn.style.color = '';
    btn.title = 'Activar notificaciones en este dispositivo';
  }
}

function initPushButton() {
  const btn = document.getElementById('btn-enable-push');
  if (!btn) return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return;
  }
  btn.style.display = 'inline-flex';
  updatePushButtonUI(btn);
  btn.addEventListener('click', () => enablePushNotifications(btn));
}

async function enablePushNotifications(btn) {
  try {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      alert('Tu navegador no soporta notificaciones push.');
      return;
    }

    const permission = await Notification.requestPermission();
    updatePushButtonUI(btn);

    if (permission !== 'granted') {
      alert('No se otorgó permiso para notificaciones. Puedes activarlo desde los ajustes del navegador.');
      return;
    }

    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
    }

    const subJson = subscription.toJSON();
    const userId = (typeof currentUser !== 'undefined' && currentUser && currentUser.id)
      ? String(currentUser.id)
      : 'anon';

    const { error } = await db.supabase.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint: subJson.endpoint,
        p256dh: subJson.keys?.p256dh || '',
        auth: subJson.keys?.auth || '',
        user_agent: navigator.userAgent.slice(0, 180),
        updated_at: new Date().toISOString()
      },
      { onConflict: 'endpoint' }
    );

    if (error) {
      console.warn('Error guardando suscripción push:', error.message);
      alert('Permiso activado, pero aún falta configurar las suscripciones de notificaciones en el servidor.');
      return;
    }

    updatePushButtonUI(btn);
    alert('¡Notificaciones activadas! Recibirás los avisos de CentralEdu en este dispositivo.');
  } catch (err) {
    console.error('Error al activar notificaciones push:', err);
    alert('No se pudieron activar las notificaciones: ' + (err.message || err));
  }
}

async function sendAnnouncementPushNotification(announcementData) {
  if (!db.supabase || !db.supabase.functions) return { sent: 0 };
  const fallbackUrl = (typeof window !== 'undefined' && window.location)
    ? (window.location.origin + window.location.pathname)
    : 'https://raul-torres777.github.io/edutrack-app/';

  const payload = {
    title: announcementData.title,
    body: announcementData.content,
    category: announcementData.category,
    url: announcementData.action_url || fallbackUrl
  };
  if (announcementData.target_user_id) {
    payload.target_user_id = String(announcementData.target_user_id);
    const { data, error } = await db.supabase.functions.invoke('send-push', { body: payload });
    if (error) throw error;
    return data || { sent: 0 };
  }

  if (announcementData.course_id) {
    const users = await db.getUsers().catch(() => []);
    const targetStudents = (users || []).filter(u =>
      u && u.role === 'student' && !u.isBlocked && !u.is_blocked &&
      Array.isArray(u.assignedCourses) && u.assignedCourses.includes(announcementData.course_id)
    );
    let totalSent = 0;
    await Promise.all(targetStudents.map(async u => {
      try {
        const { data } = await db.supabase.functions.invoke('send-push', {
          body: { ...payload, target_user_id: String(u.id) }
        });
        if (data && data.sent) totalSent += data.sent;
      } catch (e) {}
    }));
    return { sent: totalSent };
  }

  const { data, error } = await db.supabase.functions.invoke('send-push', {
    body: payload
  });
  if (error) throw error;
  return data || { sent: 0 };
}

/**
 * Envía notificación por correo electrónico a todos los alumnos registrados (o solo a los de una materia)
 * usando el Web App de Google Apps Script (centraledu.avisos@gmail.com).
 */
async function sendAnnouncementEmailNotification(announcementData) {
  const users = await db.getUsers();
  const targetCourseId = announcementData.course_id || '';
  const recipients = Array.from(
    new Set(
      (users || [])
        .filter(u => {
          if (!u || u.role !== 'student' || u.isBlocked || u.is_blocked) return false;
          if (typeof u.email !== 'string' || !u.email.includes('@')) return false;
          if (targetCourseId) {
            const assigned = Array.isArray(u.assignedCourses) ? u.assignedCourses : [];
            if (!assigned.includes(targetCourseId)) return false;
          }
          return true;
        })
        .map(u => u.email.trim().toLowerCase())
        .filter(email => email !== 'test@edutrack.com' && !email.endsWith('@edutrack.com'))
    )
  );

  if (recipients.length === 0) {
    return { sent: 0 };
  }

  const fallbackUrl = (typeof window !== 'undefined' && window.location)
    ? (window.location.origin + window.location.pathname)
    : 'https://raul-torres777.github.io/edutrack-app/';

  const payload = {
    token: ANNOUNCEMENT_EMAIL_TOKEN,
    title: announcementData.title,
    category: announcementData.category,
    content: announcementData.content,
    action_url: announcementData.action_url || fallbackUrl,
    action_label: announcementData.action_label || 'Ir a CentralEdu',
    instructor_name: announcementData.instructor_name || 'CentralEdu',
    recipients
  };

  await fetch(ANNOUNCEMENT_EMAIL_WEBHOOK_URL, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });

  return { sent: recipients.length };
}

async function submitAnnouncement() {
  const title = (DOM.announcementTitle ? DOM.announcementTitle.value : '').trim();
  const category = DOM.announcementCategory ? DOM.announcementCategory.value : 'General';
  const isPinned = DOM.announcementIsPinned ? DOM.announcementIsPinned.checked : false;
  const notifyEmail = DOM.announcementNotifyEmail ? DOM.announcementNotifyEmail.checked : false;
  const content = (DOM.announcementContent ? DOM.announcementContent.value : '').trim();
  const actionUrl = (DOM.announcementActionUrl ? DOM.announcementActionUrl.value : '').trim();
  const actionLabel = (DOM.announcementActionLabel ? DOM.announcementActionLabel.value : '').trim();
  const editId = DOM.announcementId ? DOM.announcementId.value : '';
  const courseSelect = document.getElementById('announcement-course-id');
  const courseId = courseSelect ? courseSelect.value : '';
  let courseTitle = '';
  if (courseId && courseSelect && courseSelect.selectedIndex >= 0) {
    courseTitle = courseSelect.options[courseSelect.selectedIndex].text
      .replace(/^📚\s*(Solo curso:\s*)?/i, '')
      .replace(/\s*\(alumnos asignados\)$/i, '')
      .trim();
  }

  const isAdminOrCoord = currentUser && (currentUser.role === 'admin' || currentUser.id === 'admin' || currentUser.role === 'coordinator');
  if (!isAdminOrCoord && !courseId) {
    alert('Como instructor, selecciona una de tus materias asignadas para enviar este aviso.');
    return;
  }

  if (!title) {
    alert('Por favor escribe el título del anuncio.');
    return;
  }
  if (!content) {
    alert('Por favor escribe el mensaje o contenido del anuncio.');
    return;
  }

  const instructorName = currentUser ? (currentUser.fullName || currentUser.username) : 'Instructor';
  const existingAnn = editId ? (cachedAnnouncements || []).find(a => a.id === editId) : null;
  const isEditing = Boolean(editId);

  const data = {
    id: editId || undefined,
    title,
    category,
    content,
    action_url: actionUrl,
    action_label: actionLabel,
    is_pinned: isPinned,
    instructor_name: (existingAnn && existingAnn.instructor_name) ? existingAnn.instructor_name : instructorName,
    course_id: courseId || null,
    course_title: courseTitle || '',
    created_at: (existingAnn && existingAnn.created_at) ? existingAnn.created_at : undefined
  };

  try {
    if (DOM.btnSubmitAnnouncement) {
      DOM.btnSubmitAnnouncement.disabled = true;
      DOM.btnSubmitAnnouncement.innerHTML = isEditing
        ? '<i class="fas fa-spinner fa-spin"></i> Guardando...'
        : '<i class="fas fa-spinner fa-spin"></i> Publicando...';
    }

    await db.saveAnnouncement(data);

    let emailStatusMsg = '';
    if (notifyEmail) {
      try {
        const res = await sendAnnouncementEmailNotification(data);
        if (res.sent > 0) {
          emailStatusMsg = `\n\n📧 Se envió notificación por correo a ${res.sent} alumno(s).`;
        } else {
          emailStatusMsg = '\n\n(No se encontraron alumnos con correo registrado para notificar.)';
        }
      } catch (emailErr) {
        console.warn('No se pudo enviar la notificación por correo:', emailErr);
        emailStatusMsg = '\n\n⚠️ El anuncio se guardó, pero hubo un problema al enviar los correos.';
      }
    }

    let pushStatusMsg = '';
    if (!isEditing) {
      try {
        const pushRes = await sendAnnouncementPushNotification(data);
        if (pushRes && pushRes.sent > 0) {
          pushStatusMsg = `\n🔔 Notificación push enviada a ${pushRes.sent} dispositivo(s).`;
        }
      } catch (pushErr) {
        console.warn('No se pudo enviar push notification:', pushErr);
      }
    }

    closeAnnouncementModal();
    const baseMsg = isEditing
      ? '¡Anuncio actualizado con éxito!'
      : '¡Anuncio publicado con éxito para todos tus alumnos!';
    alert(baseMsg + emailStatusMsg + pushStatusMsg);
    await refreshStudentAnnouncements();
    await loadInstructorAnnouncements();
    await loadAdminAnnouncements();
  } catch (err) {
    console.error('Error al guardar anuncio:', err);
    alert('Error al guardar el anuncio: ' + err.message);
  } finally {
    if (DOM.btnSubmitAnnouncement) {
      DOM.btnSubmitAnnouncement.disabled = false;
      DOM.btnSubmitAnnouncement.innerHTML = '<i class="fas fa-paper-plane"></i> Publicar Anuncio';
    }
  }
}
window.submitAnnouncement = submitAnnouncement;

async function deleteAnnouncementHandler(id, title) {
  if (!confirm(`¿Estás seguro de que deseas eliminar el anuncio "${title}"?`)) return;

  try {
    await db.deleteAnnouncement(id);
    alert('Anuncio eliminado correctamente.');
    await refreshStudentAnnouncements();
    await loadInstructorAnnouncements();
    await loadAdminAnnouncements();
  } catch (err) {
    console.error('Error al eliminar anuncio:', err);
    alert('Error al eliminar el anuncio: ' + err.message);
  }
}
window.deleteAnnouncementHandler = deleteAnnouncementHandler;

// ==================== ENTREGAS DE TAREAS (PDF Y GOOGLE DRIVE) ====================
let currentLessonSubmission = null;

function parseNumericGrade(gradeVal) {
  if (gradeVal === null || gradeVal === undefined) return null;
  const num = parseFloat(String(gradeVal).replace(',', '.').replace(/[^\d.]/g, ''));
  if (Number.isNaN(num)) return null;
  return Math.max(0, Math.min(100, num));
}

function computeCourseFinalAverage(submissionsForCourse, quizResult) {
  const gradedHw = (submissionsForCourse || [])
    .filter(s => s.status === 'graded')
    .map(s => parseNumericGrade(s.grade))
    .filter(n => n !== null);

  const hwAvg = gradedHw.length > 0
    ? gradedHw.reduce((acc, v) => acc + v, 0) / gradedHw.length
    : null;
  const quizScore = quizResult && typeof quizResult.score === 'number' ? quizResult.score : null;

  if (hwAvg !== null && quizScore !== null) {
    return {
      finalAvg: Math.round(hwAvg * 0.6 + quizScore * 0.4),
      hwAvg: Math.round(hwAvg),
      quizScore: Math.round(quizScore),
      label: '60% Tareas + 40% Quiz'
    };
  }
  if (hwAvg !== null) {
    return {
      finalAvg: Math.round(hwAvg),
      hwAvg: Math.round(hwAvg),
      quizScore: null,
      label: 'Parcial (solo tareas)'
    };
  }
  if (quizScore !== null) {
    return {
      finalAvg: Math.round(quizScore),
      hwAvg: null,
      quizScore: Math.round(quizScore),
      label: 'Parcial (solo quiz)'
    };
  }
  return null;
}

async function loadLessonHomeworkState(course, lesson) {
  const tabBtn = document.getElementById('player-tab-homework');
  const tabPane = document.getElementById('tab-homework');
  const statusBox = document.getElementById('homework-existing-status');
  const form = document.getElementById('form-submit-homework');
  const submitBtn = document.getElementById('btn-submit-homework');
  const pdfInput = document.getElementById('homework-pdf-input');
  const driveInput = document.getElementById('homework-drive-url');
  const notesInput = document.getElementById('homework-notes');

  currentLessonSubmission = null;
  if (pdfInput) pdfInput.value = '';
  if (driveInput) driveInput.value = '';
  if (notesInput) notesInput.value = '';
  if (form) form.style.display = 'flex';
  if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-paper-plane"></i> Enviar Tarea';
  if (statusBox) {
    statusBox.style.display = 'none';
    statusBox.innerHTML = '';
  }

  const requiresHw = Boolean(lesson && lesson.requiresHomework);
  if (tabBtn) {
    tabBtn.style.display = requiresHw ? 'inline-flex' : 'none';
    if (!requiresHw && tabBtn.classList.contains('active')) {
      tabBtn.classList.remove('active');
      if (tabPane) tabPane.classList.remove('active');
      const notesBtn = document.querySelector('.player-tab-btn[data-tab="tab-notes"]');
      const notesPane = document.getElementById('tab-notes');
      if (notesBtn) notesBtn.classList.add('active');
      if (notesPane) notesPane.classList.add('active');
    }
  }

  if (!requiresHw || !currentUser || !course || !lesson || !statusBox) return;

  renderStudentQuotaMeter('student-player-quota-meter');

  try {
    const [list, courseSubs, quizResults] = await Promise.all([
      db.getHomeworkSubmissions({
        userId: currentUser.id,
        courseId: course.id,
        lessonId: lesson.id
      }),
      db.getHomeworkSubmissions({
        userId: currentUser.id,
        courseId: course.id
      }),
      db.getQuizResults(currentUser.id).catch(() => ({}))
    ]);
    const avgInfo = computeCourseFinalAverage(courseSubs, quizResults ? quizResults[course.id] : null);
    const sub = list && list[0] ? list[0] : null;
    if (!sub && !avgInfo) return;

    currentLessonSubmission = sub;
    if (sub && driveInput && sub.drive_url) driveInput.value = sub.drive_url;
    if (sub && notesInput && sub.notes) notesInput.value = sub.notes;

    const avgBanner = avgInfo
      ? `<div style="margin-bottom:${sub ? '10px' : '0'};padding:8px 12px;border-radius:8px;background:rgba(255,255,255,0.05);border:1px solid var(--border-color);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:0.85rem;">
          <span><i class="fas fa-chart-line" style="color:#34d399;margin-right:6px;"></i><strong>Promedio en esta materia:</strong> ${avgInfo.finalAvg}/100</span>
          <span style="color:var(--text-secondary);font-size:0.78rem;">${avgInfo.label}</span>
        </div>`
      : '';

    if (!sub) {
      statusBox.style.display = 'block';
      statusBox.innerHTML = avgBanner;
      return;
    }

    const dateStr = sub.submitted_at ? new Date(sub.submitted_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const isGraded = sub.status === 'graded' && sub.grade;

    if (form) form.style.display = sub.status === 'graded' ? 'none' : 'flex';
    if (submitBtn && sub.status !== 'graded') {
      submitBtn.innerHTML = '<i class="fas fa-sync-alt"></i> Actualizar Tarea';
    }

    statusBox.style.display = 'block';
    statusBox.innerHTML = `
      ${avgBanner}
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
        <strong style="color:#34d399;"><i class="fas fa-check-circle"></i> Tarea enviada (${dateStr})</strong>
        ${isGraded
          ? `<span class="badge badge-success">Calificación: ${sub.grade}</span>`
          : (sub.status === 'needs_revision'
            ? `<span class="badge" style="background:rgba(59,130,246,0.15);color:#60a5fa;border:1px solid rgba(59,130,246,0.35);">Requiere corrección</span>`
            : `<span class="badge" style="background:rgba(245,158,11,0.15);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);">Pendiente de revisión</span>`)}
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px;">
        ${sub.pdf_url ? `<a href="${sub.pdf_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm"><i class="fas fa-file-pdf" style="color:#ef4444;"></i> Ver PDF (${sub.pdf_name || 'Archivo'})</a>` : ''}
        ${sub.drive_url ? `<a href="${sub.drive_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm"><i class="fab fa-google-drive" style="color:#34d399;"></i> Ver Video en Drive</a>` : ''}
      </div>
      ${sub.instructor_feedback ? `<p style="margin:10px 0 0 0;font-size:0.86rem;color:var(--text-primary);"><strong>Retroalimentación:</strong> ${sub.instructor_feedback}</p>` : ''}
    `;
  } catch (e) {
    console.warn('No se pudo cargar estado de tarea:', e);
  }
}

async function submitLessonHomework() {
  if (!currentUser || !activeCourse || !activeLesson) {
    alert('Debes iniciar sesión y tener una clase abierta para enviar tu tarea.');
    return;
  }
  if (currentLessonSubmission && currentLessonSubmission.status === 'graded') {
    alert('Esta tarea ya fue calificada y no puede modificarse.');
    return;
  }

  const pdfInput = document.getElementById('homework-pdf-input');
  const driveInput = document.getElementById('homework-drive-url');
  const notesInput = document.getElementById('homework-notes');
  const btn = document.getElementById('btn-submit-homework');

  const file = pdfInput && pdfInput.files ? pdfInput.files[0] : null;
  const driveUrl = driveInput ? driveInput.value.trim() : '';
  const notes = notesInput ? notesInput.value.trim() : '';

  if (!file && !driveUrl && !(currentLessonSubmission && currentLessonSubmission.pdf_url)) {
    alert('Sube un archivo PDF o pega el enlace de tu video en Google Drive.');
    return;
  }

  try {
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enviando...';
    }

    let pdfUrl = currentLessonSubmission ? (currentLessonSubmission.pdf_url || '') : '';
    let pdfName = currentLessonSubmission ? (currentLessonSubmission.pdf_name || '') : '';

    if (file) {
      const prevPdfUrl = currentLessonSubmission ? (currentLessonSubmission.pdf_url || '') : '';
      const uploaded = await db.uploadHomeworkPdf(file, currentUser.id, activeCourse.id, activeLesson.id, prevPdfUrl);
      pdfUrl = uploaded.publicUrl;
      pdfName = uploaded.fileName;
    }

    await db.saveHomeworkSubmission({
      id: currentLessonSubmission ? currentLessonSubmission.id : undefined,
      user_id: currentUser.id,
      student_name: currentUser.fullName || currentUser.username || 'Estudiante',
      student_email: currentUser.email || '',
      course_id: activeCourse.id,
      course_title: activeCourse.title || '',
      lesson_id: activeLesson.id,
      lesson_title: activeLesson.title || '',
      pdf_url: pdfUrl,
      pdf_name: pdfName,
      drive_url: driveUrl,
      notes
    });

    alert('¡Tarea enviada con éxito!');
    cachedStudentHomeworkSubs = await db.getHomeworkSubmissions({ userId: currentUser.id }).catch(() => cachedStudentHomeworkSubs || []);
    renderPlayerSyllabus();
    await loadLessonHomeworkState(activeCourse, activeLesson);
  } catch (err) {
    console.error('Error al enviar tarea:', err);
    alert('No se pudo enviar la tarea: ' + (err.message || err));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-paper-plane"></i> Enviar Tarea';
    }
  }
}
window.submitLessonHomework = submitLessonHomework;

let cachedInstructorHomeworkSubs = [];

async function loadInstructorHomeworkSubmissions() {
  const tbody = DOM.insHomeworkTableBody;
  const cardsMobile = DOM.insHomeworkCardsMobile;
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:25px;color:var(--text-secondary);"><i class="fas fa-spinner fa-spin"></i> Cargando entregas...</td></tr>`;

  try {
    const [allSubs, allCourses, allChatMsgs] = await Promise.all([
      db.getHomeworkSubmissions(),
      db.getCourses(),
      db.getChatMessages().catch(() => [])
    ]);
    if (Array.isArray(allChatMsgs) && allChatMsgs.length > 0) {
      allChatMsgs.forEach(m => {
        if (!cachedChatMessages.some(existing => existing.id === m.id)) {
          cachedChatMessages.push(m);
        }
      });
    }

    const myCourses = (allCourses || []).filter(c => isOwnedByCurrentInstructor(c.instructor));
    const myCourseIds = new Set(myCourses.map(c => c.id));
    const isAdmin = currentUser && (currentUser.role === 'admin' || currentUser.id === 'admin');
    const subs = isAdmin ? (allSubs || []) : (allSubs || []).filter(s => myCourseIds.has(s.course_id));
    cachedInstructorHomeworkSubs = subs;

    if (subs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--text-secondary);">Aún no hay tareas entregadas.</td></tr>`;
      if (cardsMobile) cardsMobile.innerHTML = `<p style="text-align:center;padding:20px;color:var(--text-secondary);">Aún no hay tareas entregadas.</p>`;
      return;
    }

    const uniqueUserIds = Array.from(new Set(subs.map(s => s.user_id).filter(Boolean)));
    const quizByUser = {};
    await Promise.all(
      uniqueUserIds.map(async uid => {
        try {
          quizByUser[uid] = await db.getQuizResults(uid);
        } catch {
          quizByUser[uid] = {};
        }
      })
    );

    let rowsHtml = '';
    let cardsHtml = '';

    subs.forEach(sub => {
      const dateStr = sub.submitted_at ? new Date(sub.submitted_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
      const safeName = (sub.student_name || 'Estudiante').replace(/'/g, "\\'");
      const safeGrade = (sub.grade || '').replace(/'/g, "\\'");
      const safeFeedback = (sub.instructor_feedback || '').replace(/'/g, "\\'");
      const studentCourseSubs = (allSubs || []).filter(item => item.user_id === sub.user_id && item.course_id === sub.course_id);
      const userQuizzes = quizByUser[sub.user_id] || {};
      const avgInfo = computeCourseFinalAverage(studentCourseSubs, userQuizzes[sub.course_id]);
      const avgHtml = avgInfo
        ? `<div style="font-size:0.74rem;color:#34d399;margin-top:4px;" title="${avgInfo.label}">Promedio materia: <strong>${avgInfo.finalAvg}/100</strong></div>`
        : '';

      const gradeBadge = sub.status === 'graded' && sub.grade
        ? `<span class="badge badge-success">${sub.grade}</span>${avgHtml}`
        : (sub.status === 'needs_revision'
          ? `<span class="badge" style="background:rgba(59,130,246,0.15);color:#60a5fa;border:1px solid rgba(59,130,246,0.35);">En revisión</span>${avgHtml}`
          : `<span class="badge" style="background:rgba(245,158,11,0.15);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);">Pendiente</span>${avgHtml}`);

      const hwThreadMsgs = getHomeworkThreadMessages(sub.id, allChatMsgs);
      const hwBubbleBtn = renderUanlFeedbackBubble(sub, hwThreadMsgs, 'instructor');

      const actionBtns = `
        <div style="display:inline-flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;align-items:center;">
          ${hwBubbleBtn}
          ${sub.status !== 'graded' ? `<button type="button" class="btn btn-secondary btn-sm" onclick="reviewHomeworkHandler('${sub.id}', '${safeName}', '${safeFeedback}')" title="Enviar comentarios para que el alumno corrija antes de calificar"><i class="fas fa-comment-dots"></i> Corregir</button>` : ''}
          <button type="button" class="btn btn-primary btn-sm" onclick="gradeHomeworkHandler('${sub.id}', '${safeName}', '${safeGrade}', '${safeFeedback}')">
            <i class="fas fa-check"></i> Calificar
          </button>
        </div>
      `;

      const linksHtml = `
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${sub.pdf_url ? `<a href="${sub.pdf_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm"><i class="fas fa-file-pdf" style="color:#ef4444;"></i> PDF</a>` : ''}
          ${sub.drive_url ? `<a href="${sub.drive_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm"><i class="fab fa-google-drive" style="color:#34d399;"></i> Drive</a>` : ''}
        </div>
      `;

      rowsHtml += `
        <tr>
          <td>${dateStr}</td>
          <td>
            <strong>${sub.student_name || 'Estudiante'}</strong>
            <div style="font-size:0.76rem;color:var(--text-secondary);">${sub.student_email || ''}</div>
          </td>
          <td>
            <strong>${sub.course_title || 'Curso'}</strong>
            <div style="font-size:0.78rem;color:var(--text-secondary);">${sub.lesson_title || ''}</div>
            ${sub.notes ? `<div style="font-size:0.76rem;color:var(--text-secondary);font-style:italic;margin-top:2px;">"${sub.notes}"</div>` : ''}
          </td>
          <td>${linksHtml}</td>
          <td>${gradeBadge}</td>
          <td style="text-align:right;">
            ${actionBtns}
          </td>
        </tr>
      `;

      cardsHtml += `
        <div class="ins-student-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div>
              <strong>${sub.student_name || 'Estudiante'}</strong>
              <div style="font-size:0.78rem;color:var(--text-secondary);">${sub.course_title || ''} · ${sub.lesson_title || ''}</div>
            </div>
            ${gradeBadge}
          </div>
          ${sub.notes ? `<p style="font-size:0.82rem;color:var(--text-secondary);margin:8px 0;">"${sub.notes}"</p>` : ''}
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;">
            ${linksHtml}
            ${actionBtns}
          </div>
        </div>
      `;
    });

    tbody.innerHTML = rowsHtml;
    if (cardsMobile) cardsMobile.innerHTML = cardsHtml;
  } catch (err) {
    console.error('Error al cargar entregas:', err);
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:25px;color:var(--danger-color);">Error al cargar entregas: ${err.message}</td></tr>`;
  }
}
window.loadInstructorHomeworkSubmissions = loadInstructorHomeworkSubmissions;

async function notifyStudentAboutHomework(sub, type, grade, feedback) {
  if (!sub) return;
  const lessonLabel = sub.lesson_title || 'tu tarea';
  const courseLabel = sub.course_title || 'CentralEdu';
  const isGraded = type === 'graded';
  const title = isGraded
    ? `✅ Tarea calificada: ${lessonLabel} (${grade}/100)`
    : `📝 Revisión de tarea: ${lessonLabel}`;
  const bodyText = feedback
    ? `${courseLabel}: ${feedback}`
    : `${courseLabel}: Tu instructor revisó tu entrega.`;

  try {
    await sendAnnouncementPushNotification({
      title,
      content: bodyText,
      category: 'Tareas',
      target_user_id: sub.user_id
    });
  } catch (e) {
    console.warn('No se pudo enviar push de tarea al alumno:', e);
  }

  const email = (sub.student_email || '').trim().toLowerCase();
  if (email && email.includes('@') && !email.endsWith('@edutrack.com')) {
    try {
      const fallbackUrl = (typeof window !== 'undefined' && window.location)
        ? (window.location.origin + window.location.pathname)
        : 'https://raul-torres777.github.io/edutrack-app/';
      await fetch(ANNOUNCEMENT_EMAIL_WEBHOOK_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          token: ANNOUNCEMENT_EMAIL_TOKEN,
          title,
          category: 'Tareas',
          content: `${bodyText}\n\nEntra a CentralEdu en "Mi Perfil → Mis Tareas y Retroalimentación" para ver los detalles.`,
          action_url: fallbackUrl,
          action_label: 'Ver en CentralEdu',
          instructor_name: currentUser ? (currentUser.fullName || currentUser.username) : 'Instructor',
          recipients: [email]
        })
      });
    } catch (e) {
      console.warn('No se pudo enviar correo de tarea al alumno:', e);
    }
  }
}

function getSeenReplyIds(userId) {
  try {
    const raw = localStorage.getItem(`edutrack_seen_replies_${userId}`);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function markRepliesAsSeen(userId, replyIds) {
  try {
    const seen = getSeenReplyIds(userId);
    (replyIds || []).forEach(id => seen.add(id));
    localStorage.setItem(`edutrack_seen_replies_${userId}`, JSON.stringify(Array.from(seen)));
  } catch {}
}

async function renderStudentHomeworkNotificationBanner() {
  const banner = document.getElementById('student-homework-alert-banner');
  const badgeEl = document.getElementById('student-homework-badge');
  if (!currentUser) return;
  if (banner) {
    banner.style.display = 'none';
    banner.innerHTML = '';
  }

  try {
    const [subs, allFeedbacks, allCourses] = await Promise.all([
      db.getHomeworkSubmissions({ userId: currentUser.id }),
      db.getAllLessonFeedbacks().catch(() => []),
      db.getCourses().catch(() => [])
    ]);
    const needsRev = (subs || []).filter(s => s.status === 'needs_revision');
    const gradedWithFeedback = (subs || []).filter(s => s.status === 'graded' && s.instructor_feedback);

    const seenSet = getSeenReplyIds(currentUser.id);
    const unreadReplies = (allFeedbacks || []).filter(
      fb => fb.user_id === currentUser.id && fb.instructor_reply && !seenSet.has(fb.id)
    );

    const totalAlertCount = needsRev.length + unreadReplies.length;
    if (badgeEl) {
      if (totalAlertCount > 0) {
        badgeEl.textContent = totalAlertCount;
        badgeEl.style.display = 'inline-flex';
      } else {
        badgeEl.style.display = 'none';
      }
    }

    if (!banner) return;

    if (unreadReplies.length > 0) {
      const firstReply = unreadReplies[0];
      const courseObj = (allCourses || []).find(c => c.id === firstReply.course_id);
      let lessonTitle = 'Clase';
      if (courseObj && courseObj.modules) {
        courseObj.modules.forEach(m => {
          const found = (m.lessons || []).find(l => l.id === firstReply.lesson_id);
          if (found) lessonTitle = found.title;
        });
      }
      banner.style.display = 'block';
      banner.innerHTML = `
        <div onclick="switchStudentSubtab('homework')" style="cursor:pointer;padding:14px 18px;border-radius:12px;background:rgba(59,130,246,0.12);border:1px solid rgba(59,130,246,0.35);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:12px;">
            <i class="fas fa-comments" style="color:#60a5fa;font-size:1.25rem;"></i>
            <div>
              <strong style="color:var(--text-primary);font-size:0.95rem;">Tu instructor respondió ${unreadReplies.length} duda(s) nueva(s)</strong>
              <div style="font-size:0.82rem;color:var(--text-secondary);margin-top:2px;">${courseObj ? courseObj.title : ''} · ${lessonTitle}: "${firstReply.instructor_reply}"</div>
            </div>
          </div>
          <span class="btn btn-primary btn-sm">Ver Respuesta</span>
        </div>
      `;
    } else if (needsRev.length > 0) {
      const first = needsRev[0];
      banner.style.display = 'block';
      banner.innerHTML = `
        <div onclick="switchStudentSubtab('homework')" style="cursor:pointer;padding:14px 18px;border-radius:12px;background:rgba(59,130,246,0.12);border:1px solid rgba(59,130,246,0.35);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:12px;">
            <i class="fas fa-comment-dots" style="color:#60a5fa;font-size:1.25rem;"></i>
            <div>
              <strong style="color:var(--text-primary);font-size:0.95rem;">Tienes comentarios en ${needsRev.length} tarea(s) por corregir</strong>
              <div style="font-size:0.82rem;color:var(--text-secondary);margin-top:2px;">${first.course_title || ''} · ${first.lesson_title || ''}: "${first.instructor_feedback}"</div>
            </div>
          </div>
          <span class="btn btn-primary btn-sm">Ir a Tareas & Dudas</span>
        </div>
      `;
    } else if (gradedWithFeedback.length > 0) {
      const latest = gradedWithFeedback[0];
      banner.style.display = 'block';
      banner.innerHTML = `
        <div onclick="switchStudentSubtab('homework')" style="cursor:pointer;padding:12px 18px;border-radius:12px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.3);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:12px;">
            <i class="fas fa-check-circle" style="color:#34d399;font-size:1.2rem;"></i>
            <div>
              <strong style="color:var(--text-primary);font-size:0.92rem;">Tarea calificada (${latest.grade}/100): ${latest.lesson_title || ''}</strong>
              <div style="font-size:0.82rem;color:var(--text-secondary);margin-top:2px;">"${latest.instructor_feedback}"</div>
            </div>
          </div>
          <span class="btn btn-secondary btn-sm">Ver en Tareas & Dudas</span>
        </div>
      `;
    }
  } catch (e) {}
}

let activeHomeworkCourseFilter = 'all';

window.filterStudentHomeworkCourse = function(courseId) {
  activeHomeworkCourseFilter = courseId || 'all';
  loadStudentHomeworkTab();
};

async function loadStudentHomeworkTab() {
  const grid = document.getElementById('student-homework-grid');
  const filtersBox = document.getElementById('student-homework-filters');
  const summaryBox = document.getElementById('student-final-grades-summary');
  if (!grid || !currentUser) return;

  grid.innerHTML = `<div style="text-align:center;padding:30px;color:var(--text-secondary);"><i class="fas fa-spinner fa-spin"></i> Cargando tus tareas...</div>`;
  if (summaryBox) {
    summaryBox.style.display = 'none';
    summaryBox.innerHTML = '';
  }

  try {
    const [subs, allCourses, quizResults, allFeedbacks, chatMsgs] = await Promise.all([
      db.getHomeworkSubmissions({ userId: currentUser.id }),
      db.getCourses(),
      db.getQuizResults(currentUser.id).catch(() => ({})),
      db.getAllLessonFeedbacks().catch(() => []),
      db.getChatMessages({ userId: currentUser.id }).catch(() => [])
    ]);

    const qnaListEl = document.getElementById('student-qna-list');
    if (qnaListEl) {
      const myFeedbacks = (allFeedbacks || []).filter(fb => fb.user_id === currentUser.id && (fb.comments || fb.instructor_reply));
      const repliedIds = myFeedbacks.filter(fb => fb.instructor_reply).map(fb => fb.id);
      if (repliedIds.length > 0) {
        markRepliesAsSeen(currentUser.id, repliedIds);
        const badgeEl = document.getElementById('student-homework-badge');
        const needsRevCount = (subs || []).filter(s => s.status === 'needs_revision').length;
        if (badgeEl) {
          if (needsRevCount > 0) {
            badgeEl.textContent = needsRevCount;
            badgeEl.style.display = 'inline-flex';
          } else {
            badgeEl.style.display = 'none';
          }
        }
      }

      if (myFeedbacks.length === 0) {
        qnaListEl.innerHTML = `
          <div style="background:var(--bg-secondary);border:1px dashed var(--border-color);border-radius:12px;padding:24px;text-align:center;color:var(--text-secondary);font-size:0.88rem;">
            <i class="far fa-comments" style="font-size:1.6rem;margin-bottom:8px;display:block;opacity:0.65;"></i>
            Aún no tienes dudas registradas en el foro académico. Usa el botón <strong>"Nueva Duda Académica"</strong> para consultar a tu instructor.
          </div>
        `;
      } else {
        const courseLookup = {};
        const lessonLookup = {};
        (allCourses || []).forEach(c => {
          courseLookup[c.id] = c.title;
          (c.modules || []).forEach(m => {
            (m.lessons || []).forEach(l => { lessonLookup[l.id] = l.title; });
          });
        });

        const threadByFb = {};
        (chatMsgs || []).forEach(m => {
          if (m.feedback_id) {
            if (!threadByFb[m.feedback_id]) threadByFb[m.feedback_id] = [];
            threadByFb[m.feedback_id].push(m);
          }
        });

        const filteredMyFeedbacks = activeHomeworkCourseFilter === 'all'
          ? myFeedbacks
          : myFeedbacks.filter(fb => fb.course_id === activeHomeworkCourseFilter);

        if (filteredMyFeedbacks.length === 0) {
          qnaListEl.innerHTML = `<p style="color:var(--text-secondary);font-size:0.86rem;margin:0;">No hay dudas académicas registradas en esta materia.</p>`;
        } else {
          const fbByCourse = {};
          const courseOrder = [];
          filteredMyFeedbacks.forEach(fb => {
            const cid = fb.course_id || 'general';
            if (!fbByCourse[cid]) {
              fbByCourse[cid] = [];
              courseOrder.push(cid);
            }
            fbByCourse[cid].push(fb);
          });

          qnaListEl.innerHTML = courseOrder.map(cid => {
            const cTitle = courseLookup[cid] || 'Materia';
            const items = fbByCourse[cid];
            const rowsHtml = items.map(fb => {
              const lTitle = fb.lesson_id === 'general'
                ? 'Consulta general de la materia'
                : (lessonLookup[fb.lesson_id] || 'Clase');
              const info = analyzeAcademicForumThread(fb, threadByFb[fb.id] || []);
              const timeRangeStr = formatForumTimestampLine(fb.created_at, info.lastActivityAt);
              const questionPreview = (fb.comments || fb.summary || '').trim();
              const unreadPill = info.unreadCount > 0
                ? `<span style="background:#ef4444;color:#fff;font-size:0.68rem;font-weight:800;padding:1px 7px;border-radius:999px;">${info.unreadCount} nuevo(s)</span>`
                : '';

              return `
                <button type="button" class="uanl-forum-row" onclick="openAcademicForumModal('${fb.id}')">
                  <div class="uanl-forum-row-left">
                    <span class="uanl-forum-icon"><i class="far fa-comments"></i></span>
                    <div class="uanl-forum-meta">
                      <div class="uanl-forum-title">
                        <span>Dudas académicas: ${escapeChatHtml(lTitle)}</span>
                        ${unreadPill}
                      </div>
                      <div class="uanl-forum-sub">
                        ${timeRangeStr}${questionPreview ? ` · "${escapeChatHtml(questionPreview)}"` : ''} · <i class="far fa-comment-dots" style="margin-left:4px;"></i> ${info.totalComments}
                      </div>
                    </div>
                  </div>
                  <span class="uanl-forum-status ${info.statusKey}">${info.statusLabel}</span>
                </button>
              `;
            }).join('');

            return `
              <div class="uanl-forum-course-group">
                <div class="uanl-forum-course-header">
                  <i class="fas fa-graduation-cap" style="color:var(--primary-color);"></i>
                  <span>${escapeChatHtml(cTitle)}</span>
                </div>
                <div class="uanl-forum-list-box">
                  ${rowsHtml}
                </div>
              </div>
            `;
          }).join('');
        }
      }
    }

    const courseMap = {};
    const lessonOrderMap = {};
    (allCourses || []).forEach(c => {
      courseMap[c.id] = c;
      lessonOrderMap[c.id] = {};
      let order = 0;
      (c.modules || []).forEach(m => {
        (m.lessons || []).forEach(l => {
          lessonOrderMap[c.id][l.id] = order++;
        });
      });
    });

    const assignedIds = currentUser.assignedCourses || [];
    const relevantCourseIds = Array.from(new Set([
      ...assignedIds,
      ...(subs || []).map(s => s.course_id),
      ...Object.keys(quizResults || {})
    ])).filter(Boolean);

    const groups = relevantCourseIds.map(cid => {
      const courseSubs = (subs || []).filter(s => s.course_id === cid);
      const quizRes = quizResults ? quizResults[cid] : null;
      const avgInfo = computeCourseFinalAverage(courseSubs, quizRes);
      const courseObj = courseMap[cid];

      // Reunir todos los elementos evaluables de la materia en orden del temario
      const subByLessonId = {};
      courseSubs.forEach(s => {
        if (s.lesson_id) subByLessonId[s.lesson_id] = s;
      });

      const hwRows = [];
      const seenLessonIds = new Set();
      if (courseObj && Array.isArray(courseObj.modules)) {
        courseObj.modules.forEach((mod, mIdx) => {
          (mod.lessons || []).forEach((les, lIdx) => {
            if (les && (les.requiresHomework || subByLessonId[les.id])) {
              seenLessonIds.add(les.id);
              hwRows.push({
                lessonId: les.id,
                title: les.title || 'Evidencia de aprendizaje',
                moduleIndex: mIdx,
                lessonIndex: lIdx,
                sub: subByLessonId[les.id] || null
              });
            }
          });
        });
      }

      // Agregar cualquier entrega histórica cuyo lesson_id ya no esté en el temario actual
      courseSubs.forEach(s => {
        if (!s.lesson_id || !seenLessonIds.has(s.lesson_id)) {
          hwRows.push({
            lessonId: s.lesson_id || s.id,
            title: s.lesson_title || 'Evidencia entregada',
            moduleIndex: null,
            lessonIndex: null,
            sub: s
          });
        }
      });

      const hasQuiz = Boolean((courseObj && Array.isArray(courseObj.quiz) && courseObj.quiz.length > 0) || quizRes);
      if (hwRows.length === 0 && !hasQuiz && !avgInfo) return null;

      const courseTitle = (courseObj && courseObj.title) || (courseSubs[0] && courseSubs[0].course_title) || 'Materia';
      return { cid, courseObj, courseTitle, courseSubs, hwRows, hasQuiz, quizRes, avgInfo };
    }).filter(Boolean);

    if (filtersBox) {
      if (groups.length > 0) {
        if (activeHomeworkCourseFilter !== 'all' && !groups.some(g => g.cid === activeHomeworkCourseFilter)) {
          activeHomeworkCourseFilter = 'all';
        }
        const filterBtns = [
          `<button class="category-filter-btn ${activeHomeworkCourseFilter === 'all' ? 'active' : ''}" onclick="filterStudentHomeworkCourse('all')">Todas (${groups.length})</button>`,
          ...groups.map(g => `<button class="category-filter-btn ${activeHomeworkCourseFilter === g.cid ? 'active' : ''}" onclick="filterStudentHomeworkCourse('${g.cid}')">${g.courseTitle}</button>`)
        ];
        filtersBox.innerHTML = filterBtns.join('');
      } else {
        filtersBox.innerHTML = '';
      }
    }

    if (groups.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <i class="fas fa-tasks"></i>
          <h3>Aún no tienes actividades evaluables</h3>
          <p>Cuando tengas tareas o evaluaciones asignadas en tus materias, aquí verás tu tabla de calificaciones y retroalimentación estilo kárdex.</p>
        </div>
      `;
      return;
    }

    const visibleGroups = activeHomeworkCourseFilter === 'all'
      ? groups
      : groups.filter(g => g.cid === activeHomeworkCourseFilter);

    grid.innerHTML = visibleGroups.map(group => {
      const { cid, courseObj, courseTitle, hwRows, hasQuiz, quizRes } = group;
      const hwCount = hwRows.length;
      const hwPool = (hwCount > 0 && hasQuiz) ? 60 : (hwCount > 0 ? 100 : 0);
      const quizWeight = (hasQuiz && hwCount > 0) ? 40 : (hasQuiz ? 100 : 0);
      const baseHwValor = hwCount > 0 ? +(hwPool / hwCount).toFixed(2) : 0;

      let totalPuntos = 0;

      const hwTableRowsHtml = hwRows.map((row, idx) => {
        const rowValor = (idx === hwCount - 1)
          ? +(hwPool - baseHwValor * (hwCount - 1)).toFixed(2)
          : baseHwValor;
        const sub = row.sub;

        if (!sub) {
          const uploadBtn = (row.moduleIndex !== null && row.lessonIndex !== null)
            ? `<button type="button" class="btn btn-primary btn-sm" style="padding:3px 9px;font-size:0.74rem;margin-left:8px;" onclick="openPendingHomeworkInPlayer('${cid}', ${row.moduleIndex}, ${row.lessonIndex})"><i class="fas fa-upload"></i> Subir</button>`
            : '';
          return `
            <tr>
              <td class="col-center" style="width:52px;color:var(--text-secondary);"><i class="fas fa-file-alt"></i></td>
              <td>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div>
                    <strong style="font-weight:600;">${escapeChatHtml(row.title)}</strong>
                    <div style="font-size:0.75rem;color:var(--text-secondary);">Sin entregar aún</div>
                  </div>
                  ${uploadBtn}
                </div>
              </td>
              <td class="col-center" style="width:68px;"></td>
              <td class="col-center" style="width:105px;color:var(--text-secondary);">-</td>
              <td class="col-center" style="width:80px;">${formatEvalNum(rowValor)}</td>
              <td class="col-center" style="width:85px;color:var(--text-secondary);">0</td>
            </tr>
          `;
        }

        const dateStr = sub.submitted_at
          ? new Date(sub.submitted_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })
          : '';
        const isGraded = sub.status === 'graded' && sub.grade !== undefined && sub.grade !== null && String(sub.grade).trim() !== '';
        const gradeNum = isGraded ? parseNumericGrade(sub.grade) : null;
        const puntos = gradeNum !== null ? +((gradeNum / 100) * rowValor).toFixed(2) : 0;
        if (gradeNum !== null) totalPuntos += puntos;

        const calificacionHtml = gradeNum !== null
          ? `<strong style="font-size:0.95rem;">${formatEvalNum(gradeNum)}</strong>`
          : (sub.status === 'needs_revision'
            ? `<span class="badge" style="background:rgba(59,130,246,0.15);color:#60a5fa;border:1px solid rgba(59,130,246,0.35);font-size:0.73rem;">Corregir</span>`
            : `<span class="badge" style="background:rgba(245,158,11,0.15);color:#d97706;border:1px solid rgba(245,158,11,0.3);font-size:0.73rem;">En revisión</span>`);

        const threadMsgs = getHomeworkThreadMessages(sub.id, chatMsgs);
        const bubbleHtml = renderUanlFeedbackBubble(sub, threadMsgs, 'student');

        const miniActions = [
          sub.pdf_url ? `<a href="${sub.pdf_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm" style="padding:2px 8px;font-size:0.73rem;"><i class="fas fa-file-pdf" style="color:#ef4444;"></i> PDF</a>` : '',
          sub.drive_url ? `<a href="${sub.drive_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm" style="padding:2px 8px;font-size:0.73rem;"><i class="fab fa-google-drive" style="color:#34d399;"></i> Drive</a>` : '',
          (sub.status === 'needs_revision' && row.moduleIndex !== null && row.lessonIndex !== null)
            ? `<button type="button" class="btn btn-primary btn-sm" style="padding:2px 8px;font-size:0.73rem;" onclick="openPendingHomeworkInPlayer('${cid}', ${row.moduleIndex}, ${row.lessonIndex})"><i class="fas fa-redo"></i> Corregir entrega</button>`
            : ''
        ].filter(Boolean).join('');

        return `
          <tr>
            <td class="col-center" style="width:52px;color:var(--primary-color);"><i class="fas fa-users"></i></td>
            <td>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <div>
                  <strong style="font-weight:600;">${escapeChatHtml(row.title)}</strong>
                  <div style="font-size:0.75rem;color:var(--text-secondary);">Entregada: ${dateStr}</div>
                </div>
                ${miniActions ? `<div style="display:inline-flex;gap:6px;flex-wrap:wrap;">${miniActions}</div>` : ''}
              </div>
            </td>
            <td class="col-center" style="width:68px;">${bubbleHtml}</td>
            <td class="col-center" style="width:105px;">${calificacionHtml}</td>
            <td class="col-center" style="width:80px;">${formatEvalNum(rowValor)}</td>
            <td class="col-center" style="width:85px;font-weight:600;">${gradeNum !== null ? formatEvalNum(puntos) : '0'}</td>
          </tr>
        `;
      }).join('');

      let quizRowHtml = '';
      if (hasQuiz) {
        const quizTitle = (courseObj && courseObj.formTitle) ? courseObj.formTitle : 'Evaluación / Examen Final';
        const quizScore = (quizRes && typeof quizRes.score === 'number') ? quizRes.score : null;
        const quizPuntos = quizScore !== null ? +((quizScore / 100) * quizWeight).toFixed(2) : 0;
        if (quizScore !== null) totalPuntos += quizPuntos;

        quizRowHtml = `
          <tr>
            <td class="col-center" style="width:52px;color:var(--text-secondary);"><i class="fas fa-user"></i></td>
            <td>
              <strong style="font-weight:600;">${escapeChatHtml(quizTitle)}</strong>
              <div style="font-size:0.75rem;color:var(--text-secondary);">${quizScore !== null ? 'Evaluación completada' : 'Pendiente de presentar'}</div>
            </td>
            <td class="col-center" style="width:68px;"></td>
            <td class="col-center" style="width:105px;">${quizScore !== null ? `<strong>${formatEvalNum(quizScore)}</strong>` : '-'}</td>
            <td class="col-center" style="width:80px;">${formatEvalNum(quizWeight)}</td>
            <td class="col-center" style="width:85px;font-weight:600;">${quizScore !== null ? formatEvalNum(quizPuntos) : '0'}</td>
          </tr>
        `;
      }

      const roundedTotalPuntos = +totalPuntos.toFixed(2);

      return `
        <section class="uanl-kardex-card">
          <div class="uanl-kardex-header">
            <div style="display:flex;align-items:center;gap:10px;">
              <i class="fas fa-graduation-cap" style="font-size:1.25rem;color:var(--primary-color);"></i>
              <div>
                <h3 style="margin:0;font-size:1.12rem;color:var(--text-primary);">${escapeChatHtml(courseTitle)}</h3>
                <span style="font-size:0.76rem;color:var(--text-secondary);">Haz clic en la burbuja roja <strong style="color:#ef4444;">(!)</strong> para ver la retroalimentación del maestro y comentar</span>
              </div>
            </div>
            <button type="button" class="btn btn-primary btn-sm" onclick="startCourse('${cid}')">
              <i class="fas fa-play-circle"></i> Abrir Curso
            </button>
          </div>
          <div class="uanl-eval-table-wrap">
            <table class="uanl-eval-table">
              <thead>
                <tr>
                  <th class="col-center">Trabajo</th>
                  <th>Elemento Evaluable</th>
                  <th class="col-center" title="Retroalimentación y comentarios">Comentarios</th>
                  <th class="col-center">Calificación</th>
                  <th class="col-center" title="Peso sobre 100 puntos">Valor</th>
                  <th class="col-center" title="Puntos obtenidos">Puntos</th>
                </tr>
              </thead>
              <tbody>
                ${hwTableRowsHtml}
                ${quizRowHtml}
              </tbody>
              <tfoot>
                <tr class="uanl-eval-footer">
                  <td colspan="4" style="text-align:right;color:var(--text-secondary);font-size:0.84rem;">Total de la Materia:</td>
                  <td class="col-center"><span class="uanl-total-score">100</span></td>
                  <td class="col-center"><span class="uanl-total-score">${formatEvalNum(roundedTotalPuntos)}</span></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      `;
    }).join('');
  } catch (e) {
    console.error('Error al cargar Mis Tareas:', e);
    grid.innerHTML = `<p style="color:var(--danger-color);padding:20px;">Error al cargar tus tareas.</p>`;
  }
}
window.loadStudentHomeworkTab = loadStudentHomeworkTab;

let pendingGradeHomeworkState = null;

function openGradeHomeworkModal({ id, mode, studentName, currentGrade = '100', currentFeedback = '' }) {
  const modal = document.getElementById('modal-grade-homework');
  const titleEl = document.getElementById('grade-homework-title');
  const studentEl = document.getElementById('grade-homework-student-name');
  const scoreGroup = document.getElementById('grade-homework-score-group');
  const scoreInput = document.getElementById('grade-homework-score-input');
  const fbLabel = document.getElementById('grade-homework-feedback-label');
  const fbInput = document.getElementById('grade-homework-feedback-input');
  if (!modal) return;

  pendingGradeHomeworkState = { id, mode, studentName };
  if (studentEl) studentEl.textContent = studentName || 'Estudiante';

  if (mode === 'review') {
    if (titleEl) titleEl.innerHTML = '<i class="fas fa-comment-dots" style="color: var(--primary-color);"></i> Solicitar Corrección';
    if (scoreGroup) scoreGroup.style.display = 'none';
    if (scoreInput) scoreInput.required = false;
    if (fbLabel) fbLabel.textContent = 'Comentarios de revisión (obligatorio)';
    if (fbInput) {
      fbInput.required = true;
      fbInput.placeholder = 'Indica al alumno qué debe corregir para volver a enviar su tarea...';
    }
  } else {
    if (titleEl) titleEl.innerHTML = '<i class="fas fa-check-circle" style="color: #10b981;"></i> Calificar Tarea';
    if (scoreGroup) scoreGroup.style.display = 'block';
    if (scoreInput) {
      scoreInput.required = true;
      scoreInput.value = currentGrade || '100';
    }
    if (fbLabel) fbLabel.textContent = 'Comentarios / Retroalimentación (opcional)';
    if (fbInput) {
      fbInput.required = false;
      fbInput.placeholder = 'Escribe tus observaciones para el alumno...';
    }
  }

  if (fbInput) fbInput.value = currentFeedback || '';
  modal.classList.add('active');
  setTimeout(() => {
    if (mode === 'review' && fbInput) fbInput.focus();
    else if (scoreInput) { scoreInput.focus(); scoreInput.select(); }
  }, 50);
}

window.submitGradeHomeworkModal = async function(event) {
  if (event) event.preventDefault();
  if (!pendingGradeHomeworkState) return;
  const { id, mode } = pendingGradeHomeworkState;
  const modal = document.getElementById('modal-grade-homework');
  const scoreInput = document.getElementById('grade-homework-score-input');
  const fbInput = document.getElementById('grade-homework-feedback-input');
  const btn = document.getElementById('btn-submit-grade-homework');

  const grade = scoreInput ? scoreInput.value.trim() : '';
  const feedback = fbInput ? fbInput.value.trim() : '';

  if (mode === 'review' && !feedback) {
    alert('Escribe un comentario para el estudiante.');
    return;
  }
  if (mode === 'grade') {
    const num = Number(grade);
    if (grade === '' || Number.isNaN(num) || num < 0 || num > 100) {
      alert('Ingresa una calificación válida entre 0 y 100.');
      return;
    }
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';
  }
  try {
    const sub = cachedInstructorHomeworkSubs.find(s => s.id === id);
    if (mode === 'review') {
      await db.reviewHomeworkSubmission(id, feedback);
      await notifyStudentAboutHomework(sub, 'review', '', feedback);
      if (modal) modal.classList.remove('active');
      pendingGradeHomeworkState = null;
      alert('¡Comentarios enviados y alumno notificado!');
    } else {
      await db.gradeHomeworkSubmission(id, grade, feedback);
      await notifyStudentAboutHomework(sub, 'graded', grade, feedback);
      if (modal) modal.classList.remove('active');
      pendingGradeHomeworkState = null;
      alert('¡Calificación guardada y alumno notificado!');
    }
    await loadInstructorHomeworkSubmissions();
  } catch (err) {
    alert('Error al guardar: ' + (err.message || err));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-paper-plane"></i> Guardar y Notificar';
    }
  }
};

window.reviewHomeworkHandler = function(id, studentName, currentFeedback) {
  openGradeHomeworkModal({ id, mode: 'review', studentName, currentFeedback });
};

window.gradeHomeworkHandler = function(id, studentName, currentGrade, currentFeedback) {
  openGradeHomeworkModal({ id, mode: 'grade', studentName, currentGrade, currentFeedback });
};

// ==================== VISOR DE EVALUACIONES DE CLASES (INSTRUCTOR) ====================
let cachedInstructorFeedbacks = [];

async function loadInstructorFeedbacks() {
  const tbody = DOM.insFeedbacksTableBody;
  const cardsMobile = DOM.insFeedbacksCardsMobile;
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:25px;color:var(--text-secondary);"><i class="fas fa-spinner fa-spin"></i> Cargando evaluaciones...</td></tr>`;

  try {
    const [allFeedbacks, allCourses, allUsers, allChatMsgs] = await Promise.all([
      db.getAllLessonFeedbacks(),
      db.getCourses(),
      db.getUsers(),
      db.getChatMessages().catch(() => [])
    ]);

    const threadByFb = {};
    (allChatMsgs || []).forEach(m => {
      if (m.feedback_id) {
        if (!threadByFb[m.feedback_id]) threadByFb[m.feedback_id] = [];
        threadByFb[m.feedback_id].push(m);
      }
    });

    const userMap = {};
    (allUsers || []).forEach(u => { userMap[u.id] = u; });

    const courseMap = {};
    const lessonMap = {};
    (allCourses || []).forEach(c => {
      courseMap[c.id] = c;
      (c.modules || []).forEach(m => {
        (m.lessons || []).forEach(l => { lessonMap[l.id] = l; });
      });
    });

    const isAdmin = currentUser && (currentUser.role === 'admin' || currentUser.id === 'admin');
    const feedbacks = (allFeedbacks || []).filter(fb => {
      if (isAdmin) return true;
      const c = courseMap[fb.course_id];
      return c ? isOwnedByCurrentInstructor(c.instructor) : false;
    });
    cachedInstructorFeedbacks = feedbacks.map(fb => {
      const st = userMap[fb.user_id];
      const co = courseMap[fb.course_id];
      const le = lessonMap[fb.lesson_id];
      return {
        ...fb,
        studentEmail: st ? (st.email || '') : '',
        courseTitle: co ? co.title : (fb.course_id || 'Curso'),
        lessonTitle: le ? le.title : (fb.lesson_id || 'Clase')
      };
    });

    if (feedbacks.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--text-secondary);">Aún no hay evaluaciones de clases registradas.</td></tr>`;
      if (cardsMobile) cardsMobile.innerHTML = `<p style="text-align:center;padding:20px;color:var(--text-secondary);">Aún no hay evaluaciones registradas.</p>`;
      return;
    }

    let rowsHtml = '';
    let cardsHtml = '';

    feedbacks.forEach(fb => {
      const dateStr = fb.created_at ? new Date(fb.created_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
      const student = userMap[fb.user_id];
      const studentName = student ? (student.fullName || student.username) : (fb.user_id || 'Estudiante');
      const studentEmail = student ? (student.email || '') : '';
      const course = courseMap[fb.course_id];
      const lesson = lessonMap[fb.lesson_id];
      const courseTitle = course ? course.title : (fb.course_id || 'Curso');
      const lessonTitle = lesson ? lesson.title : (fb.lesson_id || 'Clase');
      const starsCount = Math.max(1, Math.min(5, parseInt(fb.rating || 5, 10)));
      const starsHtml = '<span style="color:#f59e0b;">' + '★'.repeat(starsCount) + '</span>' +
                        '<span style="color:var(--text-secondary);opacity:0.4;">' + '★'.repeat(5 - starsCount) + '</span>';
      const safeName = studentName.replace(/'/g, "\\'");
      const safeReply = (fb.instructor_reply || '').replace(/'/g, "\\'").replace(/\n/g, ' ');
      const replyBlock = fb.instructor_reply
        ? `<div style="font-size:0.82rem;color:#34d399;margin-top:6px;padding:6px 10px;border-radius:6px;background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.25);"><strong>Tu respuesta:</strong> ${escapeChatHtml(fb.instructor_reply)}</div>`
        : '';
      const forumInfo = analyzeAcademicForumThread(fb, threadByFb[fb.id] || []);
      const followUps = forumInfo.visibleMsgs;
      const threadBlock = followUps.length > 0
        ? `<div style="margin-top:6px;font-size:0.78rem;color:var(--text-secondary);">
            <i class="far fa-comments" style="color:var(--primary-color);"></i> ${followUps.length} mensaje(s) adicional(es) en el foro · Estado: <strong class="uanl-forum-status ${forumInfo.statusKey}" style="font-size:0.78rem;">${forumInfo.statusLabel}</strong>
          </div>`
        : '';
      const unreadDot = forumInfo.unreadCount > 0
        ? `<span style="background:#ef4444;color:#fff;font-size:0.68rem;font-weight:800;padding:0 6px;border-radius:999px;margin-left:4px;">${forumInfo.unreadCount}</span>`
        : '';
      const replyBtn = `
        <div style="display:inline-flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;align-items:center;">
          <button type="button" class="btn ${(!fb.instructor_reply && forumInfo.statusKey === 'pendiente') ? 'btn-primary' : 'btn-secondary'} btn-sm" onclick="openAcademicForumModal('${fb.id}')" title="Abrir foro completo con el alumno">
            <i class="far fa-comments"></i> Foro (${forumInfo.totalComments})${unreadDot}
          </button>
          <button type="button" class="btn btn-secondary btn-sm" title="Abrir chat directo con alumno" onclick="openStudentInInstructorChat('${fb.user_id}')"><i class="fas fa-comment-alt"></i></button>
        </div>
      `;

      rowsHtml += `
        <tr>
          <td>${dateStr}</td>
          <td>
            <strong>${studentName}</strong>
            <div style="font-size:0.76rem;color:var(--text-secondary);">${studentEmail}</div>
          </td>
          <td>
            <strong>${courseTitle}</strong>
            <div style="font-size:0.78rem;color:var(--text-secondary);">${lessonTitle}</div>
          </td>
          <td style="white-space:nowrap;">${starsHtml} <span style="font-size:0.8rem;color:var(--text-secondary);">(${starsCount}/5)</span></td>
          <td>
            <div style="font-size:0.88rem;color:var(--text-primary);"><strong>Aprendizaje:</strong> ${fb.summary || '—'}</div>
            ${fb.comments ? `<div style="font-size:0.82rem;color:var(--text-secondary);margin-top:4px;"><strong>Dudas / Comentarios:</strong> ${escapeChatHtml(fb.comments)}</div>` : ''}
            ${replyBlock}
            ${threadBlock}
          </td>
          <td style="text-align:right;white-space:nowrap;">${replyBtn}</td>
        </tr>
      `;

      cardsHtml += `
        <div class="ins-student-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div>
              <strong>${studentName}</strong>
              <div style="font-size:0.78rem;color:var(--text-secondary);">${courseTitle} · ${lessonTitle}</div>
            </div>
            <div style="white-space:nowrap;">${starsHtml}</div>
          </div>
          <p style="font-size:0.85rem;color:var(--text-primary);margin:8px 0 4px 0;"><strong>Aprendizaje:</strong> ${fb.summary || '—'}</p>
          ${fb.comments ? `<p style="font-size:0.82rem;color:var(--text-secondary);margin:0;"><strong>Dudas:</strong> ${escapeChatHtml(fb.comments)}</p>` : ''}
          ${replyBlock}
          ${threadBlock}
          <div style="margin-top:10px;display:flex;justify-content:flex-end;">${replyBtn}</div>
        </div>
      `;
    });

    tbody.innerHTML = rowsHtml;
    if (cardsMobile) cardsMobile.innerHTML = cardsHtml;
  } catch (err) {
    console.error('Error al cargar evaluaciones:', err);
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:25px;color:var(--danger-color);">Error al cargar evaluaciones: ${err.message}</td></tr>`;
  }
}
window.loadInstructorFeedbacks = loadInstructorFeedbacks;

async function notifyStudentAboutFeedbackReply(fb, replyText) {
  if (!fb) return;
  const title = `💬 Respuesta a tu duda: ${fb.lessonTitle || 'Clase'}`;
  const bodyText = `${fb.courseTitle || 'CentralEdu'}: ${replyText}`;

  try {
    await sendAnnouncementPushNotification({
      title,
      content: bodyText,
      category: 'Dudas',
      target_user_id: fb.user_id
    });
  } catch (e) {
    console.warn('No se pudo enviar push de respuesta a duda:', e);
  }

  const email = (fb.studentEmail || '').trim().toLowerCase();
  if (email && email.includes('@') && !email.endsWith('@edutrack.com')) {
    try {
      const fallbackUrl = (typeof window !== 'undefined' && window.location)
        ? (window.location.origin + window.location.pathname)
        : 'https://raul-torres777.github.io/edutrack-app/';
      await fetch(ANNOUNCEMENT_EMAIL_WEBHOOK_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          token: ANNOUNCEMENT_EMAIL_TOKEN,
          title,
          category: 'Dudas',
          content: `${bodyText}\n\nEntra a CentralEdu en "Tareas & Dudas" para ver los detalles.`,
          action_url: fallbackUrl,
          action_label: 'Ver respuesta en CentralEdu',
          instructor_name: currentUser ? (currentUser.fullName || currentUser.username) : 'Instructor',
          recipients: [email]
        })
      });
    } catch (e) {
      console.warn('No se pudo enviar correo de respuesta a duda:', e);
    }
  }
}

window.replyLessonFeedbackHandler = async function(feedbackId, studentName, currentReply) {
  const reply = await openPromptActionModal({
    title: `Responder a ${studentName}`,
    subtitle: 'Tu respuesta aparecerá de inmediato dentro del apartado de la clase del estudiante.',
    label: 'Mensaje de retroalimentación',
    placeholder: 'Escribe tu respuesta para el alumno...',
    defaultValue: currentReply || '',
    multiline: true,
    iconClass: 'fas fa-reply',
    iconColor: '#3b82f6',
    confirmText: 'Enviar Respuesta'
  });
  if (reply === null) return;
  if (!reply.trim()) {
    alert('Escribe una respuesta antes de guardar.');
    return;
  }
  try {
    await db.replyToLessonFeedback(feedbackId, reply);
    const fb = cachedInstructorFeedbacks.find(item => item.id === feedbackId);
    await notifyStudentAboutFeedbackReply(fb, reply.trim());
    alert('¡Respuesta enviada y alumno notificado!');
    await loadInstructorFeedbacks();
  } catch (err) {
    alert('Error al guardar la respuesta en el servidor: ' + (err.message || err));
  }
};

async function loadLessonInstructorReply(course, lesson) {
  const box = document.getElementById('player-instructor-reply-box');
  if (!box) return;
  box.style.display = 'none';
  box.innerHTML = '';

  if (!currentUser || !course || !lesson) return;
  try {
    const feedbacks = await db.getCourseLessonFeedbacks(course.id, currentUser.id);
    const match = (feedbacks || []).find(fb => fb.lesson_id === lesson.id && fb.instructor_reply);
    if (!match) return;

    box.style.display = 'block';
    box.innerHTML = `
      <div style="font-size:0.86rem;color:#34d399;font-weight:600;margin-bottom:4px;">
        <i class="fas fa-reply"></i> Respuesta del Instructor a tu duda:
      </div>
      <div style="font-size:0.9rem;color:var(--text-primary);white-space:pre-line;">${match.instructor_reply}</div>
    `;
  } catch (e) {}
}

// === CHAT PRIVADO 1 A 1 (OPCIÓN A) Y SEGUIMIENTO DE DUDAS (OPCIÓN C) ===
function escapeChatHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function sendChatPushNotification(receiverId, title, body) {
  if (!receiverId || !db || !db.supabase) return;
  try {
    await db.supabase.functions.invoke('send-push', {
      body: {
        title: title || 'Nuevo mensaje en CentralEdu',
        body: (body || '').slice(0, 140),
        url: window.location.origin,
        target_user_id: receiverId
      }
    });
  } catch (e) {
    console.warn('No se pudo enviar notificación Push de chat:', e);
  }
}

function updateChatBadges() {
  if (!currentUser) return;
  const unreadCount = cachedChatMessages.filter(
    m => !m.feedback_id && m.receiver_id === currentUser.id && !m.is_read
  ).length;

  const studentBadge = document.getElementById('student-chat-badge');
  const insBadge = document.getElementById('ins-chat-badge');

  [studentBadge, insBadge].forEach(badge => {
    if (!badge) return;
    if (unreadCount > 0) {
      badge.textContent = unreadCount;
      badge.style.display = 'inline-flex';
    } else {
      badge.style.display = 'none';
    }
  });
}

async function startChatRealtime() {
  if (!currentUser) return;
  stopChatRealtime();
  try {
    cachedChatMessages = await db.getChatMessages({ userId: currentUser.id });
    updateChatBadges();
  } catch (e) {}

  chatRealtimeChannel = db.subscribeToChatMessages(async (newMsg) => {
    if (!currentUser || !newMsg) return;
    if (newMsg.sender_id !== currentUser.id && newMsg.receiver_id !== currentUser.id) return;
    if (cachedChatMessages.some(m => m.id === newMsg.id)) return;

    cachedChatMessages.push(newMsg);
    updateChatBadges();

    if (newMsg.feedback_id) {
      if (String(newMsg.feedback_id).startsWith('hw_')) {
        const hwId = String(newMsg.feedback_id).slice(3);
        if (activeHomeworkFeedbackSubId === hwId) {
          if (newMsg.receiver_id === currentUser.id && !newMsg.is_read) {
            newMsg.is_read = true;
            db.markThreadMessagesRead(newMsg.feedback_id, currentUser.id).catch(() => {});
          }
          renderHomeworkFeedbackModalContent();
        }
        const subviewHw = document.getElementById('subview-student-homework');
        if (subviewHw && subviewHw.style.display !== 'none') {
          loadStudentHomeworkTab();
        }
        const insHwSec = document.getElementById('ins-homework-section');
        if (insHwSec && insHwSec.style.display !== 'none') {
          loadInstructorHomeworkSubmissions();
        }
        return;
      }
      if (activeAcademicForumFbId && newMsg.feedback_id === activeAcademicForumFbId) {
        if (newMsg.receiver_id === currentUser.id && !newMsg.is_read) {
          newMsg.is_read = true;
          db.markThreadMessagesRead(newMsg.feedback_id, currentUser.id).catch(() => {});
        }
        renderAcademicForumModalContent();
      }
      const qnaEl = document.getElementById('student-qna-list');
      const insFbBody = document.getElementById('ins-feedbacks-table-body');
      const subviewHw = document.getElementById('subview-student-homework');
      const insFbSec = document.getElementById('ins-feedbacks-section');
      if (qnaEl && subviewHw && subviewHw.style.display !== 'none') {
        loadStudentHomeworkTab();
      }
      if (insFbBody && insFbSec && insFbSec.style.display !== 'none') {
        loadInstructorFeedbacks();
      }
      return;
    }

    const subviewStudentChat = document.getElementById('subview-student-chat');
    if (subviewStudentChat && subviewStudentChat.style.display !== 'none') {
      if (activeStudentChatPartnerId && newMsg.sender_id === activeStudentChatPartnerId && newMsg.receiver_id === currentUser.id) {
        newMsg.is_read = true;
        await db.markChatMessagesRead(currentUser.id, activeStudentChatPartnerId);
        updateChatBadges();
      }
      renderStudentChatContacts();
      renderStudentChatMessages();
    }

    const insChatSec = document.getElementById('ins-chat-section');
    if (insChatSec && insChatSec.style.display !== 'none') {
      if (activeInstructorChatStudentId && newMsg.sender_id === activeInstructorChatStudentId && newMsg.receiver_id === currentUser.id) {
        newMsg.is_read = true;
        await db.markChatMessagesRead(currentUser.id, activeInstructorChatStudentId);
        updateChatBadges();
      }
      renderInstructorChatContacts();
      renderInstructorChatMessages();
    }
  });
}

function stopChatRealtime() {
  if (chatRealtimeChannel) {
    db.unsubscribeChatMessages(chatRealtimeChannel);
    chatRealtimeChannel = null;
  }
  cachedChatMessages = [];
  activeStudentChatPartnerId = null;
  activeInstructorChatStudentId = null;
}

function formatChatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return '';
  }
}

async function resolveDefaultInstructorId(courseId) {
  const users = cachedChatUsers.length ? cachedChatUsers : await db.getUsers().catch(() => []);
  cachedChatUsers = users;
  const courses = cachedChatCourses.length ? cachedChatCourses : await db.getCourses().catch(() => []);
  cachedChatCourses = courses;

  if (courseId) {
    const course = courses.find(c => c.id === courseId);
    if (course && course.instructor) {
      const match = users.find(u =>
        (u.role === 'instructor' || u.role === 'admin') &&
        ((u.fullName || '').toLowerCase() === course.instructor.toLowerCase() ||
         (u.username || '').toLowerCase() === course.instructor.toLowerCase())
      );
      if (match) return match.id;
    }
  }
  const firstStaff = users.find(u => u.role === 'instructor') || users.find(u => u.role === 'admin');
  return firstStaff ? firstStaff.id : null;
}

// --- Chat Estudiante ---
async function loadStudentChatView() {
  if (!currentUser) return;
  try {
    const [users, msgs, courses] = await Promise.all([
      db.getUsers().catch(() => []),
      db.getChatMessages({ userId: currentUser.id }).catch(() => []),
      db.getCourses().catch(() => [])
    ]);
    cachedChatUsers = users;
    cachedChatMessages = msgs;
    cachedChatCourses = courses;
    updateChatBadges();

    const staff = getStudentChatPartners();
    if (!activeStudentChatPartnerId && staff.length > 0) {
      activeStudentChatPartnerId = staff[0].id;
    }
    renderStudentChatContacts();
    if (activeStudentChatPartnerId) {
      await selectStudentChatPartner(activeStudentChatPartnerId);
    }
  } catch (e) {
    console.warn('Error cargando chat del estudiante:', e);
  }
}

function getStudentChatPartners() {
  const staff = (cachedChatUsers || []).filter(u =>
    u.id !== currentUser.id && (u.role === 'instructor' || u.role === 'admin')
  );
  const assignedIds = Array.isArray(currentUser.assignedCourses) ? currentUser.assignedCourses : [];
  let filteredStaff = staff;
  if (assignedIds.length > 0 && cachedChatCourses.length > 0) {
    const myCourseOwners = new Set(
      cachedChatCourses
        .filter(c => assignedIds.includes(c.id))
        .map(c => (c.instructor || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const matched = staff.filter(u => {
      const n = (u.fullName || '').trim().toLowerCase();
      const un = (u.username || '').trim().toLowerCase();
      const hasChatted = cachedChatMessages.some(m => !m.feedback_id && (m.sender_id === u.id || m.receiver_id === u.id));
      return hasChatted || myCourseOwners.has(n) || myCourseOwners.has(un);
    });
    if (matched.length > 0) filteredStaff = matched;
  }
  return filteredStaff.sort((a, b) => {
    const uA = cachedChatMessages.filter(m => !m.feedback_id && m.sender_id === a.id && m.receiver_id === currentUser.id && !m.is_read).length;
    const uB = cachedChatMessages.filter(m => !m.feedback_id && m.sender_id === b.id && m.receiver_id === currentUser.id && !m.is_read).length;
    if (uA !== uB) return uB - uA;
    return (a.fullName || a.username || '').localeCompare(b.fullName || b.username || '');
  });
}

function renderStudentChatContacts() {
  const listEl = document.getElementById('student-chat-contacts');
  if (!listEl || !currentUser) return;
  const partners = getStudentChatPartners();
  if (partners.length === 0) {
    listEl.innerHTML = `<div style="padding:14px;font-size:0.84rem;color:var(--text-secondary);">No hay instructores disponibles aún.</div>`;
    return;
  }
  listEl.innerHTML = partners.map(p => {
    const unread = cachedChatMessages.filter(m => !m.feedback_id && m.sender_id === p.id && m.receiver_id === currentUser.id && !m.is_read).length;
    const isActive = activeStudentChatPartnerId === p.id;
    const name = p.fullName || p.username || 'Instructor';
    const roleLabel = p.role === 'admin' ? 'Administrador' : 'Instructor';
    return `
      <button type="button" class="chat-contact-item ${isActive ? 'active' : ''}" onclick="selectStudentChatPartner('${p.id}')">
        <div class="chat-contact-meta">
          <div class="chat-contact-name">${escapeChatHtml(name)}</div>
          <div class="chat-contact-sub">${roleLabel}</div>
        </div>
        ${unread > 0 ? `<span class="chat-unread-dot">${unread}</span>` : ''}
      </button>
    `;
  }).join('');
}

window.selectStudentChatPartner = async function(partnerId) {
  if (!currentUser || !partnerId) return;
  activeStudentChatPartnerId = partnerId;
  const partner = (cachedChatUsers || []).find(u => u.id === partnerId);
  const headerEl = document.getElementById('student-chat-header');
  const inputEl = document.getElementById('student-chat-input');
  const sendBtn = document.getElementById('student-chat-send-btn');

  if (headerEl) {
    headerEl.innerHTML = `
      <div>
        <i class="fas fa-chalkboard-teacher" style="color:var(--primary-color);margin-right:8px;"></i>
        <span>${escapeChatHtml(partner ? (partner.fullName || partner.username) : 'Instructor')}</span>
      </div>
    `;
  }
  if (inputEl) inputEl.disabled = false;
  if (sendBtn) sendBtn.disabled = false;

  const hadUnread = cachedChatMessages.some(m => !m.feedback_id && m.sender_id === partnerId && m.receiver_id === currentUser.id && !m.is_read);
  if (hadUnread) {
    cachedChatMessages.forEach(m => {
      if (!m.feedback_id && m.sender_id === partnerId && m.receiver_id === currentUser.id) m.is_read = true;
    });
    await db.markChatMessagesRead(currentUser.id, partnerId);
    updateChatBadges();
  }

  renderStudentChatContacts();
  renderStudentChatMessages();
};

function renderStudentChatMessages() {
  const box = document.getElementById('student-chat-messages');
  if (!box || !currentUser || !activeStudentChatPartnerId) return;
  const convo = cachedChatMessages.filter(m =>
    !m.feedback_id &&
    ((m.sender_id === currentUser.id && m.receiver_id === activeStudentChatPartnerId) ||
     (m.sender_id === activeStudentChatPartnerId && m.receiver_id === currentUser.id))
  );
  if (convo.length === 0) {
    box.innerHTML = `
      <div class="chat-empty-state">
        <i class="fas fa-paper-plane"></i>
        <p>Aún no hay mensajes. Escribe tu primera duda o comentario abajo.</p>
      </div>
    `;
    return;
  }
  box.innerHTML = convo.map(m => {
    const mine = m.sender_id === currentUser.id;
    return `
      <div class="chat-bubble ${mine ? 'mine' : 'theirs'}">
        <div>${escapeChatHtml(m.message)}</div>
        <div class="chat-bubble-time">${formatChatTime(m.created_at)}</div>
      </div>
    `;
  }).join('');
  box.scrollTop = box.scrollHeight;
}

window.sendStudentChatMessage = async function(event) {
  event.preventDefault();
  if (!currentUser || !activeStudentChatPartnerId) return;
  const input = document.getElementById('student-chat-input');
  const text = input ? input.value.trim() : '';
  if (!text) return;

  input.value = '';
  try {
    const msg = await db.sendChatMessage({
      senderId: currentUser.id,
      senderName: currentUser.fullName || currentUser.username,
      senderRole: currentUser.role || 'student',
      receiverId: activeStudentChatPartnerId,
      message: text
    });
    if (!cachedChatMessages.some(m => m.id === msg.id)) {
      cachedChatMessages.push(msg);
    }
    renderStudentChatMessages();
    renderStudentChatContacts();
    sendChatPushNotification(
      activeStudentChatPartnerId,
      `Mensaje de ${currentUser.fullName || currentUser.username}`,
      text
    );
  } catch (err) {
    alert('No se pudo enviar el mensaje: ' + (err.message || err));
  }
};

// --- Chat Instructor ---
async function loadInstructorChatView() {
  if (!currentUser) return;
  try {
    const [users, msgs, courses] = await Promise.all([
      db.getUsers().catch(() => []),
      db.getChatMessages({ userId: currentUser.id }).catch(() => []),
      db.getCourses().catch(() => [])
    ]);
    cachedChatUsers = users;
    cachedChatMessages = msgs;
    cachedChatCourses = courses;
    updateChatBadges();
    renderInstructorChatContacts();
    if (activeInstructorChatStudentId) {
      await selectInstructorChatStudent(activeInstructorChatStudentId);
    }
  } catch (e) {
    console.warn('Error cargando chat del instructor:', e);
  }
}

window.renderInstructorChatContacts = function() {
  const listEl = document.getElementById('ins-chat-contacts');
  if (!listEl || !currentUser) return;
  const searchEl = document.getElementById('ins-chat-search');
  const q = searchEl ? searchEl.value.trim().toLowerCase() : '';

  const isAdmin = currentUser.role === 'admin' || currentUser.id === 'admin';
  const myCourses = (cachedChatCourses || []).filter(c => isOwnedByCurrentInstructor(c.instructor));
  const myCourseIds = new Set(myCourses.map(c => c.id));
  const courseTitleMap = {};
  myCourses.forEach(c => { courseTitleMap[c.id] = c.title; });

  const students = (cachedChatUsers || []).filter(u =>
    u.id !== currentUser.id && u.role !== 'admin' && u.role !== 'instructor'
  ).filter(u => {
    if (!isAdmin) {
      const assigned = Array.isArray(u.assignedCourses) ? u.assignedCourses : [];
      const inMyClass = assigned.some(cid => myCourseIds.has(cid));
      const hasChatted = cachedChatMessages.some(m => !m.feedback_id && (m.sender_id === u.id || m.receiver_id === u.id));
      if (!inMyClass && !hasChatted) return false;
    }
    if (!q) return true;
    const full = `${u.fullName || ''} ${u.username || ''} ${u.email || ''}`.toLowerCase();
    return full.includes(q);
  });

  students.sort((a, b) => {
    const uA = cachedChatMessages.filter(m => !m.feedback_id && m.sender_id === a.id && m.receiver_id === currentUser.id && !m.is_read).length;
    const uB = cachedChatMessages.filter(m => !m.feedback_id && m.sender_id === b.id && m.receiver_id === currentUser.id && !m.is_read).length;
    if (uA !== uB) return uB - uA;
    const lastA = cachedChatMessages.filter(m => !m.feedback_id && (m.sender_id === a.id || m.receiver_id === a.id)).slice(-1)[0];
    const lastB = cachedChatMessages.filter(m => !m.feedback_id && (m.sender_id === b.id || m.receiver_id === b.id)).slice(-1)[0];
    const tA = lastA ? new Date(lastA.created_at).getTime() : 0;
    const tB = lastB ? new Date(lastB.created_at).getTime() : 0;
    if (tA !== tB) return tB - tA;
    return (a.fullName || a.username || '').localeCompare(b.fullName || b.username || '');
  });

  if (students.length === 0) {
    listEl.innerHTML = `<div style="padding:14px;font-size:0.84rem;color:var(--text-secondary);">No tienes alumnos asignados en tus clases que coincidan.</div>`;
    return;
  }

  listEl.innerHTML = students.map(st => {
    const unread = cachedChatMessages.filter(m => !m.feedback_id && m.sender_id === st.id && m.receiver_id === currentUser.id && !m.is_read).length;
    const lastMsg = cachedChatMessages.filter(m => !m.feedback_id && (m.sender_id === st.id || m.receiver_id === st.id)).slice(-1)[0];
    const isActive = activeInstructorChatStudentId === st.id;
    const name = st.fullName || st.username || 'Alumno';
    const assignedNames = (Array.isArray(st.assignedCourses) ? st.assignedCourses : [])
      .map(cid => courseTitleMap[cid])
      .filter(Boolean)
      .join(', ');
    const subText = lastMsg ? lastMsg.message : (assignedNames || st.email || 'Sin mensajes aún');
    return `
      <button type="button" class="chat-contact-item ${isActive ? 'active' : ''}" onclick="selectInstructorChatStudent('${st.id}')">
        <div class="chat-contact-meta">
          <div class="chat-contact-name">${escapeChatHtml(name)}</div>
          <div class="chat-contact-sub">${escapeChatHtml(subText)}</div>
        </div>
        ${unread > 0 ? `<span class="chat-unread-dot">${unread}</span>` : ''}
      </button>
    `;
  }).join('');
};

window.selectInstructorChatStudent = async function(studentId) {
  if (!currentUser || !studentId) return;
  activeInstructorChatStudentId = studentId;
  const student = (cachedChatUsers || []).find(u => u.id === studentId);
  const headerEl = document.getElementById('ins-chat-header');
  const inputEl = document.getElementById('ins-chat-input');
  const sendBtn = document.getElementById('ins-chat-send-btn');

  if (headerEl) {
    headerEl.innerHTML = `
      <div>
        <i class="fas fa-user-graduate" style="color:var(--primary-color);margin-right:8px;"></i>
        <span>${escapeChatHtml(student ? (student.fullName || student.username) : 'Alumno')}</span>
        ${student && student.email ? `<span style="font-size:0.78rem;color:var(--text-secondary);font-weight:400;margin-left:8px;">${escapeChatHtml(student.email)}</span>` : ''}
      </div>
    `;
  }
  if (inputEl) inputEl.disabled = false;
  if (sendBtn) sendBtn.disabled = false;

  const hadUnread = cachedChatMessages.some(m => !m.feedback_id && m.sender_id === studentId && m.receiver_id === currentUser.id && !m.is_read);
  if (hadUnread) {
    cachedChatMessages.forEach(m => {
      if (!m.feedback_id && m.sender_id === studentId && m.receiver_id === currentUser.id) m.is_read = true;
    });
    await db.markChatMessagesRead(currentUser.id, studentId);
    updateChatBadges();
  }

  renderInstructorChatContacts();
  renderInstructorChatMessages();
};

function renderInstructorChatMessages() {
  const box = document.getElementById('ins-chat-messages');
  if (!box || !currentUser || !activeInstructorChatStudentId) return;
  const convo = cachedChatMessages.filter(m =>
    !m.feedback_id &&
    ((m.sender_id === currentUser.id && m.receiver_id === activeInstructorChatStudentId) ||
     (m.sender_id === activeInstructorChatStudentId && m.receiver_id === currentUser.id))
  );
  if (convo.length === 0) {
    box.innerHTML = `
      <div class="chat-empty-state">
        <i class="fas fa-comment-dots"></i>
        <p>Sin mensajes previos con este alumno. Escribe abajo para iniciar la conversación.</p>
      </div>
    `;
    return;
  }
  box.innerHTML = convo.map(m => {
    const mine = m.sender_id === currentUser.id;
    return `
      <div class="chat-bubble ${mine ? 'mine' : 'theirs'}">
        <div>${escapeChatHtml(m.message)}</div>
        <div class="chat-bubble-time">${formatChatTime(m.created_at)}</div>
      </div>
    `;
  }).join('');
  box.scrollTop = box.scrollHeight;
}

window.sendInstructorChatMessage = async function(event) {
  event.preventDefault();
  if (!currentUser || !activeInstructorChatStudentId) return;
  const input = document.getElementById('ins-chat-input');
  const text = input ? input.value.trim() : '';
  if (!text) return;

  input.value = '';
  try {
    const msg = await db.sendChatMessage({
      senderId: currentUser.id,
      senderName: currentUser.fullName || currentUser.username,
      senderRole: currentUser.role || 'instructor',
      receiverId: activeInstructorChatStudentId,
      message: text
    });
    if (!cachedChatMessages.some(m => m.id === msg.id)) {
      cachedChatMessages.push(msg);
    }
    renderInstructorChatMessages();
    renderInstructorChatContacts();
    sendChatPushNotification(
      activeInstructorChatStudentId,
      `Respuesta de ${currentUser.fullName || currentUser.username}`,
      text
    );
  } catch (err) {
    alert('No se pudo enviar el mensaje: ' + (err.message || err));
  }
};

// --- Opción C: Hilos de seguimiento en Tareas & Dudas y Retroalimentación ---
window.sendQnaFollowup = async function(event, feedbackId, courseId) {
  event.preventDefault();
  if (!currentUser || !feedbackId) return;
  const form = event.target;
  const input = form.querySelector('input');
  const text = input ? input.value.trim() : '';
  if (!text) return;

  const receiverId = await resolveDefaultInstructorId(courseId);
  if (!receiverId) {
    alert('No se encontró un instructor para recibir tu duda.');
    return;
  }

  input.value = '';
  try {
    const msg = await db.sendChatMessage({
      senderId: currentUser.id,
      senderName: currentUser.fullName || currentUser.username,
      senderRole: currentUser.role || 'student',
      receiverId,
      courseId: courseId || null,
      feedbackId,
      message: text
    });
    if (!cachedChatMessages.some(m => m.id === msg.id)) {
      cachedChatMessages.push(msg);
    }
    await loadStudentHomeworkTab();
    sendChatPushNotification(
      receiverId,
      `Nueva repregunta de ${currentUser.fullName || currentUser.username}`,
      text
    );
  } catch (err) {
    alert('Error al enviar repregunta: ' + (err.message || err));
  }
};

window.replyQnaFollowupInstructor = async function(feedbackId, studentId, studentName, courseId) {
  if (!currentUser || !feedbackId || !studentId) return;
  const reply = await openPromptActionModal({
    title: `Responder en foro a ${studentName}`,
    subtitle: 'Tu mensaje se añadirá al hilo académico de esta duda.',
    label: 'Respuesta',
    placeholder: 'Escribe tu respuesta...',
    defaultValue: '',
    multiline: true,
    iconClass: 'fas fa-comments',
    iconColor: '#10b981',
    confirmText: 'Enviar'
  });
  if (reply === null || !reply.trim()) return;
  try {
    const msg = await db.sendChatMessage({
      senderId: currentUser.id,
      senderName: currentUser.fullName || currentUser.username,
      senderRole: currentUser.role || 'instructor',
      receiverId: studentId,
      courseId: courseId || null,
      feedbackId,
      message: reply.trim()
    });
    if (!cachedChatMessages.some(m => m.id === msg.id)) {
      cachedChatMessages.push(msg);
    }
    await loadInstructorFeedbacks();
    sendChatPushNotification(
      studentId,
      `Tu instructor respondió tu duda`,
      reply.trim()
    );
  } catch (err) {
    alert('Error al responder en el hilo: ' + (err.message || err));
  }
};

window.openChatFromQna = async function(courseId) {
  const partnerId = await resolveDefaultInstructorId(courseId);
  if (partnerId) activeStudentChatPartnerId = partnerId;
  switchStudentSubtab('chat');
};

window.openStudentInInstructorChat = function(studentId) {
  if (studentId) activeInstructorChatStudentId = studentId;
  switchInstructorTab('chat');
};

// === INSTRUCTOR: CONCENTRADO DE CALIFICACIONES POR MATERIA ===
let cachedInstructorGradesState = { courses: [], users: [], subs: [], quizRows: [] };

async function loadInstructorGradesTab() {
  const tbody = document.getElementById('ins-grades-table-body');
  const selectEl = document.getElementById('ins-grades-course-select');
  if (!tbody || !selectEl) return;

  tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--text-secondary);"><i class="fas fa-spinner fa-spin"></i> Cargando calificaciones...</td></tr>';

  try {
    const [allCoursesList, allUsersList, allSubs, quizRes] = await Promise.all([
      db.getCourses().catch(() => []),
      db.getUsers().catch(() => []),
      db.getHomeworkSubmissions().catch(() => []),
      db.supabase ? db.supabase.from('quiz_results').select('*').then(r => r.data || []).catch(() => []) : Promise.resolve([])
    ]);

    const myCourses = (allCoursesList || []).filter(c => isOwnedByCurrentInstructor(c.instructor));
    cachedInstructorGradesState = {
      courses: myCourses,
      users: allUsersList || [],
      subs: allSubs || [],
      quizRows: quizRes || []
    };

    const prevSelected = selectEl.value;
    if (myCourses.length === 0) {
      selectEl.innerHTML = '<option value="">Sin materias asignadas</option>';
    } else {
      selectEl.innerHTML = myCourses.map(c =>
        `<option value="${c.id}">${escapeChatHtml(c.title)}</option>`
      ).join('');
      if (prevSelected && myCourses.some(c => c.id === prevSelected)) {
        selectEl.value = prevSelected;
      }
    }

    renderInstructorGradesTable();
  } catch (err) {
    console.error('Error al cargar calificaciones:', err);
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:25px;color:var(--danger-color);">Error al cargar calificaciones: ${escapeChatHtml(err.message)}</td></tr>`;
  }
}

function getFilteredCourseGradesRows() {
  const selectEl = document.getElementById('ins-grades-course-select');
  const searchEl = document.getElementById('ins-grades-search');
  const courseId = selectEl ? selectEl.value : '';
  const q = searchEl ? searchEl.value.trim().toLowerCase() : '';
  if (!courseId) return { course: null, rows: [] };

  const { courses, users, subs, quizRows } = cachedInstructorGradesState;
  const course = courses.find(c => c.id === courseId) || null;
  const students = (users || []).filter(u => u.role === 'student').filter(u => {
    const assigned = Array.isArray(u.assignedCourses) ? u.assignedCourses : [];
    const hasSub = subs.some(s => s.course_id === courseId && s.user_id === u.id);
    const hasQuiz = quizRows.some(qr => qr.course_id === courseId && qr.user_id === u.id);
    return assigned.includes(courseId) || hasSub || hasQuiz;
  });

  const rows = students.map(st => {
    const stSubs = subs.filter(s => s.course_id === courseId && s.user_id === st.id);
    const stQuizRow = quizRows.find(qr => qr.course_id === courseId && qr.user_id === st.id);
    const quizObj = stQuizRow ? { score: stQuizRow.score, passed: stQuizRow.passed, date: stQuizRow.date } : null;
    const avgInfo = computeCourseFinalAverage(stSubs, quizObj);
    return {
      student: st,
      name: st.fullName || st.username || 'Alumno',
      matricula: st.matricula || '',
      hwAvg: avgInfo ? avgInfo.hwAvg : null,
      quizScore: avgInfo ? avgInfo.quizScore : null,
      finalAvg: avgInfo ? avgInfo.finalAvg : null
    };
  }).filter(r => {
    if (!q) return true;
    return r.name.toLowerCase().includes(q) || r.matricula.toLowerCase().includes(q);
  }).sort((a, b) => a.name.localeCompare(b.name, 'es'));

  return { course, rows };
}

window.renderInstructorGradesTable = function() {
  const tbody = document.getElementById('ins-grades-table-body');
  const cardsMobile = document.getElementById('ins-grades-cards-mobile');
  if (!tbody) return;

  const { course, rows } = getFilteredCourseGradesRows();
  if (!course) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--text-secondary);">No tienes materias asignadas aún.</td></tr>';
    if (cardsMobile) cardsMobile.innerHTML = '<p style="color:var(--text-secondary);text-align:center;padding:20px;">No tienes materias asignadas aún.</p>';
    return;
  }

  if (rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--text-secondary);">No hay alumnos inscritos o con calificaciones en esta materia.</td></tr>';
    if (cardsMobile) cardsMobile.innerHTML = '<p style="color:var(--text-secondary);text-align:center;padding:20px;">Sin alumnos en esta materia.</p>';
    return;
  }

  let tableHtml = '';
  let mobileHtml = '';

  rows.forEach(r => {
    const hwText = r.hwAvg !== null ? `<strong>${r.hwAvg}</strong>/100` : '<span style="color:var(--text-secondary);">Pendiente</span>';
    const quizText = r.quizScore !== null ? `<strong>${r.quizScore}</strong>/100` : '<span style="color:var(--text-secondary);">Pendiente</span>';
    const isComplete = r.hwAvg !== null && r.quizScore !== null;
    const finalText = r.finalAvg !== null ? `<strong>${r.finalAvg}</strong>/100` : '—';

    let statusBadge = '<span class="badge" style="background:rgba(245,158,11,0.14);color:#d97706;border:1px solid rgba(245,158,11,0.3);">En curso</span>';
    let finalColor = 'var(--text-primary)';
    if (isComplete) {
      if (r.finalAvg >= 70) {
        statusBadge = '<span class="badge badge-success">Aprobado</span>';
        finalColor = '#059669';
      } else {
        statusBadge = '<span class="badge" style="background:rgba(239,68,68,0.14);color:#dc2626;border:1px solid rgba(239,68,68,0.3);">Reprobado</span>';
        finalColor = '#dc2626';
      }
    }

    const matHtml = r.matricula ? `<span class="matricula-chip">${escapeChatHtml(r.matricula)}</span>` : '<span style="color:var(--text-secondary);">—</span>';

    tableHtml += `
      <tr>
        <td style="white-space:nowrap;">${matHtml}</td>
        <td><strong style="color:var(--text-primary);">${escapeChatHtml(r.name)}</strong></td>
        <td>${hwText}</td>
        <td>${quizText}</td>
        <td style="font-size:1rem;color:${finalColor};">${finalText}</td>
        <td>${statusBadge}</td>
      </tr>
    `;

    mobileHtml += `
      <div class="ins-student-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div>
            <strong>${escapeChatHtml(r.name)}</strong>
            <div style="margin-top:3px;">${matHtml}</div>
          </div>
          ${statusBadge}
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:10px;font-size:0.84rem;color:var(--text-secondary);">
          <span>Tareas (60%): ${hwText}</span>
          <span>Examen (40%): ${quizText}</span>
        </div>
        <div style="margin-top:6px;font-size:0.95rem;color:${finalColor};">
          Promedio Final: ${finalText}
        </div>
      </div>
    `;
  });

  tbody.innerHTML = tableHtml;
  if (cardsMobile) cardsMobile.innerHTML = mobileHtml;
};

window.exportInstructorGradesToExcel = function() {
  const { course, rows } = getFilteredCourseGradesRows();
  if (!course || rows.length === 0) {
    alert('No hay calificaciones para exportar en esta materia.');
    return;
  }

  const rowsHtml = rows.map(r => {
    const isComplete = r.hwAvg !== null && r.quizScore !== null;
    const status = isComplete ? (r.finalAvg >= 70 ? 'Aprobado' : 'Reprobado') : 'En curso';
    return `
      <tr>
        <td style="mso-number-format:'\\@';">${escapeChatHtml(r.matricula)}</td>
        <td>${escapeChatHtml(r.name)}</td>
        <td>${escapeChatHtml(course.title)}</td>
        <td>${r.hwAvg !== null ? r.hwAvg : 'Pendiente'}</td>
        <td>${r.quizScore !== null ? r.quizScore : 'Pendiente'}</td>
        <td>${r.finalAvg !== null ? r.finalAvg : '—'}</td>
        <td>${status}</td>
      </tr>
    `;
  }).join('');

  const html = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="UTF-8">
        <style>
          table { border-collapse: collapse; font-family: Arial, sans-serif; font-size: 11pt; }
          th { background-color: #1e293b; color: #ffffff; font-weight: bold; border: 1px solid #cbd5e1; padding: 6px 10px; text-align: left; }
          td { border: 1px solid #cbd5e1; padding: 5px 10px; }
        </style>
      </head>
      <body>
        <table>
          <thead>
            <tr>
              <th>Matrícula</th>
              <th>Estudiante</th>
              <th>Materia</th>
              <th>Tareas (60%)</th>
              <th>Examen Final (40%)</th>
              <th>Promedio Final</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </body>
    </html>
  `;

  const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = (course.title || 'materia').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  a.href = url;
  a.download = `calificaciones_${slug}_${new Date().toISOString().slice(0, 10)}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

// ==================== RETROALIMENTACIÓN E HILO DE TAREAS (ESTILO UANL) ====================
let activeHomeworkFeedbackSubId = null;
let activeHomeworkFeedbackSiblingSubs = [];

function formatEvalNum(val) {
  const n = Number(val);
  if (Number.isNaN(n)) return '-';
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2).replace(/\.?0+$/, '');
}

function getHomeworkThreadId(subId) {
  return 'hw_' + String(subId || '');
}

function getHomeworkThreadMessages(subId, msgPool = null) {
  if (!subId) return [];
  const targetFbId = getHomeworkThreadId(subId);
  const source = Array.isArray(msgPool) ? [...cachedChatMessages, ...msgPool] : cachedChatMessages;
  const seen = new Set();
  const list = [];
  (source || []).forEach(m => {
    if (m && m.feedback_id === targetFbId && m.id && !seen.has(m.id)) {
      seen.add(m.id);
      list.push(m);
    }
  });
  return list.sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
}

function getHwFeedbackSeenKey(sub) {
  if (!sub || !sub.id) return '';
  const fbLen = (sub.instructor_feedback || '').trim().length;
  return `${sub.id}:${fbLen}`;
}

function isHwFeedbackSeen(userId, sub) {
  if (!userId || !sub) return true;
  try {
    const set = new Set(JSON.parse(localStorage.getItem(`edutrack_seen_hw_fb_${userId}`) || '[]'));
    return set.has(getHwFeedbackSeenKey(sub));
  } catch {
    return true;
  }
}

function markHwFeedbackSeen(userId, sub) {
  if (!userId || !sub || !(sub.instructor_feedback || '').trim()) return;
  try {
    const key = `edutrack_seen_hw_fb_${userId}`;
    const set = new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    set.add(getHwFeedbackSeenKey(sub));
    localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-300)));
  } catch {}
}

function renderUanlFeedbackBubble(sub, threadMsgs, viewerRole = 'student') {
  if (!sub || !sub.id) return '';
  const hasTeacherFb = Boolean((sub.instructor_feedback || '').trim());
  const msgCount = Array.isArray(threadMsgs) ? threadMsgs.length : 0;
  const hasAny = hasTeacherFb || msgCount > 0;
  const unreadThread = currentUser
    ? (threadMsgs || []).filter(m => m.receiver_id === currentUser.id && !m.is_read).length
    : 0;
  const unseenFb = (viewerRole === 'student' && currentUser && hasTeacherFb)
    ? !isHwFeedbackSeen(currentUser.id, sub)
    : false;
  const isUnread = unreadThread > 0 || unseenFb;

  if (hasAny) {
    const tooltip = viewerRole === 'instructor'
      ? 'Ver retroalimentación y comentarios del alumno'
      : 'Ver retroalimentación del maestro y comentar';
    return `
      <button type="button" class="uanl-feedback-bubble has-feedback ${isUnread ? 'is-unread' : ''}" onclick="openHomeworkFeedbackModal('${sub.id}')" title="${tooltip}">
        <span class="uanl-bubble-icon-wrap">
          <i class="far fa-comment-dots"></i><span class="uanl-bubble-excl">!</span>
        </span>
        ${msgCount > 0 ? `<span class="uanl-bubble-count">${msgCount}</span>` : ''}
      </button>
    `;
  }

  return `
    <button type="button" class="uanl-feedback-bubble is-empty" onclick="openHomeworkFeedbackModal('${sub.id}')" title="Agregar o ver comentarios en esta tarea">
      <i class="far fa-comment"></i>
    </button>
  `;
}

function formatUanlDateTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' }) +
      ' ' +
      d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

window.closeHomeworkFeedbackModal = function() {
  const modal = document.getElementById('modal-homework-feedback');
  if (modal) modal.classList.remove('active');
  activeHomeworkFeedbackSubId = null;
};

window.openHomeworkFeedbackModal = async function(subId) {
  if (!currentUser || !subId) return;
  const modal = document.getElementById('modal-homework-feedback');
  const sidebar = document.getElementById('hw-fb-modal-sidebar');
  const detail = document.getElementById('hw-fb-modal-detail');
  if (!modal || !sidebar || !detail) return;

  activeHomeworkFeedbackSubId = subId;
  modal.classList.add('active');
  detail.innerHTML = `<div style="padding:40px;text-align:center;color:var(--text-secondary);"><i class="fas fa-spinner fa-spin"></i> Cargando retroalimentación...</div>`;

  try {
    const isStaff = currentUser.role === 'instructor' || currentUser.role === 'admin' || currentUser.id === 'admin';
    const [subs, threadMsgs] = await Promise.all([
      db.getHomeworkSubmissions(isStaff ? {} : { userId: currentUser.id }),
      db.getChatMessages({ feedbackId: getHomeworkThreadId(subId) }).catch(() => [])
    ]);

    (threadMsgs || []).forEach(m => {
      if (!cachedChatMessages.some(existing => existing.id === m.id)) {
        cachedChatMessages.push(m);
      }
    });

    const targetSub = (subs || []).find(s => s.id === subId);
    if (!targetSub) {
      detail.innerHTML = `<div style="padding:30px;text-align:center;color:var(--text-secondary);">No se encontró la entrega seleccionada.</div>`;
      return;
    }

    activeHomeworkFeedbackSiblingSubs = (subs || []).filter(
      s => s.user_id === targetSub.user_id && s.course_id === targetSub.course_id
    );

    if (currentUser.id === targetSub.user_id) {
      markHwFeedbackSeen(currentUser.id, targetSub);
    }

    const fbId = getHomeworkThreadId(subId);
    const hasUnread = cachedChatMessages.some(m => m.feedback_id === fbId && m.receiver_id === currentUser.id && !m.is_read);
    if (hasUnread) {
      cachedChatMessages.forEach(m => {
        if (m.feedback_id === fbId && m.receiver_id === currentUser.id) m.is_read = true;
      });
      await db.markThreadMessagesRead(fbId, currentUser.id);
    }

    renderHomeworkFeedbackModalContent();

    const subviewHw = document.getElementById('subview-student-homework');
    if (subviewHw && subviewHw.style.display !== 'none') {
      loadStudentHomeworkTab();
    }
    const insHwSec = document.getElementById('ins-homework-section');
    if (insHwSec && insHwSec.style.display !== 'none') {
      loadInstructorHomeworkSubmissions();
    }
  } catch (err) {
    console.error('Error abriendo modal de retroalimentación:', err);
    detail.innerHTML = `<div style="padding:30px;text-align:center;color:var(--danger-color);">Error al cargar comentarios.</div>`;
  }
};

window.selectHomeworkFeedbackSibling = async function(subId) {
  if (!subId || subId === activeHomeworkFeedbackSubId) return;
  activeHomeworkFeedbackSubId = subId;
  try {
    const msgs = await db.getChatMessages({ feedbackId: getHomeworkThreadId(subId) }).catch(() => []);
    (msgs || []).forEach(m => {
      if (!cachedChatMessages.some(existing => existing.id === m.id)) {
        cachedChatMessages.push(m);
      }
    });
    const sub = activeHomeworkFeedbackSiblingSubs.find(s => s.id === subId);
    if (sub && currentUser && currentUser.id === sub.user_id) {
      markHwFeedbackSeen(currentUser.id, sub);
    }
    const fbId = getHomeworkThreadId(subId);
    if (currentUser && cachedChatMessages.some(m => m.feedback_id === fbId && m.receiver_id === currentUser.id && !m.is_read)) {
      cachedChatMessages.forEach(m => {
        if (m.feedback_id === fbId && m.receiver_id === currentUser.id) m.is_read = true;
      });
      await db.markThreadMessagesRead(fbId, currentUser.id);
    }
  } catch {}
  renderHomeworkFeedbackModalContent();
};

function renderHomeworkFeedbackModalContent() {
  const sidebar = document.getElementById('hw-fb-modal-sidebar');
  const detail = document.getElementById('hw-fb-modal-detail');
  const courseTitleEl = document.getElementById('hw-fb-modal-course-title');
  const subtitleEl = document.getElementById('hw-fb-modal-subtitle');
  if (!sidebar || !detail) return;

  const sub = activeHomeworkFeedbackSiblingSubs.find(s => s.id === activeHomeworkFeedbackSubId);
  if (!sub) return;

  const isStaff = currentUser && (currentUser.role === 'instructor' || currentUser.role === 'admin' || currentUser.id === 'admin');
  if (courseTitleEl) {
    courseTitleEl.innerHTML = `<i class="fas fa-graduation-cap" style="color: var(--primary-color);"></i> ${escapeChatHtml(sub.course_title || 'Materia')}`;
  }
  if (subtitleEl) {
    subtitleEl.textContent = isStaff
      ? `Alumno: ${sub.student_name || 'Estudiante'} · Retroalimentación e hilo de entrega`
      : 'Retroalimentación del instructor y espacio para tus comentarios';
  }

  // Renderizar barra izquierda estilo UANL
  sidebar.innerHTML = activeHomeworkFeedbackSiblingSubs.map(item => {
    const isActive = item.id === sub.id;
    const itemMsgs = getHomeworkThreadMessages(item.id);
    const fileCount = (item.pdf_url ? 1 : 0) + (item.drive_url ? 1 : 0);
    const snippet = (item.instructor_feedback || '').trim()
      ? item.instructor_feedback.trim()
      : (itemMsgs.length > 0 ? itemMsgs[itemMsgs.length - 1].message : 'Sin observaciones escritas aún');
    const dateShort = item.submitted_at
      ? new Date(item.submitted_at).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })
      : '';
    return `
      <div class="uanl-fb-list-item ${isActive ? 'active' : ''}" onclick="selectHomeworkFeedbackSibling('${item.id}')">
        <div style="color:var(--primary-color);font-size:1rem;padding-top:2px;"><i class="fas fa-users"></i></div>
        <div style="min-width:0;flex:1;">
          <div style="font-size:0.72rem;color:var(--text-secondary);">${dateShort}</div>
          <div style="font-size:0.84rem;font-weight:700;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeChatHtml(item.lesson_title || 'Tarea')}</div>
          <div style="font-size:0.78rem;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${escapeChatHtml(snippet)}</div>
          <div style="display:flex;align-items:center;gap:10px;margin-top:6px;font-size:0.72rem;color:var(--text-secondary);">
            <span title="Comentarios en el hilo"><i class="far fa-comment-dots"></i> ${itemMsgs.length}</span>
            <span title="Archivos adjuntos"><i class="far fa-file-alt"></i> ${fileCount}</span>
            ${item.status === 'graded' && item.grade ? `<span style="margin-left:auto;font-weight:800;color:#10b981;">${escapeChatHtml(item.grade)}/100</span>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');

  // Renderizar panel derecho (detalle + retroalimentación del maestro + conversación)
  const threadMsgs = getHomeworkThreadMessages(sub.id);
  const statusBadge = (sub.status === 'graded' && sub.grade)
    ? `<span class="badge badge-success" style="font-size:0.82rem;">Calificación: ${escapeChatHtml(sub.grade)}/100</span>`
    : (sub.status === 'needs_revision'
      ? `<span class="badge" style="background:rgba(59,130,246,0.15);color:#60a5fa;border:1px solid rgba(59,130,246,0.35);">Requiere corrección</span>`
      : `<span class="badge" style="background:rgba(245,158,11,0.15);color:#d97706;border:1px solid rgba(245,158,11,0.3);">Pendiente de calificar</span>`);

  const safeName = (sub.student_name || 'Estudiante').replace(/'/g, "\\'");
  const safeGrade = (sub.grade || '').replace(/'/g, "\\'");
  const safeFeedback = (sub.instructor_feedback || '').replace(/'/g, "\\'");

  const filesBar = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
      ${sub.pdf_url ? `<a href="${sub.pdf_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm"><i class="fas fa-file-pdf" style="color:#ef4444;"></i> Ver PDF entregado</a>` : ''}
      ${sub.drive_url ? `<a href="${sub.drive_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm"><i class="fab fa-google-drive" style="color:#34d399;"></i> Ver Google Drive</a>` : ''}
      ${isStaff ? `<button type="button" class="btn btn-secondary btn-sm" onclick="closeHomeworkFeedbackModal(); gradeHomeworkHandler('${sub.id}', '${safeName}', '${safeGrade}', '${safeFeedback}')"><i class="fas fa-edit"></i> Editar calificación</button>` : ''}
    </div>
  `;

  const teacherCardHtml = (sub.instructor_feedback || '').trim()
    ? `
      <div class="uanl-teacher-feedback-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
          <strong style="font-size:0.86rem;display:inline-flex;align-items:center;gap:6px;color:#059669;">
            <i class="fas fa-chalkboard-teacher"></i> Retroalimentación del Maestro
          </strong>
          <span style="font-size:0.74rem;opacity:0.8;">${formatUanlDateTime(sub.graded_at || sub.submitted_at)}</span>
        </div>
        <div style="font-size:0.9rem;line-height:1.5;white-space:pre-wrap;">${escapeChatHtml(sub.instructor_feedback)}</div>
      </div>
    `
    : `
      <div style="padding:12px 14px;border-radius:10px;border:1px dashed var(--border-color);color:var(--text-secondary);font-size:0.84rem;">
        <i class="fas fa-info-circle"></i> El maestro aún no ha registrado una observación general en esta entrega. Puedes escribir un comentario abajo.
      </div>
    `;

  const threadHtml = threadMsgs.length === 0
    ? `<div style="text-align:center;padding:14px 10px;color:var(--text-secondary);font-size:0.82rem;">Aún no hay comentarios adicionales en esta tarea. ¡Escribe abajo si tienes alguna duda o comentario!</div>`
    : threadMsgs.map(m => {
        const mine = currentUser && m.sender_id === currentUser.id;
        const senderStaff = m.sender_role === 'instructor' || m.sender_role === 'admin';
        const roleTag = senderStaff
          ? `<span style="font-size:0.68rem;padding:1px 6px;border-radius:8px;background:rgba(16,185,129,0.18);color:#10b981;font-weight:700;">Maestro</span>`
          : `<span style="font-size:0.68rem;padding:1px 6px;border-radius:8px;background:rgba(59,130,246,0.18);color:#3b82f6;font-weight:700;">Alumno</span>`;
        return `
          <div class="uanl-fb-thread-msg ${mine ? 'mine' : 'theirs'}">
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;font-size:0.75rem;">
              <strong>${escapeChatHtml(m.sender_name || (senderStaff ? 'Maestro' : 'Alumno'))}</strong>
              ${roleTag}
              <span style="margin-left:auto;color:var(--text-secondary);font-size:0.7rem;">${formatUanlDateTime(m.created_at)}</span>
            </div>
            <div style="white-space:pre-wrap;">${escapeChatHtml(m.message)}</div>
          </div>
        `;
      }).join('');

  detail.innerHTML = `
    <div class="uanl-fb-detail-scroll" id="hw-fb-detail-scroll">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;padding-bottom:10px;border-bottom:1px solid var(--border-color);">
        <div>
          <h4 style="margin:0 0 4px 0;font-size:1.02rem;color:var(--text-primary);">${escapeChatHtml(sub.lesson_title || 'Evidencia de aprendizaje')}</h4>
          <div style="font-size:0.77rem;color:var(--text-secondary);">Entregada: ${formatUanlDateTime(sub.submitted_at)}</div>
        </div>
        ${statusBadge}
      </div>
      ${filesBar}
      ${sub.notes ? `<div style="font-size:0.83rem;color:var(--text-secondary);padding:8px 12px;border-radius:8px;background:rgba(99,102,241,0.06);border:1px solid var(--border-color);"><strong>Nota de entrega del alumno:</strong> "${escapeChatHtml(sub.notes)}"</div>` : ''}
      ${teacherCardHtml}
      <div style="margin-top:4px;">
        <div style="font-size:0.78rem;font-weight:700;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:8px;">
          <i class="far fa-comments"></i> Comentarios sobre esta tarea
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${threadHtml}
        </div>
      </div>
    </div>
    <form class="uanl-fb-reply-bar" onsubmit="submitHomeworkFeedbackComment(event)">
      <input type="text" id="hw-fb-comment-input" class="form-control" placeholder="${isStaff ? 'Responder comentario al alumno...' : 'Escribir un comentario o duda al maestro...'}" required style="flex:1;">
      <button type="submit" class="btn btn-primary btn-sm" id="btn-send-hw-fb-comment" style="white-space:nowrap;padding:9px 14px;">
        <i class="fas fa-paper-plane"></i> Comentar
      </button>
    </form>
  `;

  const scrollBox = document.getElementById('hw-fb-detail-scroll');
  if (scrollBox) {
    scrollBox.scrollTop = scrollBox.scrollHeight;
  }
}

window.submitHomeworkFeedbackComment = async function(event) {
  if (event) event.preventDefault();
  if (!currentUser || !activeHomeworkFeedbackSubId) return;

  const sub = activeHomeworkFeedbackSiblingSubs.find(s => s.id === activeHomeworkFeedbackSubId);
  if (!sub) return;

  const input = document.getElementById('hw-fb-comment-input');
  const btn = document.getElementById('btn-send-hw-fb-comment');
  const text = input ? input.value.trim() : '';
  if (!text) return;

  const isStudentSender = currentUser.id === sub.user_id;
  let receiverId = null;
  if (isStudentSender) {
    const existingStaffMsg = getHomeworkThreadMessages(sub.id).find(m => m.sender_id !== currentUser.id);
    receiverId = existingStaffMsg ? existingStaffMsg.sender_id : await resolveDefaultInstructorId(sub.course_id);
  } else {
    receiverId = sub.user_id;
  }

  if (!receiverId) {
    alert('No se encontró destinatario para este comentario.');
    return;
  }

  if (btn) btn.disabled = true;
  if (input) input.value = '';

  try {
    const msg = await db.sendChatMessage({
      senderId: currentUser.id,
      senderName: currentUser.fullName || currentUser.username || 'Usuario',
      senderRole: currentUser.role || (isStudentSender ? 'student' : 'instructor'),
      receiverId,
      courseId: sub.course_id || null,
      feedbackId: getHomeworkThreadId(sub.id),
      message: text
    });

    if (!cachedChatMessages.some(existing => existing.id === msg.id)) {
      cachedChatMessages.push(msg);
    }

    renderHomeworkFeedbackModalContent();

    const pushTitle = isStudentSender
      ? `💬 Comentario en tarea: ${sub.lesson_title || 'Tarea'}`
      : `💬 Tu maestro comentó en: ${sub.lesson_title || 'Tarea'}`;
    sendChatPushNotification(receiverId, pushTitle, `${currentUser.fullName || currentUser.username}: ${text}`);

    const subviewHw = document.getElementById('subview-student-homework');
    if (subviewHw && subviewHw.style.display !== 'none') {
      loadStudentHomeworkTab();
    }
    const insHwSec = document.getElementById('ins-homework-section');
    if (insHwSec && insHwSec.style.display !== 'none') {
      loadInstructorHomeworkSubmissions();
    }
  } catch (err) {
    alert('Error al enviar comentario: ' + (err.message || err));
  } finally {
    if (btn) btn.disabled = false;
  }
};

// ==================== FOROS Y DUDAS ACADÉMICAS (ESTILO UANL) ====================
const FORUM_STATUS_CLOSED = '__FORUM_CLOSED__';
const FORUM_STATUS_REOPENED = '__FORUM_REOPENED__';

let activeAcademicForumFbId = null;
let activeAcademicForumSiblingFbs = [];
let cachedAcademicForumCourses = [];
let cachedAcademicForumUsers = [];

function getForumRawMessages(fbId, msgPool = null) {
  if (!fbId) return [];
  const source = Array.isArray(msgPool) ? [...cachedChatMessages, ...msgPool] : cachedChatMessages;
  const seen = new Set();
  const list = [];
  (source || []).forEach(m => {
    if (m && m.feedback_id === fbId && m.id && !seen.has(m.id)) {
      seen.add(m.id);
      list.push(m);
    }
  });
  return list.sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
}

function analyzeAcademicForumThread(fb, msgPool = null) {
  const rawMsgs = getForumRawMessages(fb ? fb.id : null, msgPool);
  let isClosed = false;
  rawMsgs.forEach(m => {
    if (m.message === FORUM_STATUS_CLOSED) isClosed = true;
    else if (m.message === FORUM_STATUS_REOPENED) isClosed = false;
  });

  const visibleMsgs = rawMsgs.filter(
    m => m.message !== FORUM_STATUS_CLOSED && m.message !== FORUM_STATUS_REOPENED
  );

  const hasInstructorReply = Boolean(fb && (fb.instructor_reply || '').trim()) ||
    visibleMsgs.some(m => m.sender_role === 'instructor' || m.sender_role === 'admin' || (fb && fb.user_id && m.sender_id !== fb.user_id));

  const statusKey = isClosed ? 'terminado' : (hasInstructorAnswerOrStatus(hasInstructorReply));
  const statusLabel = isClosed ? 'Terminado' : (hasInstructorReply ? 'Vigente' : 'En espera');
  const unreadCount = currentUser
    ? visibleMsgs.filter(m => m.receiver_id === currentUser.id && !m.is_read).length
    : 0;
  const totalComments = visibleMsgs.length + (fb && (fb.instructor_reply || '').trim() ? 1 : 0);
  const lastMsg = rawMsgs.length > 0 ? rawMsgs[rawMsgs.length - 1] : null;
  const lastActivityAt = (lastMsg && lastMsg.created_at) || (fb && (fb.replied_at || fb.created_at)) || null;

  return {
    isClosed,
    visibleMsgs,
    hasInstructorReply,
    statusKey,
    statusLabel,
    unreadCount,
    totalComments,
    lastActivityAt
  };
}

function hasInstructorAnswerOrStatus(hasReply) {
  return hasReply ? 'vigente' : 'pendiente';
}

function formatForumTimestampLine(startIso, endIso) {
  const fmt = (iso) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
        ' ' +
        d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };
  const s = fmt(startIso);
  const e = fmt(endIso);
  if (s && e && s !== e) return `${s} - ${e}`;
  return s || e || '';
}

window.closeAcademicForumModal = function() {
  const modal = document.getElementById('modal-academic-forum');
  if (modal) modal.classList.remove('active');
  activeAcademicForumFbId = null;
};

window.openAcademicForumModal = async function(fbId) {
  if (!currentUser || !fbId) return;
  const modal = document.getElementById('modal-academic-forum');
  const sidebar = document.getElementById('forum-modal-sidebar');
  const detail = document.getElementById('forum-modal-detail');
  if (!modal || !sidebar || !detail) return;

  activeAcademicForumFbId = fbId;
  modal.classList.add('active');
  detail.innerHTML = `<div style="padding:40px;text-align:center;color:var(--text-secondary);"><i class="fas fa-spinner fa-spin"></i> Cargando foro académico...</div>`;

  try {
    const [allFeedbacks, allCourses, allUsers, threadMsgs] = await Promise.all([
      db.getAllLessonFeedbacks(),
      db.getCourses(),
      db.getUsers().catch(() => []),
      db.getChatMessages({ feedbackId: fbId }).catch(() => [])
    ]);

    cachedAcademicForumCourses = allCourses || [];
    cachedAcademicForumUsers = allUsers || [];

    (threadMsgs || []).forEach(m => {
      if (!cachedChatMessages.some(existing => existing.id === m.id)) {
        cachedChatMessages.push(m);
      }
    });

    const targetFb = (allFeedbacks || []).find(f => f.id === fbId);
    if (!targetFb) {
      detail.innerHTML = `<div style="padding:30px;text-align:center;color:var(--text-secondary);">No se encontró el tema seleccionado.</div>`;
      return;
    }

    activeAcademicForumSiblingFbs = (allFeedbacks || []).filter(
      f => f.user_id === targetFb.user_id && f.course_id === targetFb.course_id && (f.comments || f.instructor_reply || f.summary)
    );

    if (currentUser.id === targetFb.user_id && targetFb.instructor_reply) {
      markRepliesAsSeen(currentUser.id, [targetFb.id]);
    }

    if (cachedChatMessages.some(m => m.feedback_id === fbId && m.receiver_id === currentUser.id && !m.is_read)) {
      cachedChatMessages.forEach(m => {
        if (m.feedback_id === fbId && m.receiver_id === currentUser.id) m.is_read = true;
      });
      await db.markThreadMessagesRead(fbId, currentUser.id);
    }

    renderAcademicForumModalContent();

    const subviewHw = document.getElementById('subview-student-homework');
    if (subviewHw && subviewHw.style.display !== 'none') {
      loadStudentHomeworkTab();
    }
    const insFbSec = document.getElementById('ins-feedbacks-section');
    if (insFbSec && insFbSec.style.display !== 'none') {
      loadInstructorFeedbacks();
    }
  } catch (err) {
    console.error('Error abriendo foro académico:', err);
    detail.innerHTML = `<div style="padding:30px;text-align:center;color:var(--danger-color);">Error al cargar el foro académico.</div>`;
  }
};

window.selectAcademicForumSibling = async function(fbId) {
  if (!fbId || fbId === activeAcademicForumFbId) return;
  activeAcademicForumFbId = fbId;
  try {
    const msgs = await db.getChatMessages({ feedbackId: fbId }).catch(() => []);
    (msgs || []).forEach(m => {
      if (!cachedChatMessages.some(existing => existing.id === m.id)) {
        cachedChatMessages.push(m);
      }
    });
    const fb = activeAcademicForumSiblingFbs.find(f => f.id === fbId);
    if (fb && currentUser && currentUser.id === fb.user_id && fb.instructor_reply) {
      markRepliesAsSeen(currentUser.id, [fb.id]);
    }
    if (currentUser && cachedChatMessages.some(m => m.feedback_id === fbId && m.receiver_id === currentUser.id && !m.is_read)) {
      cachedChatMessages.forEach(m => {
        if (m.feedback_id === fbId && m.receiver_id === currentUser.id) m.is_read = true;
      });
      await db.markThreadMessagesRead(fbId, currentUser.id);
    }
  } catch {}
  renderAcademicForumModalContent();
};

function resolveForumCourseAndLesson(fb) {
  const course = (cachedAcademicForumCourses || []).find(c => c.id === (fb && fb.course_id));
  const courseTitle = course ? course.title : 'Materia';
  let lessonTitle = fb && fb.lesson_id === 'general' ? 'Consulta general de la materia' : 'Clase';
  if (course && Array.isArray(course.modules) && fb && fb.lesson_id !== 'general') {
    course.modules.forEach(m => {
      (m.lessons || []).forEach(l => {
        if (l.id === fb.lesson_id) lessonTitle = l.title;
      });
    });
  }
  const student = (cachedAcademicForumUsers || []).find(u => u.id === (fb && fb.user_id));
  const studentName = student ? (student.fullName || student.username) : 'Estudiante';
  const studentEmail = student ? (student.email || '') : '';
  return { courseTitle, lessonTitle, studentName, studentEmail };
}

function renderAcademicForumModalContent() {
  const sidebar = document.getElementById('forum-modal-sidebar');
  const detail = document.getElementById('forum-modal-detail');
  const courseTitleEl = document.getElementById('forum-modal-course-title');
  const subtitleEl = document.getElementById('forum-modal-subtitle');
  const headerActions = document.getElementById('forum-modal-header-actions');
  if (!sidebar || !detail) return;

  const fb = activeAcademicForumSiblingFbs.find(f => f.id === activeAcademicForumFbId);
  if (!fb) return;

  const isStaff = currentUser && (currentUser.role === 'instructor' || currentUser.role === 'admin' || currentUser.id === 'admin');
  const meta = resolveForumCourseAndLesson(fb);
  const info = analyzeAcademicForumThread(fb);

  if (courseTitleEl) {
    courseTitleEl.innerHTML = `<i class="fas fa-graduation-cap" style="color: var(--primary-color);"></i> ${escapeChatHtml(meta.courseTitle)}`;
  }
  if (subtitleEl) {
    subtitleEl.textContent = isStaff
      ? `Alumno: ${meta.studentName} · Foro de dudas académicas`
      : 'Foro de dudas académicas y orientación del instructor';
  }
  if (headerActions) {
    headerActions.innerHTML = info.isClosed
      ? `<button type="button" class="btn btn-secondary btn-sm" onclick="toggleAcademicForumClosedState(false)" title="Volver a abrir este foro de dudas"><i class="fas fa-undo"></i> Reabrir Foro</button>`
      : `<button type="button" class="btn btn-secondary btn-sm" onclick="toggleAcademicForumClosedState(true)" title="Marcar esta duda académica como resuelta / terminada"><i class="fas fa-check-double"></i> Marcar Terminado</button>`;
  }

  sidebar.innerHTML = activeAcademicForumSiblingFbs.map(item => {
    const isActive = item.id === fb.id;
    const itemMeta = resolveForumCourseAndLesson(item);
    const itemInfo = analyzeAcademicForumThread(item);
    const dateShort = item.created_at
      ? new Date(item.created_at).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })
      : '';
    const snippet = (item.comments || item.summary || '').trim();
    return `
      <div class="uanl-fb-list-item ${isActive ? 'active' : ''}" onclick="selectAcademicForumSibling('${item.id}')">
        <div style="color:var(--primary-color);font-size:1rem;padding-top:2px;"><i class="far fa-comments"></i></div>
        <div style="min-width:0;flex:1;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span style="font-size:0.71rem;color:var(--text-secondary);">${dateShort}</span>
            <span class="uanl-forum-status ${itemInfo.statusKey}" style="font-size:0.7rem;">${itemInfo.statusLabel}</span>
          </div>
          <div style="font-size:0.84rem;font-weight:700;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${escapeChatHtml(itemMeta.lessonTitle)}</div>
          <div style="font-size:0.77rem;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${escapeChatHtml(snippet || 'Consulta académica')}</div>
          <div style="font-size:0.72rem;color:var(--text-secondary);margin-top:5px;">
            <i class="far fa-comment-dots"></i> ${itemInfo.totalComments} respuesta(s)
          </div>
        </div>
      </div>
    `;
  }).join('');

  const mainQuestion = (fb.comments || fb.summary || '—').trim();
  const initialReplyHtml = (fb.instructor_reply || '').trim()
    ? `
      <div class="uanl-teacher-feedback-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
          <strong style="font-size:0.86rem;display:inline-flex;align-items:center;gap:6px;color:#059669;">
            <i class="fas fa-chalkboard-teacher"></i> Respuesta Principal del Instructor
          </strong>
          <span style="font-size:0.74rem;opacity:0.8;">${formatUanlDateTime(fb.replied_at || fb.created_at)}</span>
        </div>
        <div style="font-size:0.9rem;line-height:1.5;white-space:pre-wrap;">${escapeChatHtml(fb.instructor_reply)}</div>
      </div>
    `
    : '';

  const threadHtml = info.visibleMsgs.length === 0
    ? ((fb.instructor_reply || '').trim()
        ? ''
        : `<div style="text-align:center;padding:16px 10px;color:var(--text-secondary);font-size:0.83rem;">Tu duda está en espera de respuesta del instructor. También puedes agregar más detalles abajo.</div>`)
    : info.visibleMsgs.map(m => {
        const mine = currentUser && m.sender_id === currentUser.id;
        const senderStaff = m.sender_role === 'instructor' || m.sender_role === 'admin' || (fb.user_id && m.sender_id !== fb.user_id);
        const roleTag = senderStaff
          ? `<span style="font-size:0.68rem;padding:1px 6px;border-radius:8px;background:rgba(16,185,129,0.18);color:#10b981;font-weight:700;">Maestro</span>`
          : `<span style="font-size:0.68rem;padding:1px 6px;border-radius:8px;background:rgba(59,130,246,0.18);color:#3b82f6;font-weight:700;">Alumno</span>`;
        return `
          <div class="uanl-fb-thread-msg ${mine ? 'mine' : 'theirs'}">
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;font-size:0.75rem;">
              <strong>${escapeChatHtml(m.sender_name || (senderStaff ? 'Maestro' : meta.studentName))}</strong>
              ${roleTag}
              <span style="margin-left:auto;color:var(--text-secondary);font-size:0.7rem;">${formatUanlDateTime(m.created_at)}</span>
            </div>
            <div style="white-space:pre-wrap;">${escapeChatHtml(m.message)}</div>
          </div>
        `;
      }).join('');

  const bottomComposerHtml = info.isClosed
    ? `
      <div class="uanl-fb-reply-bar" style="justify-content:space-between;flex-wrap:wrap;">
        <span style="font-size:0.83rem;color:var(--text-secondary);"><i class="fas fa-lock" style="color:#ef4444;margin-right:6px;"></i>Este foro académico se encuentra marcado como <strong>Terminado</strong>.</span>
        <button type="button" class="btn btn-primary btn-sm" onclick="toggleAcademicForumClosedState(false)">
          <i class="fas fa-undo"></i> Reabrir para comentar
        </button>
      </div>
    `
    : `
      <form class="uanl-fb-reply-bar" onsubmit="submitAcademicForumReply(event)">
        <input type="text" id="academic-forum-reply-input" class="form-control" placeholder="${isStaff ? 'Escribir respuesta u orientación para el alumno...' : 'Escribir repregunta o comentario en este foro...'}" required style="flex:1;">
        <button type="submit" class="btn btn-primary btn-sm" id="btn-send-academic-forum" style="white-space:nowrap;padding:9px 14px;">
          <i class="fas fa-paper-plane"></i> Responder
        </button>
      </form>
    `;

  detail.innerHTML = `
    <div class="uanl-fb-detail-scroll" id="academic-forum-detail-scroll">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;padding-bottom:10px;border-bottom:1px solid var(--border-color);">
        <div>
          <h4 style="margin:0 0 4px 0;font-size:1.02rem;color:var(--text-primary);">Dudas académicas: ${escapeChatHtml(meta.lessonTitle)}</h4>
          <div style="font-size:0.77rem;color:var(--text-secondary);">${formatForumTimestampLine(fb.created_at, info.lastActivityAt)}</div>
        </div>
        <span class="uanl-forum-status ${info.statusKey}" style="font-size:0.86rem;">${info.statusLabel}</span>
      </div>

      <div class="uanl-student-doubt-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
          <strong style="font-size:0.85rem;color:#2563eb;display:inline-flex;align-items:center;gap:6px;">
            <i class="fas fa-user-graduate"></i> ${isStaff ? `Duda de ${escapeChatHtml(meta.studentName)}` : 'Tu Duda Académica'}
          </strong>
          <span style="font-size:0.74rem;opacity:0.8;">${formatUanlDateTime(fb.created_at)}</span>
        </div>
        <div style="font-size:0.92rem;line-height:1.5;white-space:pre-wrap;">${escapeChatHtml(mainQuestion)}</div>
      </div>

      ${initialReplyHtml}

      <div style="display:flex;flex-direction:column;gap:8px;">
        ${threadHtml}
      </div>
    </div>
    ${bottomComposerHtml}
  `;

  const scrollBox = document.getElementById('academic-forum-detail-scroll');
  if (scrollBox) {
    scrollBox.scrollTop = scrollBox.scrollHeight;
  }
}

window.submitAcademicForumReply = async function(event) {
  if (event) event.preventDefault();
  if (!currentUser || !activeAcademicForumFbId) return;

  const fb = activeAcademicForumSiblingFbs.find(f => f.id === activeAcademicForumFbId);
  if (!fb) return;

  const input = document.getElementById('academic-forum-reply-input');
  const btn = document.getElementById('btn-send-academic-forum');
  const text = input ? input.value.trim() : '';
  if (!text) return;

  const isStudentSender = currentUser.id === fb.user_id;
  const meta = resolveForumCourseAndLesson(fb);
  let receiverId = null;

  if (isStudentSender) {
    const existingStaffMsg = getForumRawMessages(fb.id).find(m => m.sender_id !== currentUser.id);
    receiverId = existingStaffMsg ? existingStaffMsg.sender_id : await resolveDefaultInstructorId(fb.course_id);
  } else {
    receiverId = fb.user_id;
  }

  if (!receiverId) {
    alert('No se encontró destinatario para enviar el mensaje en el foro.');
    return;
  }

  if (btn) btn.disabled = true;
  if (input) input.value = '';

  try {
    // Si el instructor responde por primera vez y instructor_reply estaba vacío, guardarlo también como respuesta oficial
    if (!isStudentSender && !(fb.instructor_reply || '').trim()) {
      await db.replyToLessonFeedback(fb.id, text);
      fb.instructor_reply = text;
      fb.replied_at = new Date().toISOString();
      await notifyStudentAboutFeedbackReply(
        { ...fb, studentEmail: meta.studentEmail, courseTitle: meta.courseTitle, lessonTitle: meta.lessonTitle },
        text
      );
    } else {
      const msg = await db.sendChatMessage({
        senderId: currentUser.id,
        senderName: currentUser.fullName || currentUser.username || 'Usuario',
        senderRole: currentUser.role || (isStudentSender ? 'student' : 'instructor'),
        receiverId,
        courseId: fb.course_id || null,
        feedbackId: fb.id,
        message: text
      });
      if (!cachedChatMessages.some(existing => existing.id === msg.id)) {
        cachedChatMessages.push(msg);
      }
      const pushTitle = isStudentSender
        ? `💬 Nueva duda en foro (${meta.courseTitle})`
        : `💬 Tu instructor respondió en el foro (${meta.courseTitle})`;
      sendChatPushNotification(receiverId, pushTitle, `${currentUser.fullName || currentUser.username}: ${text}`);
    }

    renderAcademicForumModalContent();

    const subviewHw = document.getElementById('subview-student-homework');
    if (subviewHw && subviewHw.style.display !== 'none') {
      loadStudentHomeworkTab();
    }
    const insFbSec = document.getElementById('ins-feedbacks-section');
    if (insFbSec && insFbSec.style.display !== 'none') {
      loadInstructorFeedbacks();
    }
  } catch (err) {
    alert('Error al publicar en el foro: ' + (err.message || err));
  } finally {
    if (btn) btn.disabled = false;
  }
};

window.toggleAcademicForumClosedState = async function(shouldClose) {
  if (!currentUser || !activeAcademicForumFbId) return;
  const fb = activeAcademicForumSiblingFbs.find(f => f.id === activeAcademicForumFbId);
  if (!fb) return;

  const isStudentSender = currentUser.id === fb.user_id;
  const receiverId = isStudentSender
    ? (await resolveDefaultInstructorId(fb.course_id) || currentUser.id)
    : fb.user_id;

  try {
    const marker = shouldClose ? FORUM_STATUS_CLOSED : FORUM_STATUS_REOPENED;
    const msg = await db.sendChatMessage({
      senderId: currentUser.id,
      senderName: currentUser.fullName || currentUser.username || 'Usuario',
      senderRole: currentUser.role || (isStudentSender ? 'student' : 'instructor'),
      receiverId,
      courseId: fb.course_id || null,
      feedbackId: fb.id,
      message: marker
    });
    if (!cachedChatMessages.some(existing => existing.id === msg.id)) {
      cachedChatMessages.push(msg);
    }
    renderAcademicForumModalContent();

    const subviewHw = document.getElementById('subview-student-homework');
    if (subviewHw && subviewHw.style.display !== 'none') {
      loadStudentHomeworkTab();
    }
    const insFbSec = document.getElementById('ins-feedbacks-section');
    if (insFbSec && insFbSec.style.display !== 'none') {
      loadInstructorFeedbacks();
    }
  } catch (err) {
    alert('No se pudo actualizar el estado del foro: ' + (err.message || err));
  }
};

// --- Crear Nueva Duda Académica desde el Foro ---
let cachedNewDoubtCourses = [];

window.closeNewAcademicDoubtModal = function() {
  const modal = document.getElementById('modal-new-academic-doubt');
  if (modal) modal.classList.remove('active');
};

window.openNewAcademicDoubtModal = async function() {
  if (!currentUser) return;
  const modal = document.getElementById('modal-new-academic-doubt');
  const courseSelect = document.getElementById('new-doubt-course-select');
  const textEl = document.getElementById('new-doubt-text');
  if (!modal || !courseSelect) return;

  try {
    const allCourses = await db.getCourses();
    const assignedIds = Array.isArray(currentUser.assignedCourses) ? currentUser.assignedCourses : [];
    cachedNewDoubtCourses = (allCourses || []).filter(c => assignedIds.includes(c.id));

    if (cachedNewDoubtCourses.length === 0) {
      alert('Aún no tienes materias asignadas para abrir una duda académica.');
      return;
    }

    courseSelect.innerHTML = cachedNewDoubtCourses
      .map(c => `<option value="${c.id}">${escapeChatHtml(c.title)}</option>`)
      .join('');

    if (activeHomeworkCourseFilter && activeHomeworkCourseFilter !== 'all' && cachedNewDoubtCourses.some(c => c.id === activeHomeworkCourseFilter)) {
      courseSelect.value = activeHomeworkCourseFilter;
    }

    window.populateNewDoubtLessons();
    if (textEl) textEl.value = '';
    modal.classList.add('active');
    setTimeout(() => { if (textEl) textEl.focus(); }, 60);
  } catch (err) {
    alert('Error al cargar tus materias: ' + (err.message || err));
  }
};

window.populateNewDoubtLessons = function() {
  const courseSelect = document.getElementById('new-doubt-course-select');
  const lessonSelect = document.getElementById('new-doubt-lesson-select');
  if (!courseSelect || !lessonSelect) return;

  const course = cachedNewDoubtCourses.find(c => c.id === courseSelect.value);
  const opts = [`<option value="general">Consulta general de la materia</option>`];
  if (course && Array.isArray(course.modules)) {
    course.modules.forEach(mod => {
      (mod.lessons || []).forEach(les => {
        opts.push(`<option value="${les.id}">${escapeChatHtml(les.title || 'Clase')}</option>`);
      });
    });
  }
  lessonSelect.innerHTML = opts.join('');
};

window.submitNewAcademicDoubt = async function(event) {
  if (event) event.preventDefault();
  if (!currentUser) return;

  const courseSelect = document.getElementById('new-doubt-course-select');
  const lessonSelect = document.getElementById('new-doubt-lesson-select');
  const textEl = document.getElementById('new-doubt-text');
  const btn = document.getElementById('btn-submit-new-doubt');

  const courseId = courseSelect ? courseSelect.value : '';
  const lessonId = lessonSelect ? lessonSelect.value : 'general';
  const text = textEl ? textEl.value.trim() : '';
  if (!courseId || !text) return;

  if (btn) btn.disabled = true;
  try {
    const savedRes = await db.saveLessonFeedback(
      courseId,
      lessonId,
      currentUser.id,
      5,
      'Foro de Dudas Académicas',
      text
    );
    const createdFb = Array.isArray(savedRes) ? savedRes[0] : savedRes;

    const instructorId = await resolveDefaultInstructorId(courseId);
    const courseObj = cachedNewDoubtCourses.find(c => c.id === courseId);
    if (instructorId) {
      sendChatPushNotification(
        instructorId,
        `💬 Nueva duda académica en ${courseObj ? courseObj.title : 'Foro'}`,
        `${currentUser.fullName || currentUser.username}: ${text}`
      );
    }

    window.closeNewAcademicDoubtModal();
    await loadStudentHomeworkTab();
    if (createdFb && createdFb.id) {
      window.openAcademicForumModal(createdFb.id);
    }
  } catch (err) {
    alert('Error al publicar tu duda: ' + (err.message || err));
  } finally {
    if (btn) btn.disabled = false;
  }
};

// ==================== MEDIDORES Y TOPES DE ALMACENAMIENTO (ESTUDIANTE, ESCUELA, ADMIN) ====================
function getQuotaBarColorClass(percent) {
  if (percent >= 90) return 'danger';
  if (percent >= 70) return 'warn';
  return 'ok';
}

function formatStorageAmount(mb) {
  const val = Number(mb) || 0;
  if (val >= 1024) {
    return `${(val / 1024).toFixed(2)} GB`;
  }
  return `${val.toFixed(2)} MB`;
}

async function renderStudentQuotaMeter(containerId) {
  const el = document.getElementById(containerId);
  if (!el || !currentUser) return;

  try {
    const usage = await db.getStudentStorageUsage(currentUser.id);
    const barClass = getQuotaBarColorClass(usage.percent);
    const pdfLabel = document.querySelector('label[for="homework-pdf-input"]');
    if (pdfLabel && containerId === 'student-player-quota-meter') {
      pdfLabel.innerHTML = `<strong><i class="fas fa-file-pdf" style="color: #ef4444; margin-right: 6px;"></i>Subir Tarea en PDF (Opcional, máx. ${usage.maxPdfFileMB} MB)</strong>`;
    }

    el.innerHTML = `
      <div class="quota-meter-box">
        <div class="quota-meter-header">
          <span style="color:var(--text-primary);font-weight:700;display:inline-flex;align-items:center;gap:6px;">
            <i class="fas fa-hdd" style="color:var(--primary-color);"></i> Tu espacio para tareas PDF
          </span>
          <span style="color:var(--text-secondary);font-weight:600;">
            <strong style="color:var(--text-primary);">${usage.usedMB} MB</strong> / ${usage.limitMB} MB (${usage.percent}%)
          </span>
        </div>
        <div class="quota-meter-track">
          <div class="quota-meter-fill ${barClass}" style="width:${Math.max(usage.usedMB > 0 ? 2 : 0, usage.percent)}%;"></div>
        </div>
        <div style="font-size:0.74rem;color:var(--text-secondary);margin-top:5px;">
          ${usage.percent >= 95
            ? '<span style="color:#ef4444;font-weight:600;">Límite casi lleno. Usa enlaces de Google Drive para nuevas entregas (0 MB).</span>'
            : `Archivos actuales: ${usage.fileCount} · Los enlaces de Google Drive no consumen espacio.`}
        </div>
      </div>
    `;
  } catch (e) {
    console.warn('Error renderizando medidor de alumno:', e);
  }
}

function buildDriveVideoQuotaCardHtml(driveUsage, isAdmin = false) {
  if (!driveUsage || !driveUsage.connected) {
    if (!isAdmin) return '';
    return `
      <div class="quota-meter-box">
        <div class="quota-meter-header">
          <span style="font-weight:700;color:var(--text-primary);"><i class="fas fa-film" style="color:#f59e0b;"></i> Bolsa de Videos HD</span>
          <span style="font-size:0.8rem;color:#f59e0b;font-weight:600;">Puente pendiente</span>
        </div>
        <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:6px;">
          Conecta la URL del Puente de Google Drive Escolar abajo para medir y limitar los <strong>${driveUsage ? driveUsage.limitGB : 150} GB</strong> de video.
        </div>
      </div>
    `;
  }

  const maxFileLabel = driveUsage.maxFileMB >= 1024
    ? `${+(driveUsage.maxFileMB / 1024).toFixed(2)} GB`
    : `${driveUsage.maxFileMB} MB`;

  if (!driveUsage.supported) {
    const hint = driveUsage.needsScriptUpdate
      ? (isAdmin
        ? 'Actualiza e implementa la nueva versión de <code>google_drive_clases_script.gs</code> en Apps Script para activar el medidor en vivo y el bloqueo automático de cuota.'
        : `Tope escolar configurado: <strong>${driveUsage.limitGB} GB</strong> · Máx. por video: <strong>${maxFileLabel}</strong>.`)
      : `Tope escolar configurado: <strong>${driveUsage.limitGB} GB</strong> · Máx. por video: <strong>${maxFileLabel}</strong>.`;
    return `
      <div class="quota-meter-box">
        <div class="quota-meter-header">
          <span style="font-weight:700;color:var(--text-primary);"><i class="fas fa-film" style="color:#f59e0b;"></i> Videos de Clases (HD)</span>
          <span>Límite: <strong>${driveUsage.limitGB} GB</strong></span>
        </div>
        <div style="font-size:0.75rem;color:${driveUsage.needsScriptUpdate && isAdmin ? '#f59e0b' : 'var(--text-secondary)'};margin-top:6px;line-height:1.45;">
          ${hint}
        </div>
      </div>
    `;
  }

  const videoClass = getQuotaBarColorClass(driveUsage.percent);
  const remainGB = Math.max(0, driveUsage.limitGB - driveUsage.usedGB).toFixed(2);
  return `
    <div class="quota-meter-box">
      <div class="quota-meter-header">
        <span style="font-weight:700;color:var(--text-primary);"><i class="fas fa-film" style="color:#f59e0b;"></i> Videos de Clases (HD)</span>
        <span><strong>${formatStorageAmount(driveUsage.usedMB)}</strong> / ${driveUsage.limitGB} GB (${driveUsage.percent}%)</span>
      </div>
      <div class="quota-meter-track">
        <div class="quota-meter-fill ${videoClass}" style="width:${Math.max(driveUsage.usedMB > 0 ? 2 : 0, driveUsage.percent)}%;"></div>
      </div>
      <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:6px;">
        Videos alojados: <strong>${driveUsage.videoCount}</strong> · Libres: <strong>${remainGB} GB</strong> · Máx. por clase: <strong>${maxFileLabel}</strong>
      </div>
    </div>
  `;
}

async function renderInstructorSchoolQuotaMeter() {
  const el = document.getElementById('instructor-school-quota-meter');
  if (!el) return;

  try {
    const [s, driveUsage] = await Promise.all([
      db.getSchoolAndServerStorageSummary(),
      db.getDriveVideoUsage(false).catch(() => null)
    ]);
    const barClass = getQuotaBarColorClass(s.schoolPercent);
    const videoCardHtml = driveUsage && driveUsage.connected ? buildDriveVideoQuotaCardHtml(driveUsage, false) : '';
    el.innerHTML = `
      <div class="${videoCardHtml ? 'admin-quota-bars-grid' : ''}" style="${videoCardHtml ? 'margin-top:0;' : ''}">
        <div class="quota-meter-box">
          <div class="quota-meter-header">
            <span style="color:var(--text-primary);font-weight:700;display:inline-flex;align-items:center;gap:7px;">
              <i class="fas fa-school" style="color:var(--primary-color);"></i> Almacenamiento PDF y Tareas
            </span>
            <span style="color:var(--text-secondary);font-weight:600;">
              <strong style="color:var(--text-primary);">${formatStorageAmount(s.totalUsedMB)}</strong> de ${formatStorageAmount(s.schoolLimitMB)} (${s.schoolPercent}%)
            </span>
          </div>
          <div class="quota-meter-track">
            <div class="quota-meter-fill ${barClass}" style="width:${Math.max(s.totalUsedMB > 0 ? 2 : 0, s.schoolPercent)}%;"></div>
          </div>
          <div style="font-size:0.76rem;color:var(--text-secondary);margin-top:6px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <span>Documentos de clases: <strong>${s.schoolMaterialMB} MB</strong> · Tareas de alumnos: <strong>${s.studentMB} MB</strong></span>
            <span><i class="fab fa-youtube" style="color:#ef4444;"></i> Enlaces YouTube: <strong>0 MB</strong></span>
          </div>
        </div>
        ${videoCardHtml}
      </div>
    `;
  } catch (e) {
    console.warn('Error renderizando medidor escolar en Instructor:', e);
  }
}

async function renderLessonModalQuotaMeter() {
  const el = document.getElementById('lesson-modal-quota-meter');
  if (!el) return;
  try {
    const s = await db.getSchoolAndServerStorageSummary();
    const barClass = getQuotaBarColorClass(s.schoolPercent);
    const fileInput = document.getElementById('new-lesson-file-input');
    if (fileInput) {
      fileInput.accept = s.quotas.allowLocalVideoUpload ? 'video/*,application/pdf,.pdf' : 'application/pdf,.pdf';
    }
    if (DOM.fileUploadStatus && !selectedLocalFile) {
      DOM.fileUploadStatus.textContent = s.quotas.allowLocalVideoUpload
        ? 'Arrastra o selecciona un PDF o video de tu computadora'
        : 'Selecciona un documento PDF de tu computadora (para videos usa Enlace Web Externo)';
    }
    el.innerHTML = `
      <div class="quota-meter-box" style="padding:10px 12px;">
        <div class="quota-meter-header" style="margin-bottom:5px;font-size:0.79rem;">
          <span style="font-weight:700;color:var(--text-primary);"><i class="fas fa-database" style="color:var(--primary-color);"></i> Bolsa Escolar</span>
          <span><strong>${formatStorageAmount(s.totalUsedMB)}</strong> / ${formatStorageAmount(s.schoolLimitMB)}</span>
        </div>
        <div class="quota-meter-track" style="height:7px;">
          <div class="quota-meter-fill ${barClass}" style="width:${Math.max(s.totalUsedMB > 0 ? 2 : 0, s.schoolPercent)}%;"></div>
        </div>
      </div>
    `;
  } catch (e) {}
}

async function renderAdminStorageControlPanel(isCoordinator = false) {
  const panel = document.getElementById('admin-storage-control-panel');
  if (!panel) return;

  panel.innerHTML = `<div class="quota-meter-box" style="text-align:center;color:var(--text-secondary);font-size:0.86rem;"><i class="fas fa-spinner fa-spin"></i> Calculando almacenamiento en tiempo real...</div>`;

  try {
    const [s, driveUsage] = await Promise.all([
      db.getSchoolAndServerStorageSummary(true),
      db.getDriveVideoUsage(true).catch(() => null)
    ]);
    const schoolClass = getQuotaBarColorClass(s.schoolPercent);
    const serverClass = getQuotaBarColorClass(s.serverPercent);

    if (isCoordinator) {
      const coordVideoCard = buildDriveVideoQuotaCardHtml(driveUsage, false);
      panel.innerHTML = `
        <div class="admin-storage-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <h3 style="margin:0;font-size:1.05rem;display:flex;align-items:center;gap:8px;">
              <i class="fas fa-hdd" style="color:var(--primary-color);"></i> Almacenamiento Escolar Contratado
            </h3>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <span style="font-size:0.84rem;color:var(--text-secondary);">Cuota PDF por alumno: <strong>${s.quotas.studentQuotaMB} MB</strong></span>
              <button type="button" class="btn btn-secondary btn-sm" onclick="renderAdminStorageControlPanel(true)" title="Actualizar medición">
                <i class="fas fa-sync-alt"></i> Actualizar
              </button>
            </div>
          </div>
          <div class="admin-quota-bars-grid">
            <div class="quota-meter-box">
              <div class="quota-meter-header">
                <strong>Documentos y Tareas PDF</strong>
                <span><strong>${formatStorageAmount(s.totalUsedMB)}</strong> / ${formatStorageAmount(s.schoolLimitMB)} (${s.schoolPercent}%)</span>
              </div>
              <div class="quota-meter-track">
                <div class="quota-meter-fill ${schoolClass}" style="width:${Math.max(s.totalUsedMB > 0 ? 2 : 0, s.schoolPercent)}%;"></div>
              </div>
              <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:6px;">
                Entregas PDF de alumnos (${s.studentFileCount}): <strong>${s.studentMB} MB</strong> · Materiales de clases (${s.schoolMaterialCount}): <strong>${s.schoolMaterialMB} MB</strong>
              </div>
            </div>
            ${coordVideoCard}
          </div>
        </div>
      `;
      return;
    }

    const schoolGBVal = +(s.quotas.schoolQuotaMB / 1024).toFixed(2);
    const videoGBVal = Math.max(1, Number(s.quotas.videoQuotaGB) || 150);
    const maxVideoMBVal = Math.max(50, Number(s.quotas.maxVideoFileMB) || 1024);
    const adminVideoCard = buildDriveVideoQuotaCardHtml(driveUsage, true);

    panel.innerHTML = `
      <div class="admin-storage-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0 0 3px 0;font-size:1.08rem;display:flex;align-items:center;gap:8px;">
              <i class="fas fa-server" style="color:var(--primary-color);"></i> Control de Almacenamiento y Topes por Escuela / Alumno
            </h3>
            <small style="color:var(--text-secondary);font-size:0.8rem;">Monitorea el espacio real en la nube (PDFs y Videos HD) y ajusta las cuotas incluidas en el plan institucional.</small>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" onclick="renderAdminStorageControlPanel(false)" title="Actualizar medición">
            <i class="fas fa-sync-alt"></i> Actualizar
          </button>
        </div>

        <div class="admin-quota-bars-grid">
          <div class="quota-meter-box">
            <div class="quota-meter-header">
              <span style="font-weight:700;color:var(--text-primary);"><i class="fas fa-cloud" style="color:#6366f1;"></i> Tu Servidor Global</span>
              <span><strong>${formatStorageAmount(s.serverUsedMB !== undefined ? s.serverUsedMB : s.totalUsedMB)}</strong> / ${formatStorageAmount(s.serverLimitMB)} (${s.serverPercent}%)</span>
            </div>
            <div class="quota-meter-track">
              <div class="quota-meter-fill ${serverClass}" style="width:${Math.max((s.serverUsedMB !== undefined ? s.serverUsedMB : s.totalUsedMB) > 0 ? 2 : 0, s.serverPercent)}%;"></div>
            </div>
            <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:6px;">
              Total de archivos en servidor: <strong>${s.serverFileCount !== undefined ? s.serverFileCount : (s.studentFileCount + s.schoolMaterialCount)}</strong> (Al reiniciar avance se recupera el espacio automáticamente).
            </div>
          </div>

          <div class="quota-meter-box">
            <div class="quota-meter-header">
              <span style="font-weight:700;color:var(--text-primary);"><i class="fas fa-school" style="color:#10b981;"></i> Bolsa PDF de la Escuela</span>
              <span><strong>${formatStorageAmount(s.totalUsedMB)}</strong> / ${formatStorageAmount(s.schoolLimitMB)} (${s.schoolPercent}%)</span>
            </div>
            <div class="quota-meter-track">
              <div class="quota-meter-fill ${schoolClass}" style="width:${Math.max(s.totalUsedMB > 0 ? 2 : 0, s.schoolPercent)}%;"></div>
            </div>
            <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:6px;">
              Tareas PDF Alumnos: <strong>${s.studentMB} MB</strong> · Documentos Maestros: <strong>${s.schoolMaterialMB} MB</strong>
            </div>
          </div>

          ${adminVideoCard}
        </div>

        <form class="admin-quota-form-grid" onsubmit="saveAdminStorageQuotasHandler(event)">
          <div>
            <label style="font-size:0.76rem;font-weight:700;color:var(--text-secondary);display:block;margin-bottom:4px;">Cuota por Alumno (MB)</label>
            <input type="number" id="quota-input-student-mb" class="form-control" min="5" max="5000" step="5" value="${s.quotas.studentQuotaMB}" style="padding:7px 10px;font-size:0.85rem;">
          </div>
          <div>
            <label style="font-size:0.76rem;font-weight:700;color:var(--text-secondary);display:block;margin-bottom:4px;">Máx. por PDF (MB)</label>
            <input type="number" id="quota-input-max-pdf-mb" class="form-control" min="1" max="50" step="1" value="${s.quotas.maxPdfFileMB}" style="padding:7px 10px;font-size:0.85rem;">
          </div>
          <div>
            <label style="font-size:0.76rem;font-weight:700;color:var(--text-secondary);display:block;margin-bottom:4px;">Bolsa PDF Escolar (GB)</label>
            <input type="number" id="quota-input-school-gb" class="form-control" min="0.5" max="500" step="0.5" value="${schoolGBVal}" style="padding:7px 10px;font-size:0.85rem;">
          </div>
          <div>
            <label style="font-size:0.76rem;font-weight:700;color:var(--text-secondary);display:block;margin-bottom:4px;">Bolsa Videos HD (GB)</label>
            <input type="number" id="quota-input-video-gb" class="form-control" min="1" max="5000" step="10" value="${videoGBVal}" title="Ej: 150 Inicial, 250 Estándar, 350 Avanzado, 500 Institucional" style="padding:7px 10px;font-size:0.85rem;">
          </div>
          <div>
            <label style="font-size:0.76rem;font-weight:700;color:var(--text-secondary);display:block;margin-bottom:4px;">Máx. por Video (MB)</label>
            <input type="number" id="quota-input-max-video-mb" class="form-control" min="50" max="10240" step="50" value="${maxVideoMBVal}" title="1024 MB = 1 GB por clase" style="padding:7px 10px;font-size:0.85rem;">
          </div>
          <div>
            <label style="font-size:0.76rem;font-weight:700;color:var(--text-secondary);display:block;margin-bottom:4px;">Capacidad del Servidor</label>
            <select id="quota-input-server-plan" class="form-control" style="padding:7px 10px;font-size:0.85rem;">
              <option value="1024" ${s.quotas.serverPlanMB <= 1024 ? 'selected' : ''}>1 GB (Plan Inicial)</option>
              <option value="102400" ${s.quotas.serverPlanMB === 102400 ? 'selected' : ''}>100 GB (Plan Profesional)</option>
              <option value="256000" ${s.quotas.serverPlanMB >= 256000 ? 'selected' : ''}>250 GB (Plan Empresarial)</option>
            </select>
          </div>
          <div style="grid-column: 1 / -1; margin-top: 2px;">
            <label style="font-size:0.76rem;font-weight:700;color:var(--text-secondary);display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;flex-wrap:wrap;">
              <span><i class="fab fa-google-drive" style="color:#10b981;margin-right:5px;"></i>URL Puente Google Drive Escolar (Subida directa de clases con control de cuota)</span>
              ${(s.quotas.googleDriveBridgeUrl || '').trim()
                ? '<span style="color:#10b981;font-size:0.74rem;"><i class="fas fa-check-circle"></i> Puente Activo</span>'
                : '<span style="color:#f59e0b;font-size:0.74rem;"><i class="fas fa-info-circle"></i> Pendiente de conectar</span>'}
            </label>
            <input type="url" id="quota-input-gdrive-url" class="form-control" placeholder="https://script.google.com/macros/s/.../exec" value="${escapeChatHtml(s.quotas.googleDriveBridgeUrl || '')}" style="padding:7px 10px;font-size:0.84rem;">
          </div>
          <div style="grid-column: 1 / -1; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-top:4px;">
            <label style="display:inline-flex;align-items:center;gap:8px;font-size:0.82rem;color:var(--text-primary);cursor:pointer;">
              <input type="checkbox" id="quota-input-allow-video" ${s.quotas.allowLocalVideoUpload ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--primary-color);">
              <span>Permitir subir videos <code>.MP4</code> locales al servidor <small style="color:var(--text-secondary);">(Desmarcado = exige YouTube/Drive y ahorra 100% de ancho de banda)</small></span>
            </label>
            <button type="submit" class="btn btn-primary btn-sm" id="btn-save-admin-quotas" style="padding:8px 16px;">
              <i class="fas fa-save"></i> Guardar Topes
            </button>
          </div>
        </form>
      </div>
    `;
  } catch (e) {
    console.warn('Error cargando panel de cuotas en Admin:', e);
    panel.innerHTML = '';
  }
}
window.renderAdminStorageControlPanel = renderAdminStorageControlPanel;

window.saveAdminStorageQuotasHandler = async function(event) {
  if (event) event.preventDefault();
  if (!currentUser || (currentUser.role !== 'admin' && currentUser.id !== 'admin')) {
    alert('Solo un Administrador puede modificar los topes de almacenamiento.');
    return;
  }

  const studentMB = Number(document.getElementById('quota-input-student-mb')?.value) || 100;
  const maxPdfMB = Number(document.getElementById('quota-input-max-pdf-mb')?.value) || 10;
  const schoolGB = Number(document.getElementById('quota-input-school-gb')?.value) || 10;
  const videoGB = Number(document.getElementById('quota-input-video-gb')?.value) || 150;
  const maxVideoMB = Number(document.getElementById('quota-input-max-video-mb')?.value) || 1024;
  const serverPlanMB = Number(document.getElementById('quota-input-server-plan')?.value) || 1024;
  const allowVideo = Boolean(document.getElementById('quota-input-allow-video')?.checked);
  const gdriveBridgeUrl = (document.getElementById('quota-input-gdrive-url')?.value || '').trim();
  const btn = document.getElementById('btn-save-admin-quotas');

  if (btn) btn.disabled = true;
  try {
    await db.saveStorageQuotaSettings({
      studentQuotaMB: studentMB,
      maxPdfFileMB: maxPdfMB,
      schoolQuotaMB: Math.round(schoolGB * 1024),
      videoQuotaGB: videoGB,
      maxVideoFileMB: maxVideoMB,
      serverPlanMB,
      allowLocalVideoUpload: allowVideo,
      googleDriveBridgeUrl: gdriveBridgeUrl
    });
    alert('✅ Topes de almacenamiento (PDFs y Videos HD) actualizados y sincronizados.');
    await renderAdminStorageControlPanel(false);
  } catch (err) {
    alert('Error al guardar topes: ' + (err.message || err));
  } finally {
    if (btn) btn.disabled = false;
  }
};

// ==================== PRIVACIDAD Y ELIMINACIÓN DE CUENTA (APP STORE / PLAY STORE) ====================
window.openPrivacyPolicyModal = function() {
  const modal = document.getElementById('modal-privacy-policy');
  if (modal) modal.classList.add('active');
};

window.closePrivacyPolicyModal = function() {
  const modal = document.getElementById('modal-privacy-policy');
  if (modal) modal.classList.remove('active');
};

window.requestOwnAccountDeletion = function() {
  if (!currentUser || isSuperAdminUser(currentUser)) return;
  openConfirmActionModal({
    title: 'Eliminar mi cuenta',
    iconClass: 'fas fa-user-times',
    iconColor: '#ef4444',
    message: '¿Seguro que deseas solicitar la eliminación definitiva de tu cuenta?',
    details: 'Tu sesión se cerrará de inmediato, tu solicitud quedará registrada para el administrador de tu institución y tus avances locales serán eliminados de este dispositivo.',
    confirmText: 'Sí, eliminar mi cuenta',
    confirmBtnClass: 'btn-danger',
    onConfirm: async () => {
      try {
        const userId = currentUser.id;
        const userName = currentUser.fullName || currentUser.username || currentUser.email || 'Estudiante';
        const adminId = await resolveDefaultInstructorId(null).catch(() => null);
        if (adminId && adminId !== userId) {
          await db.sendChatMessage({
            senderId: userId,
            senderName: userName,
            senderRole: currentUser.role || 'student',
            receiverId: adminId,
            message: `[SOLICITUD DE BAJA DE CUENTA] El usuario ${userName} (${currentUser.email || ''}) solicitó la eliminación definitiva de su cuenta desde Mi Perfil.`
          }).catch(() => {});
        }
        await db.supabase.auth.signOut().catch(() => {});
        currentUser = null;
        localStorage.removeItem('edutrack_current_user');
        closeAllModals();
        setupLoggedOutUI();
        showView('view-auth');
        alert('✅ Tu solicitud de eliminación de cuenta ha sido registrada y tu sesión se cerró de forma segura.');
      } catch (err) {
        alert('No se pudo procesar tu solicitud: ' + (err.message || err));
      }
    }
  });
};

// ==================== ALTA DE USUARIOS DESDE PANEL ADMIN (INDIVIDUAL + CARGA MASIVA) ====================
let cachedBulkParsedUsers = [];
let cachedBulkResultsReport = [];

function normalizeAdminDateInput(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return '';
}

function splitDelimitedLine(line, delimiter) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

window.generateAdminTempPassword = function(inputId) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#';
  let pass = 'Edu';
  for (let i = 0; i < 6; i++) {
    pass += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  const el = document.getElementById(inputId);
  if (el) el.value = pass;
};

window.switchAdminAddTab = function(tab) {
  const isSingle = tab === 'single';
  const btnS = document.getElementById('btn-add-tab-single');
  const btnB = document.getElementById('btn-add-tab-bulk');
  const formS = document.getElementById('form-admin-add-single');
  const panelB = document.getElementById('panel-admin-add-bulk');
  if (btnS) btnS.classList.toggle('active', isSingle);
  if (btnB) btnB.classList.toggle('active', !isSingle);
  if (formS) formS.style.display = isSingle ? 'block' : 'none';
  if (panelB) panelB.style.display = isSingle ? 'none' : 'block';
};

window.closeAdminAddUsersModal = function() {
  const modal = document.getElementById('modal-admin-add-users');
  if (modal) modal.classList.remove('active');
};

window.openAdminAddUsersModal = async function() {
  const isAllowed = currentUser && (currentUser.role === 'admin' || currentUser.role === 'coordinator' || currentUser.id === 'admin');
  if (!isAllowed) {
    alert('Solo Administradores o Coordinadores pueden registrar usuarios desde el panel.');
    return;
  }

  const modal = document.getElementById('modal-admin-add-users');
  if (!modal) return;

  // Ocultar opción Coordinador si quien agrega es Coordinador (solo Admin crea Coordinadores)
  const coordOpt = document.getElementById('admin-add-role-coord-opt');
  if (coordOpt) {
    coordOpt.style.display = (currentUser.role === 'admin' || currentUser.id === 'admin') ? '' : 'none';
  }

  // Reiniciar campos y mensajes
  const formS = document.getElementById('form-admin-add-single');
  if (formS) formS.reset();
  const passEl = document.getElementById('admin-add-password');
  if (passEl) passEl.value = 'Central2026!';
  const fb = document.getElementById('admin-add-single-feedback');
  if (fb) fb.style.display = 'none';

  const bulkArea = document.getElementById('admin-bulk-textarea');
  if (bulkArea) bulkArea.value = '';
  const prevBox = document.getElementById('admin-bulk-preview-box');
  if (prevBox) prevBox.style.display = 'none';
  const progBox = document.getElementById('admin-bulk-progress-box');
  if (progBox) progBox.style.display = 'none';
  const dlBtn = document.getElementById('btn-download-bulk-credentials');
  if (dlBtn) dlBtn.style.display = 'none';
  const bulkBtn = document.getElementById('btn-submit-admin-bulk');
  if (bulkBtn) {
    bulkBtn.disabled = true;
    bulkBtn.innerHTML = '<i class="fas fa-users"></i> Registrar Lista';
  }
  cachedBulkParsedUsers = [];
  cachedBulkResultsReport = [];

  switchAdminAddTab('single');
  modal.classList.add('active');

  // Cargar checkboxes de cursos disponibles
  const singleCoursesBox = document.getElementById('admin-add-single-courses');
  const bulkCoursesBox = document.getElementById('admin-add-bulk-courses');
  const loadingHtml = '<div style="font-size:0.8rem;color:var(--text-secondary);">Cargando cursos...</div>';
  if (singleCoursesBox) singleCoursesBox.innerHTML = loadingHtml;
  if (bulkCoursesBox) bulkCoursesBox.innerHTML = loadingHtml;

  try {
    const courses = await db.getCourses();
    if (!courses || courses.length === 0) {
      const emptyHtml = '<div style="font-size:0.8rem;color:var(--text-secondary);">Aún no hay cursos creados.</div>';
      if (singleCoursesBox) singleCoursesBox.innerHTML = emptyHtml;
      if (bulkCoursesBox) bulkCoursesBox.innerHTML = emptyHtml;
    } else {
      const buildHtml = (prefix) => courses.map(c => `
        <label class="admin-add-course-item">
          <input type="checkbox" class="${prefix}-course-cb" value="${escapeChatHtml(c.id)}" style="width:15px;height:15px;cursor:pointer;">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeChatHtml(c.title)}">${escapeChatHtml(c.title)}</span>
        </label>
      `).join('');
      if (singleCoursesBox) singleCoursesBox.innerHTML = buildHtml('admin-single');
      if (bulkCoursesBox) bulkCoursesBox.innerHTML = buildHtml('admin-bulk');
    }
  } catch (e) {
    const errHtml = '<div style="font-size:0.8rem;color:var(--danger-color);">No se pudieron cargar los cursos.</div>';
    if (singleCoursesBox) singleCoursesBox.innerHTML = errHtml;
    if (bulkCoursesBox) bulkCoursesBox.innerHTML = errHtml;
  }
};

window.submitAdminSingleUser = async function() {
  const btn = document.getElementById('btn-submit-admin-single');
  const fb = document.getElementById('admin-add-single-feedback');
  const fullName = (document.getElementById('admin-add-name')?.value || '').trim();
  const email = (document.getElementById('admin-add-email')?.value || '').trim().toLowerCase();
  const phone = (document.getElementById('admin-add-phone')?.value || '').trim();
  const birthDate = (document.getElementById('admin-add-birth')?.value || '').trim();
  const role = document.getElementById('admin-add-role')?.value || 'student';
  const password = (document.getElementById('admin-add-password')?.value || '').trim();
  const assignedCourses = Array.from(document.querySelectorAll('.admin-single-course-cb:checked')).map(cb => cb.value);

  const showFb = (ok, html) => {
    if (!fb) return;
    fb.style.display = 'block';
    fb.style.background = ok ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)';
    fb.style.border = ok ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(239, 68, 68, 0.35)';
    fb.style.color = ok ? '#10b981' : '#ef4444';
    fb.innerHTML = html;
  };

  if (!fullName || !email || password.length < 6) {
    showFb(false, '<i class="fas fa-exclamation-circle"></i> Completa nombre, correo válido y una contraseña de al menos 6 caracteres.');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Registrando...';
  }

  try {
    const created = await db.adminCreateUser({
      fullName,
      email,
      phone,
      birthDate,
      role,
      password,
      assignedCourses
    });

    showFb(
      true,
      `<i class="fas fa-check-circle"></i> <strong>${escapeChatHtml(created.fullName || fullName)}</strong> registrado correctamente.<br>
       <span style="color: var(--text-primary);">Matrícula: <code>${escapeChatHtml(created.matricula || 'Generada')}</code> &bull; Correo: <strong>${escapeChatHtml(email)}</strong> &bull; Clave: <code>${escapeChatHtml(password)}</code></span>`
    );

    // Limpiar solo los datos personales para facilitar dar de alta otro enseguida
    if (document.getElementById('admin-add-name')) document.getElementById('admin-add-name').value = '';
    if (document.getElementById('admin-add-email')) document.getElementById('admin-add-email').value = '';
    if (document.getElementById('admin-add-phone')) document.getElementById('admin-add-phone').value = '';
    if (document.getElementById('admin-add-birth')) document.getElementById('admin-add-birth').value = '';

    if (typeof loadAdminPanel === 'function') await loadAdminPanel();
  } catch (err) {
    showFb(false, `<i class="fas fa-exclamation-triangle"></i> ${escapeChatHtml(err.message || String(err))}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-user-check"></i> Registrar Usuario';
    }
  }
};

window.downloadBulkUsersTemplate = function() {
  const csvContent = '\uFEFF' + [
    'Nombre Completo,Correo Electronico,Telefono,Fecha Nacimiento (AAAA-MM-DD),Contrasena (opcional)',
    'Juan Carlos Perez Garcia,juan.perez@escuela.edu.mx,8112345678,2008-05-14,Central2026!',
    'Maria Fernanda Lopez,maria.lopez@escuela.edu.mx,8198765432,2007-11-02,'
  ].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'plantilla_alumnos_centraledu.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

window.handleBulkUsersFileUpload = function(evt) {
  const file = evt && evt.target && evt.target.files ? evt.target.files[0] : null;
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const text = String(e.target?.result || '').replace(/^\uFEFF/, '');
    const area = document.getElementById('admin-bulk-textarea');
    if (area) {
      area.value = text;
      parseAdminBulkUsersPreview();
    }
  };
  reader.readAsText(file, 'UTF-8');
  evt.target.value = '';
};

window.parseAdminBulkUsersPreview = function() {
  const text = (document.getElementById('admin-bulk-textarea')?.value || '').trim();
  const prevBox = document.getElementById('admin-bulk-preview-box');
  const summary = document.getElementById('admin-bulk-preview-summary');
  const tableBox = document.getElementById('admin-bulk-preview-table');
  const btn = document.getElementById('btn-submit-admin-bulk');

  if (!text) {
    cachedBulkParsedUsers = [];
    if (prevBox) prevBox.style.display = 'none';
    if (btn) btn.disabled = true;
    return;
  }

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const parsed = [];
  const seenEmails = new Set();

  lines.forEach((line, idx) => {
    const delimiter = line.includes('\t') ? '\t' : (line.includes(';') && !line.includes(',') ? ';' : ',');
    const cols = splitDelimitedLine(line, delimiter);
    const firstLower = (cols[0] || '').toLowerCase();
    const secondLower = (cols[1] || '').toLowerCase();

    // Saltar fila de encabezado automáticamente
    if (idx === 0 && (firstLower.includes('nombre') || secondLower.includes('correo') || secondLower.includes('email'))) {
      return;
    }

    const fullName = (cols[0] || '').trim();
    const email = (cols[1] || '').trim().toLowerCase();
    const phone = (cols[2] || '').trim();
    const birthDate = normalizeAdminDateInput(cols[3] || '');
    const customPass = (cols[4] || '').trim();

    let status = 'ok';
    let note = 'Listo';
    if (!fullName) {
      status = 'error';
      note = 'Falta nombre';
    } else if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      status = 'error';
      note = 'Correo inválido';
    } else if (seenEmails.has(email)) {
      status = 'error';
      note = 'Duplicado en lista';
    } else {
      seenEmails.add(email);
    }

    parsed.push({ fullName, email, phone, birthDate, customPass, status, note });
  });

  cachedBulkParsedUsers = parsed;
  const validCount = parsed.filter(r => r.status === 'ok').length;
  const invalidCount = parsed.length - validCount;

  if (prevBox) prevBox.style.display = 'block';
  if (summary) {
    summary.innerHTML = `<span style="color:#10b981;">✅ ${validCount} listos para registrar</span>` +
      (invalidCount > 0 ? ` &bull; <span style="color:#ef4444;">⚠️ ${invalidCount} con error (se omitirán)</span>` : '');
  }
  if (tableBox) {
    const rows = parsed.slice(0, 50).map((r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeChatHtml(r.fullName || '—')}</td>
        <td>${escapeChatHtml(r.email || '—')}</td>
        <td>${escapeChatHtml(r.phone || '—')}</td>
        <td style="color:${r.status === 'ok' ? '#10b981' : '#ef4444'};font-weight:600;">${escapeChatHtml(r.note)}</td>
      </tr>
    `).join('');
    tableBox.innerHTML = `
      <table class="admin-bulk-preview-table">
        <thead><tr><th>#</th><th>Nombre</th><th>Correo</th><th>Teléfono</th><th>Estado</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${parsed.length > 50 ? `<div style="padding:6px 10px;font-size:0.76rem;color:var(--text-secondary);">Mostrando primeros 50 de ${parsed.length} registros...</div>` : ''}
    `;
  }
  if (btn) {
    btn.disabled = validCount === 0;
    btn.innerHTML = `<i class="fas fa-users"></i> Registrar ${validCount} Usuario(s)`;
  }
};

window.submitAdminBulkUsers = async function() {
  const validRows = cachedBulkParsedUsers.filter(r => r.status === 'ok');
  if (validRows.length === 0) return;

  const defaultPass = (document.getElementById('admin-bulk-default-pass')?.value || '').trim();
  if (defaultPass.length < 6) {
    alert('La contraseña por defecto debe tener al menos 6 caracteres.');
    return;
  }

  const role = document.getElementById('admin-bulk-role')?.value || 'student';
  const assignedCourses = Array.from(document.querySelectorAll('.admin-bulk-course-cb:checked')).map(cb => cb.value);

  const btn = document.getElementById('btn-submit-admin-bulk');
  const progBox = document.getElementById('admin-bulk-progress-box');
  const progText = document.getElementById('admin-bulk-progress-text');
  const progPct = document.getElementById('admin-bulk-progress-pct');
  const progFill = document.getElementById('admin-bulk-progress-fill');
  const dlBtn = document.getElementById('btn-download-bulk-credentials');

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Registrando lista...';
  }
  if (progBox) progBox.style.display = 'block';
  if (dlBtn) dlBtn.style.display = 'none';

  cachedBulkResultsReport = [];
  let createdCount = 0;
  let errorCount = 0;

  for (let i = 0; i < validRows.length; i++) {
    const row = validRows[i];
    const passToUse = row.customPass && row.customPass.length >= 6 ? row.customPass : defaultPass;
    const pct = Math.round(((i + 1) / validRows.length) * 100);
    if (progText) progText.textContent = `Registrando ${i + 1} de ${validRows.length}: ${row.fullName}...`;
    if (progPct) progPct.textContent = `${pct}%`;
    if (progFill) progFill.style.width = `${pct}%`;

    try {
      const created = await db.adminCreateUser({
        fullName: row.fullName,
        email: row.email,
        phone: row.phone,
        birthDate: row.birthDate,
        role,
        password: passToUse,
        assignedCourses
      });
      createdCount++;
      cachedBulkResultsReport.push({
        name: created.fullName || row.fullName,
        matricula: created.matricula || '',
        email: row.email,
        password: passToUse,
        status: 'Creado correctamente'
      });
    } catch (err) {
      errorCount++;
      cachedBulkResultsReport.push({
        name: row.fullName,
        matricula: '—',
        email: row.email,
        password: '—',
        status: `Error: ${err.message || err}`
      });
    }

    // Pausa ligera para cuidar el límite de peticiones del servidor de acceso
    if (i < validRows.length - 1) {
      await new Promise(r => setTimeout(r, 350));
    }
  }

  if (progText) {
    progText.innerHTML = `✅ Terminado: <strong>${createdCount}</strong> creados` +
      (errorCount > 0 ? ` &bull; <span style="color:#f59e0b;">${errorCount} omitidos/con error</span>` : '');
  }

  // Mostrar tabla de resultados finales
  const tableBox = document.getElementById('admin-bulk-preview-table');
  if (tableBox) {
    tableBox.innerHTML = `
      <table class="admin-bulk-preview-table">
        <thead><tr><th>Nombre</th><th>Matrícula</th><th>Correo</th><th>Clave Inicial</th><th>Resultado</th></tr></thead>
        <tbody>
          ${cachedBulkResultsReport.map(r => `
            <tr>
              <td>${escapeChatHtml(r.name)}</td>
              <td><code>${escapeChatHtml(r.matricula)}</code></td>
              <td>${escapeChatHtml(r.email)}</td>
              <td><code>${escapeChatHtml(r.password)}</code></td>
              <td style="color:${r.status.startsWith('Creado') ? '#10b981' : '#f59e0b'};font-weight:600;">${escapeChatHtml(r.status)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  }

  if (dlBtn) dlBtn.style.display = 'inline-flex';
  if (btn) {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-check"></i> Proceso Finalizado';
  }

  if (typeof loadAdminPanel === 'function') await loadAdminPanel();
};

window.downloadBulkCredentialsReport = function() {
  if (!cachedBulkResultsReport || cachedBulkResultsReport.length === 0) return;
  const rowsHtml = cachedBulkResultsReport.map(r => `
    <tr>
      <td>${escapeChatHtml(r.name)}</td>
      <td style="mso-number-format:'\\@';">${escapeChatHtml(r.matricula)}</td>
      <td>${escapeChatHtml(r.email)}</td>
      <td>${escapeChatHtml(r.password)}</td>
      <td>${escapeChatHtml(r.status)}</td>
    </tr>
  `).join('');

  const excelHtml = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head><meta charset="UTF-8"></head>
    <body>
      <table border="1">
        <thead>
          <tr style="background:#18181b;color:#ffffff;font-weight:bold;">
            <th>Nombre Completo</th>
            <th>Matrícula</th>
            <th>Correo de Acceso</th>
            <th>Contraseña Inicial</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </body>
    </html>
  `;
  const blob = new Blob(['\uFEFF' + excelHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `accesos_alumnos_centraledu_${new Date().toISOString().slice(0, 10)}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// ==================== PANTALLA COMPLETA Y ROTACIÓN HORIZONTAL DEL REPRODUCTOR ====================
async function lockLandscapeOrientationSafe() {
  try {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.lock === 'function') {
      await window.screen.orientation.lock('landscape');
    }
  } catch (e) {}
}

function unlockOrientationSafe() {
  try {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.unlock === 'function') {
      window.screen.orientation.unlock();
    }
  } catch (e) {}
}

function handleFullscreenOrientationSync() {
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
  const btn = document.getElementById('btn-video-fullscreen');
  if (fsEl) {
    if (window.innerWidth <= 900 || /android|iphone|ipad|mobile/i.test(navigator.userAgent || '')) {
      lockLandscapeOrientationSafe();
    }
    if (btn) btn.innerHTML = '<i class="fas fa-compress"></i> Salir de Pantalla Completa';
  } else {
    unlockOrientationSafe();
    if (btn) btn.innerHTML = '<i class="fas fa-expand"></i> Pantalla Completa (Horizontal)';
  }
}

document.addEventListener('fullscreenchange', handleFullscreenOrientationSync);
document.addEventListener('webkitfullscreenchange', handleFullscreenOrientationSync);

window.toggleCourseVideoFullscreen = async function() {
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
  if (fsEl) {
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
    } catch (e) {}
    unlockOrientationSafe();
    return;
  }

  const wrapper = document.querySelector('#view-course-player .video-wrapper');
  const videoEl = document.getElementById('course-video-player');
  const iframeEl = document.getElementById('course-iframe-player');

  // En iPhone con video nativo, usar el reproductor nativo de iOS
  if (videoEl && videoEl.style.display !== 'none' && typeof videoEl.webkitEnterFullscreen === 'function' && !wrapper?.requestFullscreen) {
    try {
      videoEl.webkitEnterFullscreen();
      return;
    } catch (e) {}
  }

  const target = wrapper || iframeEl || videoEl;
  if (!target) return;

  try {
    if (target.requestFullscreen) {
      await target.requestFullscreen();
    } else if (target.webkitRequestFullscreen) {
      await target.webkitRequestFullscreen();
    } else if (iframeEl && iframeEl.requestFullscreen) {
      await iframeEl.requestFullscreen();
    }
    await lockLandscapeOrientationSafe();
  } catch (err) {
    console.warn('No se pudo activar pantalla completa:', err);
  }
};

// ==================== MODAL PERSONALIZADO DE ENTRADA (REEMPLAZA prompt() DEL NAVEGADOR) ====================
let customPromptResolver = null;
let customPromptMultiline = false;

function openPromptActionModal(opts = {}) {
  const modal = document.getElementById('modal-custom-prompt');
  if (!modal) {
    return Promise.resolve(window.prompt(opts.title || 'Ingresa un valor:', opts.defaultValue || ''));
  }

  const titleEl = document.getElementById('custom-prompt-title');
  const subEl = document.getElementById('custom-prompt-subtitle');
  const labelEl = document.getElementById('custom-prompt-label');
  const inputEl = document.getElementById('custom-prompt-input');
  const textareaEl = document.getElementById('custom-prompt-textarea');
  const errEl = document.getElementById('custom-prompt-error');
  const iconEl = document.getElementById('custom-prompt-icon');
  const iconWrap = document.getElementById('custom-prompt-icon-wrap');
  const confirmBtn = document.getElementById('custom-prompt-confirm-btn');

  customPromptMultiline = Boolean(opts.multiline);
  if (titleEl) titleEl.textContent = opts.title || 'Editar';
  if (subEl) {
    if (opts.subtitle) {
      subEl.textContent = opts.subtitle;
      subEl.style.display = 'block';
    } else {
      subEl.style.display = 'none';
    }
  }
  if (labelEl) labelEl.textContent = opts.label || 'Valor';
  if (errEl) errEl.style.display = 'none';
  if (iconEl) iconEl.className = opts.iconClass || 'fas fa-pen';
  if (iconWrap && opts.iconColor) {
    iconWrap.style.color = opts.iconColor;
    iconWrap.style.background = `${opts.iconColor}22`;
  }
  if (confirmBtn) {
    confirmBtn.innerHTML = `<i class="fas fa-check"></i> ${escapeChatHtml(opts.confirmText || 'Guardar')}`;
  }

  if (customPromptMultiline) {
    if (inputEl) inputEl.style.display = 'none';
    if (textareaEl) {
      textareaEl.style.display = 'block';
      textareaEl.placeholder = opts.placeholder || '';
      textareaEl.value = opts.defaultValue || '';
    }
  } else {
    if (textareaEl) textareaEl.style.display = 'none';
    if (inputEl) {
      inputEl.style.display = 'block';
      inputEl.placeholder = opts.placeholder || '';
      inputEl.value = opts.defaultValue || '';
    }
  }

  modal.classList.add('active');
  setTimeout(() => {
    const activeField = customPromptMultiline ? textareaEl : inputEl;
    if (activeField) {
      activeField.focus();
      if (typeof activeField.select === 'function' && activeField.value) {
        activeField.select();
      }
    }
  }, 60);

  return new Promise(resolve => {
    customPromptResolver = resolve;
  });
}

window.confirmCustomPromptModal = function() {
  const modal = document.getElementById('modal-custom-prompt');
  const field = customPromptMultiline
    ? document.getElementById('custom-prompt-textarea')
    : document.getElementById('custom-prompt-input');
  const errEl = document.getElementById('custom-prompt-error');
  const val = field ? field.value : '';

  if (!val.trim()) {
    if (errEl) {
      errEl.textContent = 'Por favor escribe un valor antes de continuar.';
      errEl.style.display = 'block';
    }
    if (field) field.focus();
    return;
  }

  if (modal) modal.classList.remove('active');
  const resolver = customPromptResolver;
  customPromptResolver = null;
  if (resolver) resolver(val);
};

window.cancelCustomPromptModal = function() {
  const modal = document.getElementById('modal-custom-prompt');
  if (modal) modal.classList.remove('active');
  const resolver = customPromptResolver;
  customPromptResolver = null;
  if (resolver) resolver(null);
};

document.addEventListener('keydown', (evt) => {
  if (evt.key === 'Escape' && customPromptResolver) {
    window.cancelCustomPromptModal();
  }
});

// ==================== SISTEMA MULTI-ESCUELA Y MARCA BLANCA ====================
let activeSchoolBrand = db.getActiveSchool();
let cachedAllSchools = [];
let dynamicManifestObjectUrl = null;

function getBrandingCacheKey() {
  try {
    const params = new URLSearchParams(window.location.search || '');
    const slugParam = (params.get('escuela') || params.get('school') || '').trim().toLowerCase();
    const hostKey = (window.location.hostname || '').toLowerCase().replace(/^www\./, '');
    return 'centraledu_brand_' + hostKey + '|' + slugParam;
  } catch {
    return 'centraledu_brand_default';
  }
}

function updateDynamicPwaManifest(brandName, logoSrc) {
  try {
    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (!manifestLink) return;
    const isCustom = Boolean(logoSrc && logoSrc !== 'icon-192.png?v=2');
    if (!isCustom && brandName === 'CentralEdu') return;

    const absIcon = logoSrc.startsWith('data:')
      ? logoSrc
      : new URL(logoSrc || 'icon-512.png?v=2', window.location.href).href;

    const manifestObj = {
      id: 'centraledu-' + ((activeSchoolBrand && activeSchoolBrand.slug) || 'default'),
      name: brandName + ' - Plataforma Educativa',
      short_name: brandName.slice(0, 18),
      description: 'Portal de aprendizaje en línea de ' + brandName,
      start_url: window.location.href.split('#')[0],
      scope: new URL('./', window.location.href).href,
      display: 'standalone',
      background_color: '#000000',
      theme_color: (activeSchoolBrand && activeSchoolBrand.primaryColor) || '#000000',
      orientation: 'any',
      icons: [
        { src: absIcon, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: absIcon, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
      ]
    };

    if (dynamicManifestObjectUrl) {
      URL.revokeObjectURL(dynamicManifestObjectUrl);
    }
    const blob = new Blob([JSON.stringify(manifestObj)], { type: 'application/manifest+json' });
    dynamicManifestObjectUrl = URL.createObjectURL(blob);
    manifestLink.href = dynamicManifestObjectUrl;
  } catch (e) {}
}

function applySchoolBranding(school) {
  const s = school || db.getActiveSchool();
  activeSchoolBrand = s;

  const brandName = (s && s.name ? s.name : 'CentralEdu').trim() || 'CentralEdu';
  const customLogo = (s && s.logoUrl ? s.logoUrl : '').trim();
  const logoSrc = customLogo || 'icon-192.png?v=2';
  const splashLogoSrc = customLogo || 'icon-512.png?v=2';

  // Guardar identidad en caché local para que el Splash Screen muestre el logo en 0ms al reabrir la app
  try {
    const brandCache = JSON.stringify({
      id: s.id || 'default',
      slug: s.slug || 'centraledu',
      name: brandName,
      logoUrl: customLogo,
      primaryColor: (s && s.primaryColor) || ''
    });
    localStorage.setItem(getBrandingCacheKey(), brandCache);
    localStorage.setItem('centraledu_last_brand', brandCache);
  } catch (e) {}

  document.title = brandName === 'CentralEdu'
    ? 'CentralEdu LMS - Plataforma de Cursos Premium'
    : `${brandName} - Plataforma Educativa`;

  const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (appleTitle) appleTitle.setAttribute('content', brandName);

  // Splash screen (si aún está visible)
  const splashImg = document.querySelector('#app-splash-screen img.splash-logo');
  if (splashImg) {
    splashImg.src = splashLogoSrc;
    splashImg.alt = brandName;
    splashImg.style.borderRadius = customLogo ? '24px' : '';
  }
  const splashSub = document.querySelector('#app-splash-screen .splash-subtitle');
  if (splashSub) splashSub.textContent = brandName;

  // Navbar superior
  const navImg = document.querySelector('#logo-btn img');
  const navSpan = document.querySelector('#logo-btn span');
  if (navImg) {
    navImg.src = logoSrc;
    navImg.alt = brandName;
  }
  if (navSpan) navSpan.textContent = brandName;

  // Pantalla de login / registro
  const authImg = document.querySelector('.auth-logo img');
  const authSpan = document.querySelector('.auth-logo span');
  if (authImg) {
    authImg.src = logoSrc;
    authImg.alt = brandName;
  }
  if (authSpan) authSpan.textContent = brandName;

  // Pop-up de bienvenida
  const welcomeImg = document.querySelector('#student-welcome-popup img');
  const welcomeBadge = document.querySelector('#student-welcome-popup .welcome-popup-badge');
  if (welcomeImg) {
    welcomeImg.src = logoSrc;
    welcomeImg.alt = brandName;
  }
  if (welcomeBadge) welcomeBadge.textContent = brandName.toUpperCase();

  // Sello del reproductor de video (cubre el botón de ventana externa)
  const popoutBlocker = document.getElementById('iframe-popout-blocker');
  if (popoutBlocker) {
    const safeBg = logoSrc.replace(/"/g, '\\"');
    popoutBlocker.style.backgroundImage = `url("${safeBg}")`;
  }

  // Logo en vista de certificado HTML
  const certLogoEl = document.querySelector('#view-certificate .cert-logo');
  if (certLogoEl) {
    certLogoEl.innerHTML = `<img src="${logoSrc}" alt="${escapeChatHtml(brandName)}" style="width:24px;height:24px;border-radius:6px;vertical-align:middle;margin-right:6px;object-fit:contain;"> ${escapeChatHtml(brandName)}`;
  }

  // Favicon y Apple Touch Icon
  const favLink = document.querySelector('link[rel="icon"]');
  const appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
  if (favLink) favLink.href = logoSrc;
  if (appleIcon) appleIcon.href = logoSrc;

  // Color personalizado opcional de la escuela
  const rootStyle = document.documentElement.style;
  if (s && s.primaryColor && /^#[0-9a-f]{6}$/i.test(s.primaryColor)) {
    rootStyle.setProperty('--primary-color', s.primaryColor);
    rootStyle.setProperty('--accent-color', s.primaryColor);
  } else {
    rootStyle.removeProperty('--primary-color');
    rootStyle.removeProperty('--accent-color');
  }

  updateDynamicPwaManifest(brandName, logoSrc);
}

async function bootstrapSchoolBranding() {
  try {
    const params = new URLSearchParams(window.location.search || '');
    const slugParam = (params.get('escuela') || params.get('school') || '').trim().toLowerCase();
    const host = (window.location.hostname || '').trim().toLowerCase().replace(/^www\./, '');
    const resolved = await db.resolveSchoolBranding({ domain: host, slug: slugParam });
    if (resolved && resolved.id) {
      db.setActiveSchoolContext(resolved);
      applySchoolBranding(resolved);
    }
  } catch (e) {
    console.warn('Aviso cargando branding escolar:', e);
  }
}

async function syncUserSchoolContext(user) {
  if (!user) return true;
  try {
    if (isSuperAdminUser(user)) {
      const params = new URLSearchParams(window.location.search || '');
      const slugParam = (params.get('escuela') || params.get('school') || '').trim().toLowerCase();
      const savedSuperId = localStorage.getItem('centraledu_superadmin_school_id') || '';
      const targetId = slugParam ? db.getActiveSchoolId() : (savedSuperId || db.getActiveSchoolId() || 'default');
      const school = await db.getSchoolById(targetId) || await db.getSchoolById('default');
      if (school) {
        db.setActiveSchoolContext(school);
        applySchoolBranding(school);
      }
      return true;
    }

    const userSchoolId = user.schoolId || user.school_id || 'default';
    const school = await db.getSchoolById(userSchoolId);
    if (school && school.isActive === false) {
      await db.supabase.auth.signOut().catch(() => {});
      currentUser = null;
      localStorage.removeItem('edutrack_current_user');
      setupLoggedOutUI();
      showView('view-auth');
      alert(`El acceso del portal de "${school.name}" está temporalmente suspendido. Comunícate con la dirección de tu escuela.`);
      return false;
    }
    if (school) {
      db.setActiveSchoolContext(school);
      applySchoolBranding(school);
    } else {
      db.setActiveSchoolContext(userSchoolId);
    }
  } catch (e) {
    console.warn('Error sincronizando contexto de escuela:', e);
  }
  return true;
}

function getSchoolPortalUrl(school) {
  if (!school) return window.location.origin + window.location.pathname;
  if (school.customDomain) {
    return `https://${school.customDomain}`;
  }
  const base = window.location.origin + window.location.pathname;
  if (school.id === 'default') return base;
  return `${base}?escuela=${encodeURIComponent(school.slug || school.id)}`;
}

async function renderSuperAdminSchoolsBar() {
  const container = document.getElementById('super-admin-schools-panel');
  if (!container) return;

  if (!isSuperAdminUser(currentUser)) {
    container.style.display = 'none';
    container.innerHTML = '';
    return;
  }

  container.style.display = 'block';
  try {
    cachedAllSchools = await db.getSchools();
  } catch {
    cachedAllSchools = [db.getActiveSchool()];
  }

  const activeId = db.getActiveSchoolId();
  let activeSchool = cachedAllSchools.find(s => s.id === activeId) || cachedAllSchools[0] || db.getActiveSchool();
  db.setActiveSchoolContext(activeSchool);

  const schemaWarning = !db._schoolsSchemaReady
    ? `<div style="margin-top:10px;padding:9px 12px;border-radius:8px;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.35);color:#f59e0b;font-size:0.8rem;">
         <i class="fas fa-exclamation-triangle"></i> <strong>Paso pendiente:</strong> Ejecuta <code>supabase_multischool_setup.sql</code> en el SQL Editor para activar el aislamiento Multi-Escuela y poder crear nuevas escuelas.
       </div>`
    : '';

  const activeLogo = activeSchool.logoUrl || 'icon-192.png?v=2';
  const portalUrl = getSchoolPortalUrl(activeSchool);
  const statusPill = activeSchool.isActive === false
    ? '<span class="badge" style="background:rgba(239,68,68,0.15);color:#ef4444;border:1px solid rgba(239,68,68,0.35);font-size:0.72rem;padding:2px 8px;">Suspendida</span>'
    : '<span class="badge" style="background:rgba(16,185,129,0.15);color:#10b981;border:1px solid rgba(16,185,129,0.35);font-size:0.72rem;padding:2px 8px;">Activa</span>';

  const optionsHtml = cachedAllSchools.map(s => {
    const tag = s.customDomain ? ` (${s.customDomain})` : (s.id === 'default' ? ' (Principal)' : ` (?escuela=${s.slug})`);
    return `<option value="${escapeChatHtml(s.id)}" ${s.id === activeSchool.id ? 'selected' : ''}>🏫 ${escapeChatHtml(s.name)}${escapeChatHtml(tag)}</option>`;
  }).join('');

  container.innerHTML = `
    <div class="admin-storage-card" style="border: 1px solid rgba(59,130,246,0.35); background: linear-gradient(135deg, rgba(37,99,235,0.08), rgba(79,70,229,0.04));">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:12px;min-width:240px;">
          <img src="${activeLogo}" alt="${escapeChatHtml(activeSchool.name)}" style="width:44px;height:44px;border-radius:11px;background:#09090b;padding:4px;border:1px solid var(--border-color);object-fit:contain;flex-shrink:0;">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:1rem;color:var(--text-primary);">Gestión Multi-Escuela (${cachedAllSchools.length})</strong>
              ${statusPill}
            </div>
            <div style="font-size:0.78rem;color:var(--text-secondary);margin-top:2px;">
              <strong>${escapeChatHtml(activeSchool.planName || 'Plan Inicial')}</strong> · Tope: <strong>${activeSchool.maxStudents} alumnos</strong> · Video: <strong>${activeSchool.videoQuotaGB} GB</strong> · PDF: <strong>${+(activeSchool.pdfQuotaMB / 1024).toFixed(1)} GB</strong>
            </div>
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <select id="super-admin-school-select" class="form-control" onchange="switchSuperAdminSchool(this.value)" style="width:auto;min-width:220px;padding:7px 12px;font-size:0.85rem;font-weight:600;">
            ${optionsHtml}
          </select>
          <button type="button" class="btn btn-secondary btn-sm" onclick="openSchoolEditorModal('${escapeChatHtml(activeSchool.id)}')" style="padding:7px 12px;" title="Editar logo, dominio y cuotas de esta escuela">
            <i class="fas fa-edit"></i> Editar Escuela / Logo
          </button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="copySchoolPortalUrl('${escapeChatHtml(activeSchool.id)}')" style="padding:7px 12px;" title="Copiar enlace de acceso para esta escuela">
            <i class="fas fa-link"></i> Enlace
          </button>
          <button type="button" class="btn btn-primary btn-sm" onclick="openSchoolEditorModal(null)" style="padding:7px 14px;" title="Crear una nueva escuela 100% aislada">
            <i class="fas fa-plus"></i> Nueva Escuela
          </button>
        </div>
      </div>
      <div style="margin-top:10px;font-size:0.76rem;color:var(--text-secondary);display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
        <span><i class="fas fa-globe" style="color:var(--primary-color);"></i> Acceso: <a href="${portalUrl}" target="_blank" rel="noopener noreferrer" style="color:var(--primary-color);font-weight:600;">${escapeChatHtml(portalUrl)}</a></span>
        <span><i class="fab fa-google-drive" style="color:#10b981;"></i> Carpeta Drive: <code>CentralEdu - Clases Escolares${activeSchool.driveFolderName ? ' / ' + escapeChatHtml(activeSchool.driveFolderName) : ''}</code></span>
      </div>
      ${schemaWarning}
    </div>
  `;
}

window.switchSuperAdminSchool = async function(schoolId) {
  if (!isSuperAdminUser(currentUser)) return;
  const found = cachedAllSchools.find(s => s.id === schoolId) || await db.getSchoolById(schoolId);
  if (!found) return;
  localStorage.setItem('centraledu_superadmin_school_id', found.id);
  db.setActiveSchoolContext(found);
  applySchoolBranding(found);
  await loadAdminPanel();
};

window.copySchoolPortalUrl = async function(schoolId) {
  const s = cachedAllSchools.find(x => x.id === schoolId) || db.getActiveSchool();
  const url = getSchoolPortalUrl(s);
  try {
    await navigator.clipboard.writeText(url);
    alert(`✅ Enlace de "${s.name}" copiado:\n${url}`);
  } catch {
    alert(`Enlace de "${s.name}":\n${url}`);
  }
};

window.autoFillSchoolSlugFromName = function(nameVal) {
  const idInput = document.getElementById('school-input-id');
  const slugInput = document.getElementById('school-input-slug');
  if (!slugInput || (idInput && idInput.value)) return;
  slugInput.value = String(nameVal || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
};

window.applySchoolPlanPreset = function(planName) {
  const presets = {
    'Plan Inicial':       { maxStudents: 50,  videoGB: 150, pdfGB: 10, studentMB: 100, maxVideoMB: 1024 },
    'Plan Estándar':      { maxStudents: 100, videoGB: 250, pdfGB: 20, studentMB: 100, maxVideoMB: 1024 },
    'Plan Avanzado':      { maxStudents: 150, videoGB: 350, pdfGB: 30, studentMB: 100, maxVideoMB: 1024 },
    'Plan Institucional': { maxStudents: 200, videoGB: 500, pdfGB: 40, studentMB: 100, maxVideoMB: 1024 }
  };
  const p = presets[planName];
  if (!p) return;
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  setVal('school-input-max-students', p.maxStudents);
  setVal('school-input-video-gb', p.videoGB);
  setVal('school-input-pdf-gb', p.pdfGB);
  setVal('school-input-student-mb', p.studentMB);
  setVal('school-input-max-video-mb', p.maxVideoMB);
};

window.handleSchoolLogoFileSelect = function(evt) {
  const file = evt && evt.target && evt.target.files ? evt.target.files[0] : null;
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    alert('Por favor selecciona una imagen válida (PNG, JPG o WEBP).');
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, size, size);
        const scale = Math.min(size / img.width, size / img.height);
        const dw = Math.round(img.width * scale);
        const dh = Math.round(img.height * scale);
        const dx = Math.round((size - dw) / 2);
        const dy = Math.round((size - dh) / 2);
        ctx.drawImage(img, dx, dy, dw, dh);
        const dataUrl = canvas.toDataURL('image/png', 0.92);
        const hiddenLogo = document.getElementById('school-input-logo-url');
        const previewImg = document.getElementById('school-logo-preview');
        if (hiddenLogo) hiddenLogo.value = dataUrl;
        if (previewImg) previewImg.src = dataUrl;
      } catch (e) {
        alert('No se pudo procesar la imagen del logo.');
      }
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
};

window.clearSchoolLogoSelection = function() {
  const hiddenLogo = document.getElementById('school-input-logo-url');
  const previewImg = document.getElementById('school-logo-preview');
  const fileInput = document.getElementById('school-input-logo-file');
  if (hiddenLogo) hiddenLogo.value = '';
  if (previewImg) previewImg.src = 'icon-192.png?v=2';
  if (fileInput) fileInput.value = '';
};

window.openSchoolEditorModal = function(schoolId) {
  if (!isSuperAdminUser(currentUser)) return;
  const modal = document.getElementById('modal-school-editor');
  if (!modal) return;

  const titleEl = document.getElementById('modal-school-editor-title');
  const delBtn = document.getElementById('btn-delete-school-modal');
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };

  const existing = schoolId ? cachedAllSchools.find(s => s.id === schoolId) : null;
  if (existing) {
    if (titleEl) titleEl.innerHTML = `<i class="fas fa-school" style="color: var(--primary-color);"></i> Editar Escuela: ${escapeChatHtml(existing.name)}`;
    setVal('school-input-id', existing.id);
    setVal('school-input-name', existing.name || '');
    setVal('school-input-slug', existing.slug || '');
    setVal('school-input-domain', existing.customDomain || '');
    setVal('school-input-drive-folder', existing.driveFolderName || '');
    setVal('school-input-logo-url', existing.logoUrl || '');
    const previewImg = document.getElementById('school-logo-preview');
    if (previewImg) previewImg.src = existing.logoUrl || 'icon-192.png?v=2';
    const useColorCb = document.getElementById('school-input-use-color');
    const colorEl = document.getElementById('school-input-color');
    if (useColorCb) useColorCb.checked = Boolean(existing.primaryColor);
    if (colorEl) colorEl.value = existing.primaryColor || '#2563eb';
    setVal('school-input-plan', existing.planName || 'Plan Inicial');
    setVal('school-input-max-students', existing.maxStudents || 50);
    setVal('school-input-video-gb', existing.videoQuotaGB || 150);
    setVal('school-input-pdf-gb', +(existing.pdfQuotaMB / 1024).toFixed(2) || 10);
    setVal('school-input-student-mb', existing.studentQuotaMB || 100);
    setVal('school-input-max-video-mb', existing.maxVideoFileMB || 1024);
    const activeCb = document.getElementById('school-input-active');
    if (activeCb) activeCb.checked = existing.isActive !== false;
    const slugEl = document.getElementById('school-input-slug');
    if (slugEl) slugEl.readOnly = existing.id === 'default';
    if (delBtn) delBtn.style.display = existing.id === 'default' ? 'none' : 'inline-flex';
  } else {
    if (titleEl) titleEl.innerHTML = '<i class="fas fa-school" style="color: var(--primary-color);"></i> Crear Nueva Escuela (100% Aislada)';
    setVal('school-input-id', '');
    setVal('school-input-name', '');
    setVal('school-input-slug', '');
    setVal('school-input-domain', '');
    setVal('school-input-drive-folder', '');
    window.clearSchoolLogoSelection();
    const useColorCb = document.getElementById('school-input-use-color');
    const colorEl = document.getElementById('school-input-color');
    if (useColorCb) useColorCb.checked = false;
    if (colorEl) colorEl.value = '#2563eb';
    setVal('school-input-plan', 'Plan Inicial');
    window.applySchoolPlanPreset('Plan Inicial');
    const activeCb = document.getElementById('school-input-active');
    if (activeCb) activeCb.checked = true;
    const slugEl = document.getElementById('school-input-slug');
    if (slugEl) slugEl.readOnly = false;
    if (delBtn) delBtn.style.display = 'none';
  }

  modal.classList.add('active');
};

window.closeSchoolEditorModal = function() {
  const modal = document.getElementById('modal-school-editor');
  if (modal) modal.classList.remove('active');
};

window.saveSchoolEditorHandler = async function(evt) {
  if (evt) evt.preventDefault();
  if (!isSuperAdminUser(currentUser)) return;

  const btn = document.getElementById('btn-save-school-modal');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';
  }

  try {
    const id = (document.getElementById('school-input-id')?.value || '').trim();
    const name = (document.getElementById('school-input-name')?.value || '').trim();
    const slug = (document.getElementById('school-input-slug')?.value || '').trim();
    const customDomain = (document.getElementById('school-input-domain')?.value || '').trim();
    const driveFolderName = (document.getElementById('school-input-drive-folder')?.value || '').trim();
    const logoUrl = (document.getElementById('school-input-logo-url')?.value || '').trim();
    const useColor = Boolean(document.getElementById('school-input-use-color')?.checked);
    const primaryColor = useColor ? (document.getElementById('school-input-color')?.value || '') : '';
    const planName = (document.getElementById('school-input-plan')?.value || 'Plan Inicial').trim();
    const maxStudents = Number(document.getElementById('school-input-max-students')?.value) || 50;
    const videoQuotaGB = Number(document.getElementById('school-input-video-gb')?.value) || 150;
    const pdfGB = Number(document.getElementById('school-input-pdf-gb')?.value) || 10;
    const studentQuotaMB = Number(document.getElementById('school-input-student-mb')?.value) || 100;
    const maxVideoFileMB = Number(document.getElementById('school-input-max-video-mb')?.value) || 1024;
    const isActive = Boolean(document.getElementById('school-input-active')?.checked);

    const saved = await db.saveSchool({
      id: id || undefined,
      name,
      slug,
      customDomain,
      driveFolderName,
      logoUrl,
      primaryColor,
      planName,
      maxStudents,
      videoQuotaGB,
      pdfQuotaMB: Math.round(pdfGB * 1024),
      studentQuotaMB,
      maxVideoFileMB,
      isActive
    });

    window.closeSchoolEditorModal();
    localStorage.setItem('centraledu_superadmin_school_id', saved.id);
    db.setActiveSchoolContext(saved);
    applySchoolBranding(saved);
    alert(`✅ Escuela "${saved.name}" guardada correctamente.\n\nEnlace directo:\n${getSchoolPortalUrl(saved)}`);
    await loadAdminPanel();
  } catch (err) {
    alert('Error al guardar escuela: ' + (err.message || err));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-save"></i> Guardar Escuela';
    }
  }
};

window.deleteSchoolFromModal = async function() {
  if (!isSuperAdminUser(currentUser)) return;
  const id = (document.getElementById('school-input-id')?.value || '').trim();
  const name = (document.getElementById('school-input-name')?.value || 'esta escuela').trim();
  if (!id || id === 'default') return;
  if (!confirm(`¿Seguro que deseas eliminar el registro de la escuela "${name}"?`)) return;

  try {
    await db.deleteSchool(id);
    window.closeSchoolEditorModal();
    localStorage.setItem('centraledu_superadmin_school_id', 'default');
    const defSchool = await db.getSchoolById('default');
    db.setActiveSchoolContext(defSchool);
    applySchoolBranding(defSchool);
    alert(`Escuela "${name}" eliminada.`);
    await loadAdminPanel();
  } catch (err) {
    alert('No se pudo eliminar la escuela: ' + (err.message || err));
  }
};








