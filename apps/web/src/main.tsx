import { ThemeProvider } from './components/ThemeSwitch.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RulesPage } from './components/Rules/RulesPage.js';
import App from './App.js';
import './index.css';
import './large.css';
import './daylight.css';
import './series.css';
import './components/Lobby/layout.css';
import './landscape.css';
import './components/Table/tableFocus.css';
import './components/Table/surface.css';
import './components/Lobby/club.css';
import './qilu-style.css';
import './experimental/experimental.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>{location.pathname === '/rules.html' ? <RulesPage /> : <App largeHand />}</ThemeProvider>
  </StrictMode>
);
