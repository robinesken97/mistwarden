-- The conditions of a scene the DM sets (rain, a hot day): what rolls name as a reason.
ALTER TABLE "Map" ADD COLUMN     "sceneConditions" JSONB NOT NULL DEFAULT '[]';
