import { setupTestDatabase } from "./db.js";

export default async function setup() {
  await setupTestDatabase();
}
