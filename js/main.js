/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Login Page Logic
   File: js/main.js
   Version: 3.1
═══════════════════════════════════════════════════════════ */

/* ══════════════════════════════════════════════════════════
   DOM ELEMENTS
══════════════════════════════════════════════════════════ */
const loginAlert     = document.getElementById('loginAlert');
const alertMessage   = document.getElementById('alertMessage');
const emailError     = document.getElementById('emailError');
const passwordError  = document.getElementById('passwordError');
const loginBtn       = document.getElementById('loginBtn');
const btnText        = document.getElementById('btnText');
const btnSpinner     = document.getElementById('btnSpinner');
const loginForm      = document.getElementById('loginForm');
const emailInput     = document.getElementById('email');
const passwordInput  = document.getElementById('password');
const rememberMe     = document.getElementById('rememberMe');
const togglePassword = document.getElementById('togglePassword');
const toggleIcon     = document.getElementById('toggleIcon');
const suspensionScreen = document.getElementById('suspensionScreen');
const suspensionReason = document.getElementById('suspensionReasonText');
const tryAgainBtn    = document.getElementById('tryAgainBtn');
const codeField      = document.getElementById('codeField');
const codeInput      = document.getElementById('code');

/* ══════════════════════════════════════════════════════════
   HELPERS
══════════════════════════════════════════════════════════ */
function setLoading(loading) {
  if (loginBtn)   loginBtn.disabled        = loading;
  if (btnText)    btnText.style.display    = loading ? 'none'   : 'inline';
  if (btnSpinner) btnSpinner.style.display = loading ? 'inline' : 'none';
}

function showFieldError(el, msg) {
  if (!el) return;
  el.textContent   = msg;
  el.style.display = 'flex';
}

function showLoginError(msg) {
  if (loginAlert)   loginAlert.style.display = 'flex';
  if (alertMessage) alertMessage.textContent = msg;
}

function clearErrors() {
  if (emailError)    emailError.style.display    = 'none';
  if (passwordError) passwordError.style.display = 'none';
  if (loginAlert)    loginAlert.style.display    = 'none';
}

/* ══════════════════════════════════════════════════════════
   REDIRECT IF ALREADY LOGGED IN
══════════════════════════════════════════════════════════ */
/* One sign-in page for everybody: the account's role decides where it lands. */
function landingPage(user) {
  if (user?.role === 'superadmin') return 'sa-dashboard.html';
  if (user?.role === 'librarian')  return 'library-desk.html';
  return 'dashboard.html';
}

if (Auth.isLoggedIn()) {
  window.location.href = landingPage(Auth.getUser());
}

/* ══════════════════════════════════════════════════════════
   PRE-FILL REMEMBERED EMAIL
══════════════════════════════════════════════════════════ */
const remembered = localStorage.getItem('sa_remembered_email');
if (remembered && emailInput) {
  emailInput.value = remembered;
}

/* ══════════════════════════════════════════════════════════
   CHECK URL FOR REASON (session expired etc.)
══════════════════════════════════════════════════════════ */
const urlParams = new URLSearchParams(window.location.search);
const reason    = urlParams.get('reason');

if (reason === 'SESSION_EXPIRED') {
  showLoginError('Your session has expired. Please log in again.');
}

if (reason === 'SESSION_REPLACED') {
  showLoginError('You were signed out: this account signed in on a newer device (3 devices are allowed), or an administrator signed it out.');
}

if (reason === 'SCHOOL_LOCKED' || reason === 'SUBSCRIPTION_EXPIRED') {
  if (suspensionScreen) {
    suspensionScreen.classList.add('visible');
  }
}

/* ══════════════════════════════════════════════════════════
   PASSWORD TOGGLE
══════════════════════════════════════════════════════════ */
togglePassword?.addEventListener('click', () => {
  const type = passwordInput.type === 'password' ? 'text' : 'password';
  passwordInput.type = type;
  if (toggleIcon) {
    toggleIcon.className = type === 'password'
      ? 'fas fa-eye'
      : 'fas fa-eye-slash';
  }
});

/* ══════════════════════════════════════════════════════════
   TRY AGAIN
══════════════════════════════════════════════════════════ */
tryAgainBtn?.addEventListener('click', () => {
  if (suspensionScreen) {
    suspensionScreen.classList.remove('visible');
  }
});

/* ══════════════════════════════════════════════════════════
   FORM SUBMIT
══════════════════════════════════════════════════════════ */
loginForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors();

  const email    = emailInput?.value.trim() || '';
  const password = passwordInput?.value     || '';

  /* Validate */
  let valid = true;

  if (!email) {
    showFieldError(emailError, 'Email is required.');
    valid = false;
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showFieldError(emailError, 'Please enter a valid email address.');
    valid = false;
  }

  if (!password) {
    showFieldError(passwordError, 'Password is required.');
    valid = false;
  }

  if (!valid) return;

  /* Loading */
  setLoading(true);

  /* API call */
  const payload = { email, password };
  const code = (codeInput?.value || '').trim();
  if (code) payload.code = code;
  const result = await API.post('/auth/login', payload);

  setLoading(false);

  if (!result) return;

  /* Handle errors */
  if (!result.ok) {
    const errorCode = result.data?.errorCode;

    /* Accounts with two-step login switched on ask for the 6-digit code here */
    if (errorCode === 'TOTP_REQUIRED' || errorCode === 'TOTP_INVALID') {
      if (codeField) codeField.style.display = 'block';
      codeInput?.focus();
      showLoginError(result.data.message);
      return;
    }

    if (errorCode === 'SCHOOL_LOCKED' || errorCode === 'SUBSCRIPTION_EXPIRED') {
      if (suspensionScreen) {
        suspensionScreen.classList.add('visible');
        if (suspensionReason) {
          suspensionReason.textContent =
            result.data.message || 'Account suspended.';
        }
      }
      return;
    }

    showLoginError(result.data?.message || 'Invalid email or password.');
    return;
  }

  /* Success */
  const { token, user } = result.data;

  if (rememberMe?.checked) {
    localStorage.setItem('sa_remembered_email', email);
  } else {
    localStorage.removeItem('sa_remembered_email');
  }

  Auth.setSession(token, user);
  window.location.href = landingPage(user);
});