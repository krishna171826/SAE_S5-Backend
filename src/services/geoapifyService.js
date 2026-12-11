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

export async function fetchActivitiesGeoapify(latitude, longitude, radius, categories = []) {
  const selectedCategories =
    Array.isArray(categories) && categories.length > 0
      ? categories.filter(category => Object.hasOwn(GEOAPIFY_CATEGORIES, category))
      : Object.keys(GEOAPIFY_CATEGORIES);
  const categoriesToSearch = selectedCategories.length > 0
    ? selectedCategories
    : Object.keys(GEOAPIFY_CATEGORIES);
  const apiKey = process.env.GEOAPIFY_API_KEY;

  if (!apiKey) {
    throw new Error("Clé API Geoapify manquante.");
  }

  const params = new URLSearchParams({
    categories: [...new Set(categoriesToSearch.flatMap(category => GEOAPIFY_CATEGORIES[category]))].join(","),
    filter: `circle:${longitude},${latitude},${radius}`,
    bias: `proximity:${longitude},${latitude}`,
    limit: "500",
    apiKey
  });
  const url = `https://api.geoapify.com/v2/places?${params.toString()}`;

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  } catch {
    throw new Error("Le service Geoapify ne répond pas.");
  }

  if (!response.ok) {
    throw new Error(`Erreur Geoapify (${response.status}).`);
  }

  const data = await response.json();
  if (!Array.isArray(data.features)) {
    throw new Error("Réponse Geoapify invalide.");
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
    const error = new Error("Veuillez saisir une adresse.");
    error.statusCode = 400;
    throw error;
  }

  const trimmedAddress = address.trim();
  const apiKey = process.env.GEOAPIFY_API_KEY;
  if (!apiKey) {
    const error = new Error("Clé API Geoapify manquante.");
    error.statusCode = 500;
    throw error;
  }

  const params = new URLSearchParams({
    text: trimmedAddress,
    limit: "1",
    format: "json",
    apiKey
  });

  const url = `https://api.geoapify.com/v1/geocode/search?${params.toString()}`;

  let response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    const error = new Error("Le service Geoapify ne répond pas.");
    error.statusCode = 502;
    throw error;
  }

  if (!response.ok) {
    const error = new Error(`Erreur Geoapify (${response.status}).`);
    error.statusCode = 502;
    throw error;
  }

  const data = await response.json();

  if (!Array.isArray(data.results) || data.results.length === 0) {
    const error = new Error("Adresse introuvable. Veuillez vérifier votre saisie.");
    error.statusCode = 404;
    throw error;
  }

  const resultat = data.results[0];

  // Rejeter si Geoapify s'est rabattu sur la ville/code postal ou a remplacé par une autre rue (confiance faible)
  const fallbackTypes = ["city", "postcode", "county", "state", "country"];
  const hasStreetInfo = trimmedAddress.split(/\s+/).length >= 3 || /\d/.test(trimmedAddress);
  const lowConfidence = typeof resultat.rank?.confidence === "number" && resultat.rank.confidence < 0.5;

  if ((hasStreetInfo && fallbackTypes.includes(resultat.result_type)) || lowConfidence) {
    const error = new Error("Adresse introuvable. Veuillez vérifier votre saisie.");
    error.statusCode = 404;
    throw error;
  }

  return {
    latitude: Number(resultat.lat),
    longitude: Number(resultat.lon)
  };
}