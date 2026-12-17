import mongoose from "mongoose";
import { getModel } from "./models.ts";
import { tables } from "./schema.ts";
export { db } from "./query.ts";

let connectionPromise: Promise<typeof mongoose> | null = null;

export async function connectDatabase(): Promise<void> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error("MONGODB_URI must be set before the server can start.");
  }
  if (mongoose.connection.readyState === 1) return;
  if (!connectionPromise) {
    connectionPromise = mongoose
      .connect(uri, { serverSelectionTimeoutMS: 10000 })
      .finally(() => {
        connectionPromise = null;
      });
  }
  await connectionPromise;
  await Promise.all(tables.map((table) => getModel(table).init()));
  console.log(`Connected to MongoDB database "${mongoose.connection.name}".`);
}
