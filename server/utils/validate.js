// Input validation shared by the auth controller and the admin seed script.

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 50;
const MIN_PASSWORD_LENGTH = 6;
// bcrypt only uses the first 72 characters of a password,
// so longer passwords are rejected instead of being silently cut.
const MAX_PASSWORD_LENGTH = 72;

const isValidName = (name) =>
  typeof name === 'string' &&
  name.trim().length >= MIN_NAME_LENGTH &&
  name.trim().length <= MAX_NAME_LENGTH;

const isValidEmail = (email) =>
  typeof email === 'string' && email.trim().length <= 254 && EMAIL_REGEX.test(email.trim());

const isValidPassword = (password) =>
  typeof password === 'string' &&
  password.length >= MIN_PASSWORD_LENGTH &&
  Buffer.byteLength(password) <= MAX_PASSWORD_LENGTH;

// Returns an error message when the signup data is invalid, or null when everything is fine.
function validateSignup(name, email, password) {
  if (!isValidName(name)) {
    return `Name must be between ${MIN_NAME_LENGTH} and ${MAX_NAME_LENGTH} characters`;
  }
  if (!isValidEmail(email)) {
    return 'Enter a valid email address';
  }
  if (!isValidPassword(password)) {
    return `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`;
  }
  return null;
}

// Returns an error message when the login data is invalid, or null when everything is fine.
function validateLogin(email, password) {
  if (!isValidEmail(email)) {
    return 'Enter a valid email address';
  }
  if (typeof password !== 'string' || password.length === 0) {
    return 'Password is required';
  }
  return null;
}

module.exports = { validateSignup, validateLogin, isValidEmail, isValidPassword };

