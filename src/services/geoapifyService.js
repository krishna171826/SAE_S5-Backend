// Service Geoapify : géocodage + recherche de lieux (remplace Nominatim et Overpass).
// La clé API est lue dans le fichier .env (GEOAPIFY_API_KEY), jamais écrite dans le code.

import { CATEGORY_VALUES } from "./categoryMappingService.js";

// Nos catégories -> catégories Geoapify (doc : apidocs.geoapify.com/docs/places)
const GEOAPIFY_CATEGORIES = {
  Culture: ["entertainment.museum", "entertainment.culture", "entertainment.cinema"],
  Nature: ["leisure.park", "natural.forest", "beach"],
  Loisirs: [
    "entertainment.zoo", "entertainment.aquarium", "entertainment.theme_park",
    "entertainment.escape_game", "entertainment.bowling_alley",
    "adult.nightclub", "tourism.attraction"
  ],
  Sport: ["sport"],
  Restauration: [
    "catering.restaurant", "catering.cafe", "catering.bar",
    "catering.pub", "catering.fast_food", "catering.ice_cream"
  ]
};

// Crée une erreur avec un code HTTP (le contrôleur le renvoie au client)
function creerErreur(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

// Appelle Geoapify et renvoie le JSON, ou lance une erreur claire
async function appelerGeoapify(url) {
  if (!process.env.GEOAPIFY_API_KEY) {
    throw creerErreur("Clé API Geoapify manquante (GEOAPIFY_API_KEY).", 500);
  }

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  } catch (error) {
    throw creerErreur("Geoapify ne répond pas.", 502);
  }

  if (!response.ok) {
    throw creerErreur(`Erreur Geoapify : ${response.status}`, 502);
  }
  return response.json();
}

// Adresse -> coordonnées GPS
export async function geocodeAddressGeoapify(address) {
  if (typeof address !== "string" || !address.trim()) {
    throw creerErreur("Veuillez saisir une adresse.", 400);
  }

  const url =
    `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(address.trim())}` +
    `&limit=1&format=json&apiKey=${process.env.GEOAPIFY_API_KEY}`;

  const data = await appelerGeoapify(url);

  // Aucun résultat : adresse introuvable
  const resultat = data.results?.[0];
  if (!resultat) {
    throw creerErreur("Adresse introuvable. Veuillez vérifier votre saisie.", 404);
  }

  return { latitude: Number(resultat.lat), longitude: Number(resultat.lon) };
}

// Lieux autour d'un point GPS, dans un rayon en mètres.
// Renvoie des éléments au même format qu'Overpass ({ type, id, lat, lon, tags })
// pour que saveActivitiesBatch (normalisation + upsert) fonctionne sans changement.
export async function fetchActivitiesGeoapify(latitude, longitude, radius, categories = []) {
  // Catégories demandées (toutes si aucune choisie)
  const choisies = categories.filter(c => Object.hasOwn(CATEGORY_VALUES, c));
  const aChercher = choisies.length > 0 ? choisies : Object.keys(CATEGORY_VALUES);
  const categoriesGeoapify = aChercher.flatMap(c => GEOAPIFY_CATEGORIES[c]);

  // Attention : Geoapify veut l'ordre longitude,latitude
  const url =
    `https://api.geoapify.com/v2/places?categories=${categoriesGeoapify.join(",")}` +
    `&filter=circle:${longitude},${latitude},${radius}` +
    `&limit=200&apiKey=${process.env.GEOAPIFY_API_KEY}`;

  const data = await appelerGeoapify(url);

  if (!Array.isArray(data.features)) {
    throw creerErreur("Réponse Geoapify invalide.", 502);
  }

  const elements = [];
  for (const feature of data.features) {
    const raw = feature.properties?.datasource?.raw;
    const typesOsm = { n: "node", w: "way", r: "relation" };
    const type = typesOsm[raw?.osm_type];

    // Sans identifiant OSM on ne peut pas enregistrer le lieu en base : on l'ignore
    if (!raw?.osm_id || !type) continue;

    elements.push({
      type,
      id: Number(raw.osm_id),
      lat: feature.properties.lat,
      lon: feature.properties.lon,
      // "raw" contient les tags OSM (amenity, tourism, name...), comme Overpass
      tags: raw
    });
  }

  console.log(`Geoapify : ${elements.length} lieux récupérés`);
  return elements;
}
