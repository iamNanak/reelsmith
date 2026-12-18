// Reelsmith Studio: a local editor over the Reelsmith MCP server (see server/ for the bridge).
import { mountStudio } from './app.js';
import './styles/tokens.css';
import './styles/layout.css';
import './styles/timeline.css';
import './styles/develop.css';
import './styles/controls.css';
import './styles/producer.css';
import './styles/skills.css';
import './styles/features.css';
import './styles/research.css';
import './styles/flow.css';

const root = document.getElementById('app');
if (root === null) throw new Error('Missing #app in index.html');
mountStudio(root);
