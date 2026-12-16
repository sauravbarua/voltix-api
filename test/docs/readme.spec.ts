import { readFileSync } from 'node:fs';
import { envSchema } from '../../src/config/env.schema';

const COMPOSE_ONLY = ['POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB'];

const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
  scripts: Record<string, string>;
};

const READMES = [
  { file: 'README.md', envHeading: "## Variables d'environnement" },
  { file: 'README.en.md', envHeading: '## Environment variables' },
];

/** The first backticked name of each table row in the section that starts at the heading. */
function firstColumnNames(readme: string, heading: string, pattern: RegExp): string[] {
  const start = readme.indexOf(heading);
  if (start === -1) throw new Error(`README has no "${heading}" section`);
  const rest = readme.slice(start + heading.length);
  const next = rest.search(/^## /m);
  const section = next === -1 ? rest : rest.slice(0, next);
  return [...section.matchAll(/^\| `([^`]+)` +\|/gm)]
    .map((match) => match[1])
    .filter((name) => pattern.test(name));
}

describe.each(READMES)('$file', ({ file, envHeading }) => {
  const readme = readFileSync(file, 'utf8');

  it('lists every environment variable of the schema, and the compose-only ones, once', () => {
    const documented = firstColumnNames(readme, envHeading, /^[A-Z][A-Z0-9_]+$/);
    const expected = [...Object.keys(envSchema.shape), ...COMPOSE_ONLY];
    expect([...documented].sort()).toEqual([...expected].sort());
  });

  it('documents every script of package.json, and no other', () => {
    const documented = firstColumnNames(readme, '## Scripts', /^[a-z][a-z0-9:-]*$/);
    expect([...documented].sort()).toEqual(Object.keys(packageJson.scripts).sort());
  });

  it('marks every script that resets data as destructive', () => {
    for (const name of Object.keys(packageJson.scripts).filter((script) =>
      script.includes('reset'),
    )) {
      const row = readme.split('\n').find((line) => line.startsWith(`| \`${name}\` `));
      expect(row, name).toMatch(/destructi/i);
    }
  });
});
