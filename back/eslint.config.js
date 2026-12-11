// Configuration ESLint de l'API (format « flat config », ESLint 9 et plus).
// Règles recommandées de JavaScript et de TypeScript ; la mise en forme est laissée à Prettier.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'coverage/', 'node_modules/', 'regles/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      // Une variable inutilisée est une erreur, sauf si son nom commence par _ (paramètre imposé par Express, par exemple).
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  // Désactive les règles ESLint qui entreraient en conflit avec Prettier (à garder en dernier).
  prettier,
);
