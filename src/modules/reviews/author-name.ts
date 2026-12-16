/** "Camille M.": the first name and the initial of the last name, never the full name. */
export function authorName(firstName: string, lastName: string): string {
  const first = firstName.trim();
  const [initial] = [...lastName.trim()];
  return initial ? `${first} ${initial.toLocaleUpperCase('fr-FR')}.` : first;
}
