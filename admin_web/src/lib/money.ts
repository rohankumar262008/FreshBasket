export function formatPaise(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.trunc(paise) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}\u20B9${rupees.toLocaleString('en-IN')}.${rem.toString().padStart(2, '0')}`;
}

export function rupeesToPaise(rupeesInput: string | number): number {
  const parsed = typeof rupeesInput === 'number' ? rupeesInput : Number.parseFloat(rupeesInput);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error('Amount must be a valid non-negative number');
  }
  return Math.round(parsed * 100);
}

export function paiseToRupeesInput(paise: number): string {
  return (paise / 100).toFixed(2);
}
