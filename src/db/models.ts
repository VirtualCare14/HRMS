import mongoose, { Schema, type Model } from "mongoose";
import {
  attendanceCameras,
  attendanceFaceLogs,
  employeeFaceProfiles,
  employees,
  faceProfiles,
  tables,
  tenants,
  userSessions,
  users,
  type TableDescriptor,
} from "./schema.ts";

const modelNameByCollection = new Map<TableDescriptor["collection"], string>();
const modelByCollection = new Map<TableDescriptor["collection"], Model<any>>();

for (const table of tables) {
  const modelName = `Hrms_${table.collection}`;
  const definition = Object.fromEntries(
    table.fields.map((field) => {
      if (field === "id") return [field, { type: Number, required: true }];
      if (field === "createdAt") return [field, { type: Date, default: Date.now }];
      if (field in table.defaults) {
        const defaultValue = table.defaults[field];
        return [
          field,
          {
            type: Schema.Types.Mixed,
            default: Array.isArray(defaultValue) ? () => [...defaultValue] : defaultValue,
          },
        ];
      }
      return [field, Schema.Types.Mixed];
    })
  );
  const collectionSchema = new Schema(definition, { strict: false, versionKey: false });
  collectionSchema.index({ id: 1 }, { unique: true });

  if (table === tenants) {
    collectionSchema.index({ workspaceCode: 1 }, { unique: true });
    collectionSchema.index({ subdomain: 1 }, { unique: true });
  }
  if (table === users) {
    collectionSchema.index({ uid: 1 }, { unique: true });
    collectionSchema.index({ tenantId: 1, email: 1 }, { unique: true });
  }
  if (table === employees) {
    collectionSchema.index({ tenantId: 1, employeeCode: 1 }, { unique: true });
  }
  if (table === userSessions) {
    collectionSchema.index({ tokenId: 1 }, { unique: true });
  }
  if (table === employeeFaceProfiles) {
    collectionSchema.index({ employeeId: 1 }, { unique: true });
  }
  if (table === faceProfiles) {
    collectionSchema.index(
      { tenantId: 1, employeeId: 1 },
      { unique: true, partialFilterExpression: { status: "active" } }
    );
  }
  if (table === attendanceCameras) {
    collectionSchema.index({ tenantId: 1, isActive: 1 });
  }
  if (table === attendanceFaceLogs) {
    collectionSchema.index({ tenantId: 1, createdAt: 1 });
    collectionSchema.index({ tenantId: 1, employeeId: 1, createdAt: 1 });
  }

  const model =
    (mongoose.models[modelName] as Model<any> | undefined) ??
    mongoose.model(modelName, collectionSchema, table.collection);
  modelNameByCollection.set(table.collection, modelName);
  modelByCollection.set(table.collection, model);
}

const counterSchema = new Schema(
  { _id: { type: String }, value: { type: Number, required: true, default: 0 } },
  { versionKey: false, collection: "_hrms_sequences" }
);

export const SequenceCounter =
  (mongoose.models.HrmsSequenceCounter as Model<any> | undefined) ??
  mongoose.model("HrmsSequenceCounter", counterSchema);

export function getModel(table: TableDescriptor): Model<any> {
  const model = modelByCollection.get(table.collection);
  if (!model) {
    throw new Error(`No MongoDB model registered for collection "${table.collection}".`);
  }
  return model;
}

export function getModelName(table: TableDescriptor): string {
  const modelName = modelNameByCollection.get(table.collection);
  if (!modelName) {
    throw new Error(`No MongoDB model registered for collection "${table.collection}".`);
  }
  return modelName;
}
