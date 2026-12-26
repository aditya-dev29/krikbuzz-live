// Tests the API contract against any running server - local or deployed.
//
//   node scripts/contractCheck.js                               (defaults to http://localhost:5000)
//   node scripts/contractCheck.js http://localhost:5001
//   node scripts/contractCheck.js https://your-api.onrender.com
//
// Needs Node 18 or newer (uses the built-in fetch) and no npm packages.
// Note: every run signs up one test user per email below (contract-check-<timestamp>@example.com).
const BASE_URL = (process.argv[2] || 'http://localhost:5000').replace(/\/+$/, '');

let passed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL  ${name}  ->  ${detail}`);
  }
}

// Calls the API and returns { status, body }
async function call(method, path, { token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(BASE_URL + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  let parsed = null;
  try {
    parsed = await response.json();
  } catch (err) {
    parsed = null; // the answer was not JSON
  }
  return { status: response.status, body: parsed };
}

// True when the answer has the expected status code and a JSON { "error": "..." } body
const isJsonError = (result, status) =>
  result.status === status && result.body !== null && typeof result.body.error === 'string';

const show = (result) => `got ${result.status}`;

async function main() {
  console.log(`Checking API contract at ${BASE_URL}\n`);

  // ---- Health ----
  const health = await call('GET', '/api/health');
  check('GET /api/health returns 200 and { status: "ok" }', health.status === 200 && health.body?.status === 'ok', show(health));

  // ---- Signup ----
  const stamp = Date.now();
  const email = `contract-check-${stamp}@example.com`;
  const password = 'ContractCheck123';

  const signup = await call('POST', '/api/auth/signup', {
    body: { name: 'Contract Check', email, password },
  });
  check(
    'POST /api/auth/signup returns 200 with a token and a fan user',
    signup.status === 200 && typeof signup.body?.token === 'string' && signup.body?.user?.role === 'fan',
    show(signup),
  );
  check('signup response never contains passwordHash', !JSON.stringify(signup.body || {}).includes('passwordHash'), show(signup));

  const signupWithRole = await call('POST', '/api/auth/signup', {
    body: { name: 'Wannabe Admin', email: `contract-check-role-${stamp}@example.com`, password, role: 'admin' },
  });
  check('signup ignores a role sent by the client (new users are always fans)', signupWithRole.body?.user?.role === 'fan', show(signupWithRole));

  const duplicate = await call('POST', '/api/auth/signup', {
    body: { name: 'Duplicate', email, password },
  });
  check('signup with a registered email returns 409 { error }', isJsonError(duplicate, 409), show(duplicate));

  const invalid = await call('POST', '/api/auth/signup', {
    body: { name: 'Short Password', email: `contract-check-short-${stamp}@example.com`, password: '123' },
  });
  check('signup with a short password returns 400 { error }', isJsonError(invalid, 400), show(invalid));

  // ---- Login ----
  const wrongPassword = await call('POST', '/api/auth/login', {
    body: { email, password: 'wrong-password' },
  });
  check('login with a wrong password returns 401 { error }', isJsonError(wrongPassword, 401), show(wrongPassword));

  const login = await call('POST', '/api/auth/login', {
    body: { email: email.toUpperCase(), password }, // letter case must not matter
  });
  check(
    'POST /api/auth/login returns 200 with a token and the user',
    login.status === 200 && typeof login.body?.token === 'string' && login.body?.user?.email === email,
    show(login),
  );

  // ---- Protected endpoint ----
  const meWithoutToken = await call('GET', '/api/auth/me');
  check('GET /api/auth/me without a token returns 401 { error }', isJsonError(meWithoutToken, 401), show(meWithoutToken));

  const meWithFakeToken = await call('GET', '/api/auth/me', { token: 'not-a-real-token' });
  check('GET /api/auth/me with a fake token returns 401 { error }', isJsonError(meWithFakeToken, 401), show(meWithFakeToken));

  const me = await call('GET', '/api/auth/me', { token: login.body?.token });
  check(
    'GET /api/auth/me with a valid token returns the user without passwordHash',
    me.status === 200 && me.body?.user?.email === email && !JSON.stringify(me.body).includes('passwordHash'),
    show(me),
  );

  // ---- Errors ----
  const notFound = await call('GET', '/api/this-route-does-not-exist');
  check('unknown /api route returns 404 { error }', isJsonError(notFound, 404), show(notFound));

  // ---- Summary ----
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) {
    console.log('Failed checks:');
    failures.forEach((name) => console.log(`  - ${name}`));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Contract check could not run:', err.message);
  process.exitCode = 1;
});

