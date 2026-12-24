import { ThemeProvider } from './components/ThemeSwitch.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RulesPage } from './components/Rules/RulesPage.js';
import App from './App.js';
import './index.css';
import './large.css';
import './daylight.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>{location.pathname === '/rules.html' ? <RulesPage /> : <App largeHand />}</ThemeProvider>
  </StrictMode>
);
