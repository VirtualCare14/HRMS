import { getModel, SequenceCounter } from "./models.ts";
import type { ColumnDescriptor, Row, TableDescriptor } from "./schema.ts";

type Predicate =
  | { kind: "compare"; operator: "eq" | "gte" | "lte"; column: ColumnDescriptor; value: unknown }
  | { kind: "null"; column: ColumnDescriptor }
  | { kind: "in"; column: ColumnDescriptor; values: readonly unknown[] }
  | { kind: "ilike"; column: ColumnDescriptor; value: string }
  | { kind: "and"; predicates: Predicate[] }
  | { kind: "or"; predicates: Predicate[] };
type SortSpec = { column: ColumnDescriptor; direction: 1 | -1 };
type OrderInput = SortSpec | ColumnDescriptor;
type CountExpression = { kind: "count" };
type Projection = Record<string, ColumnDescriptor | CountExpression>;

const isColumn = (value: unknown): value is ColumnDescriptor =>
  Boolean(value && typeof value === "object" && "collection" in value && "field" in value);

function isCount(value: unknown): value is CountExpression {
  return Boolean(value && typeof value === "object" && "kind" in value && value.kind === "count");
}

function toMongoFilter(predicate?: Predicate): Record<string, unknown> {
  if (!predicate) return {};
  if (predicate.kind === "and" || predicate.kind === "or") {
    const children = predicate.predicates.map(toMongoFilter);
    return predicate.kind === "and" ? { $and: children } : { $or: children };
  }
  const field = predicate.column.field;
  if (predicate.kind === "null") return { [field]: null };
  if (predicate.kind === "in") return { [field]: { $in: [...predicate.values] } };
  if (predicate.kind === "ilike") {
    const expression = predicate.value
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/%/g, ".*")
      .replace(/_/g, ".");
    return { [field]: { $regex: expression, $options: "i" } };
  }
  const operator = predicate.operator === "eq" ? "$eq" : predicate.operator === "gte" ? "$gte" : "$lte";
  return { [field]: { [operator]: predicate.value } };
}

function combine(kind: "and" | "or", predicates: Array<Predicate | undefined>): Predicate {
  return { kind, predicates: predicates.filter((item): item is Predicate => Boolean(item)) };
}

function toPlain(value: any): Row {
  if (!value) return value;
  const plain = typeof value.toObject === "function" ? value.toObject() : value;
  const { _id, __v, ...row } = plain;
  return row as Row;
}

function project(row: Row, projection?: Projection): Row {
  if (!projection) return row;
  const result: Record<string, unknown> = {};
  for (const [key, expression] of Object.entries(projection)) {
    if (isColumn(expression)) result[key] = row[expression.field];
  }
  return result as Row;
}

async function nextId(table: TableDescriptor): Promise<number> {
  const counters: any = SequenceCounter;
  let counter = await counters.findById(table.collection).lean();
  if (!counter) {
    const model = getModel(table);
    const last = await model.findOne().sort({ id: -1 }).select({ id: 1 }).lean();
    try {
      await SequenceCounter.create({
        _id: table.collection,
        value: Number(last?.id ?? 0),
      });
    } catch (error: any) {
      if (error?.code !== 11000) throw error;
    }
  }
  counter = await counters.findByIdAndUpdate(
    table.collection,
    { $inc: { value: 1 } },
    { returnDocument: "after", upsert: true }
  ).lean();
  if (!counter || !Number.isSafeInteger(counter.value)) {
    throw new Error(`Failed to allocate an ID for MongoDB collection "${table.collection}".`);
  }
  return counter.value;
}

function withDefaults(table: TableDescriptor, value: Record<string, unknown>) {
  const result: Record<string, unknown> = {
    ...table.defaults,
    ...value,
  };
  if (result.id == null) {
    throw new Error("MongoDB documents require an allocated numeric id.");
  }
  if (result.createdAt == null && table.fields.includes("createdAt")) {
    result.createdAt = new Date();
  }
  return result;
}

class SelectBuilder implements PromiseLike<Row[]> {
  private table?: TableDescriptor;
  private predicate?: Predicate;
  private sort: SortSpec[] = [];
  private take?: number;
  private skip = 0;

  constructor(private readonly projection?: Projection) {}

  from(table: TableDescriptor) {
    this.table = table;
    return this;
  }

  where(predicate?: Predicate) {
    this.predicate = predicate;
    return this;
  }

  orderBy(...sort: OrderInput[]) {
    this.sort = sort.map((item) =>
      "direction" in item ? item : { column: item, direction: 1 }
    );
    return this;
  }

  limit(take: number) {
    this.take = take;
    return this;
  }

  offset(skip: number) {
    this.skip = skip;
    return this;
  }

  private async execute(): Promise<Row[]> {
    if (!this.table) throw new Error("A MongoDB collection must be selected with from().");
    const model = getModel(this.table);
    const filter = toMongoFilter(this.predicate);
    const entries = Object.entries(this.projection ?? {});
    const counts = entries.filter(([, expression]) => isCount(expression));
    const sort = Object.fromEntries(
      this.sort.map(({ column, direction }) => [column.field, direction])
    );

    let rows: Row[] = [];
    if (!entries.length || entries.some(([, expression]) => isColumn(expression))) {
      let query = model.find(filter);
      if (Object.keys(sort).length) query = query.sort(sort);
      if (this.skip) query = query.skip(this.skip);
      if (this.take != null) query = query.limit(this.take);
      rows = (await query.lean()).map(toPlain);
    }

    if (!this.projection) return rows;
    if (counts.length) {
      const countValue = await model.countDocuments(filter);
      return [
        Object.fromEntries(
          entries.map(([key, expression]) => [
            key,
            isCount(expression) ? countValue : rows.map((row) => project(row, { [key]: expression }))[0]?.[key],
          ])
        ) as Row,
      ];
    }
    return rows.map((row) => project(row, this.projection));
  }

