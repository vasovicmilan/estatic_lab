// Pravila za lozinku pri kreiranju i promeni (registracija, reset, preuzimanje naloga, promena,
// prvo postavljanje lozinke). Prijava ih NAMERNO ne proverava: nalozi sa starijim, slabijim
// lozinkama moraju i dalje da mogu da se prijave (i da lozinku promene).
//
// Jedno mesto istine: koriste ga validatori (middlewares/validators/auth.validator.js), servis
// (services/user.service.js), šabloni preko app.locals.passwordPolicy (config/view-engine.config.js)
// i klijentska lista pravila (data-password-rules u public/js/main.js, ista pravila).

export const PASSWORD_MIN_LENGTH = 10;
// bcrypt obrađuje najviše 72 bajta; sve posle toga se tiho odseca, pa duže lozinke odbijamo
// umesto da korisnik misli da je celu lozinku zaštitio.
export const PASSWORD_MAX_BYTES = 72;

// \p{Ll}/\p{Lu}/\p{Nd} pokrivaju i č, ć, š, đ, ž (i ćirilicu), ne samo ASCII.
const HAS_LOWER = /\p{Ll}/u;
const HAS_UPPER = /\p{Lu}/u;
const HAS_DIGIT = /\p{Nd}/u;

export const PASSWORD_HINT = `Najmanje ${PASSWORD_MIN_LENGTH} karaktera, sa bar jednim malim slovom, jednim velikim slovom i jednim brojem.`;

function joinSerbian(parts) {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} i ${parts[parts.length - 1]}`;
}

/**
 * Vraća poruku na srpskom sa SVIM pravilima koja lozinka krši, ili null ako je u redu.
 * Jedna poruka sa celim spiskom je jasnija korisniku od ispravljanja jednog pravila po pokušaju.
 */
export function getPasswordProblem(password) {
  const value = typeof password === "string" ? password : "";

  if (Buffer.byteLength(value, "utf8") > PASSWORD_MAX_BYTES) {
    return `Lozinka je predugačka (najviše ${PASSWORD_MAX_BYTES} bajtova, to je oko ${PASSWORD_MAX_BYTES} karaktera bez posebnih znakova)`;
  }

  const missing = [];
  if (value.length < PASSWORD_MIN_LENGTH) missing.push(`najmanje ${PASSWORD_MIN_LENGTH} karaktera`);
  if (!HAS_LOWER.test(value)) missing.push("bar jedno malo slovo");
  if (!HAS_UPPER.test(value)) missing.push("bar jedno veliko slovo");
  if (!HAS_DIGIT.test(value)) missing.push("bar jedan broj");

  return missing.length ? `Lozinka mora imati ${joinSerbian(missing)}` : null;
}

export function isPasswordAcceptable(password) {
  return getPasswordProblem(password) === null;
}

export default { PASSWORD_MIN_LENGTH, PASSWORD_MAX_BYTES, PASSWORD_HINT, getPasswordProblem, isPasswordAcceptable };
