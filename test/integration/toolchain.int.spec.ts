import { readFileSync } from 'node:fs';

interface PackageJson {
  engines: { node: string; pnpm: string };
  packageManager: string;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as PackageJson;

describe('toolchain pins', () => {
  it('uses exact dependency versions only', () => {
    const loose = Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
      ([, version]) => !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version),
    );

    expect(loose).toEqual([]);
  });

  it('keeps Node and pnpm versions consistent', () => {
    expect(readFileSync('.nvmrc', 'utf8').trim()).toBe(pkg.engines.node);
    expect(pkg.packageManager).toBe(`pnpm@${pkg.engines.pnpm}`);
    expect(readFileSync('Dockerfile', 'utf8')).toContain(`node:${pkg.engines.node}-`);
    expect(process.versions.node).toBe(pkg.engines.node);
  });
});
