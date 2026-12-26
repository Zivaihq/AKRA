/* AKRA single sign-on for the wallet widget.
 *
 * The board creates one account and hands the wallet provisioned credentials
 * over postMessage. We log in with them (creating the wallet user on first
 * contact), store the session the same way the login form does, and reload so
 * PrivateRoute picks it up. Repeated hand-offs are ignored once the same user
 * is signed in, so the board can safely re-broadcast.
 */
import axios from './services/axios';
import AuthService from './services/AuthService';

// Never leave the sign-in bridge waiting on a stalled local request.
axios.defaults.timeout = 15000;

const LAST_KEY = 'argon:sso:last';
let inFlight = false;
let starterBusy = false;

// AKRA mounts the wallet inside its own page (Shadow DOM), so the message can
// arrive from the board origin or from the widget's own loopback origin. Both
// belong to AKRA. Accept either one.
function fromBoard(event) {
  const origin = event.origin || '';
  if (!origin) return true;
  if (origin === 'http://127.0.0.1:54321' || origin === 'http://localhost:54321') return true;
  if (origin === window.location.origin) return true;
  if (/^https?:\/\/127\.0\.0\.1(:\d+)?$/.test(origin)) return true;
  return /^https?:\/\/localhost(:\d+)?$/.test(origin);
}

function ack(event, payload) {
  try {
    if (event.source) {
      event.source.postMessage({ type: 'argon-auth-ok', username: payload.username || '' }, event.origin || '*');
    }
  } catch (_) {
    /* the board may have closed the frame */
  }
}

function alreadySignedIn(payload) {
  const current = AuthService.getCurrentUser();
  if (!current) return false;
  const username = String(current.username || '').toLowerCase();
  const email = String(current.email || '').toLowerCase();
  return (payload.username && username === String(payload.username).toLowerCase())
    || (payload.email && email === String(payload.email).toLowerCase());
}

function signupBody(payload) {
  const first = String(payload.firstName || 'AKRA').trim() || 'AKRA';
  const last = String(payload.lastName || 'AKRA').trim() || 'AKRA';
  return {
    firstName: first.length >= 3 ? first : 'AKRA',
    lastName: last.length >= 3 ? last : 'AKRA',
    username: payload.username,
    email: payload.email,
    password: payload.password,
    roles: ['ROLE_USER'],
  };
}

async function login(payload) {
  const response = await axios.post('/auth/login', {
    username: payload.username,
    password: payload.password,
  });
  const user = response.data?.data ?? response.data;
  localStorage.setItem('user', JSON.stringify(user));
  return user;
}

// A new AKRA account should not land on an empty wallet screen. Create one
// real wallet (zero balance) through the wallet API if the person has none.
function starterIban(seed) {
  const country = 'GB';
  const digits = String(seed).replace(/\D/g, '').padStart(8, '0').slice(-8);
  const bban = `WEST601613${digits}`;
  const rearranged = `${bban}${country}00`;
  const numeric = rearranged.split('').map((c) => (/[A-Z]/.test(c) ? c.charCodeAt(0) - 55 : c)).join('');
  const check = 98n - (BigInt(numeric) % 97n);
  return country + String(check).padStart(2, '0') + bban;
}

async function ensureStarterWallet(user) {
  if (!user || !user.token || !user.id || starterBusy) return false;
  starterBusy = true;
  try {
    const headers = { Accept: 'application/json', Authorization: `Bearer ${user.token}` };
    const existing = await axios.get(`/wallets/users/${user.id}`, { headers });
    if (Array.isArray(existing.data) && existing.data.length > 0) return false;
    await axios.post('/wallets', {
      name: 'AKRA Wallet',
      balance: 0,
      iban: starterIban(user.id + String(Date.now()).slice(-4)),
      currency: 'USD',
      userId: user.id,
    }, { headers });
    return true;
  } finally {
    starterBusy = false;
  }
}

async function signup(payload, body) {
  return axios.post('/auth/signup', body);
}

async function ensureSession(payload) {
  try {
    return await login(payload);
  } catch (error) {
    const status = error.response?.status;
    if (status !== 401 && status !== 400 && status !== 404) throw error;
    try {
      await signup(payload, signupBody(payload));
    } catch (signupError) {
      const signupStatus = signupError.response?.status;
      const signupMessage = String(signupError.response?.data?.message || '').toLowerCase();
      // The same email may already belong to an older wallet account with a
      // different username. Keep the AKRA-generated username and register it
      // under an AKRA-only address instead of dead-ending on the conflict.
      if (signupStatus === 409 && signupMessage.includes('email')) {
        const alias = `${payload.username}@akra.local`;
        try {
          await signup(payload, { ...signupBody(payload), email: alias });
        } catch (aliasError) {
          const aliasStatus = aliasError.response?.status;
          if (aliasStatus !== 400 && aliasStatus !== 409) throw aliasError;
        }
      } else if (signupStatus !== 400 && signupStatus !== 409) {
        throw signupError;
      }
    }
    return login(payload);
  }
}

async function handleAuth(event, payload) {
  if (!payload || !payload.username || !payload.password) return;
  ack(event, payload);
  if (alreadySignedIn(payload)) {
    localStorage.setItem(LAST_KEY, String(payload.username));
    const currentUser = AuthService.getCurrentUser();
    if (currentUser) {
      const created = await ensureStarterWallet(currentUser);
      if (created) window.location.reload();
    }
    return;
  }
  if (inFlight) return;
  inFlight = true;
  try {
    const user = await ensureSession(payload);
    await ensureStarterWallet(user);
    localStorage.setItem(LAST_KEY, String(payload.username));
    ack(event, payload);
    if (window.location.pathname === '/login' || window.location.pathname === '/signup') {
      window.location.replace('/');
    } else {
      window.location.reload();
    }
  } catch (error) {
    const message = error.response?.data?.message
      || (error.response?.data?.errors && error.response.data.errors[0]?.message)
      || error.message
      || 'Wallet sign-in failed';
    try {
      if (event.source) {
        event.source.postMessage({ type: 'argon-auth-error', message }, event.origin || '*');
      }
    } catch (_) {
      /* no ack channel available */
    }
  } finally {
    inFlight = false;
  }
}

window.addEventListener('message', (event) => {
  if (!fromBoard(event)) return;
  const data = event.data;
  if (!data) return;
  // The board posts the signed-in AKRA account. Its wallet credentials are the
  // sign-in for this local e-wallet, so the person never types them again.
  if (data.type === 'argon-account') {
    const wallet = (data.account && data.account.wallet) || {};
    if (wallet.username && wallet.password) {
      handleAuth(event, {
        username: wallet.username,
        password: wallet.password,
        email: wallet.email,
        firstName: wallet.firstName,
        lastName: wallet.lastName,
        name: data.account && data.account.name,
      });
    }
    return;
  }
  if (data.type === 'argon-signout') {
    localStorage.removeItem('user');
    localStorage.removeItem(LAST_KEY);
    window.location.reload();
    return;
  }
  if (data.type === 'argon-auth') handleAuth(event, data);
});

// Upgraded installs may already be signed in before this bridge existed.
const bootUser = AuthService.getCurrentUser();
if (bootUser) {
  ensureStarterWallet(bootUser)
    .then((created) => { if (created) window.location.reload(); })
    .catch(() => {});
}
