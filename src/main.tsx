import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyChromeVars } from './theme/palettes';
import { applyMotionVars } from './chart/motion';
import { ThemeGallery } from './ui/ThemeGallery';
import './index.css';

// Fixed neutral chrome before the first render; the palette only themes the chart.
applyChromeVars(document.documentElement);
applyMotionVars(document.documentElement);

// ?gallery=1 renders the theme picker mockups instead of the workspace.
const gallery = new URLSearchParams(window.location.search).has('gallery');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {gallery ? <ThemeGallery /> : <App />}
  </StrictMode>,
);
