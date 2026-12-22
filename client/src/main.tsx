import { createRoot } from 'react-dom/client';
import { lazy, Suspense, useEffect, useState } from 'react';
import { App } from './App';
import { LabelView } from './modules/equipment/LabelView';
import { labelQrPrefix } from './shared/labelQr';
import { custodyConfirmationPrefix, returnConfirmationPrefix } from './shared/custodyConfirmation';
import { inventoryBase } from './shared/inventoryDatabase';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './clippy.css';
import './catalog-choice.css';
import './shared/arcade/snake-game.css';
import './shared/arcade/arcade-games.css';
import './shared/arcade/pacman-game.css';
import './styles/theme.css';
import './modules/assets/trace-filters.css';
import './modules/assets/custody-confirmations.css';
import './styles/rediseno.css';
import './styles/sistema.css';
import './styles/espacio.css';
import './styles/inicio.css';

// El color de la base activa (ámbar o verde) se aplica desde el elemento raíz.
document.documentElement.dataset.base = inventoryBase;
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
