import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  // On Vercel the API address must be set in the project's environment
  // settings; otherwise the deployed site would call http://localhost:5000.
  // Local `npm run dev` / `npm run build` keep the localhost fallback.
  if (command === 'build' && process.env.VERCEL) {
    const { VITE_API_BASE_URL } = loadEnv(mode, process.cwd(), 'VITE_');
    if (!/^https:\/\/[^/]+\/api$/.test(VITE_API_BASE_URL || '')) {
      throw new Error('VITE_API_BASE_URL must be set to https://<backend-host>/api in the Vercel project settings.');
    }
  }
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true, // must match CLIENT_URL allowed by the backend's CORS
    },
  };
});
