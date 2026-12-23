import {createRoot} from 'react-dom/client';
import {ensureMapLibreWorker} from './lib/maplibreWorker';
import App from './App.tsx';
import './index.css';

ensureMapLibreWorker();

createRoot(document.getElementById('root')!).render(<App />);
