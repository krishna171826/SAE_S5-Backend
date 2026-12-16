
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

// On met une erreur avec un code HTTP (le contrôleur l'envoie au front)
function creerErreur(message, statusCode) {
  const erreur = new Error(message);
  erreur.statusCode = statusCode;
  return erreur;
}

// Envoie la requête à Geoapify et renvoie le JSON ou lance meme une erreur.
async function appelerGeoapify(url) {
  if (!process.env.GEOAPIFY_API_KEY) {
    throw creerErreur("Clé API Geoapify manquante.", 500);
  }

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  } catch {
    throw creerErreur("Le service Geoapify ne répond pas.", 502);
  }

  if (!response.ok) {
    throw creerErreur(`Erreur Geoapify (${response.status}).`, 502);
  }

  return response.json();
}

// Adresse -> coordonnées GPS
export async function geocodeAddressGeoapify(address) {
  if (typeof address !== "string" || address.trim().length === 0) {
    throw creerErreur("Veuillez saisir une adresse.", 400);
  }

  const adresse = address.trim();
  const url =
    `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(adresse)}` +
    `&limit=1&format=json&apiKey=${process.env.GEOAPIFY_API_KEY}`;

  const data = await appelerGeoapify(url);

  // Aucun résultat donc adresse introuvable
  const resultat = data.results?.[0];
  if (!resultat) {
    throw creerErreur("Adresse introuvable. Veuillez vérifier votre saisie.", 404);
  }

  // Si la rue n'est pas trouvée, Geoapify peut renvoyer seulement la ville : on refuse ce résultat
  const typesVille = ["city", "postcode", "county", "state", "country"];
  const adresseAvecRue = adresse.split(/\s+/).length >= 3 || /\d/.test(adresse);
  const confianceFaible = typeof resultat.rank?.confidence === "number" && resultat.rank.confidence < 0.5;

  if ((adresseAvecRue && typesVille.includes(resultat.result_type)) || confianceFaible) {
    throw creerErreur("Adresse introuvable. Veuillez vérifier votre saisie.", 404);
  }

  return {
    latitude: Number(resultat.lat),
    longitude: Number(resultat.lon)
  };
}

// Lieux autour d'un point GPS, dans un rayon en mètres.
// Renvoie des lieux au même format qu'Overpass ({ type, id, lat, lon, tags })
// pour que l'enregistrement en base (saveActivitiesBatch) fonctionne sans changement.
export async function fetchActivitiesGeoapify(latitude, longitude, radius, categories = []) {
  // On doit Garder les catégories demandées qui existent
  const choisies = categories.filter(c => Object.hasOwn(GEOAPIFY_CATEGORIES, c));
  const aChercher = choisies.length > 0 ? choisies : Object.keys(GEOAPIFY_CATEGORIES);

  // On traduit nos catégories en catégories Geoapify
  const categoriesGeoapify = aChercher.flatMap(c => GEOAPIFY_CATEGORIES[c]);

  // On construire l'URL 
  const url =
    `https://api.geoapify.com/v2/places?categories=${categoriesGeoapify.join(",")}` +
    `&filter=circle:${longitude},${latitude},${radius}` +
    `&bias=proximity:${longitude},${latitude}` +
    `&limit=200&apiKey=${process.env.GEOAPIFY_API_KEY}`;

  const data = await appelerGeoapify(url);

  if (!Array.isArray(data.features)) {
    throw creerErreur("Réponse Geoapify invalide.", 502);
  }

  // 4. Remettre chaque lieu au format Overpass
  const typesOsm = { n: "node", w: "way", r: "relation" };
  const lieux = [];

  for (const feature of data.features) {
    // "raw" contient l'identifiant OSM et les tags OSM (name, tourism, fee...)
    const raw = feature.properties?.datasource?.raw;
    const type = typesOsm[raw?.osm_type];

    // Sans identifiant OSM on ne peut pas enregistrer le lieu en base : on l'ignore
    if (!raw?.osm_id || !type) continue;

    lieux.push({
      type,
      id: Number(raw.osm_id),
      lat: feature.properties.lat,
      lon: feature.properties.lon,
      tags: raw
    });
  }

  console.log(`Geoapify : ${lieux.length} lieux conservés sur ${data.features.length} reçus`);
  return lieux;
}