  then<TResult1 = Row[], TResult2 = never>(
    onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

class InsertBuilder implements PromiseLike<Row[]> {
  private valuesToInsert: Record<string, unknown>[] = [];
  private returningProjection?: Projection;
  private returningEnabled = false;
  private conflictMode: "update" | "ignore" | undefined;
  private conflictTarget?: ColumnDescriptor;
  private conflictValues: Record<string, unknown> = {};

  constructor(private readonly table: TableDescriptor) {}

  values(values: Record<string, unknown> | Record<string, unknown>[]) {
    this.valuesToInsert = Array.isArray(values) ? values : [values];
    return this;
  }

  onConflictDoNothing() {
    this.conflictMode = "ignore";
    return this;
  }

  onConflictDoUpdate(options: { target: ColumnDescriptor; set: Record<string, unknown> }) {
    this.conflictMode = "update";
    this.conflictTarget = options.target;
    this.conflictValues = options.set;
    return this;
  }

  returning(projection?: Projection) {
    this.returningEnabled = true;
    this.returningProjection = projection;
    return this;
  }

  private async execute(): Promise<Row[]> {
    const model = getModel(this.table);
    const results: Row[] = [];
    for (const input of this.valuesToInsert) {
      const data = withDefaults(this.table, {
        ...input,
        id: input.id ?? (await nextId(this.table)),
      });
      if (this.conflictMode && this.conflictTarget) {
        const key = this.conflictTarget.field;
        const existing = await model.findOne({ [key]: data[key] }).lean();
        if (existing) {
          if (this.conflictMode === "update") {
            const updated = await model.findOneAndUpdate(
              { [key]: data[key] },
              { $set: this.conflictValues },
              { returnDocument: "after" }
            ).lean();
            if (updated) results.push(toPlain(updated));
          }
          continue;
        }
      }
      try {
        const [created] = await model.create([data]);
        results.push(toPlain(created));
      } catch (error: any) {
        if (error?.code !== 11000 || this.conflictMode !== "ignore") throw error;
      }
    }
    return this.returningEnabled
      ? results.map((row) => project(row, this.returningProjection))
      : [];
  }

  then<TResult1 = Row[], TResult2 = never>(
    onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

class UpdateBuilder implements PromiseLike<Row[]> {
  private valuesToSet: Record<string, unknown> = {};
  private predicate?: Predicate;
  private returningProjection?: Projection;
  private returningEnabled = false;

  constructor(private readonly table: TableDescriptor) {}

  set(values: Record<string, unknown>) {
    this.valuesToSet = values;
    return this;
  }

  where(predicate?: Predicate) {
    this.predicate = predicate;
    return this;
  }

  returning(projection?: Projection) {
    this.returningEnabled = true;
    this.returningProjection = projection;
    return this;
  }

  private async execute(): Promise<Row[]> {
    const model = getModel(this.table);
    const filter = toMongoFilter(this.predicate);
    const matches = await model.find(filter).select({ _id: 1 }).lean();
    if (!matches.length) return [];
    const ids = matches.map((item: any) => item._id);
    await model.updateMany({ _id: { $in: ids } }, { $set: this.valuesToSet });
    if (!this.returningEnabled) return [];
    const updated = await model.find({ _id: { $in: ids } }).lean();
    return updated.map(toPlain).map((row: Row) => project(row, this.returningProjection));
  }

  then<TResult1 = Row[], TResult2 = never>(
    onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

class DeleteBuilder implements PromiseLike<unknown> {
  private predicate?: Predicate;

  constructor(private readonly table: TableDescriptor) {}

  where(predicate?: Predicate) {
    this.predicate = predicate;
    return this;
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return getModel(this.table)
      .deleteMany(toMongoFilter(this.predicate))
      .then(onfulfilled, onrejected);
  }
}

export const db = {
  select(projection?: Projection) {
    return new SelectBuilder(projection);
  },
  insert(table: TableDescriptor) {
    return new InsertBuilder(table);
  },
  update(table: TableDescriptor) {
    return new UpdateBuilder(table);
  },
  delete(table: TableDescriptor) {
    return new DeleteBuilder(table);
  },
};

export function eq(column: ColumnDescriptor, value: unknown): Predicate {
  return { kind: "compare", operator: "eq", column, value };
}

export function gte(column: ColumnDescriptor, value: unknown): Predicate {
  return { kind: "compare", operator: "gte", column, value };
}

export function lte(column: ColumnDescriptor, value: unknown): Predicate {
  return { kind: "compare", operator: "lte", column, value };
}

export function isNull(column: ColumnDescriptor): Predicate {
  return { kind: "null", column };
}

export function inArray(column: ColumnDescriptor, values: readonly unknown[]): Predicate {
  return { kind: "in", column, values };
}

export function ilike(column: ColumnDescriptor, value: string): Predicate {
  return { kind: "ilike", column, value };
}

export function and(...predicates: Array<Predicate | undefined>): Predicate {
  return combine("and", predicates);
}

export function or(...predicates: Array<Predicate | undefined>): Predicate {
  return combine("or", predicates);
}

export function asc(column: ColumnDescriptor): SortSpec {
  return { column, direction: 1 };
}

export function desc(column: ColumnDescriptor): SortSpec {
  return { column, direction: -1 };
}

export function count(): CountExpression {
  return { kind: "count" };
}
