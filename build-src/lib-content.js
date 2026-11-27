// Page-side library (loaded only when copying): muxing helpers. Heavy conversion runs in proc.js, off the page.
import { combine, duration } from './core.js';
globalThis.__vcpCombine = combine;
globalThis.__vcpDuration = duration;
