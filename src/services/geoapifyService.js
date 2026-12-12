import { CATEGORY_VALUES } from "./categoryMappingService.js";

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

export function creerErreur(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export async function appelerGeoapify(url) {
  if (!process.env.GEOAPIFY_API_KEY) {
    throw creerErreur("Clé API Geoapify manquante", 500);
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

export async function fetchActivitiesGeoapify(latitude, longitude, radius, categories = []) {
  const selectedCategories =
    Array.isArray(categories) && categories.length > 0
      ? categories.filter(category => Object.hasOwn(GEOAPIFY_CATEGORIES, category))
      : Object.keys(GEOAPIFY_CATEGORIES);
  const categoriesToSearch = selectedCategories.length > 0
    ? selectedCategories
    : Object.keys(GEOAPIFY_CATEGORIES);

  const params = new URLSearchParams({
    categories: [...new Set(categoriesToSearch.flatMap(category => GEOAPIFY_CATEGORIES[category]))].join(","),
    filter: `circle:${longitude},${latitude},${radius}`,
    bias: `proximity:${longitude},${latitude}`,
    limit: "500",
    apiKey: process.env.GEOAPIFY_API_KEY || ""
  });
  const url = `https://api.geoapify.com/v2/places?${params.toString()}`;

  const data = await appelerGeoapify(url);

  if (!Array.isArray(data.features)) {
    throw creerErreur("Réponse Geoapify invalide.", 502);
  }

  const typeMap = { n: "node", w: "way", r: "relation" };
  const activities = [];

  for (const feature of data.features) {
    const raw = feature?.properties?.datasource?.raw;
    const type = typeMap[raw?.osm_type] || raw?.osm_type;

    if (!raw?.osm_id || !["node", "way", "relation"].includes(type)) {
      continue;
    }

    activities.push({
      type,
      id: Number(raw.osm_id),
      lat: feature.properties.lat,
      lon: feature.properties.lon,
      tags: raw
    });
  }

  console.log(`Geoapify : ${data.features.length} lieux reçus, ${activities.length} conservés`);
  return activities;
}

export async function geocodeAddressGeoapify(address) {
  if (typeof address !== "string" || address.trim().length === 0) {
    throw creerErreur("Veuillez saisir une adresse.", 400);
  }

  const trimmedAddress = address.trim();
  const params = new URLSearchParams({
    text: trimmedAddress,
    limit: "1",
    format: "json",
    apiKey: process.env.GEOAPIFY_API_KEY || ""
  });
  const url = `https://api.geoapify.com/v1/geocode/search?${params.toString()}`;

  const data = await appelerGeoapify(url);

  if (!Array.isArray(data.results) || data.results.length === 0) {
    throw creerErreur("Adresse introuvable. Veuillez vérifier votre saisie.", 404);
  }

  const resultat = data.results[0];

  // Rejeter si Geoapify s'est rabattu sur la ville/code postal ou a remplacé par une autre rue (confiance faible)
  const fallbackTypes = ["city", "postcode", "county", "state", "country"];
  const hasStreetInfo = trimmedAddress.split(/\s+/).length >= 3 || /\d/.test(trimmedAddress);
  const lowConfidence = typeof resultat.rank?.confidence === "number" && resultat.rank.confidence < 0.5;

  if ((hasStreetInfo && fallbackTypes.includes(resultat.result_type)) || lowConfidence) {
    throw creerErreur("Adresse introuvable. Veuillez vérifier votre saisie.", 404);
  }

  return {
    latitude: Number(resultat.lat),
    longitude: Number(resultat.lon)
  };
}