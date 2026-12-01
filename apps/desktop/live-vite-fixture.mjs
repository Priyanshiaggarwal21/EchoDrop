import {createServer} from 'vite';

// Bind atomically and retry only port collisions, using supported dev ports.
export async function startFixture(options) {
  for (const port of [5174, 4173, 3001, 5173, 3000, 8000, 8080]) {
    const vite = await createServer({...options, server: {...options.server, host: '127.0.0.1', port, strictPort: true}});
    try {
      await vite.listen();
      return {vite, url: '127.0.0.1:' + port};
    } catch (error) {
      await vite.close();
      if (error.message !== 'Port ' + port + ' is already in use') throw error;
    }
  }
  throw Error('No supported loopback port available for the live preview fixture.');
}
