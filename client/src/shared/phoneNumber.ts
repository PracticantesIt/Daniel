export function displayPhoneNumber(value: string): string {
  return value.replace(/^\+52([1-9][0-9]{9})$/, '$1');
}
