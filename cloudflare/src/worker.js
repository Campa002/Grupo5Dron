// Worker de Cloudflare "grupo5": la lógica está en logica.js (ahí se explica qué atiende).
import { atender } from './logica.js';

export default { fetch: atender };
