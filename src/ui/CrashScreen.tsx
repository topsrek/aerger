// Fängt Fehler beim Zeichnen ab: statt einer leeren Seite gibt es einen Weg zurück ins Spiel.
import { Component, type ComponentChildren } from 'preact';
import { Button } from './bwcc';
import { setGameAside } from './storage';

export class CrashScreen extends Component<{ children: ComponentChildren }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error(error); }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div class="crash" role="alert">
        <p>Es ist ein Fehler aufgetreten. Die Partie ist gesichert.</p>
        <Button kind="ok" label="Weiterspielen" isDefault autoFocus onClick={() => location.reload()} />
        <p class="dim">Kommt diese Meldung sofort wieder, startet dieser Knopf ohne die Partie. Sie wird dabei nicht gelöscht, sondern im Browser-Speicher beiseitegelegt.</p>
        <Button label="Ohne diese Partie starten" onClick={() => { setGameAside(); location.reload(); }} />
      </div>
    );
  }
}
