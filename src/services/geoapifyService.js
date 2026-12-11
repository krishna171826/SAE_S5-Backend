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