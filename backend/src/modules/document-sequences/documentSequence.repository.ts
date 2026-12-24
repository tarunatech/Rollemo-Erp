import { asc, eq, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { documentSequences } from '../../database/schema/index.js';

export type DocumentResetCycle = 'FINANCIAL_YEAR' | 'CALENDAR_YEAR' | 'NONE';

export interface DocumentSequenceRecord {
  id: string;
  documentType: string;
  prefix: string;
  padding: number;
  resetCycle: DocumentResetCycle;
  currentPeriod: string;
  nextNumber: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertDocumentSequenceInput {
  documentType: string;
  prefix: string;
  padding: number;
  resetCycle: DocumentResetCycle;
  currentPeriod: string;
  nextNumber?: number;
  isActive?: boolean;
}

export interface DocumentSequenceRepositoryContract {
  list(tx?: DbExecutor): Promise<DocumentSequenceRecord[]>;
  findByType(documentType: string, tx?: DbExecutor): Promise<DocumentSequenceRecord | null>;
  findByTypeForUpdate(documentType: string, tx: DbExecutor): Promise<DocumentSequenceRecord | null>;
  insertIfNotExists?(input: UpsertDocumentSequenceInput, tx?: DbExecutor): Promise<void>;
  upsert(input: UpsertDocumentSequenceInput, tx?: DbExecutor): Promise<DocumentSequenceRecord>;
  advanceSequence(
    id: string,
    nextPeriod: string,
    nextNumber: number,
    tx: DbExecutor,
  ): Promise<DocumentSequenceRecord>;
}

export function createDocumentSequenceRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): DocumentSequenceRepositoryContract {
  return {
    async list(tx?: DbExecutor): Promise<DocumentSequenceRecord[]> {
      const executor = tx ?? getExecutor();
      return executor
        .select()
        .from(documentSequences)
        .orderBy(asc(documentSequences.documentType));
    },

    async findByType(documentType: string, tx?: DbExecutor): Promise<DocumentSequenceRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(documentSequences)
        .where(eq(documentSequences.documentType, documentType))
        .limit(1);
      return row ?? null;
    },

    async findByTypeForUpdate(
      documentType: string,
      tx: DbExecutor,
    ): Promise<DocumentSequenceRecord | null> {
      const result = await tx.execute(
        sql`SELECT id, document_type AS "documentType", prefix, padding, reset_cycle AS "resetCycle", current_period AS "currentPeriod", next_number AS "nextNumber", is_active AS "isActive", created_at AS "createdAt", updated_at AS "updatedAt" FROM document_sequences WHERE document_type = ${documentType} FOR UPDATE`,
      );
      const row = result.rows[0] as unknown as DocumentSequenceRecord | undefined;
      return row ?? null;
    },

    async insertIfNotExists(
      input: UpsertDocumentSequenceInput,
      tx?: DbExecutor,
    ): Promise<void> {
      const executor = tx ?? getExecutor();
      await executor
        .insert(documentSequences)
        .values({
          documentType: input.documentType,
          prefix: input.prefix,
          padding: input.padding,
          resetCycle: input.resetCycle,
          currentPeriod: input.currentPeriod,
          nextNumber: input.nextNumber ?? 1,
          isActive: input.isActive ?? true,
        })
        .onConflictDoNothing({
          target: documentSequences.documentType,
        });
    },

    async upsert(
      input: UpsertDocumentSequenceInput,
      tx?: DbExecutor,
    ): Promise<DocumentSequenceRecord> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .insert(documentSequences)
        .values({
          documentType: input.documentType,
          prefix: input.prefix,
          padding: input.padding,
          resetCycle: input.resetCycle,
          currentPeriod: input.currentPeriod,
          nextNumber: input.nextNumber ?? 1,
          isActive: input.isActive ?? true,
        })
        .onConflictDoUpdate({
          target: documentSequences.documentType,
          set: {
            prefix: input.prefix,
            padding: input.padding,
            resetCycle: input.resetCycle,
            currentPeriod: input.currentPeriod,
            ...(input.nextNumber !== undefined ? { nextNumber: input.nextNumber } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            updatedAt: new Date(),
          },
        })
        .returning();
      return row;
    },

    async advanceSequence(
      id: string,
      nextPeriod: string,
      nextNumber: number,
      tx: DbExecutor,
    ): Promise<DocumentSequenceRecord> {
      const [updated] = await tx
        .update(documentSequences)
        .set({
          currentPeriod: nextPeriod,
          nextNumber,
          updatedAt: new Date(),
        })
        .where(eq(documentSequences.id, id))
        .returning();
      return updated;
    },
  };
}

export const documentSequenceRepository = createDocumentSequenceRepository();
