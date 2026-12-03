import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { App } from './App';
import { LabelView } from './modules/equipment/LabelView';
import { labelQrPrefix } from './shared/labelQr';
import './styles.css';
import './workspace.css';
import './experience.css';
import './control-panel.css';
import './clippy.css';
import './catalog-choice.css';
import './snake-game.css';
import './arcade-games.css';
import './pacman-game.css';
import './theme.css';
import './glass.css';
import './modules/assets/trace-filters.css';
import './link-buttons.css';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró el contenedor de la aplicación.');

function Application() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const changed = () => setHash(window.location.hash);
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  return hash.startsWith(labelQrPrefix) ? <LabelView hash={hash} /> : <App />;
}

createRoot(root).render(<Application />);
