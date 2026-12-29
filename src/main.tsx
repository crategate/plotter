import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyChromeVars, paletteFor } from './theme/palettes';
import { useWorkspaceStore } from './store/workspaceStore';
import { ThemeGallery } from './ui/ThemeGallery';
import './index.css';

// Theme chrome before first paint; ChartCanvas keeps --pl-* tweened with canvas.
applyChromeVars(document.documentElement, paletteFor(useWorkspaceStore.getState().themeId));

// ?gallery=1 renders the theme picker mockups instead of the workspace.
const gallery = new URLSearchParams(window.location.search).has('gallery');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {gallery ? <ThemeGallery /> : <App />}
  </StrictMode>,
);
