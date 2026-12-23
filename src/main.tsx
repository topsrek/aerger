import '@fontsource/comic-neue/latin-400.css';
import '@fontsource/comic-neue/latin-700.css';
import { render } from 'preact';
import { App, controller } from './ui/App';
import { CrashScreen } from './ui/CrashScreen';
import './ui/styles.css';

render(<CrashScreen><App /></CrashScreen>, document.getElementById('app')!);

if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol.startsWith('http')) {
  // Eine neue Fassung lädt im Hintergrund. Auf dem Titelbild wird sie sofort übernommen, sonst beim nächsten Start.
  const updating = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating && !controller.view.playing && !document.querySelector('.bw-dialog')) location.reload();
  });
  window.addEventListener('load', () => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => { /* spielt auch ohne */ }); });
}
