/**
 * Email format, in one place only. Whoever validates email in api-ts calls from here:
 * two different expressions accept different addresses, and the divergence only
 * shows up in the form nobody has opened yet.
 *
 * Deliberately loose: rejects what clearly is not an address (no at sign,
 * no domain, with a space or list separator). Whether the address exists is
 * up to the delivery, not the expression.
 */
const EMAIL = /^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/;

export const isEmailValido = (valor: string): boolean => EMAIL.test(valor.trim());
