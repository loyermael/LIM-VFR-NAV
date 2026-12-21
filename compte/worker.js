/** Point d'entrée Cloudflare : ce fichier ne doit exporter que le Worker (les constantes de serveur.js y seraient refusées). */
import { createServeur } from "./serveur.js";

const serveur = createServeur();
export default { fetch: (req, env) => serveur(req, env) };
