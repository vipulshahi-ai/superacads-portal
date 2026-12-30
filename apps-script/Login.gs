/**
 * SuperAcads portal: sign-in with a password the student chooses.
 *
 *   1. route "firstpassword"  The student types their university email. The script emails a first password.
 *   2. route "login"          The first password opens only the "choose your own password" step.
 *   3. route "setpassword"    The student saves their own password and is signed in.
 *   4. route "login"          From then on, email and own password give a 30-day session.
 *
 * "Forgot my password" is step 1 again. The old password keeps working until the student saves
 * a new one, so nobody can lock a student out by typing their email.
 *
 * The Logins tab never holds a password. It holds salted hashes made with PASSWORD_SECRET,
 * a key in Script Properties, so a copy of the sheet alone does not help anyone guess one.
 *
 * Emails go out from the Google account that deployed the web app.
 */

const FIRST_PASSWORD_HOURS = 24;
const FIRST_PASSWORD_LENGTH = 10;
// No 0, 1, i, l or o, so the password is easy to read and type.
const FIRST_PASSWORD_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const TICKET_MINUTES = 15;
const HASH_ROUNDS = 200;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 100;

// Limits, counted in the script cache.
const MAX_WRONG_TRIES = 5; // per email, then a wait
const WRONG_TRIES_SECONDS = 15 * 60;
const MAX_MAILS_PER_EMAIL = 3; // per hour
const MAX_MAILS_PER_HOUR = 300; // all students together
const MAIL_RESERVE = 20; // emails per day left for the account owner

const COMMON_PASSWORDS = ['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwertyuiop', 'qwerty123', 'iloveyou', 'superacads', 'superacads123', 'admin123', 'welcome123'];

/* ---------------------------------------------------------------- routes */

/** Emails a first password. The answer never says if the email already has an account. */
function firstPassword_(body) {
  const email = loginEmail_(body.email);
  if (!email) return problem_('Type your full university or college email.');
  // Without a domain list, anyone could make this account send email to any address.
  if (!studentDomains_().length) return problem_('Sign-in is not ready yet. Please try again later.');
  if (!emailAllowed_(email)) return problem_('Please use your university or college email.');
  if (!underLimit_('mail:' + email, MAX_MAILS_PER_EMAIL, 3600)) return problem_('We already sent you 3 emails. Check your inbox and spam folder, or try again in 1 hour.');
  if (!underLimit_('mail-all', MAX_MAILS_PER_HOUR, 3600) || MailApp.getRemainingDailyQuota() <= MAIL_RESERVE) {
    return problem_('Too many students are joining right now. Please try again later.');
  }

  const password = makeFirstPassword_();
  const salt = Utilities.getUuid();
  const hash = hashPassword_(password, salt);
  withLock_(() => {
    const table = table_('Logins');
    const index = findRowIndex_(table, (r) => r.email.toLowerCase() === email);
    saveRecord_(table, index, Object.assign({}, index === -1 ? {} : recordAt_(table, index), {
      email: email,
      first_salt: salt,
      first_hash: hash,
      first_expires: Date.now() + FIRST_PASSWORD_HOURS * 3600000,
    }));
  });
  sendFirstPassword_(email, password);
  log_(email, 'first password sent', '');
  return { ok: true, sent: true, hours: FIRST_PASSWORD_HOURS };
}

function login_(body) {
  const email = loginEmail_(body.email);
  const password = cleanPassword_(body.password);
  if (!email || !password) return problem_('Type your email and your password.');
  // Count the try before checking it, so many tries at the same moment do not slip through.
  if (!underLimit_('tries:' + email, MAX_WRONG_TRIES, WRONG_TRIES_SECONDS)) {
    return problem_('Too many tries. Please wait 15 minutes, then try again.');
  }
  const row = loginRow_(email);
  if (row && row.password_hash && safeEqual_(hashPassword_(password, row.salt), row.password_hash)) {
    clearLimit_('tries:' + email);
    return { ok: true, token: makeSessionToken_(email, SESSION_DAYS, sessionKey_(row.password_hash)) };
  }
  const firstOk = row && row.first_hash && safeEqual_(hashPassword_(password.toLowerCase(), row.first_salt), row.first_hash);
  if (firstOk && Number(row.first_expires) > Date.now()) {
    clearLimit_('tries:' + email);
    return { ok: true, set_password: true, ticket: makeTicket_(email, row.first_hash) };
  }
  if (firstOk) return problem_('This first password is too old. Ask for a new one.');
  return problem_('The email or password is not right.');
}

