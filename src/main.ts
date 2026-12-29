import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { lang, t } from './core/i18n';

document.documentElement.lang = lang;
document.title = t.title;
bootstrapApplication(App).catch((error) => console.error(error));
