import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Chaque fichier de tests démarre son propre PostgreSQL en mémoire (PGlite) :
    // sur une machine chargée ou un runner de CI, cela dépasse les 10 s par défaut.
    exclude: [...configDefaults.exclude, 'dist/**'],
    hookTimeout: 60_000,
    testTimeout: 30_000,
    // En CI, un fichier à la fois : chaque PostgreSQL en mémoire prend environ 1,2 Go,
    // et plusieurs ensemble dépassent la mémoire des runners.
    fileParallelism: !process.env.CI,
    // Rapport JUnit pour GitLab (onglet « Tests » de la merge request), en plus de l'affichage habituel.
    reporters: process.env.CI ? ['default', 'junit'] : ['default'],
    outputFile: { junit: 'rapports/junit.xml' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'cobertura', 'html'],
      reportsDirectory: 'coverage',
      // Seuil du DAT (section 8), encore « à confirmer » : la CI échoue en dessous.
      thresholds: { lines: 70 },
    },
  },
});
