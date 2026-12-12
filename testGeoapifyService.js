import { fetchActivitiesGeoapify } from "./src/services/geoapifyService.js";

// Depuis SAE_S5-Backend : npx dotenv -- node testGeoapifyService.js
const search = {
  latitude: 48.8566,
  longitude: 2.3522,
  radius: 5000,
  categories: ["Culture"]
};

try {
  const activities = await fetchActivitiesGeoapify(
    search.latitude,
    search.longitude,
    search.radius,
    search.categories
  );

  console.log(`Total retourné par le service : ${activities.length}`);
  console.table(activities.slice(0, 10).map(activity => ({
    type: activity.type,
    id: activity.id,
    name: activity.tags.name || activity.tags["name:fr"] || "(sans nom)",
    lat: activity.lat,
    lon: activity.lon
  })));
} catch (error) {
  console.error("Échec du test manuel Geoapify :", error.message);
  process.exitCode = 1;
}