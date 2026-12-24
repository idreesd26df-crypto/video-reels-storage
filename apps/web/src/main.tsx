import { createRoot } from 'react-dom/client';
import '@vl/core/styles/design.css';
import './style.css';
import { App } from './App';
import { applyTheme } from './lib/theme';
applyTheme();
createRoot(document.getElementById('root')!).render(<App />);
