import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { useWorkspaceStore } from './store/workspaceStore';
import { applyThemeVars, paletteFor } from './theme/palettes';
import { ThemeGallery } from './ui/ThemeGallery';
import './index.css';

// Paint the palette before the first render so there is no flash of the fallback.
applyThemeVars(document.documentElement, paletteFor(useWorkspaceStore.getState().themeId));

// ?gallery=1 renders the theme picker mockups instead of the workspace.
const gallery = new URLSearchParams(window.location.search).has('gallery');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {gallery ? <ThemeGallery /> : <App />}
  </StrictMode>,
);
