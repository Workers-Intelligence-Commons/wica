CREATE TABLE "agent_lineage_charges" (
	"tree" text NOT NULL,
	"key" text NOT NULL,
	CONSTRAINT "agent_lineage_charges_tree_key_pk" PRIMARY KEY("tree","key")
);
