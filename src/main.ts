import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { lang } from './core/i18n';

document.documentElement.lang = lang;
bootstrapApplication(App).catch((error) => console.error(error));
