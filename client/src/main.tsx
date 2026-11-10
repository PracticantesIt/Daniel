import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import './workspace.css';
import './experience.css';
import './control-panel.css';
import './clippy.css';
import './catalog-choice.css';
import './snake-game.css';
import './arcade-games.css';
import './pacman-game.css';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró el contenedor de la aplicación.');
createRoot(root).render(<App />);
