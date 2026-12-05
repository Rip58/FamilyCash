// Reserva compartida por las hojas automáticas (solo cliente).
let owner: string | null = null;
export function claimAutoSheet(name: string): boolean {
  if (owner && owner !== name) return false;
  owner = name;
  return true;
}
export function releaseAutoSheet(name: string): void {
  if (owner === name) owner = null;
}
