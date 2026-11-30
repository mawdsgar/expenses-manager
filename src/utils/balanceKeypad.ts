export function applyBalanceKey(value: string, key: string): string {
  if (key === 'clear') return '';
  if (key === 'backspace') return value.slice(0, -1);
  if (key === 'sign') return value.startsWith('-') ? value.slice(1) : `-${value || '0'}`;
  if (key === '.') return value.includes('.') ? value : `${value === '' || value === '-' ? `${value}0` : value}.`;
  if (!/^\d$/.test(key)) return value;
  const next = value === '0' ? key : value === '-0' ? `-${key}` : value + key;
  return /^-?\d{0,10}(?:\.\d{0,2})?$/.test(next) ? next : value;
}
