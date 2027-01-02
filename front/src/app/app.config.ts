import { registerLocaleData } from '@angular/common';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import localeFr from '@angular/common/locales/fr';
import {
  ApplicationConfig,
  LOCALE_ID,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding, withRouterConfig } from '@angular/router';
import { environment } from '../environments/environment';
import { routes } from './app.routes';
import { apiInterceptor } from './core/interceptors/api.interceptor';
import { reauthentificationInterceptor } from './core/reauthentification/reauthentification.interceptor';
import { SessionService } from './core/services/session.service';
import { simulationInterceptor } from './core/simulation/simulation.interceptor';

registerLocaleData(localeFr);

// En configuration « simulation », l'intercepteur simulé répond à la place de l'API (il doit être le dernier).
const intercepteurs = environment.simulation
  ? [apiInterceptor, reauthentificationInterceptor, simulationInterceptor]
  : [apiInterceptor, reauthentificationInterceptor];

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withRouterConfig({ onSameUrlNavigation: 'reload' }),
    ),
    provideHttpClient(withInterceptors(intercepteurs)),
    { provide: LOCALE_ID, useValue: 'fr' },

    // Au démarrage : retrouver la session si le cookie est encore valable (GET /auth/moi).
    provideAppInitializer(() => inject(SessionService).restaurer()),
  ],
};