function setPassword_(body) {
  const ticket = readSigned_(body.ticket);
  if (!ticket || typeof ticket.t !== 'string') return problem_('This step took too long. Please sign in with your first password again.');
  const email = normEmail_(ticket.t);
  const password = cleanPassword_(body.password);
  const weak = passwordProblem_(password, email);
  if (weak) return problem_(weak);

  const salt = Utilities.getUuid();
  const hash = hashPassword_(password, salt);
  const sameAsFirst = (row) => safeEqual_(hashPassword_(password.toLowerCase(), row.first_salt), row.first_hash);
  const saved = withLock_(() => {
    const table = table_('Logins');
    const index = findRowIndex_(table, (r) => r.email.toLowerCase() === email);
    const row = index === -1 ? null : recordAt_(table, index);
    // The ticket works once: it names the first password that opened it.
    if (!row || !row.first_hash || sessionKey_(row.first_hash) !== ticket.f) return problem_('This step is finished or too old. Please sign in again.');
    if (sameAsFirst(row)) return problem_('Choose a new password, not the one from the email.');
    saveRecord_(table, index, {
      email: email, salt: salt, password_hash: hash, set_on: today_(), first_salt: '', first_hash: '', first_expires: '',
    });
    return { ok: true };
  });
  if (!saved.ok) return saved;
  log_(email, 'password set', '');
  return { ok: true, token: makeSessionToken_(email, SESSION_DAYS, sessionKey_(hash)) };
}

/* ---------------------------------------------------------------- email */

function sendFirstPassword_(email, password) {
  const site = siteUrl_();
  const lines = [
    'Hello,',
    '',
    `Your first password for SuperAcads is: ${password}`,
    '',
    `1. Open ${site}join.html`,
    '2. Sign in with this email and the first password.',
    '3. Choose your own password.',
    '',
    `The first password works for ${FIRST_PASSWORD_HOURS} hours.`,
    'If you did not ask for this email, you can ignore it. Nothing changes.',
    '',
    'SuperAcads',
  ];
  MailApp.sendEmail({ to: email, subject: 'Your first password for SuperAcads', body: lines.join('\n'), name: 'SuperAcads' });
}

/* ---------------------------------------------------------------- passwords */

/** Random letters from two random ids. Values that would make some letters more likely are skipped. */
function makeFirstPassword_() {
  const size = FIRST_PASSWORD_LETTERS.length;
  const limit = 256 - (256 % size);
  let out = '';
  while (out.length < FIRST_PASSWORD_LENGTH) {
    const bytes = Utilities.computeHmacSha256Signature(Utilities.getUuid() + Utilities.getUuid(), passwordSecret_());
    for (let i = 0; i < bytes.length && out.length < FIRST_PASSWORD_LENGTH; i += 1) {
      const b = bytes[i] & 255;
      if (b < limit) out += FIRST_PASSWORD_LETTERS[b % size];
    }
  }
  return out;
}

/** The "h:" in front keeps Google Sheets from reading a hash as a number or a formula. */
function hashPassword_(password, salt) {
  const secret = passwordSecret_();
  let value = `${salt}:${password}`;
  for (let i = 0; i < HASH_ROUNDS; i += 1) {
    value = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(`${salt}:${value}`, secret));
  }
  return 'h:' + value.replace(/=+$/, '');
}

function cleanPassword_(value) {
  const text = typeof value === 'string' ? value.normalize('NFKC').trim() : '';
  return text.length > MAX_PASSWORD ? '' : text;
}

function passwordProblem_(password, email) {
  const lower = password.toLowerCase();
  const name = email.split('@')[0];
  if (password.length < MIN_PASSWORD) return `Use ${MIN_PASSWORD} to ${MAX_PASSWORD} letters, numbers or signs.`;
  if (COMMON_PASSWORDS.indexOf(lower) !== -1 || /^(.)\1+$/.test(lower)) return 'This password is easy to guess. Choose another one.';
  if (lower.indexOf(name) !== -1 || name.split('.').some((part) => part.length > 5 && lower === part)) return 'Do not use your email or roll number as the password.';
  return '';
}

/** The key inside every password hash. If someone deletes it, every student needs a new first password. */
function passwordSecret_() {
  return secret_('PASSWORD_SECRET');
}

/* ---------------------------------------------------------------- tickets and limits */

/** Proves for 15 minutes that the student typed the right first password. It is not a session. */
function makeTicket_(email, firstHash) {
  return signed_({ t: email, f: sessionKey_(firstHash), x: Date.now() + TICKET_MINUTES * 60000 });
}

/** A short piece of a hash. A session carries it, so a new password ends the old sessions. */
function sessionKey_(hash) {
  return sign_('key:' + hash).slice(0, 16);
}

function loginRow_(email) {
  const table = table_('Logins');
  const index = findRowIndex_(table, (r) => r.email.toLowerCase() === email);
  return index === -1 ? null : recordAt_(table, index);
}

/** Counts one more use. Returns false when the limit is reached. */
function underLimit_(key, max, seconds) {
  return withLock_(() => {
    const cache = CacheService.getScriptCache();
    const now = Date.now();
    let entry = JSON.parse(cache.get('limit:' + key) || 'null');
    if (!entry || entry.until <= now) entry = { n: 0, until: now + seconds * 1000 };
    if (entry.n >= max) return false;
    entry.n += 1;
    cache.put('limit:' + key, JSON.stringify(entry), Math.max(1, Math.ceil((entry.until - now) / 1000)));
    return true;
  });
}

function clearLimit_(key) {
  CacheService.getScriptCache().remove('limit:' + key);
}

function loginEmail_(value) {
  try {
    return normEmail_(value);
  } catch (err) {
    return '';
  }
}

function problem_(text) {
  return { ok: false, problems: [text] };
}
