export const allowAll = false;

export function mayRead(user) {
  return allowAll || user === 'owner';
}
