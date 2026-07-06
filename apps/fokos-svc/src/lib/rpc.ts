import { WorkerEntrypoint } from "cloudflare:workers";
import {
	DeleteItemOptions,
	DeleteItemResult,
	GetItemOptions,
	GetItemResult,
	InitiateReadResponse,
	InitiateWriteResponse,
	PutItemOptions,
	PutItemResult,
	QueryItemsOptions,
	QueryItemsResult,
	SortKeyCondition,
} from "./types.js";
import { FokosDB } from "./db.js";
import { PartitionContextCreator, type SplitConditions } from "./partition-topology/partition-context.js";
import { PartitionTopologyRouterImpl } from "./partition-topology/router.js";

const DEFAULT_PARTITION_OPTIONS = {
	rootTreesN: 10,
	hashSplitN: 4,
	rangeSplitN: 4,
	hashSplitConditions: { maxSizeMb: 500 } as SplitConditions,
	rangeSplitConditions: { maxSizeMb: 500 } as SplitConditions,
};

export type PartitionOptions = {
	rootTreesN?: number;
	hashSplitN?: number;
	rangeSplitN?: number;
	hashSplitConditions?: SplitConditions;
	rangeSplitConditions?: SplitConditions;
};

/**
 * FokosDBService — Worker entrypoint that exposes the same operations as the HTTP API,
 * but via JS RPC. Other Workers call this via service binding.
 */
export class FokosDBService extends WorkerEntrypoint<Env> {
	#createDB(tableName: string, partitionOptions?: PartitionOptions): FokosDB {
		const partitionContext = PartitionContextCreator.create({
			ns: "PARTITION_DO",
			tableName,
			rootTreesN: partitionOptions?.rootTreesN ?? DEFAULT_PARTITION_OPTIONS.rootTreesN,
			hashSplitN: partitionOptions?.hashSplitN ?? DEFAULT_PARTITION_OPTIONS.hashSplitN,
			rangeSplitN: partitionOptions?.rangeSplitN ?? DEFAULT_PARTITION_OPTIONS.rangeSplitN,
			hashSplitConditions: partitionOptions?.hashSplitConditions ?? DEFAULT_PARTITION_OPTIONS.hashSplitConditions,
			rangeSplitConditions: partitionOptions?.rangeSplitConditions ?? DEFAULT_PARTITION_OPTIONS.rangeSplitConditions,
		});
		const topology = new PartitionTopologyRouterImpl(partitionContext);
		return new FokosDB({
			ns: this.env.PARTITION_DO,
			topology,
			transactionCoordinatorNs: this.env.TRANSACTION_COORDINATOR_DO,
		});
	}

	async putItem(
		tableName: string,
		hashKey: string | Uint8Array,
		sortKey: string | Uint8Array | undefined,
		data: Uint8Array | string,
		partitionOptions?: PartitionOptions,
	): Promise<PutItemResult> {
		return this.#createDB(tableName, partitionOptions).putItem({ hashKey, sortKey, data });
	}

	async getItem(
		tableName: string,
		hashKey: string | Uint8Array,
		sortKey: string | Uint8Array | undefined,
		partitionOptions?: PartitionOptions,
	): Promise<GetItemResult> {
		return this.#createDB(tableName, partitionOptions).getItem({ hashKey, sortKey });
	}

	async deleteItem(
		tableName: string,
		hashKey: string | Uint8Array,
		sortKey: string | Uint8Array | undefined,
		partitionOptions?: PartitionOptions,
	): Promise<DeleteItemResult> {
		return this.#createDB(tableName, partitionOptions).deleteItem({ hashKey, sortKey });
	}

	async queryItems(
		tableName: string,
		queries: Array<{
			hashKey: string | Uint8Array;
			sort?: SortKeyCondition;
			scanIndexForward?: boolean;
		}>,
		limit?: number,
		cursor?: string,
		maxPageBytes?: number,
		partitionOptions?: PartitionOptions,
	): Promise<QueryItemsResult> {
		return this.#createDB(tableName, partitionOptions).queryItems({ queries, limit, cursor, maxPageBytes });
	}

	async transactWriteItems(
		tableName: string,
		operations: Array<{
			hashKey: string | Uint8Array;
			sortKey?: string | Uint8Array;
			operation: "put" | "delete" | "check";
			data?: Uint8Array | string;
			conditions?: Array<{ type: "item_exists" } | { type: "item_not_exists" } | { type: "attribute_equals"; attribute: "v"; value: number }>;
		}>,
		clientRequestToken?: string,
		partitionOptions?: PartitionOptions,
	): Promise<InitiateWriteResponse> {
		return this.#createDB(tableName, partitionOptions).transactWriteItems({ operations, clientRequestToken });
	}

	async transactGetItems(
		tableName: string,
		items: Array<{ hashKey: string | Uint8Array; sortKey?: string | Uint8Array }>,
		partitionOptions?: PartitionOptions,
	): Promise<InitiateReadResponse> {
		return this.#createDB(tableName, partitionOptions).transactGetItems({ items });
	}

	async destroy(tableName: string, partitionOptions?: PartitionOptions): Promise<{ ok: true }> {
		return this.#createDB(tableName, partitionOptions).destroy();
	}
}
