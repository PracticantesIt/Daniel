import { createRoot } from 'react-dom/client';
import { lazy, Suspense, useEffect, useState } from 'react';
import { App } from './App';
import { LabelView } from './modules/equipment/LabelView';
import { labelQrPrefix } from './shared/labelQr';
import { custodyConfirmationPrefix, returnConfirmationPrefix } from './shared/custodyConfirmation';
import './tokens.css';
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
import './modules/assets/custody-confirmations.css';
import './link-buttons.css';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró el contenedor de la aplicación.');
const ConfirmCustodyPage = lazy(() => import('./modules/assets/ConfirmCustodyPage').then(
  ({ ConfirmCustodyPage }) => ({default:ConfirmCustodyPage}),
));

function Application() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const changed = () => setHash(window.location.hash);
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  if (hash.startsWith(custodyConfirmationPrefix) || hash.startsWith(returnConfirmationPrefix)) {
    return <Suspense fallback={<p className="inline-note" role="status">Abriendo el documento…</p>}>
      <ConfirmCustodyPage key={hash} hash={hash} />
    </Suspense>;
  }
  return hash.startsWith(labelQrPrefix) ? <LabelView hash={hash} /> : <App />;
}

createRoot(root).render(<Application />);
