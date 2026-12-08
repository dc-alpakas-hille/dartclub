import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import { start } from './ui/app';

// Neue Versionen werden automatisch geladen, sobald sie verfügbar sind
registerSW({ immediate: true });
void start();
