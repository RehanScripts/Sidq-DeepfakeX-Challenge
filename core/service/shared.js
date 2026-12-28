export class SidqError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const fail = (code, message, status) => { throw new SidqError(code, message, status); };

export const normalisePhone = (value) => {
  let phone = String(value ?? '').replace(/[\s().-]/g, '').replace(/^00/, '+');
  if (/^05\d{8}$/.test(phone)) phone = `+971${phone.slice(1)}`;  // local UAE mobile format
  if (/^9715\d{8}$/.test(phone)) phone = `+${phone}`;
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : fail('bad-phone', 'Enter the number with its country code.');
};

export const maskPhone = (phone) => `${phone.slice(0, 5)}•••••${phone.slice(-2)}`;
export const has = (object, key) => typeof key === 'string' && Object.hasOwn(object, key);

export const cleanName = (value, what = 'name') => {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ');
  return name.length >= 1 && name.length <= 80 && !/[<>\p{Cc}]/u.test(name) ? name : fail('bad-input', `Enter a ${what} of up to 80 characters.`);
};

// Easy to read aloud: no 0/O or 1/I/L.
export function shortCode(length) {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  while (code.length < length) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b < 248) code += letters[b % 31];
  }
  return code.match(/.{1,4}/g).join('-');
}
export const cleanCode = (value) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
